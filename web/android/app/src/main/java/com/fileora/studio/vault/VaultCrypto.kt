package com.fileora.studio.vault

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.fileora.studio.data.FileoraRepository
import com.fileora.studio.data.VaultEntry
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.CipherInputStream
import javax.crypto.CipherOutputStream
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Private vault: every file is encrypted at rest with an Android Keystore
 * AES-256-GCM key before it touches app storage.
 */
class VaultCrypto(private val context: Context) {
    private val alias = "fileora_vault_key_v1"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    fun encryptFile(source: File, destination: File): Boolean {
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val iv = cipher.iv
            DataOutputStream(FileOutputStream(destination)).use { data ->
                data.writeInt(iv.size)
                data.write(iv)
                CipherOutputStream(data, cipher).use { out ->
                    FileInputStream(source).use { input -> input.copyTo(out, 64 * 1024) }
                }
            }
            true
        } catch (_: Throwable) {
            destination.delete()
            false
        }
    }

    fun decryptFile(encrypted: File, destination: File): Boolean {
        return try {
            destination.parentFile?.mkdirs()
            DataInputStream(FileInputStream(encrypted)).use { data ->
                val ivSize = data.readInt()
                if (ivSize !in 1..64) return false
                val iv = ByteArray(ivSize)
                data.readFully(iv)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
                CipherInputStream(data, cipher).use { input ->
                    FileOutputStream(destination).use { out -> input.copyTo(out, 64 * 1024) }
                }
            }
            true
        } catch (_: Throwable) {
            destination.delete()
            false
        }
    }

    suspend fun addFromUri(repository: FileoraRepository, uri: Uri): VaultEntry? {
        val resolver = context.contentResolver
        var displayName = "vault-document"
        var mime = resolver.getType(uri) ?: "application/octet-stream"
        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) displayName = cursor.getString(0)
            }
        }
        val temp = File(repository.context.cacheDir, "vault-import-${System.currentTimeMillis()}")
        val copied = runCatching {
            resolver.openInputStream(uri)?.use { input -> FileOutputStream(temp).use { input.copyTo(it) } }
            temp.isFile && temp.length() > 0
        }.getOrDefault(false)
        if (!copied) {
            temp.delete()
            return null
        }
        val safeName = repository.sanitizeName(displayName)
        val id = UUID.randomUUID().toString()
        val encrypted = File(repository.vaultDir, "$id.bin")
        val ok = encryptFile(temp, encrypted)
        val size = temp.length()
        temp.delete()
        if (!ok) return null
        val entry = VaultEntry(
            id = id,
            name = safeName,
            encryptedPath = encrypted.absolutePath,
            originalName = displayName,
            mime = mime ?: "application/octet-stream",
            sizeBytes = size,
            addedAt = System.currentTimeMillis(),
        )
        repository.addVaultEntry(entry)
        return entry
    }

    fun exportToCache(entry: VaultEntry): File? {
        val dest = File(context.cacheDir, "vault-export-${System.currentTimeMillis()}-${entry.name}")
        return if (decryptFile(File(entry.encryptedPath), dest)) dest else null
    }
}
