package com.fileora.studio.data

import android.net.Uri

enum class PlanTier(val label: String, val priceUsd: Int, val priceInr: Int, val rank: Int) {
    FREE("Free", 0, 0, 0),
    STARTER_3("Starter", 3, 249, 1),
    PLUS_5("Plus", 5, 449, 2),
    PRO_10("Pro", 10, 999, 3);

    val adFree: Boolean get() = this != FREE
    val displayPrice: String get() = if (this == FREE) "$0" else "$$priceUsd"
    val period: String get() = when (this) {
        FREE -> "forever"
        STARTER_3 -> "30 days"
        PLUS_5 -> "30 days"
        PRO_10 -> "30 days"
    }

    val maxFileMb: Int get() = when (this) { FREE -> 15; STARTER_3 -> 50; PLUS_5 -> 150; PRO_10 -> 500 }
    val dailyTasks: Int? get() = when (this) { FREE -> 3; STARTER_3 -> 20; else -> null }
    val maxPages: Int? get() = when (this) { FREE -> 25; STARTER_3 -> 100; else -> null }
    val batch: Int get() = when (this) { FREE -> 2; STARTER_3 -> 5; PLUS_5 -> 25; PRO_10 -> 50 }
    val historyDays: Int get() = when (this) { FREE -> 1; STARTER_3 -> 7; PLUS_5 -> 30; PRO_10 -> 90 }
    val queue: String get() = when (this) {
        FREE -> "Standard"
        STARTER_3 -> "Priority"
        PLUS_5 -> "Higher priority"
        PRO_10 -> "Highest priority"
    }

    val limits: List<String> get() = listOf(
        if (adFree) "100% ad-free workspace" else "Non-intrusive ads on free tools",
        "Max ${maxFileMb} MB file, ${maxPages?.let { "$it pages" } ?: "unlimited pages"}",
        dailyTasks?.let { "$it tasks/day" } ?: "Unlimited daily tasks",
        "Batch up to $batch files · $queue queue",
        "${historyDays}-day history retention"
    )

    val unlocks: List<String> get() = when (this) {
        FREE -> listOf("Core PDF & image tools offline", "Local processing on this device", "No card required")
        STARTER_3 -> listOf("Print Studio, Scan Enhance, Crop & Repair", "Form Filler, Bates Numbering, Organize PDF", "PDF ↔ image / text conversions")
        PLUS_5 -> listOf("Everything in Starter", "PDF to Word / DOCX ↔ PDF", "OCR, AI PDF Chat, Study AI & Office tools")
        PRO_10 -> listOf("Everything in Plus", "Bank to Excel, Redact Audit, E-Sign Studio", "Mail Merge, Translate PDF, highest priority")
    }

    companion object {
        fun fromKey(raw: String?): PlanTier = when (raw?.uppercase()) {
            "STARTER", "STARTER_3" -> STARTER_3
            "PLUS", "PLUS_5" -> PLUS_5
            "PRO", "PRO_10", "PRO_YEARLY", "TEAM", "ENTERPRISE", "PREMIUM" -> PRO_10
            else -> FREE
        }
    }
}

data class AppUser(
    val id: String = "guest",
    val name: String = "Guest",
    val email: String = "",
    val phone: String = "",
    val planTier: PlanTier = PlanTier.FREE,
    val admin: Boolean = false,
    val adFree: Boolean = false,
    val isGuest: Boolean = true,
    val subscriptionStatus: String = "INACTIVE",
    val currentPeriodEnd: String? = null,
    val usedToday: Int = 0,
    val highToolsUsedToday: Int = 0,
) {
    val effectiveTier: PlanTier get() = if (admin) PlanTier.PRO_10 else planTier
    val adsRemoved: Boolean get() = admin || adFree || effectiveTier.adFree
    val planLabel: String get() = if (admin) "Admin · Pro" else effectiveTier.label
    val initials: String get() = name.trim().split(" ").filter { it.isNotEmpty() }.take(2).joinToString("") { it.take(1).uppercase() }.ifEmpty { "F" }
}

data class LocalFile(
    val id: String,
    val name: String,
    val path: String,
    val sizeBytes: Long,
    val mime: String,
    val createdAt: Long,
    val sourceTool: String = "import",
    val jobId: String? = null,
)

data class OutputResult(
    val file: LocalFile,
    val pages: Int? = null,
    val summary: String = "",
    val jobId: String? = null,
    val serverPurged: Boolean = false,
)

data class ServerJob(
    val jobId: String,
    val toolId: String,
    val toolName: String,
    val status: String = "QUEUED",
    val progress: Int = 0,
    val message: String = "Queued",
    val remoteName: String? = null,
    val localPath: String? = null,
    val serverBytes: Long = 0,
    val purged: Boolean = false,
    val createdAt: Long = System.currentTimeMillis(),
)

data class VaultEntry(
    val id: String,
    val name: String,
    val encryptedPath: String,
    val originalName: String,
    val mime: String,
    val sizeBytes: Long,
    val addedAt: Long,
)

data class ImportedFile(
    val uri: String,
    val name: String,
    val sizeBytes: Long,
    val mime: String,
) {
    val extension: String get() = name.substringAfterLast('.', "").let { if (it.isEmpty()) "" else ".${it.lowercase()}" }
    fun toUri(): Uri = Uri.parse(uri)
}

/** One recorded tool run shown on the Activity & Insights screen. */
data class ActivityEntry(
    val id: String,
    val toolId: String,
    val toolName: String,
    val mode: String = "local",
    val status: String = "done",
    val inputNames: List<String> = emptyList(),
    val outputName: String? = null,
    val outputPath: String? = null,
    val outputBytes: Long = 0L,
    val durationMs: Long = 0L,
    val message: String = "",
    val timestamp: Long = System.currentTimeMillis(),
) {
    val isCloud: Boolean get() = mode == "cloud"
    val failed: Boolean get() = status == "failed"
}

data class AppSettings(
    val biometricUnlock: Boolean = true,
    val darkMode: Boolean = false,
    val followSystemTheme: Boolean = true,
    val wifiOnlySync: Boolean = false,
)

data class PlanUi(
    val tier: PlanTier,
    val name: String,
    val price: String,
    val period: String,
    val idealFor: String,
    val featured: Boolean = false,
    val yearly: Boolean = false,
)

val PRICING_PLANS = listOf(
    PlanUi(PlanTier.FREE, "Free", "$0", "forever", "Casual single tasks"),
    PlanUi(PlanTier.STARTER_3, "Starter", "$3", "30 days · one-time", "Students & daily users"),
    PlanUi(PlanTier.PLUS_5, "Plus", "$5", "30 days · one-time", "Office & professionals", featured = true),
    PlanUi(PlanTier.PRO_10, "Pro", "$10", "30 days · one-time", "Power users, CAs, teams"),
    PlanUi(PlanTier.PRO_10, "Pro Yearly", "$24", "full year · 365 days", "Best value — every tool for a year", yearly = true),
)
