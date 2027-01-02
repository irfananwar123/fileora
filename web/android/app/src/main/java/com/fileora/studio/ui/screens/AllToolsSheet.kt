package com.fileora.studio.ui.screens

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.PlanTier
import com.fileora.studio.data.ToolCatalog
import com.fileora.studio.data.ToolSpec
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.SheetHandle
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.components.vizAccent
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.GlassTextField
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AllToolsBottomSheet(
    vm: FileoraViewModel,
    state: AppState,
    onDismiss: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val focusRequester = remember { FocusRequester() }
    var tierFilter by rememberSaveable { mutableStateOf<PlanTier?>(null) }

    LaunchedEffect(Unit) {
        if (vm.allToolsFocusSearch) {
            delay(340)
            runCatching { focusRequester.requestFocus() }
        }
    }

    val categoryIds = remember { ToolCatalog.categories.map { it.id }.toSet() }
    val resolvedCategory = if (vm.allToolsCategory in categoryIds) vm.allToolsCategory else "all"
    val query = vm.allToolsQuery
    val effectiveTier = state.user?.effectiveTier ?: PlanTier.FREE

    val filtered = remember(query, resolvedCategory, tierFilter) {
        ToolCatalog.search(query, resolvedCategory, tierFilter)
    }
    val showQuickSections = query.isBlank() && resolvedCategory == "all" && tierFilter == null
    val pinnedTools = remember(state.pinned) { state.pinned.mapNotNull { ToolCatalog.get(it) } }
    val recentTools = remember(state.recent) { state.recent.mapNotNull { ToolCatalog.get(it) } }

    val letters = remember(filtered) {
        filtered.groupBy { it.name.trim().firstOrNull()?.uppercaseChar() ?: '#' }
            .toSortedMap()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = Color.Transparent,
        scrimColor = Color.Black.copy(alpha = 0.45f),
        dragHandle = null,
        tonalElevation = 0.dp,
        modifier = Modifier.imePadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.94f)
                .clip(RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp))
                .background(Brush.verticalGradient(listOf(palette.bgTop, palette.bgBottom)))
                .border(1.dp, palette.rim.copy(alpha = 0.7f), RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp)),
        ) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { SheetHandle() }

            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text("All tools", style = MaterialTheme.typography.headlineMedium, color = palette.ink)
                    Text(
                        "${ToolCatalog.tools.size} native tools · A–Z",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                    )
                }
                CircleIconButton(Icons.Outlined.Close, "Close all tools", onDismiss, size = 40)
            }

            Spacer(Modifier.height(14.dp))
            GlassTextField(
                value = query,
                onValueChange = { vm.allToolsQuery = it },
                placeholder = "Search 88 tools — merge, OCR, sign, compress…",
                leading = { Icon(Icons.Outlined.Search, null, tint = palette.muted, modifier = Modifier.size(20.dp)) },
                trailing = {
                    if (query.isNotBlank()) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(CircleShape)
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                ) { vm.allToolsQuery = "" },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.Close, "Clear search", tint = palette.muted, modifier = Modifier.size(17.dp))
                        }
                    }
                },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                focusRequester = focusRequester,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            )

            Spacer(Modifier.height(10.dp))
            LazyRow(
                contentPadding = PaddingValues(horizontal = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(ToolCatalog.categories, key = { it.id }) { category ->
                    GlassPill(
                        text = category.label,
                        selected = resolvedCategory == category.id,
                        onClick = { vm.allToolsCategory = category.id },
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            LazyRow(
                contentPadding = PaddingValues(horizontal = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                item(key = "tier-all") {
                    GlassPill(
                        text = "All tiers",
                        selected = tierFilter == null,
                        onClick = { tierFilter = null },
                    )
                }
                items(listOf(PlanTier.FREE, PlanTier.STARTER_3, PlanTier.PLUS_5, PlanTier.PRO_10), key = { it.name }) { tier ->
                    GlassPill(
                        text = tier.label,
                        selected = tierFilter == tier,
                        onClick = { tierFilter = if (tierFilter == tier) null else tier },
                        leading = {
                            Box(
                                Modifier
                                    .size(7.dp)
                                    .background(
                                        when (tier) {
                                            PlanTier.FREE -> palette.olive
                                            PlanTier.STARTER_3 -> palette.sky
                                            PlanTier.PLUS_5 -> palette.apricot
                                            PlanTier.PRO_10 -> palette.lilac
                                        },
                                        CircleShape,
                                    )
                            )
                        },
                    )
                }
            }

            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 22.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    when {
                        query.isNotBlank() -> "SEARCH RESULTS"
                        resolvedCategory != "all" -> ToolCatalog.categoryLabel(resolvedCategory).uppercase()
                        else -> "ALL TOOLS · A–Z"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.muted,
                )
                Text(
                    "${filtered.size} shown",
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.muted,
                )
            }
            Spacer(Modifier.height(8.dp))

            LazyColumn(
                modifier = Modifier.fillMaxWidth().weight(1f),
                contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 22.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (showQuickSections && pinnedTools.isNotEmpty()) {
                    item(key = "pinned-header") { ListSectionHeader("PINNED", pinnedTools.size) }
                    items(pinnedTools, key = { "pin-${it.id}" }) { tool ->
                        ToolExplorerRow(
                            tool = tool,
                            pinned = true,
                            locked = tool.tier.rank > effectiveTier.rank,
                            onOpen = { vm.openTool(tool.id) },
                            onPin = { vm.repository.setPinned(tool.id) },
                        )
                    }
                    item(key = "pinned-space") { Spacer(Modifier.height(4.dp)) }
                }

                if (showQuickSections && recentTools.isNotEmpty()) {
                    item(key = "recent-header") { ListSectionHeader("RECENTLY USED", recentTools.size) }
                    items(recentTools.take(5), key = { "recent-${it.id}" }) { tool ->
                        ToolExplorerRow(
                            tool = tool,
                            pinned = tool.id in state.pinned,
                            locked = tool.tier.rank > effectiveTier.rank,
                            onOpen = { vm.openTool(tool.id) },
                            onPin = { vm.repository.setPinned(tool.id) },
                        )
                    }
                    item(key = "recent-space") { Spacer(Modifier.height(4.dp)) }
                }

                if (showQuickSections) {
                    item(key = "all-header") { ListSectionHeader("ALL TOOLS A–Z", filtered.size) }
                }

                if (filtered.isEmpty()) {
                    item(key = "empty") {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text("No tools match that search", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                            Text(
                                "Try a shorter word, clear the tier filter, or pick another category.",
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.muted,
                            )
                            GlassPill(
                                text = "Clear filters",
                                onClick = {
                                    vm.allToolsQuery = ""
                                    vm.allToolsCategory = "all"
                                    tierFilter = null
                                },
                            )
                        }
                    }
                }

                letters.forEach { (letter, group) ->
                    item(key = "letter-$letter") {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 2.dp, start = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(9.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(26.dp)
                                    .clip(CircleShape)
                                    .background(palette.olive.copy(alpha = 0.25f))
                                    .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text("$letter", style = MaterialTheme.typography.labelMedium, color = palette.ink)
                            }
                            Box(Modifier.weight(1f).height(1.dp).background(palette.hairline))
                            Text("${group.size}", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                        }
                    }
                    itemsIndexed(group, key = { _, tool -> "tool-${tool.id}" }) { _, tool ->
                        ToolExplorerRow(
                            tool = tool,
                            pinned = tool.id in state.pinned,
                            locked = tool.tier.rank > effectiveTier.rank,
                            onOpen = { vm.openTool(tool.id) },
                            onPin = { vm.repository.setPinned(tool.id) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ListSectionHeader(label: String, count: Int) {
    val palette = FileoraTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp, start = 2.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = palette.muted, letterSpacing = 1.1.sp)
        Text("$count", style = MaterialTheme.typography.labelSmall, color = palette.muted)
    }
}

@Composable
private fun ToolExplorerRow(
    tool: ToolSpec,
    pinned: Boolean,
    locked: Boolean,
    onOpen: () -> Unit,
    onPin: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val accent = vizAccent(tool)
    val shape = RoundedCornerShape(20.dp)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(palette.glassTop.copy(alpha = if (palette.dark) 0.22f else 0.50f))
            .border(1.dp, palette.rim.copy(alpha = 0.5f), shape)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) {
                haptics.tap()
                onOpen()
            }
            .padding(horizontal = 11.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        FileTypeBadge(tool.accept.firstOrNull() ?: ".pdf", size = 38)
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    tool.name,
                    style = MaterialTheme.typography.titleSmall,
                    color = palette.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (locked) {
                    Icon(Icons.Outlined.Lock, "Needs higher plan", tint = palette.muted, modifier = Modifier.size(12.dp))
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(
                tool.description,
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp, lineHeight = 15.sp),
                color = palette.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                TierBadge(tool.tier, compact = true)
                Text(
                    if (tool.offline) "ON-DEVICE" else "CLOUD",
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.sp, letterSpacing = 0.6.sp),
                    color = palette.muted,
                )
            }
        }
        Box(
            modifier = Modifier
                .size(34.dp)
                .clip(CircleShape)
                .background(accent.copy(alpha = 0.20f))
                .border(1.dp, palette.rim.copy(alpha = 0.5f), CircleShape)
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                ) {
                    haptics.tick()
                    onPin()
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = if (pinned) Icons.Rounded.PushPin else Icons.Outlined.PushPin,
                contentDescription = if (pinned) "Unpin ${tool.name}" else "Pin ${tool.name}",
                tint = if (pinned) accent else palette.muted,
                modifier = Modifier.size(16.dp).rotate(if (pinned) 0f else 35f),
            )
        }
    }
}
