package com.fileora.studio.network

import android.content.Context
import android.os.Build
import com.fileora.studio.BuildConfig
import com.fileora.studio.data.AppUser
import com.fileora.studio.data.LocalFile
import com.fileora.studio.data.PlanTier
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

class ApiException(val statusCode: Int, message: String) : Exception(message)

data class AuthSession(
    val user: AppUser,
    val accessToken: String,
    val refreshToken: String,
)

data class RemoteJobState(
    val id: String,
    val status: String,
    val progress: Int,
    val message: String,
    val outputName: String?,
    val error: String?,
    val downloadUrl: String?,
    val serverTime: String?,
)

/**
 * Native HTTP client for the Fileora Flask API. Uses mobile Bearer tokens,
 * rotates refresh tokens, and falls back across configured origins.
 */
class FileoraApi(context: Context) {
    private val tokenStore = TokenStore(context)
    private val prefs = context.applicationContext.getSharedPreferences("fileora_api", Context.MODE_PRIVATE)
    private val bases = (listOf(BuildConfig.API_BASE_URL) + prefs.getString("extra_bases", "").orEmpty().split(","))
        .map { it.trim().trimEnd('/') }
        .filter { it.startsWith("http") }
        .distinct()

    @Volatile var accessToken: String? = null
        private set
    @Volatile var refreshToken: String? = null
        private set

    init {
        val loaded = tokenStore.load()
        accessToken = loaded.first
        refreshToken = loaded.second
    }

    private fun storeTokens(access: String?, refresh: String?) {
        accessToken = access?.takeIf { it.isNotBlank() }
        refreshToken = refresh?.takeIf { it.isNotBlank() }
        tokenStore.save(accessToken, refreshToken)
    }

    fun clearTokens() {
        storeTokens(null, null)
    }

    private suspend fun httpJson(
        method: String,
        path: String,
        body: JSONObject? = null,
        token: String? = null,
        timeoutMs: Int = 90_000,
        baseOverride: String? = null,
    ): JSONObject = withContext(Dispatchers.IO) {
        var lastError: Exception? = null
        val candidates = baseOverride?.let { listOf(it) } ?: bases
        for (base in candidates) {
            try {
                val url = URL(base + path)
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 20_000
                    readTimeout = timeoutMs
                    instanceFollowRedirects = false
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Cache-Control", "no-store")
                    if (token != null) setRequestProperty("Authorization", "Bearer $token")
                }
                if (body != null) {
                    conn.doOutput = true
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                val json = parseJsonObject(text)
                if (code !in 200..299) {
                    val message = json.optString("error").ifBlank { json.optString("message").ifBlank { "Request failed (HTTP $code)" } }
                    throw ApiException(code, message)
                }
                return@withContext json
            } catch (e: ApiException) {
                lastError = e
                if (e.statusCode in 400..499) throw e
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw lastError ?: ApiException(0, "File to PDF couldn't reach the server right now.")
    }

    private fun parseJsonObject(text: String): JSONObject = try {
        if (text.isBlank()) JSONObject() else JSONObject(text)
    } catch (_: Exception) {
        JSONObject()
    }

    private fun applyAuthPayload(json: JSONObject): AuthSession {
        val access = json.optString("accessToken")
        val refresh = json.optString("refreshToken")
        val user = parseUser(json.optJSONObject("user"))
        storeTokens(access, refresh)
        return AuthSession(user, access, refresh)
    }

    fun parseUser(obj: JSONObject?): AppUser {
        if (obj == null) return AppUser()
        val role = obj.optString("role")
        val admin = obj.optBoolean("admin", false) || role.equals("admin", ignoreCase = true)
        val effective = obj.optString("effectivePlan", "").uppercase()
        val tierKey = obj.optString("planTier", "")
        var tier = PlanTier.fromKey(tierKey.ifBlank { obj.optString("plan", "") })
        if (!admin && effective == "FREE") tier = PlanTier.FREE
        val limits = obj.optJSONObject("limits")
        val adFree = obj.optBoolean("adFree", false) || tier != PlanTier.FREE || admin
        return AppUser(
            id = obj.optString("id", "user"),
            name = obj.optString("name", "Fileora user").ifBlank { "Fileora user" },
            email = obj.optString("email"),
            phone = obj.optString("phone", ""),
            planTier = tier,
            admin = admin,
            adFree = adFree,
            isGuest = false,
            subscriptionStatus = obj.optString("subscriptionStatus", if (tier == PlanTier.FREE) "INACTIVE" else "ACTIVE"),
            currentPeriodEnd = obj.optString("currentPeriodEnd").takeIf { it.isNotBlank() && it != "null" },
            usedToday = limits?.optInt("usedToday", 0) ?: 0,
            highToolsUsedToday = limits?.optInt("highToolsUsedToday", 0) ?: 0,
        )
    }

    private fun deviceName(): String = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "Android" }

    suspend fun login(email: String, password: String): AuthSession {
        val body = JSONObject().put("email", email).put("password", password).put("deviceName", deviceName())
        return applyAuthPayload(httpJson("POST", "/api/mobile/auth/login", body))
    }

    suspend fun register(name: String, email: String, password: String): AuthSession {
        val body = JSONObject().put("name", name).put("email", email).put("password", password).put("deviceName", deviceName())
        return applyAuthPayload(httpJson("POST", "/api/mobile/auth/register", body))
    }

    suspend fun loginWithGoogle(idToken: String): AuthSession {
        val body = JSONObject().put("idToken", idToken).put("deviceName", deviceName())
        return applyAuthPayload(httpJson("POST", "/api/mobile/auth/google", body))
    }

    suspend fun requestOtp(target: String, channel: String): JSONObject {
        return httpJson("POST", "/api/mobile/auth/otp/request", JSONObject().put("target", target).put("channel", channel))
    }

    suspend fun verifyOtp(target: String, channel: String, code: String): AuthSession {
        val body = JSONObject().put("target", target).put("channel", channel).put("code", code).put("deviceName", deviceName())
        return applyAuthPayload(httpJson("POST", "/api/mobile/auth/otp/verify", body))
    }

    suspend fun refreshSession(): AuthSession? {
        val refresh = refreshToken ?: return null
        return try {
            val json = httpJson("POST", "/api/mobile/auth/refresh", JSONObject().put("refreshToken", refresh))
            applyAuthPayload(json)
        } catch (e: ApiException) {
            if (e.statusCode == 401 || e.statusCode == 403) clearTokens()
            throw e
        }
    }

    suspend fun me(): AppUser? {
        var token = accessToken ?: refreshAccessTokenOrNull() ?: return null
        return try {
            val json = authorizedJson("GET", "/api/mobile/auth/me", token = token)
            parseUser(json.optJSONObject("user"))
        } catch (e: ApiException) {
            if (e.statusCode == 401) {
                token = refreshAccessTokenOrNull() ?: return null
                parseUser(authorizedJson("GET", "/api/mobile/auth/me", token = token).optJSONObject("user"))
            } else throw e
        }
    }

    private suspend fun refreshAccessTokenOrNull(): String? {
        return try {
            refreshSession()?.accessToken?.also { accessToken = it }
        } catch (_: Exception) {
            null
        }
    }

    suspend fun logout() {
        val refresh = refreshToken
        val token = accessToken
        try {
            if (refresh != null || token != null) {
                httpJson(
                    "POST", "/api/mobile/auth/logout",
                    JSONObject().put("refreshToken", refresh.orEmpty()),
                    token = token,
                )
            }
        } catch (_: Exception) {
            // Local session is cleared regardless of network reachability.
        } finally {
            clearTokens()
        }
    }

    private suspend fun authorizedJson(method: String, path: String, body: JSONObject? = null, token: String? = null): JSONObject {
        var active = token ?: accessToken ?: throw ApiException(401, "Sign in to continue.")
        return try {
            httpJson(method, path, body, active)
        } catch (e: ApiException) {
            if (e.statusCode == 401) {
                val refreshed = refreshAccessTokenOrNull() ?: throw ApiException(401, "Your session expired. Sign in again.")
                active = refreshed
                httpJson(method, path, body, active)
            } else throw e
        }
    }

    suspend fun createJob(
        toolId: String,
        options: Map<String, String>,
        files: List<File>,
        onProgress: (Int, String) -> Unit = { _, _ -> },
    ): String = withContext(Dispatchers.IO) {
        var token = accessToken ?: refreshAccessTokenOrNull() ?: throw ApiException(401, "Sign in to use secure cloud tools.")
        try {
            uploadMultipart(token, toolId, options, files, onProgress)
        } catch (e: ApiException) {
            if (e.statusCode == 401) {
                token = refreshAccessTokenOrNull() ?: throw ApiException(401, "Your session expired. Sign in again.")
                uploadMultipart(token, toolId, options, files, onProgress)
            } else throw e
        }
    }

    private fun uploadMultipart(
        token: String,
        toolId: String,
        options: Map<String, String>,
        files: List<File>,
        onProgress: (Int, String) -> Unit,
    ): String {
        val boundary = "----FileoraBoundary${UUID.randomUUID().toString().replace("-", "")}"
        val totalBytes = files.sumOf { it.length() }.coerceAtLeast(1L)
        var lastError: Exception? = null
        for (base in bases) {
            try {
                onProgress(4, "Securing upload channel")
                val conn = (URL("$base/api/jobs").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 25_000
                    readTimeout = 120_000
                    doOutput = true
                    setRequestProperty("Authorization", "Bearer $token")
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                }
                conn.outputStream.buffered().use { out ->
                    writeFormField(out, boundary, "tool_id", toolId)
                    writeFormField(out, boundary, "options", JSONObject(options as Map<*, *>).toString())
                    var sent = 0L
                    files.forEachIndexed { index, file ->
                        val safeName = file.name.replace("\"", "").ifBlank { "file-${index + 1}" }
                        val head = "--$boundary\r\nContent-Disposition: form-data; name=\"files\"; filename=\"$safeName\"\r\nContent-Type: ${guessMime(file.name)}\r\n\r\n"
                        out.write(head.toByteArray(Charsets.UTF_8))
                        file.inputStream().use { input ->
                            val buffer = ByteArray(64 * 1024)
                            while (true) {
                                val read = input.read(buffer)
                                if (read <= 0) break
                                out.write(buffer, 0, read)
                                sent += read
                                onProgress(5 + ((sent * 65) / totalBytes).toInt().coerceIn(0, 65), "Uploading ${file.name}")
                            }
                        }
                        out.write("\r\n".toByteArray(Charsets.UTF_8))
                    }
                    out.write("--$boundary--\r\n".toByteArray(Charsets.UTF_8))
                }
                val code = conn.responseCode
                val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                val json = parseJsonObject(text)
                if (code !in 200..299) {
                    val message = json.optString("error").ifBlank { "Upload failed (HTTP $code)" }
                    throw ApiException(code, message)
                }
                return json.optString("id").ifBlank { throw ApiException(500, "The server did not return a job id.") }
            } catch (e: ApiException) {
                lastError = e
                if (e.statusCode in 400..499) throw e
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw lastError ?: ApiException(0, "Upload failed. Check your connection and try again.")
    }

    private fun writeFormField(out: OutputStream, boundary: String, name: String, value: String) {
        val head = "--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n"
        out.write(head.toByteArray(Charsets.UTF_8))
    }

    suspend fun getJob(jobId: String): RemoteJobState {
        val json = authorizedJson("GET", "/api/jobs/${enc(jobId)}")
        return RemoteJobState(
            id = json.optString("id", jobId),
            status = json.optString("status", "QUEUED"),
            progress = json.optInt("progress", 0),
            message = json.optString("message", "Processing"),
            outputName = json.optString("output_name").takeIf { it.isNotBlank() && it != "null" },
            error = json.optString("error").takeIf { it.isNotBlank() && it != "null" },
            downloadUrl = json.optString("download_url").takeIf { it.isNotBlank() && it != "null" },
            serverTime = json.optString("server_time").takeIf { it.isNotBlank() && it != "null" },
        )
    }

    suspend fun downloadJob(jobId: String, destination: File): Long = withContext(Dispatchers.IO) {
        var token = accessToken ?: refreshAccessTokenOrNull() ?: throw ApiException(401, "Sign in to download your result.")
        try {
            downloadWithToken(jobId, token, destination)
        } catch (e: ApiException) {
            if (e.statusCode == 401) {
                token = refreshAccessTokenOrNull() ?: throw ApiException(401, "Your session expired. Sign in again.")
                downloadWithToken(jobId, token, destination)
            } else throw e
        }
    }

    private fun downloadWithToken(jobId: String, token: String, destination: File): Long {
        var lastError: Exception? = null
        for (base in bases) {
            try {
                val conn = (URL("$base/api/jobs/${enc(jobId)}/download").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 25_000
                    readTimeout = 120_000
                    setRequestProperty("Authorization", "Bearer $token")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    val text = conn.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    val message = parseJsonObject(text).optString("error").ifBlank { "Download failed (HTTP $code)" }
                    throw ApiException(code, message)
                }
                destination.parentFile?.mkdirs()
                conn.inputStream.use { input ->
                    FileOutputStream(destination).use { out -> input.copyTo(out, 64 * 1024) }
                }
                return destination.length()
            } catch (e: ApiException) {
                lastError = e
                if (e.statusCode in 400..499) throw e
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw lastError ?: ApiException(0, "Download failed.")
    }

    suspend fun purgeJob(jobId: String): JSONObject {
        return try {
            // Preferred 1-tap endpoint documented by the native app contract.
            authorizedJson("DELETE", "/api/files/${enc(jobId)}/purge")
        } catch (e: ApiException) {
            if (e.statusCode == 404 || e.statusCode == 405) {
                authorizedJson("DELETE", "/api/jobs/${enc(jobId)}/purge")
            } else throw e
        }
    }

    suspend fun purgeAll(): JSONObject = authorizedJson("POST", "/api/jobs/purge-all", JSONObject())

    suspend fun fetchJobList(): JSONArray {
        val json = authorizedJson("GET", "/api/me/jobs")
        return json.optJSONArray("jobs") ?: JSONArray()
    }

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    companion object {
        fun guessMime(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
            "pdf" -> "application/pdf"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            "csv" -> "text/csv"
            "txt", "md", "html", "htm" -> "text/plain"
            "zip" -> "application/zip"
            else -> "application/octet-stream"
        }
    }
}
