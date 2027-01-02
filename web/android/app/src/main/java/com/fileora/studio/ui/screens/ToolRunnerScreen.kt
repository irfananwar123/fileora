package com.fileora.studio.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ArrowForward
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.OpenInNew
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.ImportedFile
import com.fileora.studio.data.OutputResult
import com.fileora.studio.data.PlanTier
import com.fileora.studio.data.ServerJob
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.data.ToolSpec
import com.fileora.studio.jobs.ServerSyncWorker
import com.fileora.studio.pdf.PdfEngine
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.ErrorNotice
import com.fileora.studio.ui.components.FilePreviewDialog
import com.fileora.studio.ui.components.FilePreviewThumb
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.InfoNotice
import com.fileora.studio.ui.components.PdfPageOrganizer
import com.fileora.studio.ui.components.PdfPagePicker
import com.fileora.studio.ui.components.SheetHandle
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.components.ToolVisualization
import com.fileora.studio.ui.components.extensionOf
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.components.mimeForExtensions
import com.fileora.studio.ui.components.toolAcceptsExt
import com.fileora.studio.ui.components.vizAccent
import com.fileora.studio.ui.theme.AtmosphericBackground
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.SpecularDivider
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.GlassTextField
import com.fileora.studio.util.FileSharing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.util.UUID

private enum class OptionKind { TEXT, NUMBER, DECIMAL, PASSWORD, MULTILINE, TOGGLE, CHOICE }

private data class OptionSpec(
    val key: String,
    val label: String,
    val placeholder: String = "",
    val defaultValue: String = "",
    val kind: OptionKind = OptionKind.TEXT,
    val hint: String? = null,
    val choices: List<String> = emptyList(),
)

private val PAGE_PICKER_TOOLS = setOf("extract-pdf-pages", "delete-pages", "duplicate-pages", "rotate-pdf", "crop-pages")

private fun parsePageSelection(spec: String): Set<Int> {
    val out = linkedSetOf<Int>()
    spec.split(',').forEach { rawPart ->
        val part = rawPart.trim()
        if (part.isEmpty()) return@forEach
        if (part.contains('-')) {
            val pieces = part.split('-', limit = 2)
            val start = pieces[0].trim().toIntOrNull()
            val end = pieces.getOrNull(1)?.trim()?.toIntOrNull() ?: start
            if (start != null && end != null) {
                for (n in minOf(start, end)..maxOf(start, end)) if (n in 1..5000) out += n
            }
        } else {
            part.toIntOrNull()?.let { if (it in 1..5000) out += it }
        }
    }
    return out
}

private fun formatPageSelection(pages: Set<Int>): String {
    val sorted = pages.filter { it > 0 }.sorted()
    if (sorted.isEmpty()) return ""
    val parts = mutableListOf<String>()
    var start = sorted.first()
    var prev = start
    for (i in 1 until sorted.size) {
        val cur = sorted[i]
        if (cur == prev + 1) {
            prev = cur
        } else {
            parts += if (start == prev) "$start" else "$start-$prev"
            start = cur
            prev = cur
        }
    }
    parts += if (start == prev) "$start" else "$start-$prev"
    return parts.joinToString(", ")
}

private fun optionsFor(toolId: String): List<OptionSpec> = when (toolId) {
    "split-pdf-by-size" -> listOf(OptionSpec("max_mb", "Maximum part size (MB)", "2", "2", OptionKind.DECIMAL, "Parts are packed under this size when possible."))
    "extract-pdf-pages" -> listOf(OptionSpec("pages", "Pages to keep", "1-3, 5", "1-3", OptionKind.TEXT, "Use commas and ranges, e.g. 1-3, 5."))
    "delete-pages" -> listOf(OptionSpec("pages", "Pages to delete", "1, 4-6", "1", OptionKind.TEXT))
    "duplicate-pages" -> listOf(OptionSpec("pages", "Pages to duplicate", "1, 3", "1", OptionKind.TEXT))
    "rotate-pdf" -> listOf(
        OptionSpec("angle", "Rotation angle", "90", "90", OptionKind.NUMBER, "90, 180 or 270 degrees clockwise."),
        OptionSpec("pages", "Pages (optional)", "Leave blank for all", "", OptionKind.TEXT),
    )
    "add-blank-pages" -> listOf(OptionSpec("pages", "Insert blank after page", "end or 2, 5", "end", OptionKind.TEXT))
    "add-page-numbers" -> listOf(
        OptionSpec("start", "Start numbering at", "1", "1", OptionKind.NUMBER),
        OptionSpec("position", "Position", "bottom-center", "bottom-center", OptionKind.TEXT, "bottom-center, bottom-left/right, top-center/left/right."),
    )
    "protect-pdf", "protect-unlock-pdf" -> listOf(OptionSpec("password", "New password", "Enter a strong password", "", OptionKind.PASSWORD))
    "unlock-pdf" -> listOf(OptionSpec("password", "Current password", "Leave blank if none", "", OptionKind.PASSWORD))
    "watermark-pdf" -> listOf(
        OptionSpec("text", "Watermark text", "CONFIDENTIAL", "CONFIDENTIAL", OptionKind.TEXT),
        OptionSpec("opacity", "Opacity (0.05 – 0.8)", "0.18", "0.18", OptionKind.DECIMAL),
    )
    "bates-number" -> listOf(
        OptionSpec("prefix", "Bates prefix", "CASE-2026-", "CASE-2026-", OptionKind.TEXT),
        OptionSpec("start", "Start number", "1", "1", OptionKind.NUMBER),
        OptionSpec("digits", "Digits", "4", "4", OptionKind.NUMBER),
    )
    "add-text" -> listOf(
        OptionSpec("text", "Overlay text", "REVIEWED", "REVIEWED", OptionKind.TEXT),
        OptionSpec("position", "Position", "bottom", "bottom", OptionKind.TEXT, "top, center or bottom."),
    )
    "id-card-maker" -> listOf(
        OptionSpec("name", "Full name", "Aarav Sharma", "", OptionKind.TEXT),
        OptionSpec("role", "Role / designation", "Document Specialist", "", OptionKind.TEXT),
        OptionSpec("id", "ID number", "Auto-generated if blank", "", OptionKind.TEXT),
        OptionSpec("note", "Footer note", "Issued by Fileora Studio", "", OptionKind.TEXT),
    )
    "resize-image" -> listOf(OptionSpec("width", "Target width (px)", "1600", "1600", OptionKind.NUMBER, "Height keeps the original aspect ratio."))
    "jpg-to-png", "png-to-jpg", "webp-to-png", "image-to-webp" -> listOf(
        OptionSpec("width", "Resize width in px (optional)", "Original", "", OptionKind.NUMBER),
        OptionSpec("quality", "Quality for JPG/WebP (optional)", "85", "", OptionKind.NUMBER),
    )
    "header-footer" -> listOf(
        OptionSpec("header", "Header text", "Confidential · {title}", "Confidential · {title}", OptionKind.TEXT, "Placeholders: {page}, {pages}, {title}."),
        OptionSpec("footer", "Footer text", "{page} / {pages}", "{page} / {pages}", OptionKind.TEXT, "Placeholders: {page}, {pages}, {title}."),
        OptionSpec("rule", "Thin rule under header and above footer", "yes", "yes", OptionKind.TOGGLE),
    )
    "permissions-pdf" -> listOf(
        OptionSpec("password", "User password", "Enter a strong password", "", OptionKind.PASSWORD),
        OptionSpec("owner_password", "Owner password (optional)", "Defaults to user password", "", OptionKind.PASSWORD),
        OptionSpec("allow_print", "Allow printing", "yes", "yes", OptionKind.TOGGLE),
        OptionSpec("allow_copy", "Allow text and image copying", "yes", "yes", OptionKind.TOGGLE),
        OptionSpec("allow_edit", "Allow editing and form filling", "no", "no", OptionKind.TOGGLE),
        OptionSpec("allow_annotate", "Allow annotations", "no", "no", OptionKind.TOGGLE),
    )
    "crop-pages" -> listOf(
        OptionSpec("margin", "Trim each side by (pt)", "18", "18", OptionKind.NUMBER, "18 pt ≈ 6 mm · 36 pt = 12.7 mm."),
        OptionSpec("pages", "Pages (optional)", "Leave blank for all", "", OptionKind.TEXT, "Use commas and ranges, e.g. 1-3, 5."),
        OptionSpec("trim_media", "Trim the physical media box", "no", "no", OptionKind.TOGGLE),
    )
    "annotate-pdf" -> listOf(
        OptionSpec("text", "Text to mark", "confidential", "confidential", OptionKind.TEXT),
        OptionSpec("style", "Mark style", "highlight", "highlight", OptionKind.CHOICE, choices = listOf("highlight", "underline", "strikethrough")),
    )
    "pdf-to-epub" -> listOf(
        OptionSpec("title", "Book title (optional)", "Defaults to file name", "", OptionKind.TEXT),
        OptionSpec("author", "Author (optional)", "Fileora Studio", "", OptionKind.TEXT),
    )
    "pdf-to-social" -> listOf(
        OptionSpec("format", "Social image format", "post", "post", OptionKind.CHOICE, choices = listOf("post", "story", "banner")),
    )
    "resume-ats-check" -> listOf(
        OptionSpec("keywords", "Target keywords (optional)", "leadership, sql, figma", "", OptionKind.TEXT, "Comma-separated keywords to check keyword coverage."),
    )
    else -> emptyList()
}

@Composable
fun ToolRunnerScreen(
    vm: FileoraViewModel,
    state: AppState,
    toolId: String,
    presetUris: List<String> = emptyList(),
    presetPaths: List<String> = emptyList(),
) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val tool = ToolCatalog.get(toolId)

    if (tool == null) {
        AtmosphericBackground(Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier.fillMaxSize().statusBarsPadding().padding(22.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Tool not found", style = MaterialTheme.typography.headlineMedium, color = palette.ink)
                Spacer(Modifier.height(10.dp))
                GlassPill(text = "Back to tools", onClick = { vm.backFromTool() })
            }
        }
        return
    }

    val user = state.user
    val effectiveTier = user?.effectiveTier ?: PlanTier.FREE
    val locked = tool.tier.rank > effectiveTier.rank
    val signedIn = user != null && !user.isGuest
    val canUseCloud = signedIn && !locked

    val specs = remember(tool.id) { optionsFor(tool.id) }
    val optionValues = remember(tool.id) {
        mutableStateMapOf<String, String>().apply {
            specs.forEach { spec -> put(spec.key, spec.defaultValue) }
        }
    }

    val initialSelection = remember(tool.id, presetUris, presetPaths) {
        val fromInbox = if (presetUris.isEmpty()) emptyList() else state.inbox.filter { it.uri in presetUris }
        val fromPaths = presetPaths.mapNotNull { path ->
            val file = File(path)
            if (!file.isFile) null
            else ImportedFile(
                uri = Uri.fromFile(file).toString(),
                name = file.name,
                sizeBytes = file.length(),
                mime = FileoraViewModel.guessMimeForName(file.name),
            )
        }
        (fromPaths + fromInbox).distinctBy { it.uri }.take(if (tool.multiple) maxOf(1, effectiveTier.batch) else 1)
    }
    var selected by remember(tool.id, presetUris, presetPaths) { mutableStateOf(initialSelection) }
    var previewFile by remember { mutableStateOf<ImportedFile?>(null) }
    var useCloud by remember(tool.id) {
        mutableStateOf(!tool.offline || (tool.serverOnly && signedIn))
    }
    var error by remember { mutableStateOf<String?>(null) }
    var running by remember { mutableStateOf(false) }
    var progress by remember { mutableIntStateOf(0) }
    var progressText by remember { mutableStateOf("Preparing") }
    var result by remember { mutableStateOf<OutputResult?>(null) }
    var showOptionsHelp by remember { mutableStateOf(false) }

    BackHandler(enabled = running) {
        // Keep the native back gesture from interrupting an on-device engine run.
    }

    val maxFiles = maxOf(1, effectiveTier.batch)
    val mimes = remember(tool.id) { mimeForExtensions(tool.accept) }

    val singlePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                val imported = vm.repository.importUri(uri)
                if (imported != null) {
                    vm.repository.addInboxFiles(listOf(imported))
                    selected = listOf(imported)
                    error = null
                    haptics.tick()
                } else {
                    error = "That file couldn't be opened. Try picking it again."
                }
            }
        }
    }
    val multiplePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) {
            scope.launch {
                val imported = uris.mapNotNull { vm.repository.importUri(it) }
                if (imported.isNotEmpty()) {
                    vm.repository.addInboxFiles(imported)
                    val merged = (selected + imported).distinctBy { it.uri }
                    if (merged.size > maxFiles) {
                        haptics.reject()
                        error = "${effectiveTier.label} plan accepts up to $maxFiles files per run. Extra files were left in your inbox."
                        selected = merged.take(maxFiles)
                    } else {
                        haptics.tick()
                        error = null
                        selected = merged
                    }
                } else {
                    error = "Those files couldn't be opened. Try picking them again."
                }
            }
        }
    }
    val openPicker: () -> Unit = {
        haptics.tap()
        error = null
        if (tool.multiple) multiplePicker.launch(mimes) else singlePicker.launch(mimes)
    }

    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }

    fun startLocal() {
        val inputs = selected.map { ImportedFile -> File(Uri.parse(ImportedFile.uri).path.orEmpty()) }
            .filter { it.isFile }
        if (inputs.isEmpty()) {
            haptics.reject()
            error = "Choose at least one file first."
            return
        }
        if (specs.any { it.key == "password" && it.label.startsWith("New") } && optionValues["password"].isNullOrBlank()) {
            haptics.reject()
            error = "Enter a password to protect this PDF."
            return
        }
        running = true
        progress = 1
        progressText = "Starting ${tool.name}"
        error = null
        val startedAt = System.currentTimeMillis()
        val allInputNames = selected.map { it.name }
        val mainHandler = Handler(Looper.getMainLooper())
        scope.launch {
            var outputFile: File? = null
            try {
                val ext = tool.output.ifBlank { ".pdf" }
                val base = inputs.first().nameWithoutExtension.ifBlank { "fileora" }.take(48)
                val outputName = "$base-${tool.id}$ext"
                outputFile = vm.repository.createOutputFile(outputName)
                val engineResult = PdfEngine.run(
                    context = context.applicationContext,
                    tool = tool,
                    inputs = inputs,
                    options = optionValues.toMap(),
                    output = outputFile,
                ) { p, message ->
                    mainHandler.post {
                        progress = p.coerceIn(0, 100)
                        progressText = message
                    }
                }
                val local = vm.repository.registerOutput(outputFile, tool.id)
                vm.repository.cleanupImportedFiles(selected)
                vm.repository.logActivity(
                    com.fileora.studio.data.ActivityEntry(
                        id = java.util.UUID.randomUUID().toString(),
                        toolId = tool.id,
                        toolName = tool.name,
                        mode = "local",
                        status = "done",
                        inputNames = allInputNames,
                        outputName = local.name,
                        outputPath = local.path,
                        outputBytes = local.sizeBytes,
                        durationMs = System.currentTimeMillis() - startedAt,
                        message = engineResult.summary,
                    )
                )
                progress = 100
                progressText = "Finished"
                result = OutputResult(file = local, pages = engineResult.pages, summary = engineResult.summary)
                haptics.confirm()
            } catch (e: Exception) {
                runCatching { outputFile?.delete() }
                vm.repository.logActivity(
                    com.fileora.studio.data.ActivityEntry(
                        id = java.util.UUID.randomUUID().toString(),
                        toolId = tool.id,
                        toolName = tool.name,
                        mode = "local",
                        status = "failed",
                        inputNames = allInputNames,
                        durationMs = System.currentTimeMillis() - startedAt,
                        message = e.message?.takeIf { it.isNotBlank() } ?: "This tool couldn't finish.",
                    )
                )
                haptics.reject()
                error = e.message?.takeIf { it.isNotBlank() } ?: "This tool couldn't finish. Check the file and try again."
            } finally {
                running = false
            }
        }
    }

    fun startCloud() {
        if (!signedIn) {
            haptics.reject()
            error = "Sign in to use secure cloud tools. Local tools keep working without an account."
            return
        }
        if (!canUseCloud) {
            haptics.reject()
            error = "Upgrade to ${tool.tier.label} to use this tool."
            return
        }
        if (selected.isEmpty()) {
            haptics.reject()
            error = "Choose at least one file first."
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            runCatching { notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS) }
        }
        val inputs = selected.map { File(Uri.parse(it.uri).path.orEmpty()) }.filter { it.isFile }
        if (inputs.isEmpty()) {
            haptics.reject()
            error = "Those files are no longer available. Pick them again."
            return
        }
        val inputBytes = inputs.sumOf { it.length() }
        val placeholderId = "local-${UUID.randomUUID()}"
        val optionsJson = JSONObject(optionValues as Map<*, *>).toString()
        val data = Data.Builder()
            .putString("toolId", tool.id)
            .putString("toolName", tool.name)
            .putString("options", optionsJson)
            .putStringArray("filePaths", inputs.map { it.absolutePath }.toTypedArray())
            .putLong("inputBytes", inputBytes)
            .putString("placeholderId", placeholderId)
            .build()
        val request = OneTimeWorkRequestBuilder<ServerSyncWorker>()
            .setInputData(data)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .addTag("fileora_job")
            .build()
        WorkManager.getInstance(context.applicationContext).enqueue(request)
        vm.repository.upsertJob(
            ServerJob(
                jobId = placeholderId,
                toolId = tool.id,
                toolName = tool.name,
                status = "QUEUED",
                progress = 0,
                message = "Queued for secure upload",
                serverBytes = inputBytes,
            )
        )
        selected.forEach { vm.repository.removeInboxFile(it) }
        haptics.confirm()
        vm.message = "${tool.name} is running in the background. Track progress and purge the server copy from Files."
        vm.backFromTool()
    }

    AtmosphericBackground(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
        ) {
            // Top bar
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CircleIconButton(
                    icon = Icons.Outlined.ArrowBack,
                    contentDescription = "Back",
                    onClick = { if (!running) vm.backFromTool() },
                    enabled = !running,
                )
                Column(Modifier.weight(1f)) {
                    Text(tool.name, style = MaterialTheme.typography.headlineSmall, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(ToolCatalog.categoryLabel(tool.category), style = MaterialTheme.typography.bodySmall, color = palette.muted)
                }
                TierBadge(tool.tier)
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                // Tool hero
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(28.dp),
                    tint = vizAccent(tool).copy(alpha = 0.10f),
                    contentPadding = PaddingValues(16.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text(tool.description, style = MaterialTheme.typography.bodyMedium, color = palette.inkSoft)
                            Spacer(Modifier.height(9.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                                GlassPill(
                                    text = if (tool.offline) "On-device engine" else "Secure cloud engine",
                                    leading = {
                                        Icon(
                                            if (tool.offline) Icons.Outlined.PhoneAndroid else Icons.Outlined.Cloud,
                                            null,
                                            tint = palette.inkSoft,
                                            modifier = Modifier.size(14.dp),
                                        )
                                    },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                )
                                GlassPill(
                                    text = tool.accept.take(3).joinToString(" ") { it.trimStart('.').uppercase() } +
                                        if (tool.output.isNotBlank()) " → ${tool.output.trimStart('.').uppercase()}" else "",
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                )
                            }
                        }
                        Box(Modifier.width(96.dp).height(86.dp)) {
                            ToolVisualization(tool, Modifier.fillMaxSize())
                        }
                    }
                }

                if (locked) {
                    UpgradeGateCard(tool = tool, effectiveTier = effectiveTier, onUpgrade = { vm.openPricing(tool.tier) })
                } else {
                    // Choose files
                    GlassCard(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(26.dp),
                        contentPadding = PaddingValues(16.dp),
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                StepNumber(1)
                                Text("Choose file${if (tool.multiple) "s" else ""}", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                                Spacer(Modifier.weight(1f))
                                Text(
                                    if (tool.multiple) "Up to $maxFiles · ${effectiveTier.label}" else "Single file",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = palette.muted,
                                )
                            }
                            Text(
                                "Accepts ${tool.accept.joinToString(", ") { it.trimStart('.').uppercase() }}${if (tool.multiple) " · multiple allowed" else ""}. Files are copied into your private Fileora inbox.",
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.muted,
                            )

                            selected.forEach { item ->
                                SelectedFileRow(
                                    item = item,
                                    onPreview = {
                                        haptics.tick()
                                        previewFile = item
                                    },
                                    onRemove = {
                                        haptics.tick()
                                        selected = selected.filter { it.uri != item.uri }
                                    },
                                )
                            }

                            GlassCard(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(20.dp),
                                contentPadding = PaddingValues(0.dp),
                                onClick = openPicker,
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.Center,
                                ) {
                                    Icon(Icons.Outlined.Add, null, tint = palette.ink, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(7.dp))
                                    Text(
                                        if (selected.isEmpty()) "Choose ${tool.accept.firstOrNull()?.trimStart('.')?.uppercase() ?: "FILE"}" else "Add or replace files",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = palette.ink,
                                    )
                                }
                            }

                            val inboxMatches = state.inbox.filter { item ->
                                item.uri !in selected.map { it.uri } &&
                                    (tool.accept.isEmpty() || tool.accept.any { it == "*" || toolAcceptsExt(tool.accept, item.name) })
                            }
                            if (inboxMatches.isNotEmpty()) {
                                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text("FROM YOUR INBOX", style = MaterialTheme.typography.labelSmall, color = palette.muted, letterSpacing = 1.sp)
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        items(inboxMatches.take(6), key = { it.uri }) { item ->
                                            GlassPill(
                                                text = item.name.take(28),
                                                leading = {
                                                    Icon(Icons.Outlined.Add, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp))
                                                },
                                                onClick = {
                                                    haptics.tick()
                                                    if (tool.multiple) {
                                                        val next = (selected + item).distinctBy { it.uri }
                                                        if (next.size > maxFiles) {
                                                            error = "Up to $maxFiles files per run on ${effectiveTier.label}. Remove a file first."
                                                        } else {
                                                            selected = next
                                                            error = null
                                                        }
                                                    } else {
                                                        selected = listOf(item)
                                                        error = null
                                                    }
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Options
                    if (specs.isNotEmpty() || tool.id == "organize-pdf") {
                        GlassCard(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(26.dp),
                            contentPadding = PaddingValues(16.dp),
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    StepNumber(2)
                                    Text("Options", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                                    Spacer(Modifier.weight(1f))
                                    Box(
                                        modifier = Modifier
                                            .size(28.dp)
                                            .clip(CircleShape)
                                            .clickable(
                                                interactionSource = remember { MutableInteractionSource() },
                                                indication = null,
                                            ) {
                                                haptics.tick()
                                                showOptionsHelp = !showOptionsHelp
                                            },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(Icons.Outlined.Info, "Option help", tint = palette.muted, modifier = Modifier.size(18.dp))
                                    }
                                }
                                if (showOptionsHelp) {
                                    InfoNotice("These options are sent to the on-device PDF engine. Leave optional fields empty to use the defaults shown as placeholders.")
                                }
                                specs.forEach { spec ->
                                    val value = optionValues[spec.key].orEmpty()
                                    when (spec.kind) {
                                        OptionKind.TOGGLE -> {
                                            val isOn = value != "no" && value.isNotBlank()
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                            ) {
                                                Column(Modifier.weight(1f)) {
                                                    Text(spec.label, style = MaterialTheme.typography.bodyMedium, color = palette.ink, fontWeight = FontWeight.Medium)
                                                    if (spec.hint != null) {
                                                        Text(spec.hint, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = palette.muted)
                                                    }
                                                }
                                                GlassPill(
                                                    text = if (isOn) "On" else "Off",
                                                    selected = isOn,
                                                    onClick = {
                                                        optionValues[spec.key] = if (isOn) "no" else "yes"
                                                        error = null
                                                    },
                                                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 7.dp),
                                                )
                                            }
                                        }
                                        OptionKind.CHOICE -> {
                                            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                                Text(spec.label, style = MaterialTheme.typography.bodyMedium, color = palette.ink, fontWeight = FontWeight.Medium)
                                                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    items(spec.choices, key = { it }) { choice ->
                                                        GlassPill(
                                                            text = choice.replaceFirstChar { it.uppercase() },
                                                            selected = value.equals(choice, ignoreCase = true),
                                                            onClick = {
                                                                optionValues[spec.key] = choice
                                                                error = null
                                                            },
                                                        )
                                                    }
                                                }
                                                if (spec.hint != null) {
                                                    Text(spec.hint, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = palette.muted)
                                                }
                                            }
                                        }
                                        else -> {
                                            GlassTextField(
                                                value = value,
                                                onValueChange = { optionValues[spec.key] = it; error = null },
                                                label = spec.label,
                                                placeholder = spec.placeholder,
                                                keyboardOptions = KeyboardOptions(
                                                    keyboardType = when (spec.kind) {
                                                        OptionKind.NUMBER -> KeyboardType.Number
                                                        OptionKind.DECIMAL -> KeyboardType.Decimal
                                                        OptionKind.PASSWORD -> KeyboardType.Password
                                                        else -> KeyboardType.Text
                                                    }
                                                ),
                                                visualTransformation = if (spec.kind == OptionKind.PASSWORD) PasswordVisualTransformation() else VisualTransformation.None,
                                                singleLine = spec.kind != OptionKind.MULTILINE,
                                                modifier = Modifier.fillMaxWidth(),
                                            )
                                            if (spec.hint != null) {
                                                Text(
                                                    spec.hint,
                                                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                                                    color = palette.muted,
                                                    modifier = Modifier.padding(start = 6.dp, top = (-6).dp),
                                                )
                                            }
                                        }
                                    }
                                }

                                val selectedPdfPath = selected.firstOrNull()?.let { item ->
                                    Uri.parse(item.uri).path?.takeIf { it.endsWith(".pdf", ignoreCase = true) && File(it).isFile }
                                }
                                if (selectedPdfPath != null && tool.id in PAGE_PICKER_TOOLS) {
                                    SpecularDivider()
                                    val pagesSpec = optionValues["pages"].orEmpty()
                                    val chosenPages = remember(pagesSpec) { parsePageSelection(pagesSpec) }
                                    PdfPagePicker(
                                        pdfPath = selectedPdfPath,
                                        selected = chosenPages,
                                        onSelectionChange = { newPages ->
                                            optionValues["pages"] = formatPageSelection(newPages)
                                            error = null
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                                if (selectedPdfPath != null && tool.id == "organize-pdf") {
                                    if (specs.isNotEmpty()) SpecularDivider()
                                    PdfPageOrganizer(
                                        pdfPath = selectedPdfPath,
                                        orderSpec = optionValues["order"].orEmpty(),
                                        rotationsSpec = optionValues["rotations"].orEmpty(),
                                        onOrderChange = {
                                            optionValues["order"] = it
                                            error = null
                                        },
                                        onRotationsChange = {
                                            optionValues["rotations"] = it
                                            error = null
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }
                    }

                    // Processing mode
                    GlassCard(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(26.dp),
                        contentPadding = PaddingValues(16.dp),
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                StepNumber(if (specs.isEmpty() && tool.id != "organize-pdf") 2 else 3)
                                Text("Processing", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                            }
                            if (tool.offline && !tool.serverOnly) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    GlassPill(
                                        text = "On this device",
                                        selected = !useCloud,
                                        onClick = { useCloud = false; error = null },
                                        leading = { Icon(Icons.Outlined.PhoneAndroid, null, tint = if (!useCloud) palette.onPrimary else palette.muted, modifier = Modifier.size(15.dp)) },
                                        modifier = Modifier.weight(1f),
                                    )
                                    GlassPill(
                                        text = "Secure cloud",
                                        selected = useCloud,
                                        onClick = { useCloud = true; error = null },
                                        leading = { Icon(Icons.Outlined.Cloud, null, tint = if (useCloud) palette.onPrimary else palette.muted, modifier = Modifier.size(15.dp)) },
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            } else if (tool.offline && tool.serverOnly) {
                                InfoNotice("This tool runs in Fileora's secure cloud. Your on-device copy stays untouched.")
                            }

                            if (useCloud) {
                                if (!signedIn) {
                                    InfoNotice("Secure cloud tools need a Fileora account so jobs are tied to your plan and can be purged from the server. Offline tools still work as a guest.")
                                } else {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Icon(Icons.Outlined.Lock, null, tint = palette.positive, modifier = Modifier.size(18.dp))
                                        Text(
                                            "Uploads with your bearer session. When the job finishes you'll get a one-tap 0-byte server purge in Files.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = palette.muted,
                                        )
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Icon(Icons.Outlined.VerifiedUser, null, tint = palette.inkSoft, modifier = Modifier.size(18.dp))
                                        Text(
                                            "Background WorkManager job · notification progress · share sheet on completion.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = palette.muted,
                                        )
                                    }
                                }
                            } else {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Icon(Icons.Outlined.PhoneAndroid, null, tint = palette.inkSoft, modifier = Modifier.size(18.dp))
                                    Text(
                                        "No upload, no account and no server copy. The result is written to Fileora's local library and can be shared with any app.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = palette.muted,
                                    )
                                }
                            }

                            if (useCloud && effectiveTier.dailyTasks != null) {
                                Text(
                                    "${effectiveTier.label} plan: ${effectiveTier.dailyTasks} cloud tasks/day · ${effectiveTier.maxFileMb} MB max file.",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = palette.muted,
                                )
                            }
                        }
                    }

                    if (error != null) ErrorNotice(error!!)

                    if (running) {
                        GlassCard(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(24.dp),
                            tint = palette.olive.copy(alpha = 0.12f),
                            contentPadding = PaddingValues(16.dp),
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                    Text(progressText, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("$progress%", style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"), color = palette.ink)
                                }
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(8.dp)
                                        .clip(CircleShape)
                                        .background(palette.track),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth((progress.coerceIn(0, 100) / 100f).coerceAtLeast(0.02f))
                                            .fillMaxHeight()
                                            .clip(CircleShape)
                                            .background(Brush.horizontalGradient(listOf(palette.olive, palette.sky))),
                                    )
                                }
                                Text("Keep Fileora open while the on-device engine works.", style = MaterialTheme.typography.bodySmall, color = palette.muted)
                            }
                        }
                    }

                    Spacer(Modifier.height(4.dp))
                }
            }

            // Sticky run bar
            if (!locked) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                ) {
                    if (useCloud && !signedIn) {
                        AccentButton(
                            text = "Sign in to use secure cloud",
                            onClick = {
                                haptics.tap()
                                vm.goToLogin()
                            },
                            enabled = !running,
                            leading = { Icon(Icons.Outlined.CloudDone, null, tint = palette.onPrimary, modifier = Modifier.size(19.dp)) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        AccentButton(
                            text = when {
                                running -> "Working…"
                                useCloud -> "Run in secure cloud"
                                else -> "Run on this device"
                            },
                            onClick = {
                                if (running) return@AccentButton
                                if (useCloud) startCloud() else startLocal()
                            },
                            enabled = selected.isNotEmpty() && !running,
                            loading = running,
                            leading = {
                                Icon(
                                    if (useCloud) Icons.Outlined.Cloud else Icons.Outlined.PhoneAndroid,
                                    null,
                                    tint = palette.onPrimary,
                                    modifier = Modifier.size(19.dp),
                                )
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }
    }

    previewFile?.let { item ->
        val path = runCatching { Uri.parse(item.uri).path }.getOrNull()
        if (path != null && File(path).isFile) {
            FilePreviewDialog(
                path = path,
                name = item.name,
                onDismiss = { previewFile = null },
                onShare = {
                    haptics.tap()
                    if (!FileSharing.share(context, File(path), item.mime)) {
                        haptics.reject()
                        error = "Couldn't open the share sheet for ${item.name}."
                    }
                },
                onOpenWith = {
                    haptics.tap()
                    if (!FileSharing.open(context, File(path), item.mime)) {
                        haptics.reject()
                        error = "No app on this phone can open ${item.name}."
                    }
                },
            )
        }
    }

    if (result != null) {
        ResultSheet(
            result = result!!,
            tool = tool,
            effectiveTier = effectiveTier,
            onDismiss = {
                result = null
                vm.backFromTool()
            },
            onRunAgain = {
                result = null
                selected = emptyList()
                error = null
            },
            onContinue = { nextToolId, path ->
                result = null
                vm.continueWithTool(nextToolId, path)
            },
        )
    }
}

@Composable
private fun StepNumber(number: Int) {
    val palette = FileoraTheme.colors
    Box(
        modifier = Modifier
            .size(24.dp)
            .clip(CircleShape)
            .background(palette.olive.copy(alpha = 0.30f))
            .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text("$number", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = palette.ink)
    }
}

@Composable
private fun SelectedFileRow(item: ImportedFile, onPreview: () -> Unit, onRemove: () -> Unit) {
    val palette = FileoraTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.18f else 0.42f))
            .border(1.dp, palette.rim.copy(alpha = 0.45f), RoundedCornerShape(18.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        val path = runCatching { Uri.parse(item.uri).path }.getOrNull()
        if (path != null && File(path).isFile) {
            FilePreviewThumb(
                path = path,
                name = item.name,
                modifier = Modifier.size(42.dp),
                maxWidth = 160,
            )
        } else {
            FileTypeBadge(item.name, size = 38)
        }
        Column(Modifier.weight(1f)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(formatBytes(item.sizeBytes), style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = palette.muted)
        }
        CircleIconButton(Icons.Outlined.Visibility, "Preview ${item.name}", onPreview, size = 30)
        CircleIconButton(Icons.Outlined.Cancel, "Remove ${item.name}", onRemove, size = 30)
    }
}

@Composable
private fun UpgradeGateCard(tool: ToolSpec, effectiveTier: PlanTier, onUpgrade: () -> Unit) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        tint = palette.lilac.copy(alpha = 0.14f),
        contentPadding = PaddingValues(20.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(CircleShape)
                        .background(palette.lilac.copy(alpha = 0.30f))
                        .border(1.dp, palette.rim, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.Lock, null, tint = palette.ink, modifier = Modifier.size(22.dp))
                }
                Column(Modifier.weight(1f)) {
                    Text("${tool.name} is in ${tool.tier.label}", style = MaterialTheme.typography.titleLarge, color = palette.ink)
                    Text("Your ${effectiveTier.label} plan doesn't include this tool yet.", style = MaterialTheme.typography.bodySmall, color = palette.muted)
                }
            }
            Text(
                tool.description,
                style = MaterialTheme.typography.bodyMedium,
                color = palette.inkSoft,
            )
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                tool.tier.unlocks.forEach { line ->
                    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.CheckCircle, null, tint = palette.olive, modifier = Modifier.size(16.dp).padding(top = 1.dp))
                        Text(line, style = MaterialTheme.typography.bodySmall, color = palette.inkSoft)
                    }
                }
            }
            AccentButton(
                text = "View ${tool.tier.label} plans",
                onClick = onUpgrade,
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                "${tool.tier.label} is ${tool.tier.displayPrice} for ${tool.tier.period}. Paid plans are ad-free.",
                style = MaterialTheme.typography.labelSmall,
                color = palette.muted,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ResultSheet(
    result: OutputResult,
    tool: ToolSpec,
    effectiveTier: PlanTier,
    onDismiss: () -> Unit,
    onRunAgain: () -> Unit,
    onContinue: (String, String) -> Unit,
) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val file = remember(result.file.path) { File(result.file.path) }
    var showPreview by remember { mutableStateOf(false) }
    val suggestions = remember(result.file.name, effectiveTier, tool.id) {
        val ext = "." + extensionOf(result.file.name)
        ToolCatalog.suggestForExtensions(setOf(ext))
            .filter { it.id != tool.id && it.tier.rank <= effectiveTier.rank }
            .sortedWith(compareBy<ToolSpec> { it.multiple }.thenByDescending { it.popular })
            .take(4)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = Color.Transparent,
        scrimColor = Color.Black.copy(alpha = 0.42f),
        dragHandle = null,
        tonalElevation = 0.dp,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp))
                .background(Brush.verticalGradient(listOf(palette.bgTop, palette.bgBottom)))
                .border(1.dp, palette.rim.copy(alpha = 0.7f), RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp))
                .navigationBarsPadding()
                .padding(horizontal = 22.dp)
                .padding(bottom = 22.dp),
        ) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { SheetHandle() }
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                Box(
                    modifier = Modifier
                        .size(64.dp)
                        .clip(CircleShape)
                        .background(palette.olive.copy(alpha = 0.26f))
                        .border(1.dp, palette.rim, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.CheckCircle, null, tint = palette.positive, modifier = Modifier.size(34.dp))
                }
                Text("Ready to use", style = MaterialTheme.typography.headlineMedium, color = palette.ink)
                Text(
                    "${tool.name} finished on this device${result.pages?.let { " · $it page${if (it == 1) "" else "s"}" } ?: ""}.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = palette.muted,
                    textAlign = TextAlign.Center,
                )
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    contentPadding = PaddingValues(13.dp),
                    onClick = {
                        haptics.tap()
                        showPreview = true
                    },
                    onClickLabel = "Preview ${result.file.name}",
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                        if (file.isFile) {
                            FilePreviewThumb(
                                path = file.absolutePath,
                                name = result.file.name,
                                modifier = Modifier.size(48.dp),
                                maxWidth = 180,
                            )
                        } else {
                            FileTypeBadge(result.file.name, size = 42)
                        }
                        Column(Modifier.weight(1f)) {
                            Text(result.file.name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(
                                "${formatBytes(result.file.sizeBytes)} · tap to preview",
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.muted,
                            )
                        }
                        GlassPill(text = "Local", contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp))
                    }
                }
                if (result.summary.isNotBlank()) {
                    InfoNotice(result.summary)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.VerifiedUser, null, tint = palette.positive, modifier = Modifier.size(16.dp))
                    Text(
                        "Nothing was uploaded. This file lives only on this phone until you share it.",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                        textAlign = TextAlign.Center,
                    )
                }
                if (suggestions.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp), modifier = Modifier.fillMaxWidth()) {
                        Text(
                            "CONTINUE WITH THIS FILE",
                            style = MaterialTheme.typography.labelSmall,
                            color = palette.muted,
                            letterSpacing = 1.sp,
                        )
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(suggestions, key = { it.id }) { next ->
                                GlassPill(
                                    text = next.name,
                                    leading = {
                                        Icon(Icons.Outlined.ArrowForward, null, tint = palette.inkSoft, modifier = Modifier.size(13.dp))
                                    },
                                    onClick = {
                                        haptics.tap()
                                        onContinue(next.id, result.file.path)
                                    },
                                    contentPadding = PaddingValues(horizontal = 11.dp, vertical = 8.dp),
                                )
                            }
                        }
                        Text(
                            "The finished file is pre-selected in the next tool — no re-upload needed.",
                            style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp),
                            color = palette.muted,
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    AccentButton(
                        text = "Preview",
                        onClick = {
                            haptics.tap()
                            showPreview = true
                        },
                        leading = { Icon(Icons.Outlined.Visibility, null, tint = palette.onPrimary, modifier = Modifier.size(18.dp)) },
                        modifier = Modifier.weight(1f),
                    )
                    GlassCard(
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(22.dp),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 15.dp),
                        onClick = {
                            haptics.tap()
                            if (!FileSharing.share(context, file, result.file.mime)) {
                                haptics.reject()
                            }
                        },
                    ) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Outlined.Share, null, tint = palette.ink, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Share", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        }
                    }
                    GlassCard(
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(22.dp),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 15.dp),
                        onClick = {
                            haptics.tap()
                            if (!FileSharing.open(context, file, result.file.mime)) {
                                haptics.reject()
                            }
                        },
                    ) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.OpenInNew, null, tint = palette.ink, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Open", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    GlassPill(text = "Run another", onClick = {
                        haptics.tick()
                        onRunAgain()
                    }, modifier = Modifier.weight(1f))
                    GlassPill(text = "Done", onClick = {
                        haptics.tick()
                        onDismiss()
                    }, modifier = Modifier.weight(1f))
                }
            }
        }
    }

    if (showPreview && file.isFile) {
        FilePreviewDialog(
            path = file.absolutePath,
            name = result.file.name,
            onDismiss = { showPreview = false },
            onShare = {
                haptics.tap()
                if (!FileSharing.share(context, file, result.file.mime)) haptics.reject()
            },
            onOpenWith = {
                haptics.tap()
                if (!FileSharing.open(context, file, result.file.mime)) haptics.reject()
            },
        )
    }
}
