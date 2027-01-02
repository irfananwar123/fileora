package com.fileora.studio.jobs

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.WorkerParameters
import com.fileora.studio.FileoraApp
import com.fileora.studio.data.ServerJob
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.network.FileoraApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

/**
 * Hybrid server sync worker: uploads files with the mobile Bearer token,
 * polls the secure job, downloads the finished file and keeps the user
 * updated with a background notification. The server copy is deliberately
 * NOT deleted automatically - the user gets a one-tap purge action instead.
 */
class ServerSyncWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val app = applicationContext as FileoraApp
        val repo = app.repository
        val toolId = inputData.getString("toolId") ?: return@withContext Result.failure()
        val toolName = inputData.getString("toolName") ?: ToolCatalog.get(toolId)?.name ?: "PDF tool"
        val optionsJson = inputData.getString("options") ?: "{}"
        val filePaths = inputData.getStringArray("filePaths")?.toList().orEmpty()
        val inputBytes = inputData.getLong("inputBytes", 0L)
        val placeholderId = inputData.getString("placeholderId") ?: id.toString()
        val startedAt = System.currentTimeMillis()
        val inputNames = filePaths.map { File(it).name.replace(Regex("^\\d{12,14}-"), "") }
        val files = filePaths.map { File(it) }.filter { it.isFile }
        if (files.isEmpty()) {
            repo.upsertJob(
                ServerJob(placeholderId, toolId, toolName, status = "FAILED", message = "No input files to upload")
            )
            return@withContext Result.failure()
        }

        val options = mutableMapOf<String, String>()
        runCatching {
            val json = JSONObject(optionsJson)
            json.keys().forEach { key -> options[key] = json.optString(key) }
        }

        repo.upsertJob(
            ServerJob(placeholderId, toolId, toolName, status = "UPLOADING", progress = 2, message = "Starting secure upload", serverBytes = inputBytes)
        )

        try {
            val remoteId = repo.api.createJob(toolId, options, files) { progress, message ->
                repo.upsertJob(
                    ServerJob(placeholderId, toolId, toolName, status = "UPLOADING", progress = progress, message = message, serverBytes = inputBytes)
                )
                FileoraNotifications.progress(applicationContext, placeholderId, "$toolName · uploading", message, progress)
            }

            val remoteJob = repo.api.getJob(remoteId)
            repo.replaceJob(placeholderId, ServerJob(remoteId, toolId, toolName, remoteJob.status, remoteJob.progress, remoteJob.message, remoteJob.outputName, serverBytes = inputBytes))
            FileoraNotifications.progress(applicationContext, remoteId, "$toolName · queued", remoteJob.message, 10)

            var status = remoteJob
            val started = System.currentTimeMillis()
            while (status.status != "COMPLETED" && status.status != "FAILED" && status.status != "CANCELLED") {
                if (System.currentTimeMillis() - started > 5 * 60_000L) {
                    throw IllegalStateException("This processing job took too long. Try a smaller file or try again.")
                }
                delay(700)
                status = repo.api.getJob(remoteId)
                repo.updateJobFromRemote(status, inputBytes)
                val p = status.progress.coerceIn(10, 95)
                setProgress(Data.Builder().putInt("progress", p).putString("message", status.message).build())
                FileoraNotifications.progress(applicationContext, remoteId, "$toolName · ${status.status.lowercase()}", status.message, p)
            }

            if (status.status != "COMPLETED") {
                throw IllegalStateException(status.error ?: status.message.ifBlank { "The processing job did not finish." })
            }

            val outputName = status.outputName ?: "$toolId-output${ToolCatalog.get(toolId)?.output.orEmpty()}"
            val dest = repo.createOutputFile(outputName)
            FileoraNotifications.progress(applicationContext, remoteId, "$toolName · downloading", "Fetching your finished file", 97)
            repo.api.downloadJob(remoteId, dest)
            val local = repo.registerOutput(dest, toolId, remoteId)
            repo.replaceJob(
                remoteId,
                ServerJob(
                    jobId = remoteId,
                    toolId = toolId,
                    toolName = toolName,
                    status = "COMPLETED",
                    progress = 100,
                    message = "Ready · server copy awaits purge",
                    remoteName = outputName,
                    localPath = local.path,
                    serverBytes = maxOf(inputBytes, local.sizeBytes),
                    purged = false,
                )
            )
            FileoraNotifications.complete(applicationContext, remoteId, "$toolName finished", "${local.name} is ready. Tap to share or purge the server copy.")
            repo.logActivity(
                com.fileora.studio.data.ActivityEntry(
                    id = java.util.UUID.randomUUID().toString(),
                    toolId = toolId,
                    toolName = toolName,
                    mode = "cloud",
                    status = "done",
                    inputNames = inputNames,
                    outputName = local.name,
                    outputPath = local.path,
                    outputBytes = local.sizeBytes,
                    durationMs = System.currentTimeMillis() - startedAt,
                    message = "Secure cloud job completed. Server copy awaits purge.",
                )
            )
            setProgress(Data.Builder().putInt("progress", 100).putString("message", "Finished").putString("localPath", local.path).build())
            Result.success()
        } catch (e: Exception) {
            repo.upsertJob(
                ServerJob(
                    jobId = placeholderId,
                    toolId = toolId,
                    toolName = toolName,
                    status = "FAILED",
                    progress = 0,
                    message = e.message ?: "The cloud job failed.",
                    serverBytes = 0,
                    purged = false,
                )
            )
            repo.logActivity(
                com.fileora.studio.data.ActivityEntry(
                    id = java.util.UUID.randomUUID().toString(),
                    toolId = toolId,
                    toolName = toolName,
                    mode = "cloud",
                    status = "failed",
                    inputNames = inputNames,
                    durationMs = System.currentTimeMillis() - startedAt,
                    message = e.message ?: "The cloud job failed.",
                )
            )
            FileoraNotifications.complete(applicationContext, placeholderId, "$toolName failed", e.message ?: "Try again in a moment.")
            Result.failure()
        } finally {
            // The imported copies were only staged for this job; remove them
            // once the worker is done so they never accumulate on disk.
            files.forEach { file -> runCatching { file.delete() } }
            repo.refreshStorage()
        }
    }
}
