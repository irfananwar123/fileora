package com.fileora.studio.data

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.os.StatFs
import android.provider.OpenableColumns
import com.fileora.studio.network.ApiException
import com.fileora.studio.network.AuthSession
import com.fileora.studio.network.FileoraApi
import com.fileora.studio.network.RemoteJobState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

data class AppState(
    val loaded: Boolean = false,
    val user: AppUser? = null,
    val locked: Boolean = false,
    val biometricEnabled: Boolean = true,
    val darkMode: Boolean? = null,
    val pinned: List<String> = emptyList(),
    val recent: List<String> = emptyList(),
    val files: List<LocalFile> = emptyList(),
    val jobs: List<ServerJob> = emptyList(),
    val vault: List<VaultEntry> = emptyList(),
    val inbox: List<ImportedFile> = emptyList(),
    val activity: List<ActivityEntry> = emptyList(),
    val localUsedBytes: Long = 0L,
    val fileCount: Int = 0,
    val storageTotalBytes: Long = 0L,
    val storageFreeBytes: Long = 0L,
    val serverPendingBytes: Long = 0L,
    val serverVerifiedClean: Boolean = true,
    val tasksToday: Int = 0,
    val usageDate: String = "",
) {
    val storageUsedBytes: Long get() = (storageTotalBytes - storageFreeBytes).coerceAtLeast(0L)
    val storagePercent: Float get() = if (storageTotalBytes <= 0) 0f else (storageUsedBytes.toFloat() / storageTotalBytes.toFloat()).coerceIn(0f, 1f)
    val localLibraryPercent: Float get() = if (storageUsedBytes <= 0) 0f else (localUsedBytes.toFloat() / storageUsedBytes.toFloat()).coerceIn(0f, 1f)
    val serverClean: Boolean get() = serverPendingBytes <= 0L && serverVerifiedClean
}

data class PurgeOutcome(
    val verifiedClean: Boolean,
    val message: String,
    val deletedFiles: Int = 0,
)

class FileoraRepository(val context: Context) {
    private val prefs = context.getSharedPreferences("fileora_app", Context.MODE_PRIVATE)
    val api = FileoraApi(context)

    private val _state = MutableStateFlow(AppState())
    val state: StateFlow<AppState> = _state.asStateFlow()

    val outputsDir: File = File(
        context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: context.filesDir,
        "Fileora"
    ).apply { mkdirs() }
    val importsDir: File = File(context.filesDir, "imports").apply { mkdirs() }
    val vaultDir: File = File(context.filesDir, "vault").apply { mkdirs() }

    private fun update(transform: (AppState) -> AppState) {
        _state.value = transform(_state.value)
    }

    fun bootstrap() {
        val cachedUser = readUserPrefs()
        val jobs = readJobs()
        val vault = readVault()
        val files = scanOutputs()
        val tasks = prefs.getInt("tasks_today", 0)
        val date = prefs.getString("usage_date", todayKey()) ?: todayKey()
        update {
            it.copy(
                loaded = true,
                user = cachedUser,
                locked = cachedUser != null && !cachedUser.isGuest && prefs.getBoolean("biometric_unlock", true),
                biometricEnabled = prefs.getBoolean("biometric_unlock", true),
                darkMode = when (prefs.getString("theme_mode", "system")) {
                    "dark" -> true
                    "light" -> false
                    else -> null
                },
                pinned = readStringList("pinned"),
                recent = readStringList("recent"),
                files = files,
                jobs = jobs,
                vault = vault,
                activity = readActivity(),
                tasksToday = if (date == todayKey()) tasks else 0,
                usageDate = todayKey(),
            )
        }
        refreshStorage()
        if (cachedUser != null && !cachedUser.isGuest && api.refreshToken != null) {
            // Refresh profile silently; keep cached session when offline.
            CoroutineScope(Dispatchers.IO).launch {
                try {
                    val fresh = api.me()
                    if (fresh != null) {
                        saveUserPrefs(fresh)
                        update { it.copy(user = fresh) }
                    }
                } catch (e: ApiException) {
                    if (e.statusCode == 401) {
                        clearSessionLocally()
                    }
                } catch (_: Exception) { /* offline: keep cached profile */ }
            }
        }
    }

    private fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun readStringList(key: String): List<String> =
        prefs.getString(key, null)?.split("|")?.filter { it.isNotBlank() } ?: emptyList()

    private fun saveStringList(key: String, values: List<String>) {
        prefs.edit().putString(key, values.joinToString("|")).apply()
    }

    private fun saveUserPrefs(user: AppUser) {
        val json = JSONObject()
            .put("id", user.id)
            .put("name", user.name)
            .put("email", user.email)
            .put("phone", user.phone)
            .put("planTier", user.planTier.name)
            .put("admin", user.admin)
            .put("adFree", user.adFree)
            .put("isGuest", user.isGuest)
            .put("subscriptionStatus", user.subscriptionStatus)
            .put("currentPeriodEnd", user.currentPeriodEnd ?: JSONObject.NULL)
            .put("usedToday", user.usedToday)
            .put("highToolsUsedToday", user.highToolsUsedToday)
        prefs.edit().putString("user", json.toString()).apply()
    }

    private fun readUserPrefs(): AppUser? {
        val raw = prefs.getString("user", null) ?: return null
        return try {
            val j = JSONObject(raw)
            AppUser(
                id = j.optString("id", "guest"),
                name = j.optString("name", "Guest"),
                email = j.optString("email"),
                phone = j.optString("phone"),
                planTier = PlanTier.fromKey(j.optString("planTier", "FREE")),
                admin = j.optBoolean("admin"),
                adFree = j.optBoolean("adFree"),
                isGuest = j.optBoolean("isGuest", true),
                subscriptionStatus = j.optString("subscriptionStatus", "INACTIVE"),
                currentPeriodEnd = j.optString("currentPeriodEnd").takeIf { it.isNotBlank() && it != "null" },
                usedToday = j.optInt("usedToday"),
                highToolsUsedToday = j.optInt("highToolsUsedToday"),
            )
        } catch (_: Exception) {
            null
        }
    }

    fun completeAuth(session: AuthSession) {
        saveUserPrefs(session.user)
        prefs.edit().putBoolean("returning_user", true).apply()
        update { it.copy(user = session.user, locked = false) }
        refreshStorage()
    }

    fun continueFree() {
        val guest = AppUser()
        saveUserPrefs(guest)
        update { it.copy(user = guest, locked = false) }
    }

    fun unlock() {
        update { it.copy(locked = false) }
    }

    fun lock() {
        val user = _state.value.user ?: return
        if (!user.isGuest && _state.value.biometricEnabled) update { it.copy(locked = true) }
    }

    fun setBiometricEnabled(enabled: Boolean) {
        prefs.edit().putBoolean("biometric_unlock", enabled).apply()
        update { it.copy(biometricEnabled = enabled, locked = if (!enabled) false else it.locked) }
    }

    fun setThemeMode(mode: String) {
        prefs.edit().putString("theme_mode", mode).apply()
        update {
            it.copy(darkMode = when (mode) { "dark" -> true; "light" -> false; else -> null })
        }
    }

    fun themeMode(): String = prefs.getString("theme_mode", "system") ?: "system"

    suspend fun logout() {
        withContext(Dispatchers.IO) { api.logout() }
        clearSessionLocally()
    }

    private fun clearSessionLocally() {
        api.clearTokens()
        prefs.edit().remove("user").apply()
        update { it.copy(user = null, locked = false) }
    }

    suspend fun refreshProfile(): Boolean {
        return try {
            val fresh = api.me() ?: return false
            saveUserPrefs(fresh)
            update { it.copy(user = fresh, locked = false) }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun setPinned(id: String) {
        val current = _state.value.pinned
        val next = if (id in current) current - id else (listOf(id) + current).take(12)
        saveStringList("pinned", next)
        update { it.copy(pinned = next) }
    }

    fun rememberTool(id: String) {
        val next = (listOf(id) + _state.value.recent.filter { it != id }).take(12)
        saveStringList("recent", next)
        update { it.copy(recent = next) }
    }

    fun recordTask() {
        val date = todayKey()
        val current = _state.value
        val nextCount = if (current.usageDate == date) current.tasksToday + 1 else 1
        prefs.edit().putInt("tasks_today", nextCount).putString("usage_date", date).apply()
        update {
            it.copy(
                tasksToday = nextCount,
                usageDate = date,
                user = it.user?.let { u -> u.copy(usedToday = u.usedToday + 1) },
            ).also { newState -> newState.user?.let { u -> saveUserPrefs(u) } }
        }
    }

    // ---------------------------------------------------------------- Files

    private fun scanOutputs(): List<LocalFile> {
        return outputsDir.listFiles()
            ?.filter { it.isFile && it.length() > 0 }
            ?.sortedByDescending { it.lastModified() }
            ?.map { f ->
                LocalFile(
                    id = f.name,
                    name = f.name,
                    path = f.absolutePath,
                    sizeBytes = f.length(),
                    mime = FileoraApi.guessMime(f.name),
                    createdAt = f.lastModified(),
                )
            } ?: emptyList()
    }

    fun refreshFiles() {
        val files = scanOutputs()
        update { it.copy(files = files) }
        refreshStorage()
    }

    fun refreshStorage() {
        val stat = StatFs(outputsDir.absolutePath)
        val total = stat.totalBytes
        val free = stat.availableBytes
        val files = scanOutputs()
        val localBytes = files.sumOf { it.sizeBytes } +
            (importsDir.listFiles()?.sumOf { it.length() } ?: 0L) +
            (vaultDir.listFiles()?.sumOf { it.length() } ?: 0L)
        update {
            it.copy(
                files = files,
                fileCount = files.size,
                localUsedBytes = localBytes,
                storageTotalBytes = total,
                storageFreeBytes = free,
            )
        }
    }

    fun createOutputFile(name: String): File {
        val safe = sanitizeName(name)
        var candidate = File(outputsDir, safe)
        if (candidate.exists()) {
            val base = safe.substringBeforeLast('.', safe)
            val ext = if (safe.contains('.')) "." + safe.substringAfterLast('.') else ""
            var index = 2
            while (candidate.exists()) {
                candidate = File(outputsDir, "$base ($index)$ext")
                index++
            }
        }
        return candidate
    }

    fun registerOutput(file: File, sourceTool: String, jobId: String? = null): LocalFile {
        val local = LocalFile(
            id = UUID.randomUUID().toString(),
            name = file.name,
            path = file.absolutePath,
            sizeBytes = file.length(),
            mime = FileoraApi.guessMime(file.name),
            createdAt = System.currentTimeMillis(),
            sourceTool = sourceTool,
            jobId = jobId,
        )
        refreshStorage()
        recordTask()
        return local
    }

    fun deleteLocalFile(file: LocalFile) {
        runCatching { File(file.path).delete() }
        refreshStorage()
    }

    suspend fun importUri(uri: Uri, preferredName: String? = null, mime: String? = null): ImportedFile? = withContext(Dispatchers.IO) {
        try {
            val resolver = context.contentResolver
            var displayName = preferredName
            if (displayName.isNullOrBlank()) {
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) displayName = cursor.getString(0)
                }
            }
            val name = sanitizeName(displayName?.takeIf { it.isNotBlank() } ?: "imported-${System.currentTimeMillis()}.pdf")
            val target = File(importsDir, "${System.currentTimeMillis()}-$name")
            val input = resolver.openInputStream(uri) ?: return@withContext null
            input.use { src -> target.outputStream().use { dst -> src.copyTo(dst) } }
            val resolvedMime = mime ?: resolver.getType(uri) ?: FileoraApi.guessMime(name)
            ImportedFile(Uri.fromFile(target).toString(), name, target.length(), resolvedMime)
        } catch (_: Exception) {
            null
        }
    }

    suspend fun addInboxFiles(items: List<ImportedFile>) {
        if (items.isEmpty()) return
        update { state ->
            val existing = state.inbox.map { it.uri }.toSet()
            state.copy(inbox = (items + state.inbox.filter { it.uri !in existing }).distinctBy { it.uri }.take(20))
        }
        refreshStorage()
    }

    fun removeInboxFile(item: ImportedFile) {
        update { state -> state.copy(inbox = state.inbox.filter { it.uri != item.uri }) }
    }

    fun clearInbox() {
        update { it.copy(inbox = emptyList()) }
    }

    /**
     * Deletes the private copies of imported files once a local run has consumed
     * them, and drops them from the inbox. Only files inside Fileora's own
     * imports directory are ever touched.
     */
    fun cleanupImportedFiles(items: List<ImportedFile>) {
        if (items.isEmpty()) return
        val root = runCatching { importsDir.canonicalFile }.getOrNull() ?: return
        val uris = items.map { it.uri }.toSet()
        items.forEach { item ->
            val path = runCatching { Uri.parse(item.uri).path }.getOrNull() ?: return@forEach
            val file = runCatching { File(path).canonicalFile }.getOrNull() ?: return@forEach
            if (file.parentFile == root) runCatching { file.delete() }
        }
        update { state -> state.copy(inbox = state.inbox.filterNot { it.uri in uris }) }
        refreshStorage()
    }

    // ---------------------------------------------------------------- Server jobs

    private fun jobToJson(job: ServerJob): JSONObject = JSONObject()
        .put("jobId", job.jobId)
        .put("toolId", job.toolId)
        .put("toolName", job.toolName)
        .put("status", job.status)
        .put("progress", job.progress)
        .put("message", job.message)
        .put("remoteName", job.remoteName ?: JSONObject.NULL)
        .put("localPath", job.localPath ?: JSONObject.NULL)
        .put("serverBytes", job.serverBytes)
        .put("purged", job.purged)
        .put("createdAt", job.createdAt)

    private fun readJobs(): List<ServerJob> {
        val raw = prefs.getString("server_jobs", null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val j = arr.optJSONObject(i) ?: return@mapNotNull null
                ServerJob(
                    jobId = j.optString("jobId"),
                    toolId = j.optString("toolId"),
                    toolName = j.optString("toolName"),
                    status = j.optString("status", "QUEUED"),
                    progress = j.optInt("progress"),
                    message = j.optString("message"),
                    remoteName = j.optString("remoteName").takeIf { it.isNotBlank() && it != "null" },
                    localPath = j.optString("localPath").takeIf { it.isNotBlank() && it != "null" },
                    serverBytes = j.optLong("serverBytes"),
                    purged = j.optBoolean("purged"),
                    createdAt = j.optLong("createdAt"),
                )
            }
        } catch (_: Exception) { emptyList() }
    }

    private fun persistJobs(jobs: List<ServerJob>) {
        val arr = JSONArray()
        jobs.forEach { arr.put(jobToJson(it)) }
        prefs.edit().putString("server_jobs", arr.toString()).apply()
    }

    private fun applyJobs(jobs: List<ServerJob>) {
        persistJobs(jobs)
        val pendingBytes = jobs.filter { !it.purged && it.status != "FAILED" && it.status != "CANCELLED" }.sumOf { it.serverBytes }
        update {
            it.copy(
                jobs = jobs,
                serverPendingBytes = pendingBytes,
                serverVerifiedClean = jobs.none { job -> !job.purged && job.serverBytes > 0 && job.status == "COMPLETED" },
            )
        }
    }

    fun upsertJob(job: ServerJob) {
        val current = _state.value.jobs
        val found = current.any { it.jobId == job.jobId }
        val next = if (found) current.map { if (it.jobId == job.jobId) job else it } else listOf(job) + current
        applyJobs(next)
    }

    fun replaceJob(previousId: String, job: ServerJob) {
        val next = _state.value.jobs.filterNot { it.jobId == previousId && it.jobId != job.jobId }.map {
            if (it.jobId == job.jobId) job else it
        }
        applyJobs(if (next.any { it.jobId == job.jobId }) next else listOf(job) + next)
    }

    fun jobById(jobId: String): ServerJob? = _state.value.jobs.firstOrNull { it.jobId == jobId }

    fun updateJobFromRemote(remote: RemoteJobState, serverBytes: Long? = null) {
        val existing = jobById(remote.id) ?: return
        upsertJob(
            existing.copy(
                status = remote.status,
                progress = remote.progress,
                message = remote.message,
                remoteName = remote.outputName ?: existing.remoteName,
                serverBytes = serverBytes ?: existing.serverBytes,
            )
        )
    }

    suspend fun purgeServerJob(jobId: String): PurgeOutcome = withContext(Dispatchers.IO) {
        try {
            val result = api.purgeJob(jobId)
            var verified = result.optBoolean("purged", false)
            // Re-read the account's job list to confirm the server really has
            // no download URL or output bytes left for this job.
            try {
                val remoteJobs = api.fetchJobList()
                for (i in 0 until remoteJobs.length()) {
                    val j = remoteJobs.optJSONObject(i) ?: continue
                    if (j.optString("id") != jobId) continue
                    val downloadUrl = j.optString("download_url").takeIf { it.isNotBlank() && it != "null" }
                    val outputBytes = j.optLong("output_bytes", 0L)
                    val purgedFlag = j.optBoolean("purged", false)
                    val canDownload = j.optBoolean("can_download", false)
                    verified = purgedFlag && !canDownload && downloadUrl == null && outputBytes <= 0L
                    break
                }
            } catch (_: Exception) {
                // Keep the purge response's authoritative flag when the follow-up read is offline.
            }
            if (!verified) {
                return@withContext PurgeOutcome(false, "Purge requested, but the server still reports a copy")
            }
            val jobs = _state.value.jobs.map { if (it.jobId == jobId) it.copy(purged = true, serverBytes = 0L, message = "Purged from server") else it }
            applyJobs(jobs)
            PurgeOutcome(true, "Verified · server copy purged")
        } catch (e: Exception) {
            PurgeOutcome(false, e.message ?: "Could not purge the server copy")
        }
    }

    suspend fun purgeAllServerFiles(): PurgeOutcome = withContext(Dispatchers.IO) {
        try {
            val result = api.purgeAll()
            var verifiedClean = true
            try {
                val remoteJobs = api.fetchJobList()
                for (i in 0 until remoteJobs.length()) {
                    val j = remoteJobs.optJSONObject(i) ?: continue
                    val downloadUrl = j.optString("download_url").takeIf { it.isNotBlank() && it != "null" }
                    val outputBytes = j.optLong("output_bytes", 0L)
                    if (downloadUrl != null || outputBytes > 0L) {
                        verifiedClean = false
                        break
                    }
                }
            } catch (_: Exception) {
                verifiedClean = result.optBoolean("purged", true)
            }
            val jobs = _state.value.jobs.map { it.copy(purged = true, serverBytes = 0L, message = "Purged from server") }
            applyJobs(jobs)
            val state = _state.value
            update { it.copy(serverVerifiedClean = verifiedClean && it.serverPendingBytes <= 0L) }
            val deleted = result.optInt("deletedFiles", 0)
            PurgeOutcome(
                verifiedClean = verifiedClean && state.serverPendingBytes <= 0L,
                message = if (verifiedClean) "Verified 0 bytes on server" else "Purge requested, but the server still reports copies",
                deletedFiles = deleted,
            )
        } catch (e: Exception) {
            PurgeOutcome(false, e.message ?: "Could not reach the purge service")
        }
    }

    fun recordCompletedJob(jobId: String, tool: ToolSpec, resultFile: File, inputBytes: Long) {
        val existing = jobById(jobId)
        val job = (existing ?: ServerJob(jobId, tool.id, tool.name, serverBytes = inputBytes)).copy(
            status = "COMPLETED",
            progress = 100,
            message = "Ready · server copy awaits purge",
            localPath = resultFile.absolutePath,
            serverBytes = maxOf(inputBytes, resultFile.length()),
            purged = false,
        )
        upsertJob(job)
    }

    // ---------------------------------------------------------------- Vault metadata

    private fun readVault(): List<VaultEntry> {
        val raw = prefs.getString("vault_entries", null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val j = arr.optJSONObject(i) ?: return@mapNotNull null
                VaultEntry(
                    id = j.optString("id"),
                    name = j.optString("name"),
                    encryptedPath = j.optString("encryptedPath"),
                    originalName = j.optString("originalName"),
                    mime = j.optString("mime"),
                    sizeBytes = j.optLong("sizeBytes"),
                    addedAt = j.optLong("addedAt"),
                )
            }
        } catch (_: Exception) { emptyList() }
    }

    private fun persistVault(entries: List<VaultEntry>) {
        val arr = JSONArray()
        entries.forEach { e ->
            arr.put(JSONObject()
                .put("id", e.id).put("name", e.name).put("encryptedPath", e.encryptedPath)
                .put("originalName", e.originalName).put("mime", e.mime)
                .put("sizeBytes", e.sizeBytes).put("addedAt", e.addedAt))
        }
        prefs.edit().putString("vault_entries", arr.toString()).apply()
    }

    fun addVaultEntry(entry: VaultEntry) {
        val next = listOf(entry) + _state.value.vault
        persistVault(next)
        update { it.copy(vault = next) }
        refreshStorage()
    }

    fun removeVaultEntry(id: String) {
        val entry = _state.value.vault.firstOrNull { it.id == id }
        entry?.let { runCatching { File(it.encryptedPath).delete() } }
        val next = _state.value.vault.filter { it.id != id }
        persistVault(next)
        update { it.copy(vault = next) }
        refreshStorage()
    }

    // ---------------------------------------------------------------- Activity

    private fun readActivity(): List<ActivityEntry> {
        val raw = prefs.getString("activity_log", null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val j = arr.optJSONObject(i) ?: return@mapNotNull null
                val names = j.optJSONArray("inputNames")
                ActivityEntry(
                    id = j.optString("id"),
                    toolId = j.optString("toolId"),
                    toolName = j.optString("toolName"),
                    mode = j.optString("mode", "local"),
                    status = j.optString("status", "done"),
                    inputNames = buildList {
                        if (names != null) for (n in 0 until names.length()) add(names.optString(n))
                    },
                    outputName = j.optString("outputName").takeIf { it.isNotBlank() && it != "null" },
                    outputPath = j.optString("outputPath").takeIf { it.isNotBlank() && it != "null" },
                    outputBytes = j.optLong("outputBytes"),
                    durationMs = j.optLong("durationMs"),
                    message = j.optString("message"),
                    timestamp = j.optLong("timestamp"),
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistActivity(entries: List<ActivityEntry>) {
        val arr = JSONArray()
        entries.forEach { e ->
            arr.put(
                JSONObject()
                    .put("id", e.id)
                    .put("toolId", e.toolId)
                    .put("toolName", e.toolName)
                    .put("mode", e.mode)
                    .put("status", e.status)
                    .put("inputNames", JSONArray(e.inputNames))
                    .put("outputName", e.outputName ?: JSONObject.NULL)
                    .put("outputPath", e.outputPath ?: JSONObject.NULL)
                    .put("outputBytes", e.outputBytes)
                    .put("durationMs", e.durationMs)
                    .put("message", e.message)
                    .put("timestamp", e.timestamp)
            )
        }
        prefs.edit().putString("activity_log", arr.toString()).apply()
    }

    fun logActivity(entry: ActivityEntry) {
        val next = (listOf(entry) + _state.value.activity).take(150)
        persistActivity(next)
        update { it.copy(activity = next) }
    }

    fun clearActivity() {
        persistActivity(emptyList())
        update { it.copy(activity = emptyList()) }
    }

    fun sanitizeName(raw: String): String {
        val cleaned = raw.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1F]"), "_").trim().trim('.')
        return cleaned.ifBlank { "fileora-${System.currentTimeMillis()}" }.take(140)
    }
}
