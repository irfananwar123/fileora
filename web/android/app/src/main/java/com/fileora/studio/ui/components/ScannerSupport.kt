package com.fileora.studio.ui.components

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import com.fileora.studio.FileoraApp
import com.fileora.studio.data.ImportedFile
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import kotlinx.coroutines.launch

/**
 * Native ML Kit document scanner: edge detection, multi-page capture, auto dewarp,
 * built-in filters, gallery import, and PDF/JPEG output. The camera UI is Google's
 * native scanner — never a WebView.
 */
@Composable
fun rememberDocumentScanner(
    onScanned: (List<ImportedFile>) -> Unit,
    onError: (String) -> Unit = {},
): () -> Unit {
    val context = LocalContext.current
    val app = context.applicationContext as FileoraApp
    val repo = app.repository
    val scope = rememberCoroutineScope()

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        if (result.resultCode != Activity.RESULT_OK) {
            if (result.resultCode != Activity.RESULT_CANCELED) onError("The scanner closed before finishing.")
            return@rememberLauncherForActivityResult
        }
        val data = result.data ?: run {
            onError("The scanner didn't return a document.")
            return@rememberLauncherForActivityResult
        }
        val parsed = GmsDocumentScanningResult.fromActivityResultIntent(data) ?: run {
            onError("The scanner didn't return a readable document.")
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            val items = mutableListOf<ImportedFile>()
            val stamp = System.currentTimeMillis()
            val pdf = parsed.pdf
            if (pdf != null) {
                repo.importUri(pdf.uri, "scan-$stamp.pdf", "application/pdf")?.let { items += it }
            }
            if (items.isEmpty()) {
                parsed.pages.orEmpty().forEachIndexed { index, page ->
                    repo.importUri(page.imageUri, "scan-$stamp-${index + 1}.jpg", "image/jpeg")?.let { items += it }
                }
            }
            if (items.isEmpty()) {
                onError("The scan didn't produce a readable file.")
            } else {
                repo.addInboxFiles(items)
                onScanned(items)
            }
        }
    }

    return {
        val activity = context as? Activity
        if (activity == null) {
            onError("The document scanner needs an active screen.")
        } else {
            val options = GmsDocumentScannerOptions.Builder()
                .setGalleryImportAllowed(true)
                .setPageLimit(60)
                .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF, GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
                .build()
            GmsDocumentScanning.getClient(options)
                .getStartScanIntent(activity)
                .addOnSuccessListener { sender ->
                    try {
                        launcher.launch(IntentSenderRequest.Builder(sender).build())
                    } catch (e: Exception) {
                        onError(e.message ?: "Could not open the document scanner.")
                    }
                }
                .addOnFailureListener { e ->
                    onError(e.message ?: "Could not start the document scanner. Check that Google Play services is updated.")
                }
        }
    }
}
