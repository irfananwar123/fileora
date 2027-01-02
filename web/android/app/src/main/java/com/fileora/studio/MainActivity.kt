package com.fileora.studio

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.core.content.IntentCompat
import androidx.fragment.app.FragmentActivity
import com.fileora.studio.ui.FileoraRoot

/**
 * Single native activity. No WebView, no web assets: every screen is Jetpack Compose.
 * Handles VIEW / SEND / SEND_MULTIPLE for PDFs and images by copying shared files
 * into Fileora's private inbox and suggesting the right native tools.
 */
class MainActivity : FragmentActivity() {

    private val vm: FileoraViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) {
            handleIncomingIntent(intent)
        }
        setContent {
            FileoraRoot(vm)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val uris: List<Uri> = when (intent.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            )
            Intent.ACTION_SEND_MULTIPLE -> {
                val list = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                list.orEmpty().filterNotNull()
            }
            else -> emptyList()
        }
        if (uris.isNotEmpty()) {
            vm.handleIncomingUris(uris, intent.type)
        }
    }
}
