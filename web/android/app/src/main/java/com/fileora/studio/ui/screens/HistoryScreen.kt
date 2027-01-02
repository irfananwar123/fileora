package com.fileora.studio.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.DeleteSweep
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.ActivityEntry
import com.fileora.studio.data.AppState
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.ErrorNotice
import com.fileora.studio.ui.components.FilePreviewDialog
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.theme.AtmosphericBackground
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.SpecularDivider
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.util.FileSharing
import kotlinx.coroutines.launch
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

private data class DayBucket(val label: String, val count: Int, val today: Boolean)

private fun weekBuckets(activity: List<ActivityEntry>): List<DayBucket> {
    val dayFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    val byDay = activity.groupingBy { dayFormat.format(Date(it.timestamp)) }.eachCount()
    return (0..6).map { offset ->
        val cal = Calendar.getInstance()
        cal.add(Calendar.DAY_OF_YEAR, -(6 - offset))
        val key = dayFormat.format(cal.time)
        DayBucket(
            label = SimpleDateFormat("EEE", Locale.US).format(cal.time).take(1),
            count = byDay[key] ?: 0,
            today = offset == 6,
        )
    }
}

@Composable
fun HistoryScreen(vm: FileoraViewModel, state: AppState, onBack: () -> Unit) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    val activity = state.activity
    var filter by remember { mutableStateOf("all") }
    var previewTarget by remember { mutableStateOf<ActivityEntry?>(null) }
    var confirmClear by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    val buckets = remember(activity) { weekBuckets(activity) }
    val maxBucket = max(1, buckets.maxOfOrNull { it.count } ?: 0)
    val succeeded = activity.count { !it.failed }
    val producedBytes = activity.filter { !it.failed }.sumOf { it.outputBytes }
    val localRuns = activity.count { it.isCloud.not() && !it.failed }
    val cloudRuns = activity.count { it.isCloud && !it.failed }
    val successRate = if (activity.isEmpty()) 0 else ((succeeded * 100f) / activity.size).roundToInt()
    val filtered = remember(activity, filter) {
        when (filter) {
            "local" -> activity.filter { !it.isCloud }
            "cloud" -> activity.filter { it.isCloud }
            "failed" -> activity.filter { it.failed }
            else -> activity
        }
    }

    AtmosphericBackground(Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CircleIconButton(Icons.Outlined.ArrowBack, "Back", onBack)
                Column(Modifier.weight(1f)) {
                    Text("Activity & insights", style = MaterialTheme.typography.headlineSmall, color = palette.ink, maxLines = 1)
                    Text("Real local runs, cloud jobs and outputs", style = MaterialTheme.typography.bodySmall, color = palette.muted, maxLines = 1)
                }
                CircleIconButton(
                    icon = Icons.Outlined.DeleteSweep,
                    contentDescription = "Clear activity history",
                    onClick = { if (activity.isNotEmpty()) confirmClear = true },
                    enabled = activity.isNotEmpty(),
                    size = 40,
                )
            }

            LazyColumn(
                modifier = Modifier.fillMaxWidth().weight(1f),
                contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                item(key = "insights") {
                    GlassCard(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(30.dp),
                        tint = palette.olive.copy(alpha = 0.10f),
                        contentPadding = PaddingValues(18.dp),
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                Column {
                                    Text("LAST 7 DAYS", style = MaterialTheme.typography.labelSmall, color = palette.muted, letterSpacing = 1.sp)
                                    Text("Run rhythm", style = MaterialTheme.typography.titleLarge, color = palette.ink)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        "$successRate%",
                                        style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp, fontFeatureSettings = "tnum"),
                                        color = if (activity.isEmpty()) palette.muted else palette.positive,
                                    )
                                    Text("success rate", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp), color = palette.muted)
                                }
                            }
                            // Real seven-day bar chart drawn from recorded runs.
                            Row(
                                modifier = Modifier.fillMaxWidth().height(112.dp),
                                verticalAlignment = Alignment.Bottom,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                buckets.forEach { bucket ->
                                    val ratio = bucket.count.toFloat() / maxBucket.toFloat()
                                    Column(
                                        modifier = Modifier.weight(1f).fillMaxHeight(),
                                        verticalArrangement = Arrangement.Bottom,
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        Text(
                                            if (bucket.count > 0) bucket.count.toString() else "",
                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp, fontFeatureSettings = "tnum"),
                                            color = palette.inkSoft,
                                        )
                                        Spacer(Modifier.height(3.dp))
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height((8 + (ratio * 62)).dp)
                                                .clip(RoundedCornerShape(9.dp))
                                                .background(
                                                    if (bucket.count == 0) Brush.verticalGradient(listOf(palette.track, palette.track))
                                                    else Brush.verticalGradient(
                                                        listOf(
                                                            if (bucket.today) palette.apricot else palette.olive,
                                                            if (bucket.today) palette.olive.copy(alpha = 0.7f) else palette.sky.copy(alpha = 0.75f),
                                                        )
                                                    )
                                                )
                                                .border(1.dp, palette.rim.copy(alpha = 0.45f), RoundedCornerShape(9.dp)),
                                        )
                                        Spacer(Modifier.height(5.dp))
                                        Text(
                                            bucket.label,
                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                                            color = if (bucket.today) palette.ink else palette.muted,
                                            fontWeight = if (bucket.today) FontWeight.Bold else FontWeight.Normal,
                                        )
                                    }
                                }
                            }
                            SpecularDivider()
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                InsightStat("Total runs", activity.size.toString(), "all time", Modifier.weight(1f))
                                InsightStat("Outputs created", formatBytes(producedBytes).substringBefore(' '), formatBytes(producedBytes).substringAfter(' ', "saved"), Modifier.weight(1f))
                                InsightStat("Runs today", buckets.last().count.toString(), "since midnight", Modifier.weight(1f))
                            }
                            // Local vs cloud split bar from real counts.
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Icon(Icons.Outlined.PhoneAndroid, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp))
                                        Text("On-device $localRuns", style = MaterialTheme.typography.labelSmall, color = palette.inkSoft)
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text("Cloud $cloudRuns", style = MaterialTheme.typography.labelSmall, color = palette.inkSoft)
                                        Icon(Icons.Outlined.Cloud, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp))
                                    }
                                }
                                val total = max(1, localRuns + cloudRuns)
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(9.dp)
                                        .clip(CircleShape)
                                        .background(palette.track),
                                ) {
                                    if (localRuns > 0) {
                                        Box(
                                            Modifier
                                                .weight(localRuns.toFloat() / total)
                                                .fillMaxHeight()
                                                .background(Brush.horizontalGradient(listOf(palette.olive, palette.sky)))
                                        )
                                    }
                                    if (cloudRuns > 0) {
                                        Box(
                                            Modifier
                                                .weight(cloudRuns.toFloat() / total)
                                                .fillMaxHeight()
                                                .background(Brush.horizontalGradient(listOf(palette.apricot, palette.lilac)))
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                if (notice != null) {
                    item(key = "notice") { ErrorNotice(notice!!) }
                }

                item(key = "filters") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        listOf(
                            "all" to "All",
                            "local" to "On-device",
                            "cloud" to "Cloud",
                            "failed" to "Failed",
                        ).forEach { (id, label) ->
                            GlassPill(
                                text = label,
                                selected = filter == id,
                                onClick = { filter = id },
                            )
                        }
                    }
                }

                item(key = "list-heading") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("RUN TIMELINE", style = MaterialTheme.typography.labelSmall, color = palette.muted, letterSpacing = 1.sp)
                        Text("${filtered.size} entr${if (filtered.size == 1) "y" else "ies"}", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                    }
                }

                if (filtered.isEmpty()) {
                    item(key = "empty") {
                        GlassCard(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(28.dp),
                            contentPadding = PaddingValues(24.dp),
                        ) {
                            Column(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(58.dp)
                                        .clip(CircleShape)
                                        .background(palette.olive.copy(alpha = 0.24f))
                                        .border(1.dp, palette.rim.copy(alpha = 0.6f), CircleShape),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(Icons.Outlined.Visibility, null, tint = palette.ink, modifier = Modifier.size(26.dp))
                                }
                                Text(
                                    if (activity.isEmpty()) "No runs yet" else "Nothing matches this filter",
                                    style = MaterialTheme.typography.titleLarge,
                                    color = palette.ink,
                                )
                                Text(
                                    if (activity.isEmpty()) "Every tool run you complete will be logged here with its output, duration and privacy mode."
                                    else "Try another filter to see your other runs.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = palette.muted,
                                    textAlign = TextAlign.Center,
                                )
                                if (activity.isEmpty()) {
                                    GlassPill(
                                        text = "Browse tools",
                                        onClick = { onBack(); vm.tab = com.fileora.studio.AppTab.Home },
                                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                                    )
                                }
                            }
                        }
                    }
                }

                items(filtered, key = { it.id }) { entry ->
                    ActivityCard(
                        entry = entry,
                        onPreview = { previewTarget = entry },
                        onShare = {
                            val path = entry.outputPath
                            if (path != null && File(path).isFile) {
                                haptics.tap()
                                if (!FileSharing.share(context, File(path), null)) {
                                    haptics.reject()
                                    notice = "Couldn't open the share sheet for ${entry.outputName ?: "this file"}."
                                }
                            }
                        },
                        onOpenWith = {
                            val path = entry.outputPath
                            if (path != null && File(path).isFile) {
                                haptics.tap()
                                if (!FileSharing.open(context, File(path), null)) {
                                    haptics.reject()
                                    notice = "No app on this phone can open ${entry.outputName ?: "this file"}."
                                }
                            }
                        },
                        onRunAgain = {
                            haptics.tap()
                            if (ToolCatalog.get(entry.toolId) != null) vm.openTool(entry.toolId)
                            else notice = "That tool is no longer in the catalog."
                        },
                    )
                }
            }
        }
    }

    previewTarget?.let { entry ->
        val path = entry.outputPath
        if (path != null && File(path).isFile) {
            FilePreviewDialog(
                path = path,
                name = entry.outputName ?: File(path).name,
                onDismiss = { previewTarget = null },
                onShare = {
                    haptics.tap()
                    if (!FileSharing.share(context, File(path), null)) {
                        haptics.reject()
                        notice = "Couldn't open the share sheet."
                    }
                },
                onOpenWith = {
                    haptics.tap()
                    if (!FileSharing.open(context, File(path), null)) {
                        haptics.reject()
                        notice = "No app can open this file."
                    }
                },
            )
        } else {
            previewTarget = null
            notice = "That output file is no longer in your library."
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            containerColor = palette.bgTop,
            titleContentColor = palette.ink,
            textContentColor = palette.muted,
            title = { Text("Clear activity history?", style = MaterialTheme.typography.titleLarge) },
            text = { Text("This only clears the run timeline and insights. Your files, vault and server jobs stay exactly where they are.", style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    vm.repository.clearActivity()
                    confirmClear = false
                    scope.launch { notice = null }
                }) {
                    Text("Clear history", color = palette.danger, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptics.tick()
                    confirmClear = false
                }) {
                    Text("Cancel", color = palette.ink)
                }
            },
        )
    }
}

@Composable
private fun InsightStat(label: String, value: String, hint: String, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.22f else 0.48f))
            .border(1.dp, palette.rim.copy(alpha = 0.5f), RoundedCornerShape(18.dp))
            .padding(horizontal = 10.dp, vertical = 9.dp),
    ) {
        Text(label.uppercase(), style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp), color = palette.muted, maxLines = 1)
        Spacer(Modifier.height(3.dp))
        Text(value, style = MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, fontFeatureSettings = "tnum"), color = palette.ink, maxLines = 1)
        Text(hint, style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp), color = palette.muted, maxLines = 1)
    }
}

@Composable
private fun ActivityCard(
    entry: ActivityEntry,
    onPreview: () -> Unit,
    onShare: () -> Unit,
    onOpenWith: () -> Unit,
    onRunAgain: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val outputExists = entry.outputPath != null && File(entry.outputPath).isFile
    val accent = ToolCatalog.get(entry.toolId)?.let { tool ->
        val bases = listOf(palette.olive, palette.sky, palette.apricot, palette.lilac)
        bases[(tool.vizSeed + tool.category.length) % bases.size]
    } ?: palette.olive
    val duration = when {
        entry.durationMs <= 0 -> null
        entry.durationMs < 1000 -> "${entry.durationMs} ms"
        entry.durationMs < 60_000 -> String.format(Locale.US, "%.1f s", entry.durationMs / 1000.0)
        else -> "${entry.durationMs / 60_000}m ${(entry.durationMs % 60_000) / 1000}s"
    }
    val statusColor = when {
        entry.failed -> palette.danger
        entry.isCloud -> palette.apricot
        else -> palette.positive
    }
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        tint = if (entry.failed) palette.danger.copy(alpha = 0.06f) else accent.copy(alpha = if (palette.dark) 0.10f else 0.07f),
        contentPadding = PaddingValues(13.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                Box(Modifier.size(42.dp)) {
                    if (outputExists && !entry.failed) {
                        com.fileora.studio.ui.components.FilePreviewThumb(
                            path = entry.outputPath.orEmpty(),
                            name = entry.outputName ?: "output.pdf",
                            modifier = Modifier.fillMaxSize(),
                            maxWidth = 160,
                        )
                    } else {
                        FileTypeBadge(entry.outputName ?: entry.toolName, size = 42)
                    }
                }
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(entry.toolName, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        Box(Modifier.size(6.dp).background(statusColor, CircleShape))
                    }
                    Text(
                        entry.outputName ?: entry.message.ifBlank { if (entry.failed) "Run failed" else "Completed" },
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp),
                        color = if (entry.failed) palette.danger else palette.inkSoft,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(3.dp))
                    Text(
                        buildString {
                            append(formatActivityTime(entry.timestamp))
                            if (duration != null) append(" · $duration")
                            if (!entry.failed && entry.outputBytes > 0) append(" · ${formatBytes(entry.outputBytes)}")
                        },
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                        color = palette.muted,
                        maxLines = 1,
                    )
                }
                GlassPill(
                    text = if (entry.isCloud) "Cloud" else "On-device",
                    selected = entry.isCloud,
                    accent = if (entry.failed) palette.danger else null,
                    contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp),
                    leading = {
                        Icon(
                            if (entry.isCloud) Icons.Outlined.Cloud else Icons.Outlined.PhoneAndroid,
                            null,
                            tint = if (entry.isCloud) Color(0xFF15200F) else palette.muted,
                            modifier = Modifier.size(13.dp),
                        )
                    },
                )
            }
            if (entry.inputNames.isNotEmpty() && !entry.failed) {
                Text(
                    "From ${entry.inputNames.joinToString(", ") { it.take(26) }}",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp),
                    color = palette.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (outputExists && !entry.failed) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    GlassPill(
                        text = "Preview",
                        leading = { Icon(Icons.Outlined.Visibility, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onPreview,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    )
                    GlassPill(
                        text = "Share",
                        leading = { Icon(Icons.Outlined.Share, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onShare,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    )
                    GlassPill(
                        text = "Open",
                        leading = { Icon(Icons.Outlined.OpenInNew, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onOpenWith,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    if (entry.failed && entry.message.isNotBlank()) {
                        Text(
                            entry.message,
                            style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                            color = palette.muted,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    GlassPill(
                        text = if (entry.failed) "Try again" else "Run again",
                        leading = { Icon(Icons.Outlined.Refresh, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = onRunAgain,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }
}

private fun formatActivityTime(timestamp: Long): String {
    val now = Calendar.getInstance()
    val then = Calendar.getInstance().apply { timeInMillis = timestamp }
    val sameDay = now.get(Calendar.YEAR) == then.get(Calendar.YEAR) &&
        now.get(Calendar.DAY_OF_YEAR) == then.get(Calendar.DAY_OF_YEAR)
    val format = if (sameDay) "HH:mm" else "d MMM · HH:mm"
    return SimpleDateFormat(format, Locale.getDefault()).format(Date(timestamp))
}
