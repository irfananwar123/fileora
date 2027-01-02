package com.fileora.studio.ui.components

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

fun formatBytes(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024L * 1024 -> String.format(Locale.US, "%.1f KB", bytes / 1024.0)
    bytes < 1024L * 1024 * 1024 -> String.format(Locale.US, "%.1f MB", bytes / 1024.0 / 1024.0)
    else -> String.format(Locale.US, "%.2f GB", bytes / 1024.0 / 1024.0 / 1024.0)
}

fun formatDate(timestamp: Long): String =
    SimpleDateFormat("d MMM · HH:mm", Locale.getDefault()).format(Date(timestamp))

val extensionOf: (String) -> String = { name ->
    val ext = name.substringAfterLast('.', "").lowercase()
    if (ext.isBlank()) "" else ext
}

fun normalizeExtension(nameOrExt: String): String {
    val raw = nameOrExt.substringAfterLast('.', nameOrExt).lowercase()
    return when (raw) {
        "jpeg", "jpg" -> "jpg"
        else -> raw
    }
}

fun toolAcceptsExt(accept: List<String>, name: String): Boolean {
    val ext = extensionOf(name)
    if (ext.isBlank()) return false
    return accept.any { normalizeExtension(it) == ext }
}

fun mimeForExtensions(accept: List<String>): Array<String> {
    val mimes = linkedSetOf<String>()
    accept.forEach { raw ->
        val ext = raw.trim().trimStart('.').lowercase()
        mimes += when (ext) {
            "pdf" -> "application/pdf"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            "csv" -> "text/csv"
            "txt", "md" -> "text/plain"
            "html", "htm" -> "text/html"
            "*" -> "*/*"
            else -> "*/*"
        }
    }
    if (mimes.isEmpty()) mimes += "*/*"
    return mimes.toTypedArray()
}
