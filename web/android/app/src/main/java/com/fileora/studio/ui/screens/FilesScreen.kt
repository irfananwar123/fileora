package com.fileora.studio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.rounded.CloudQueue
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.LocalFile
import com.fileora.studio.data.ServerJob
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.ui.components.CheckBadge
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.FilePreviewDialog
import com.fileora.studio.ui.components.FilePreviewThumb
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.ScreenHeader
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.components.formatDate
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.util.FileSharing
import kotlinx.coroutines.launch
import java.io.File

@Composable
fun FilesScreen(vm: FileoraViewModel, state: AppState) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var section by rememberSaveable { mutableStateOf("local") }
    var purgingAll by remember { mutableStateOf(false) }
    var purgingJobId by remember { mutableStateOf<String?>(null) }
    var purgeError by remember { mutableStateOf<String?>(null) }
    var pendingDelete by remember { mutableStateOf<LocalFile?>(null) }
    var previewTarget by remember { mutableStateOf<Pair<String, String>?>(null) }

    val hasUnpurged = state.jobs.any { !it.purged && it.serverBytes > 0L }

    LazyColumn(
        modifier = Modifier.fillMaxSize().statusBarsPadding(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 132.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "header") {
            ScreenHeader(
                title = "Library",
                subtitle = "On-device files and secure server jobs",
                trailing = {
                    CircleIconButton(Icons.Outlined.Refresh, "Refresh library", {
                        vm.repository.refreshStorage()
                        haptics.tick()
                    })
                },
            )
        }

        item(key = "shield") {
            PurgeShieldCard(
                state = state,
                purgingAll = purgingAll,
                onPurgeAll = {
                    if (purgingAll) return@PurgeShieldCard
                    purgingAll = true
                    purgeError = null
                    scope.launch {
                        val outcome = vm.repository.purgeAllServerFiles()
                        purgingAll = false
                        if (outcome.verifiedClean) {
                            haptics.confirm()
                            purgeError = null
                        } else {
                            haptics.reject()
                            purgeError = outcome.message
                        }
                        vm.message = outcome.message
                    }
                },
            )
        }

        if (purgeError != null) {
            item(key = "purge-error") {
                com.fileora.studio.ui.components.ErrorNotice(purgeError!!)
            }
        }

        item(key = "section-tabs") {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                GlassPill(
                    text = "On this device · ${state.files.size}",
                    selected = section == "local",
                    onClick = { section = "local" },
                    leading = {
                        Icon(
                            Icons.Outlined.FolderOpen,
                            null,
                            tint = if (section == "local") palette.onPrimary else palette.muted,
                            modifier = Modifier.size(15.dp),
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
                GlassPill(
                    text = "Server jobs · ${state.jobs.size}",
                    selected = section == "server",
                    onClick = { section = "server" },
                    leading = {
                        Icon(
                            Icons.Outlined.CloudDone,
                            null,
                            tint = if (section == "server") palette.onPrimary else palette.muted,
                            modifier = Modifier.size(15.dp),
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
            }
        }

        if (section == "local") {
            if (state.files.isEmpty()) {
                item(key = "local-empty") {
                    EmptyLibraryCard(
                        title = "No finished files yet",
                        body = "Run any on-device tool or scan a document. Results land here, ready to open or share with any app — nothing is uploaded.",
                        action = "Browse tools",
                        onAction = {
                            vm.tab = com.fileora.studio.AppTab.Home
                        },
                    )
                }
            } else {
                item(key = "local-summary") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("SAVED IN FILEORA", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                        Text(
                            "${state.files.size} files · ${formatBytes(state.files.sumOf { it.sizeBytes })}",
                            style = MaterialTheme.typography.labelSmall,
                            color = palette.muted,
                        )
                    }
                }
                items(state.files, key = { it.path }) { file ->
                    LocalFileRow(
                        file = file,
                        onPreview = {
                            haptics.tap()
                            previewTarget = file.path to file.name
                        },
                        onOpen = {
                            haptics.tap()
                            if (!FileSharing.open(context, File(file.path), file.mime)) {
                                haptics.reject()
                                vm.message = "No app on this phone can open ${file.name}. Try sharing it instead."
                            }
                        },
                        onShare = {
                            haptics.tap()
                            if (!FileSharing.share(context, File(file.path), file.mime)) {
                                haptics.reject()
                                vm.message = "Couldn't open the share sheet for ${file.name}."
                            }
                        },
                        onDelete = {
                            haptics.tick()
                            pendingDelete = file
                        },
                    )
                }
            }
        } else {
            if (state.jobs.isEmpty()) {
                item(key = "server-empty") {
                    EmptyLibraryCard(
                        title = "No secure cloud jobs",
                        body = if (state.user?.isGuest != false) {
                            "Sign in and pick the Secure cloud option in a tool to run hybrid jobs. You'll see live progress here and can purge the server copy in one tap."
                        } else {
                            "Pick Secure cloud when running a tool. Live upload and processing progress appears here with a one-tap server purge when finished."
                        },
                        action = if (state.user?.isGuest != false) "Sign in" else "Open tools",
                        onAction = {
                            if (state.user?.isGuest != false) vm.goToLogin() else vm.tab = com.fileora.studio.AppTab.Home
                        },
                    )
                }
            } else {
                item(key = "server-summary") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("SECURE CLOUD JOBS", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                        Text(
                            if (hasUnpurged) "${formatBytes(state.serverPendingBytes)} awaiting purge" else "All server copies purged",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (hasUnpurged) palette.warning else palette.positive,
                        )
                    }
                }
                items(state.jobs, key = { it.jobId }) { job ->
                    ServerJobCard(
                        job = job,
                        purging = purgingJobId == job.jobId,
                        onPurge = {
                            if (purgingJobId != null) return@ServerJobCard
                            purgingJobId = job.jobId
                            purgeError = null
                            scope.launch {
                                val outcome = vm.repository.purgeServerJob(job.jobId)
                                purgingJobId = null
                                if (outcome.verifiedClean) {
                                    haptics.confirm()
                                } else {
                                    haptics.reject()
                                }
                                vm.message = outcome.message
                                if (!outcome.verifiedClean) purgeError = outcome.message
                            }
                        },
                        onPreview = {
                            val path = job.localPath
                            if (path != null) {
                                haptics.tap()
                                previewTarget = path to (job.remoteName ?: File(path).name)
                            }
                        },
                        onOpen = {
                            val path = job.localPath
                            if (path != null) {
                                haptics.tap()
                                if (!FileSharing.open(context, File(path), null)) {
                                    haptics.reject()
                                    vm.message = "No app can open this file. Try sharing it."
                                }
                            }
                        },
                        onShare = {
                            val path = job.localPath
                            if (path != null) {
                                haptics.tap()
                                if (!FileSharing.share(context, File(path), null)) {
                                    haptics.reject()
                                    vm.message = "Couldn't open the share sheet."
                                }
                            }
                        },
                    )
                }
            }
        }
    }

    previewTarget?.let { (path, name) ->
        val previewFile = File(path)
        if (previewFile.isFile) {
            FilePreviewDialog(
                path = path,
                name = name,
                onDismiss = { previewTarget = null },
                onShare = {
                    haptics.tap()
                    if (!FileSharing.share(context, previewFile, null)) {
                        haptics.reject()
                        vm.message = "Couldn't open the share sheet for $name."
                    }
                },
                onOpenWith = {
                    haptics.tap()
                    if (!FileSharing.open(context, previewFile, null)) {
                        haptics.reject()
                        vm.message = "No app on this phone can open $name."
                    }
                },
            )
        }
    }

    pendingDelete?.let { file ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            containerColor = palette.bgTop,
            titleContentColor = palette.ink,
            textContentColor = palette.muted,
            title = { Text("Delete ${file.name}?", style = MaterialTheme.typography.titleLarge) },
            text = { Text("This removes the local file from Fileora. It doesn't affect any copy you already shared.", style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    vm.repository.deleteLocalFile(file)
                    pendingDelete = null
                    vm.message = "${file.name} deleted from this device."
                }) {
                    Text("Delete", color = palette.danger, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptics.tick()
                    pendingDelete = null
                }) {
                    Text("Keep", color = palette.ink)
                }
            },
        )
    }
}

@Composable
private fun PurgeShieldCard(
    state: AppState,
    purgingAll: Boolean,
    onPurgeAll: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val clean = state.serverClean
    val tint = if (clean) palette.olive.copy(alpha = 0.12f) else palette.apricot.copy(alpha = 0.15f)
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(30.dp),
        tint = tint,
        contentPadding = PaddingValues(18.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(13.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    modifier = Modifier
                        .size(50.dp)
                        .clip(CircleShape)
                        .background(if (clean) palette.olive.copy(alpha = 0.34f) else palette.apricot.copy(alpha = 0.34f))
                        .border(1.dp, palette.rim.copy(alpha = 0.7f), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (clean) Icons.Rounded.VerifiedUser else Icons.Rounded.Shield,
                        null,
                        tint = palette.ink,
                        modifier = Modifier.size(25.dp),
                    )
                }
                Column(Modifier.weight(1f)) {
                    Text("0-Byte Server Purge Shield", style = MaterialTheme.typography.titleLarge.copy(fontSize = 18.sp), color = palette.ink)
                    Text(
                        if (clean) "Verified clean · no Fileora copies left on the server"
                        else "${state.jobs.count { !it.purged && it.serverBytes > 0 }} job(s) still hold a server copy",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                    )
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(
                        formatBytes(state.serverPendingBytes),
                        style = MaterialTheme.typography.headlineMedium.copy(fontSize = 24.sp, fontFeatureSettings = "tnum"),
                        color = if (clean) palette.positive else palette.warning,
                        maxLines = 1,
                    )
                    Text("on server", style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp), color = palette.muted)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    Modifier
                        .size(7.dp)
                        .background(if (clean) palette.positive else palette.warning, CircleShape)
                )
                Text(
                    if (clean) "Shield active. Cloud uploads are tracked until you purge them."
                    else "Tap purge to delete every Fileora server copy and verify 0 bytes remain.",
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.inkSoft,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (hasAnyJob(state) && !clean) {
                    AccentButton(
                        text = "Purge all server copies",
                        onClick = onPurgeAll,
                        loading = purgingAll,
                        enabled = !purgingAll,
                        leading = { Icon(Icons.Rounded.Delete, null, tint = palette.onPrimary, modifier = Modifier.size(17.dp)) },
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    GlassPill(
                        text = if (clean) "Server verified at 0 bytes" else "Server copy removed",
                        selected = false,
                        leading = { Icon(Icons.Rounded.VerifiedUser, null, tint = palette.positive, modifier = Modifier.size(15.dp)) },
                        contentPadding = PaddingValues(horizontal = 13.dp, vertical = 9.dp),
                    )
                }
            }
        }
    }
}

private fun hasAnyJob(state: AppState): Boolean = state.jobs.any { !it.purged }

@Composable
private fun EmptyLibraryCard(title: String, body: String, action: String, onAction: () -> Unit) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        contentPadding = PaddingValues(24.dp),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            Box(
                modifier = Modifier
                    .size(66.dp)
                    .clip(CircleShape)
                    .background(palette.olive.copy(alpha = 0.24f))
                    .border(1.dp, palette.rim.copy(alpha = 0.65f), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.CloudQueue, null, tint = palette.ink, modifier = Modifier.size(30.dp))
            }
            Text(title, style = MaterialTheme.typography.titleLarge, color = palette.ink)
            Text(body, style = MaterialTheme.typography.bodyMedium, color = palette.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            GlassPill(text = action, onClick = onAction, contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp))
        }
    }
}

@Composable
private fun LocalFileRow(
    file: LocalFile,
    onPreview: () -> Unit,
    onOpen: () -> Unit,
    onShare: () -> Unit,
    onDelete: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val sourceName = ToolCatalog.get(file.sourceTool)?.name ?: if (file.sourceTool == "import") "Imported" else "Fileora"
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        contentPadding = PaddingValues(12.dp),
        onClick = onPreview,
        onClickLabel = "Preview ${file.name}",
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (File(file.path).isFile) {
                FilePreviewThumb(
                    path = file.path,
                    name = file.name,
                    modifier = Modifier.size(50.dp),
                    maxWidth = 180,
                )
            } else {
                FileTypeBadge(file.name, size = 44)
            }
            Column(Modifier.weight(1f)) {
                Text(file.name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(2.dp))
                Text(
                    "${formatBytes(file.sizeBytes)} · ${formatDate(file.createdAt)}",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = palette.muted,
                    maxLines = 1,
                )
                Text("Made with $sourceName", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp), color = palette.muted, maxLines = 1)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                CircleIconButton(Icons.Outlined.Visibility, "Preview ${file.name}", onPreview, size = 34)
                Spacer(Modifier.width(2.dp))
                CircleIconButton(Icons.Outlined.Share, "Share ${file.name}", onShare, size = 34)
                Spacer(Modifier.width(2.dp))
                CircleIconButton(Icons.Outlined.DeleteOutline, "Delete ${file.name}", onDelete, size = 34, tint = palette.danger)
            }
        }
    }
}

@Composable
private fun ServerJobCard(
    job: ServerJob,
    purging: Boolean,
    onPurge: () -> Unit,
    onPreview: () -> Unit,
    onOpen: () -> Unit,
    onShare: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val active = job.status in setOf("QUEUED", "UPLOADING", "VALIDATING", "PROCESSING")
    val failed = job.status == "FAILED" || job.status == "CANCELLED"
    val completed = job.status == "COMPLETED"
    val statusLabel = when {
        job.purged -> "Server purged"
        completed -> "Ready"
        failed -> "Failed"
        job.status == "UPLOADING" -> "Uploading"
        job.status == "PROCESSING" -> "Processing"
        job.status == "VALIDATING" -> "Validating"
        else -> "Queued"
    }
    val statusColor = when {
        job.purged || completed -> palette.positive
        failed -> palette.danger
        else -> palette.warning
    }
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(26.dp),
        tint = if (completed && !job.purged) palette.apricot.copy(alpha = 0.10f) else Color.Transparent,
        contentPadding = PaddingValues(14.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FileTypeBadge(job.remoteName ?: "${job.toolName}.pdf", size = 42)
                Column(Modifier.weight(1f)) {
                    Text(job.toolName, style = MaterialTheme.typography.titleMedium, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        job.remoteName ?: job.message,
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                GlassPill(
                    text = statusLabel,
                    leading = {
                        if (active && purging) {
                            CircularProgressIndicator(Modifier.size(11.dp), color = palette.inkSoft, strokeWidth = 1.6.dp)
                        } else {
                            Box(
                                Modifier
                                    .size(6.dp)
                                    .background(statusColor, CircleShape)
                            )
                        }
                    },
                    contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp),
                )
            }

            if (active) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text(job.message.ifBlank { "Working securely" }, style = MaterialTheme.typography.bodySmall, color = palette.inkSoft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text("${job.progress.coerceIn(0, 100)}%", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = palette.ink)
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(7.dp)
                            .clip(CircleShape)
                            .background(palette.track),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth((job.progress.coerceIn(0, 100) / 100f).coerceAtLeast(0.03f))
                                .height(7.dp)
                                .clip(CircleShape)
                                .background(Brush.horizontalGradient(listOf(palette.apricot, palette.sky))),
                        )
                    }
                    Text("Keeps running in the background — progress also shows in your notifications.", style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp), color = palette.muted)
                }
            }

            if (failed && !job.purged) {
                com.fileora.studio.ui.components.ErrorNotice(job.message.ifBlank { "The secure cloud job didn't finish." })
            }

            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (job.purged) {
                    CheckBadge(Modifier.size(18.dp))
                    Text(
                        "Verified 0 bytes on server · ${formatBytes(job.serverBytes)} removed",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.positive,
                        modifier = Modifier.weight(1f),
                    )
                } else if (job.serverBytes > 0L) {
                    Icon(Icons.Outlined.CloudOff, null, tint = palette.warning, modifier = Modifier.size(17.dp))
                    Text(
                        "${formatBytes(job.serverBytes)} on server · purge when you're done",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.inkSoft,
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    Icon(Icons.Outlined.CloudDone, null, tint = palette.positive, modifier = Modifier.size(17.dp))
                    Text("No server bytes remain for this job", style = MaterialTheme.typography.bodySmall, color = palette.muted, modifier = Modifier.weight(1f))
                }
            }

            if (completed && job.localPath != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    GlassPill(
                        text = "Preview result",
                        leading = { Icon(Icons.Outlined.Visibility, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onPreview,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
                    )
                    GlassPill(
                        text = "Share result",
                        leading = { Icon(Icons.Outlined.Share, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onShare,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
                    )
                }
            }

            if (!job.purged && (job.serverBytes > 0L || completed || !active)) {
                AccentButton(
                    text = if (purging) "Purging server copy…" else "Purge server copy · verify 0 B",
                    onClick = onPurge,
                    loading = purging,
                    enabled = !purging,
                    leading = { Icon(Icons.Outlined.DeleteOutline, null, tint = palette.onPrimary, modifier = Modifier.size(18.dp)) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}
