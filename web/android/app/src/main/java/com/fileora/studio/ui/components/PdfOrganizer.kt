package com.fileora.studio.ui.components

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ArrowForward
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.RotateRight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.rememberHaptics

private fun parseOrganizerOrder(spec: String, pageCount: Int): List<Int> {
    if (spec.isBlank()) return (1..pageCount).toList()
    val parsed = spec.split(',').mapNotNull { it.trim().toIntOrNull() }.filter { it in 1..pageCount }
    return if (parsed.isEmpty()) (1..pageCount).toList() else parsed
}

private fun parseOrganizerRotations(spec: String): Map<Int, Int> {
    if (spec.isBlank()) return emptyMap()
    return spec.split(',').mapNotNull { part ->
        val bits = part.split(':', limit = 2)
        val page = bits.getOrNull(0)?.trim()?.toIntOrNull()
        val deg = bits.getOrNull(1)?.trim()?.toIntOrNull()
        if (page != null && deg != null) page to (((deg % 360) + 360) % 360) else null
    }.filter { it.second != 0 }.toMap()
}

private fun formatOrganizerRotations(map: Map<Int, Int>): String =
    map.filterValues { ((it % 360) + 360) % 360 != 0 }
        .toSortedMap()
        .entries
        .joinToString(",") { "${it.key}:${((it.value % 360) + 360) % 360}" }

/**
 * Visual page organizer: real PDF page thumbnails with reorder, 90° rotation
 * and remove controls. Writes an explicit source order + rotation map that the
 * on-device engine consumes to build the organized PDF.
 */
@Composable
fun PdfPageOrganizer(
    pdfPath: String,
    orderSpec: String,
    rotationsSpec: String,
    onOrderChange: (String) -> Unit,
    onRotationsChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val pageCount = rememberPdfPageCount(pdfPath)
    if (pageCount <= 0) return
    val order = remember(orderSpec, pageCount) { parseOrganizerOrder(orderSpec, pageCount) }
    val rotations = remember(rotationsSpec) { parseOrganizerRotations(rotationsSpec) }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    "VISUAL PAGE ORGANIZER",
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.muted,
                    letterSpacing = 0.9.sp,
                )
                Text(
                    "${order.size} of $pageCount page${if (pageCount == 1) "" else "s"} in output",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = palette.inkSoft,
                )
            }
            GlassPill(
                text = "Reset",
                onClick = {
                    haptics.tick()
                    onOrderChange("")
                    onRotationsChange("")
                },
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 5.dp),
            )
        }

        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(order, key = { _, page -> page }) { index, page ->
                val rotation = rotations[page] ?: 0
                val shape = RoundedCornerShape(18.dp)
                Column(
                    modifier = Modifier
                        .width(132.dp)
                        .clip(shape)
                        .background(palette.glassTop.copy(alpha = if (palette.dark) 0.20f else 0.52f))
                        .border(1.dp, palette.rim.copy(alpha = 0.55f), shape)
                        .padding(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(146.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .graphicsLayer(rotationZ = rotation.toFloat()),
                        ) {
                            FilePreviewThumb(
                                path = pdfPath,
                                name = "page.pdf",
                                pageIndex = page - 1,
                                maxWidth = 220,
                                corner = 12,
                                modifier = Modifier.fillMaxSize(),
                            )
                        }
                        // Output position chip
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(4.dp)
                                .clip(CircleShape)
                                .background(palette.bgTop.copy(alpha = 0.84f))
                                .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape)
                                .padding(horizontal = 7.dp, vertical = 3.dp),
                        ) {
                            Text(
                                "${index + 1}",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp, fontFeatureSettings = "tnum"),
                                color = palette.ink,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        if (rotation != 0) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(4.dp)
                                    .clip(CircleShape)
                                    .background(palette.apricot.copy(alpha = 0.86f))
                                    .padding(horizontal = 6.dp, vertical = 3.dp),
                            ) {
                                Text(
                                    "${rotation}°",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp, fontFeatureSettings = "tnum"),
                                    color = Color(0xFF20160C),
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }
                    Text(
                        "Source page $page",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                        color = palette.inkSoft,
                        maxLines = 1,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CircleIconButton(
                            icon = Icons.Outlined.ArrowBack,
                            contentDescription = "Move page $page earlier",
                            onClick = {
                                if (index > 0) {
                                    haptics.tick()
                                    val next = order.toMutableList()
                                    val item = next.removeAt(index)
                                    next.add(index - 1, item)
                                    onOrderChange(next.joinToString(","))
                                }
                            },
                            enabled = index > 0,
                            size = 28,
                        )
                        Spacer(Modifier.width(1.dp))
                        CircleIconButton(
                            icon = Icons.Outlined.RotateRight,
                            contentDescription = "Rotate page $page by 90 degrees",
                            onClick = {
                                haptics.tick()
                                val next = rotations.toMutableMap()
                                next[page] = ((rotation + 90) % 360 + 360) % 360
                                onRotationsChange(formatOrganizerRotations(next))
                            },
                            size = 28,
                        )
                        Spacer(Modifier.width(1.dp))
                        CircleIconButton(
                            icon = Icons.Outlined.ArrowForward,
                            contentDescription = "Move page $page later",
                            onClick = {
                                if (index < order.lastIndex) {
                                    haptics.tick()
                                    val next = order.toMutableList()
                                    val item = next.removeAt(index)
                                    next.add(index + 1, item)
                                    onOrderChange(next.joinToString(","))
                                }
                            },
                            enabled = index < order.lastIndex,
                            size = 28,
                        )
                        Spacer(Modifier.width(1.dp))
                        CircleIconButton(
                            icon = Icons.Outlined.DeleteOutline,
                            contentDescription = "Remove page $page",
                            onClick = {
                                if (order.size > 1) {
                                    haptics.tick()
                                    val next = order.filterNot { it == page }
                                    onOrderChange(next.joinToString(","))
                                    if (page in rotations) {
                                        onRotationsChange(formatOrganizerRotations(rotations - page))
                                    }
                                } else {
                                    haptics.reject()
                                }
                            },
                            enabled = order.size > 1,
                            tint = palette.danger,
                            size = 28,
                        )
                    }
                }
            }
        }

        Text(
            "Use arrows to reorder, rotate by 90° or remove pages. Nothing changes until you run the tool.",
            style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp),
            color = palette.muted,
        )
    }
}
