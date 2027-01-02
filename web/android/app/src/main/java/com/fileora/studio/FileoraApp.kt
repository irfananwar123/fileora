package com.fileora.studio

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.fileora.studio.data.FileoraRepository
import com.google.android.gms.ads.MobileAds
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader

class FileoraApp : Application() {
    lateinit var repository: FileoraRepository
        private set

    override fun onCreate() {
        super.onCreate()
        PDFBoxResourceLoader.init(this)
        repository = FileoraRepository(this)
        repository.bootstrap()
        createNotificationChannels()
        runCatching { MobileAds.initialize(this) {} }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_JOBS,
                    "Secure server jobs",
                    NotificationManager.IMPORTANCE_LOW
                ).apply { description = "Background progress for hybrid server PDF jobs" }
            )
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_GENERAL,
                    "Fileora updates",
                    NotificationManager.IMPORTANCE_DEFAULT
                )
            )
        }
    }

    companion object {
        const val CHANNEL_JOBS = "fileora_jobs"
        const val CHANNEL_GENERAL = "fileora_general"
    }
}
