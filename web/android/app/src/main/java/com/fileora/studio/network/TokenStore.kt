package com.fileora.studio.network

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores mobile refresh/access tokens encrypted with an Android Keystore
 * AES-256-GCM key. Tokens never land in plain SharedPreferences.
 */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("fileora_secure_tokens", Context.MODE_PRIVATE)
    private val alias = "fileora_session_v1"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    fun save(accessToken: String?, refreshToken: String?) {
        try {
            if (accessToken.isNullOrBlank() && refreshToken.isNullOrBlank()) {
                prefs.edit().remove("blob").apply()
                return
            }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val payload = "${accessToken.orEmpty()}\n${refreshToken.orEmpty()}".toByteArray(Charsets.UTF_8)
            val encrypted = cipher.doFinal(payload)
            val blob = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP)
            prefs.edit().putString("blob", blob).apply()
        } catch (_: Throwable) {
            // If the keystore is unavailable the session simply stays in memory.
        }
    }

    fun load(): Pair<String?, String?> {
        return try {
            val blob = prefs.getString("blob", null) ?: return null to null
            val parts = blob.split(":", limit = 2)
            if (parts.size != 2) return null to null
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val encrypted = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            val payload = String(cipher.doFinal(encrypted), Charsets.UTF_8)
            val split = payload.split("\n", limit = 2)
            (split.getOrNull(0)?.takeIf { it.isNotBlank() }) to (split.getOrNull(1)?.takeIf { it.isNotBlank() })
        } catch (_: Throwable) {
            null to null
        }
    }

    fun clear() {
        prefs.edit().remove("blob").apply()
    }
}
