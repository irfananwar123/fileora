package com.fileora.studio.util

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.fileora.studio.BuildConfig
import com.fileora.studio.data.LocalFile
import com.fileora.studio.network.FileoraApi
import java.io.File

/** Native Android share sheet and "open with" plumbing through our scoped FileProvider. */
object FileSharing {
    fun uriFor(context: Context, file: File): Uri =
        FileProvider.getUriForFile(context, "${BuildConfig.APPLICATION_ID}.fileprovider", file)

    fun mimeFor(file: File, fallback: String? = null): String =
        fallback?.takeIf { it.isNotBlank() } ?: FileoraApi.guessMime(file.name)

    fun share(context: Context, file: File, mime: String? = null): Boolean {
        if (!file.isFile) return false
        return try {
            val uri = uriFor(context, file)
            val type = mimeFor(file, mime)
            val send = Intent(Intent.ACTION_SEND).apply {
                this.type = type
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, file.name)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                clipData = android.content.ClipData.newRawUri(file.name, uri)
            }
            val chooser = Intent.createChooser(send, "Share ${file.name}").apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                if (context !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun open(context: Context, file: File, mime: String? = null): Boolean {
        if (!file.isFile) return false
        return try {
            val uri = uriFor(context, file)
            val view = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mimeFor(file, mime))
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                if (context !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(view)
            true
        } catch (_: ActivityNotFoundException) {
            share(context, file, mime)
        } catch (_: Exception) {
            false
        }
    }

    fun shareLocal(context: Context, local: LocalFile): Boolean =
        share(context, File(local.path), local.mime)

    fun openLocal(context: Context, local: LocalFile): Boolean =
        open(context, File(local.path), local.mime)

    fun openUrl(context: Context, url: String): Boolean {
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                if (context !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }
}
