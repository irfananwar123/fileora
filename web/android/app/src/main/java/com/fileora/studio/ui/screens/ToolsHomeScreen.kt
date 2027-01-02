package com.fileora.studio.ui.screens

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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowForward
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.ActivityEntry
import com.fileora.studio.data.AppState
import com.fileora.studio.data.ImportedFile
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.data.ToolSpec
import com.fileora.studio.ui.components.ArcGauge
import com.fileora.studio.ui.components.AvatarBadge
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.PlanPill
import com.fileora.studio.ui.components.SectionHeading
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.components.ToolVisualization
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.components.rememberDocumentScanner
import com.fileora.studio.ui.components.toolAcceptsExt
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import kotlinx.coroutines.launch
import java.util.Calendar
import kotlin.math.roundToInt

private data class HomeFilter(val id: String, val label: String)

private val HOME_FILTERS = listOf(
    HomeFilter("all", "For you"),
    HomeFilter("pdf", "PDF"),
    HomeFilter("image", "Image"),
    HomeFilter("office", "Office"),
    HomeFilter("secure", "Secure"),
    HomeFilter("offline", "Offline"),
)

@Composable
fun ToolsHomeScreen(vm: FileoraViewModel, state: AppState) {
    val palette = FileoraTheme.colors
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var selectedFilter by rememberSaveable { mutableStateOf("all") }
    val user = state.user
    val effectiveTier = user?.effectiveTier ?: com.fileora.studio.data.PlanTier.FREE

    val tools = remember(selectedFilter, state.pinned, state.recent) {
        toolsForFilter(selectedFilter, state)
    }
    val blocks = remember(tools) { tools.chunked(3) }

    val scanDocument = rememberDocumentScanner(
        onScanned = { items ->
            val first = items.firstOrNull()
            if (first != null) {
                haptics.confirm()
                vm.openTool("scan-enhance", items.map { it.uri })
            }
        },
        onError = { message ->
            haptics.reject()
            vm.message = message
        },
    )

    val pickPdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                val imported = vm.repository.importUri(uri, mime = "application/pdf", preferredName = null)
                if (imported != null) {
                    vm.repository.addInboxFiles(listOf(imported))
                    haptics.confirm()
                    vm.message = "${imported.name} is ready in your inbox. Pick a tool below."
                } else {
                    haptics.reject()
                    vm.message = "That PDF couldn't be opened. Try picking it again."
                }
            }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 132.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item(key = "header") {
            HomeHeader(
                state = state,
                onSearch = { vm.openAllTools(focusSearch = true) },
                onAllTools = { vm.openAllTools() },
                onHistory = { vm.openHistory() },
                onPlan = { vm.openPricing() },
                onPurgeShield = {
                    if (state.serverClean) {
                        haptics.confirm()
                        vm.message = "0-Byte Server Purge Shield is active — nothing is stored on the server."
                    } else {
                        vm.openFiles()
                    }
                },
            )
        }

        item(key = "hero") {
            QuickScanHero(
                state = state,
                onScan = { haptics.tap(); scanDocument() },
                onPickPdf = { haptics.tap(); pickPdf.launch(arrayOf("application/pdf")) },
            )
        }

        if (state.inbox.isNotEmpty()) {
            item(key = "inbox") {
                InboxSection(
                    vm = vm,
                    items = state.inbox,
                )
            }
        }

        if (state.activity.isNotEmpty()) {
            item(key = "recent-activity") {
                RecentActivityStrip(
                    activity = state.activity,
                    onOpenAll = { vm.openHistory() },
                )
            }
        }

        item(key = "filters") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("SMART FILTERS", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                    Text("${ToolCatalog.tools.size} tools · native", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(HOME_FILTERS, key = { it.id }) { filter ->
                        GlassPill(
                            text = filter.label,
                            selected = selectedFilter == filter.id,
                            onClick = { selectedFilter = filter.id },
                        )
                    }
                }
            }
        }

        item(key = "tools-heading") {
            SectionHeading(
                eyebrow = when (selectedFilter) {
                    "all" -> "YOUR SHORTCUTS"
                    "pdf" -> "PDF WORKSPACE"
                    "image" -> "IMAGE LAB"
                    "office" -> "OFFICE & DATA"
                    "secure" -> "SECURE & SIGN"
                    else -> "WORKS WITHOUT INTERNET"
                },
                title = when (selectedFilter) {
                    "all" -> "Pick up where you left off"
                    "pdf" -> "Shape any PDF"
                    "image" -> "Convert and polish images"
                    "office" -> "Documents, slides & sheets"
                    "secure" -> "Protect, redact and verify"
                    else -> "Private by design"
                },
                trailing = {
                    GlassPill(
                        text = "All tools",
                        leading = { Icon(Icons.Outlined.GridView, null, tint = palette.inkSoft, modifier = Modifier.size(14.dp)) },
                        onClick = { vm.openAllTools(category = if (selectedFilter == "all") "all" else selectedFilter) },
                    )
                },
            )
        }

        items(blocks.size, key = { "bento-block-$selectedFilter-$it" }) { blockIndex ->
            BentoBlock(
                tools = blocks[blockIndex],
                blockIndex = blockIndex,
                state = state,
                effectiveTier = effectiveTier,
                onOpen = { tool -> vm.openTool(tool.id) },
                onPin = { tool ->
                    haptics.tick()
                    vm.repository.setPinned(tool.id)
                },
            )
        }

        if (selectedFilter == "all" && tools.isNotEmpty()) {
            item(key = "all-tools-cta") {
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(26.dp),
                    tint = palette.sky.copy(alpha = 0.10f),
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 16.dp),
                    onClick = { vm.openAllTools() },
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text("Explore all ${ToolCatalog.tools.size} tools A–Z", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                            Text("Organize, optimize, convert, secure, edit, image and office tools in one searchable drawer.", style = MaterialTheme.typography.bodySmall, color = palette.muted)
                        }
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(palette.ink.copy(alpha = 0.08f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.ArrowForward, null, tint = palette.ink, modifier = Modifier.size(19.dp))
                        }
                    }
                }
            }
        }

        item(key = "footer-space") {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                Text(
                    "All local tools run on-device. Cloud tools upload only when you tap Run.",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = palette.muted,
                )
            }
        }
    }

}

@Composable
private fun HomeHeader(
    state: AppState,
    onSearch: () -> Unit,
    onAllTools: () -> Unit,
    onHistory: () -> Unit,
    onPlan: () -> Unit,
    onPurgeShield: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val user = state.user
    val greeting = remember {
        when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
            in 5..11 -> "Good morning"
            in 12..16 -> "Good afternoon"
            else -> "Good evening"
        }
    }
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        contentPadding = PaddingValues(12.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                AvatarBadge(user?.name ?: "Guest")
                Column(Modifier.weight(1f)) {
                    Text(
                        "$greeting, ${user?.name?.substringBefore(' ')?.ifBlank { "Guest" } ?: "Guest"}",
                        style = MaterialTheme.typography.titleMedium,
                        color = palette.ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        if (user?.isGuest != false) "Free offline workspace" else user.email.ifBlank { "Signed in" },
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                        color = palette.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                CircleIconButton(Icons.Outlined.History, "Activity and insights", onHistory, size = 40)
                CircleIconButton(Icons.Outlined.Search, "Search tools", onSearch, size = 40)
                CircleIconButton(Icons.Outlined.GridView, "All tools", onAllTools, size = 40)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PlanPill(user = user, onClick = onPlan)
                Spacer(Modifier.weight(1f))
                GlassPill(
                    text = if (state.serverClean) "0-byte server purge" else "${formatBytes(state.serverPendingBytes)} on server",
                    selected = !state.serverClean,
                    accent = if (state.serverClean) null else palette.apricot,
                    leading = {
                        Icon(
                            if (state.serverClean) Icons.Rounded.VerifiedUser else Icons.Outlined.CloudDone,
                            null,
                            tint = if (state.serverClean) palette.positive else Color(0xFF3A2410),
                            modifier = Modifier.size(15.dp),
                        )
                    },
                    onClick = onPurgeShield,
                    contentPadding = PaddingValues(horizontal = 11.dp, vertical = 7.dp),
                )
            }
        }
    }
}

@Composable
private fun QuickScanHero(state: AppState, onScan: () -> Unit, onPickPdf: () -> Unit) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(32.dp),
        tint = palette.olive.copy(alpha = 0.10f),
        contentPadding = PaddingValues(18.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("QUICK SCAN & DROP", style = MaterialTheme.typography.labelSmall, color = palette.muted, letterSpacing = 1.2.sp)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "Drop it.\nFix it. Done.",
                        style = MaterialTheme.typography.headlineLarge.copy(fontSize = 28.sp, lineHeight = 30.sp),
                        color = palette.ink,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Scan with the native camera or pick a PDF. Files stay on this phone unless you choose the secure cloud.",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                    )
                }
                ArcGauge(
                    progress = state.storagePercent,
                    modifier = Modifier.size(124.dp),
                    color = palette.olive,
                    strokeWidth = 11.dp,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            "${(state.storagePercent * 100).roundToInt()}%",
                            style = MaterialTheme.typography.headlineLarge.copy(fontSize = 28.sp, fontFeatureSettings = "tnum"),
                            color = palette.ink,
                        )
                        Text("space used", style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp), color = palette.muted)
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                MiniMetric(
                    label = "Files kept",
                    value = state.fileCount.toString(),
                    hint = "in Fileora",
                    modifier = Modifier.weight(1f),
                )
                MiniMetric(
                    label = "Free space",
                    value = formatBytes(state.storageFreeBytes).substringBefore(' '),
                    hint = formatBytes(state.storageFreeBytes).substringAfter(' ', "free") + " free",
                    modifier = Modifier.weight(1f),
                )
                MiniMetric(
                    label = "Inbox",
                    value = state.inbox.size.toString(),
                    hint = "ready to process",
                    modifier = Modifier.weight(1f),
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                AccentButton(
                    text = "Scan Document",
                    onClick = onScan,
                    leading = { Text("📷", fontSize = 18.sp) },
                    modifier = Modifier.weight(1f),
                )
                GlassCard(
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(22.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 14.dp),
                    onClick = onPickPdf,
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Text("📄", fontSize = 17.sp)
                        Spacer(Modifier.width(7.dp))
                        Text("Pick PDF", style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1)
                    }
                }
            }
        }
    }
}

@Composable
private fun MiniMetric(label: String, value: String, hint: String, modifier: Modifier = Modifier) {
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
        Text(value, style = MaterialTheme.typography.titleLarge.copy(fontSize = 19.sp, fontFeatureSettings = "tnum"), color = palette.ink, maxLines = 1)
        Text(hint, style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp), color = palette.muted, maxLines = 1)
    }
}

@Composable
private fun InboxSection(vm: FileoraViewModel, items: List<ImportedFile>) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        tint = palette.sky.copy(alpha = 0.10f),
        contentPadding = PaddingValues(15.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(palette.sky.copy(alpha = 0.30f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.CloudDone, null, tint = palette.ink, modifier = Modifier.size(18.dp))
                }
                Column(Modifier.weight(1f)) {
                    Text("Ready to process", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                    Text("${items.size} file${if (items.size == 1) "" else "s"} in your inbox", style = MaterialTheme.typography.bodySmall, color = palette.muted)
                }
                GlassPill(text = "Clear", onClick = { vm.repository.clearInbox() })
            }
            items.forEach { item ->
                val suggestions = remember(item.uri) {
                    ToolCatalog.suggestForExtensions(setOf(item.extension)).take(5)
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.20f else 0.46f))
                        .border(1.dp, palette.rim.copy(alpha = 0.45f), RoundedCornerShape(20.dp))
                        .padding(11.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FileTypeBadge(item.name, size = 36)
                        Column(Modifier.weight(1f)) {
                            Text(item.name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(formatBytes(item.sizeBytes), style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = palette.muted)
                        }
                        CircleIconButton(Icons.Outlined.Cancel, "Remove ${item.name}", { vm.repository.removeInboxFile(item) }, size = 32)
                    }
                    if (suggestions.isNotEmpty()) {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            items(suggestions, key = { it.id }) { tool ->
                                GlassPill(
                                    text = tool.name,
                                    onClick = { vm.openTool(tool.id, listOf(item.uri)) },
                                    leading = {
                                        Box(
                                            Modifier
                                                .size(6.dp)
                                                .background(
                                                    when (tool.tier) {
                                                        com.fileora.studio.data.PlanTier.FREE -> palette.olive
                                                        com.fileora.studio.data.PlanTier.STARTER_3 -> palette.sky
                                                        com.fileora.studio.data.PlanTier.PLUS_5 -> palette.apricot
                                                        com.fileora.studio.data.PlanTier.PRO_10 -> palette.lilac
                                                    },
                                                    CircleShape,
                                                )
                                        )
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RecentActivityStrip(activity: List<ActivityEntry>, onOpenAll: () -> Unit) {
    val palette = FileoraTheme.colors
    val localCount = activity.count { !it.isCloud && !it.failed }
    val cloudCount = activity.count { it.isCloud && !it.failed }
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        tint = palette.lilac.copy(alpha = 0.08f),
        contentPadding = PaddingValues(15.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(palette.lilac.copy(alpha = 0.26f))
                        .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.History, null, tint = palette.ink, modifier = Modifier.size(18.dp))
                }
                Column(Modifier.weight(1f)) {
                    Text("Recent activity", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                    Text(
                        "$localCount on-device · $cloudCount cloud run${if (cloudCount == 1) "" else "s"}",
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                        color = palette.muted,
                    )
                }
                GlassPill(
                    text = "Insights",
                    onClick = onOpenAll,
                    leading = { Icon(Icons.Outlined.ArrowForward, null, tint = palette.inkSoft, modifier = Modifier.size(13.dp)) },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                )
            }
            activity.take(2).forEach { entry ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.18f else 0.42f))
                        .border(1.dp, palette.rim.copy(alpha = 0.42f), RoundedCornerShape(18.dp))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    FileTypeBadge(entry.outputName ?: entry.toolName, size = 32)
                    Column(Modifier.weight(1f)) {
                        Text(
                            entry.toolName,
                            style = MaterialTheme.typography.titleSmall.copy(fontSize = 13.sp),
                            color = palette.ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            buildString {
                                append(com.fileora.studio.ui.components.formatDate(entry.timestamp))
                                if (!entry.failed && entry.outputBytes > 0) append(" · ${formatBytes(entry.outputBytes)}")
                            },
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                            color = palette.muted,
                            maxLines = 1,
                        )
                    }
                    Text(
                        if (entry.failed) "Failed" else if (entry.isCloud) "Cloud" else "Local",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp),
                        color = when {
                            entry.failed -> palette.danger
                            entry.isCloud -> palette.warning
                            else -> palette.positive
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun BentoBlock(
    tools: List<ToolSpec>,
    blockIndex: Int,
    state: AppState,
    effectiveTier: com.fileora.studio.data.PlanTier,
    onOpen: (ToolSpec) -> Unit,
    onPin: (ToolSpec) -> Unit,
) {
    if (tools.isEmpty()) return
    val pinned = state.pinned.toSet()
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (blockIndex % 2 == 0) {
            HomeToolCard(
                tool = tools[0],
                pinned = tools[0].id in pinned,
                locked = tools[0].tier.rank > effectiveTier.rank,
                onOpen = { onOpen(tools[0]) },
                onPin = { onPin(tools[0]) },
                modifier = Modifier.fillMaxWidth().height(158.dp),
                wide = true,
            )
            if (tools.size > 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                    HomeToolCard(
                        tool = tools[1],
                        pinned = tools[1].id in pinned,
                        locked = tools[1].tier.rank > effectiveTier.rank,
                        onOpen = { onOpen(tools[1]) },
                        onPin = { onPin(tools[1]) },
                        modifier = Modifier.weight(1f).height(202.dp),
                    )
                    if (tools.size > 2) {
                        HomeToolCard(
                            tool = tools[2],
                            pinned = tools[2].id in pinned,
                            locked = tools[2].tier.rank > effectiveTier.rank,
                            onOpen = { onOpen(tools[2]) },
                            onPin = { onPin(tools[2]) },
                            modifier = Modifier.weight(1f).height(202.dp),
                        )
                    } else {
                        Spacer(Modifier.weight(1f))
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                HomeToolCard(
                    tool = tools[0],
                    pinned = tools[0].id in pinned,
                    locked = tools[0].tier.rank > effectiveTier.rank,
                    onOpen = { onOpen(tools[0]) },
                    onPin = { onPin(tools[0]) },
                    modifier = Modifier.weight(1.18f).height(206.dp),
                )
                if (tools.size > 1) {
                    HomeToolCard(
                        tool = tools[1],
                        pinned = tools[1].id in pinned,
                        locked = tools[1].tier.rank > effectiveTier.rank,
                        onOpen = { onOpen(tools[1]) },
                        onPin = { onPin(tools[1]) },
                        modifier = Modifier.weight(0.82f).height(206.dp),
                    )
                } else {
                    Spacer(Modifier.weight(0.82f))
                }
            }
            if (tools.size > 2) {
                HomeToolCard(
                    tool = tools[2],
                    pinned = tools[2].id in pinned,
                    locked = tools[2].tier.rank > effectiveTier.rank,
                    onOpen = { onOpen(tools[2]) },
                    onPin = { onPin(tools[2]) },
                    modifier = Modifier.fillMaxWidth().height(146.dp),
                    wide = true,
                )
            }
        }
    }
}

@Composable
private fun HomeToolCard(
    tool: ToolSpec,
    pinned: Boolean,
    locked: Boolean,
    onOpen: () -> Unit,
    onPin: () -> Unit,
    modifier: Modifier = Modifier,
    wide: Boolean = false,
) {
    val palette = FileoraTheme.colors
    val accent = com.fileora.studio.ui.components.vizAccent(tool)
    GlassCard(
        modifier = modifier,
        shape = RoundedCornerShape(28.dp),
        tint = accent.copy(alpha = if (palette.dark) 0.14f else 0.10f),
        contentPadding = PaddingValues(15.dp),
        onClick = onOpen,
        onClickLabel = "Open ${tool.name}",
    ) {
        if (wide) {
            Row(
                modifier = Modifier.fillMaxSize(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        TierBadge(tool.tier, compact = true)
                        if (locked) {
                            Icon(Icons.Outlined.Lock, "Needs higher plan", tint = palette.muted, modifier = Modifier.size(13.dp))
                        }
                        Box(Modifier.weight(1f))
                        PinToggle(pinned = pinned, accent = accent, onToggle = onPin)
                    }
                    Spacer(Modifier.height(5.dp))
                    Text(
                        tool.name,
                        style = MaterialTheme.typography.titleLarge.copy(fontSize = 18.sp),
                        color = palette.ink,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(3.dp))
                    Text(
                        tool.description,
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.5.sp, lineHeight = 16.sp),
                        color = palette.muted,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            if (locked) "Unlock with ${tool.tier.label}" else "Open tool",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (locked) palette.muted else palette.inkSoft,
                        )
                        Icon(Icons.Outlined.ArrowForward, null, tint = palette.muted, modifier = Modifier.size(13.dp))
                    }
                }
                Box(Modifier.width(124.dp).height(104.dp)) {
                    ToolVisualization(tool, Modifier.fillMaxSize())
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                    Box(Modifier.weight(1f).height(78.dp)) {
                        ToolVisualization(tool, Modifier.fillMaxSize())
                    }
                    PinToggle(pinned = pinned, accent = accent, onToggle = onPin)
                }
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TierBadge(tool.tier, compact = true)
                    if (locked) {
                        Icon(Icons.Outlined.Lock, "Needs higher plan", tint = palette.muted, modifier = Modifier.size(12.dp))
                    }
                }
                Spacer(Modifier.height(5.dp))
                Text(
                    tool.name,
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.5.sp, lineHeight = 19.sp),
                    color = palette.ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                val formats = tool.accept.take(2).joinToString(" · ") { it.trimStart('.').uppercase() }
                Text(
                    if (tool.output.isNotBlank()) "$formats → ${tool.output.trimStart('.').uppercase()}" else formats,
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp, letterSpacing = 0.4.sp),
                    color = palette.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun PinToggle(pinned: Boolean, accent: Color, onToggle: () -> Unit) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    Box(
        modifier = Modifier
            .size(30.dp)
            .clip(CircleShape)
            .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.28f else 0.55f))
            .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) {
                haptics.tick()
                onToggle()
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = if (pinned) Icons.Rounded.PushPin else Icons.Outlined.PushPin,
            contentDescription = if (pinned) "Unpin tool" else "Pin tool",
            tint = if (pinned) accent else palette.muted,
            modifier = Modifier.size(15.dp).rotate(if (pinned) 0f else 35f),
        )
    }
}

private fun toolsForFilter(filter: String, state: AppState): List<ToolSpec> {
    val all = ToolCatalog.tools
    return when (filter) {
        "pdf" -> all.filter { tool ->
            tool.accept.any { it.equals(".pdf", true) } || tool.id.contains("pdf") || tool.output.equals(".pdf", true)
        }.sortedWith(compareByDescending<ToolSpec> { it.popular }.thenBy { it.name }).take(12)
        "image" -> all.filter { tool ->
            tool.accept.any { ext -> listOf(".jpg", ".jpeg", ".png", ".webp").any { it.equals(ext, true) } }
        }.sortedWith(compareByDescending<ToolSpec> { it.popular }.thenBy { it.name }).take(12)
        "office" -> all.filter { tool ->
            tool.category == "office" || tool.accept.any { ext -> listOf(".docx", ".pptx", ".xlsx", ".csv").any { it.equals(ext, true) } }
        }.sortedWith(compareByDescending<ToolSpec> { it.popular }.thenBy { it.name }).take(12)
        "secure" -> all.filter { tool ->
            tool.category == "security" || listOf(
                "protect", "unlock", "redact", "watermark", "bates", "verify", "stamp", "flatten", "clean", "sign", "password"
            ).any { tool.id.contains(it) }
        }.sortedWith(compareByDescending<ToolSpec> { it.popular }.thenBy { it.name }).take(12)
        "offline" -> all.filter { it.offline }.sortedWith(compareByDescending<ToolSpec> { it.popular }.thenBy { it.name }).take(12)
        else -> {
            val curated = buildList {
                state.pinned.forEach { id -> ToolCatalog.get(id)?.let { add(it) } }
                state.recent.take(3).forEach { id -> ToolCatalog.get(id)?.let { add(it) } }
                ToolCatalog.popular().forEach { add(it) }
                ToolCatalog.quick().forEach { add(it) }
                all.forEach { add(it) }
            }
            curated.distinctBy { it.id }.take(10)
        }
    }
}
