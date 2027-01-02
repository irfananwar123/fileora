package com.fileora.studio.ui.components

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.fileora.studio.ui.theme.AtmosphericBackground
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.rememberHaptics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

private val IMAGE_PREVIEW_EXTS = setOf("png", "jpg", "jpeg", "webp", "bmp", "gif")
private val TEXT_PREVIEW_EXTS = setOf("txt", "md", "csv", "json", "xml", "html", "htm", "log", "yaml", "yml")

fun isPdfName(name: String): Boolean = extensionOf(name) == "pdf"
fun isImagePreviewName(name: String): Boolean = extensionOf(name) in IMAGE_PREVIEW_EXTS
fun isTextPreviewName(name: String): Boolean = extensionOf(name) in TEXT_PREVIEW_EXTS
fun isPreviewableName(name: String): Boolean = isPdfName(name) || isImagePreviewName(name) || isTextPreviewName(name)

/** Renders one PDF page or decodes an image off the main thread for lightweight previews. */
@Composable
fun rememberPreviewBitmap(path: String, pageIndex: Int = 0, maxWidth: Int = 720): Bitmap? {
    val bitmap by produceState<Bitmap?>(initialValue = null, path, pageIndex, maxWidth) {
        value = withContext(Dispatchers.IO) {
            val file = File(path)
            if (!file.isFile) return@withContext null
            val ext = extensionOf(file.name)
            when {
                ext == "pdf" -> renderPdfPage(file, pageIndex, maxWidth)
                ext in IMAGE_PREVIEW_EXTS -> decodeImageSampled(file, maxWidth)
                else -> null
            }
        }
    }
    return bitmap
}

private fun renderPdfPage(file: File, pageIndex: Int, maxWidth: Int): Bitmap? = runCatching {
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
        PdfRenderer(pfd).use { renderer ->
            if (renderer.pageCount == 0) return@use null
            val safeIndex = pageIndex.coerceIn(0, renderer.pageCount - 1)
            val page = renderer.openPage(safeIndex)
            try {
                val scale = maxWidth.toFloat() / page.width.toFloat()
                val width = maxWidth.coerceAtLeast(1)
                val height = (page.height * scale).toInt().coerceAtLeast(1)
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                bitmap.eraseColor(AndroidColor.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                bitmap
            } finally {
                page.close()
            }
        }
    }
}.getOrNull()

private fun decodeImageSampled(file: File, maxWidth: Int): Bitmap? = runCatching {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= maxWidth) sample *= 2
    val opts = BitmapFactory.Options().apply { inSampleSize = sample }
    BitmapFactory.decodeFile(file.absolutePath, opts)
}.getOrNull()

@Composable
fun rememberPdfPageCount(path: String): Int {
    val count by produceState(initialValue = 0, path) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
                    PdfRenderer(pfd).use { it.pageCount }
                }
            }.getOrDefault(0)
        }
    }
    return count
}

/**
 * Compact preview tile for file lists and result cards. Falls back to the
 * file-type badge for formats we cannot render natively.
 */
@Composable
fun FilePreviewThumb(
    path: String,
    name: String,
    modifier: Modifier = Modifier,
    pageIndex: Int = 0,
    maxWidth: Int = 240,
    corner: Int = 13,
) {
    val palette = FileoraTheme.colors
    val shape = RoundedCornerShape(corner.dp)
    val ext = extensionOf(name)
    val previewable = ext == "pdf" || ext in IMAGE_PREVIEW_EXTS
    if (previewable) {
        val bitmap = rememberPreviewBitmap(path, pageIndex, maxWidth)
        Box(
            modifier = modifier
                .clip(shape)
                .background(Color(0xFFF4F5F2)),
            contentAlignment = Alignment.Center,
        ) {
            if (bitmap != null) {
                Image(
                    bitmap = bitmap.asImageBitmap(),
                    contentDescription = name,
                    contentScale = if (ext == "pdf") ContentScale.Fit else ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    color = palette.olive,
                    strokeWidth = 1.8.dp,
                )
            }
        }
    } else {
        Box(modifier = modifier) { FileTypeBadge(name, size = 42) }
    }
}

/**
 * Full-screen native preview: paginated PDF renderer, image viewer and text
 * reader. No WebView or external app is required just to check a result.
 */
@Composable
fun FilePreviewDialog(
    path: String,
    name: String,
    onDismiss: () -> Unit,
    onShare: (() -> Unit)? = null,
    onOpenWith: (() -> Unit)? = null,
) {
    val palette = FileoraTheme.colors
    val ext = extensionOf(name)
    val isPdf = ext == "pdf"
    val isImage = ext in IMAGE_PREVIEW_EXTS
    val isText = ext in TEXT_PREVIEW_EXTS
    val pageCount = if (isPdf) rememberPdfPageCount(path) else 0
    var pageIndex by remember(path) { mutableIntStateOf(0) }
    val bitmap = if (isPdf || isImage) rememberPreviewBitmap(path, pageIndex, maxWidth = if (isPdf) 1400 else 1800) else null
    val textContent by produceState<String?>(initialValue = null, path, isText) {
        value = if (isText) withContext(Dispatchers.IO) {
            runCatching {
                val file = File(path)
                if (file.length() > 2_000_000L) file.bufferedReader().use { r ->
                    val buf = CharArray(60_000)
                    val n = r.read(buf)
                    String(buf, 0, n.coerceAtLeast(0)) + "\n\n… preview truncated for large file"
                } else file.readText(Charsets.UTF_8)
            }.getOrNull()
        } else null
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        AtmosphericBackground(Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CircleIconButton(Icons.Outlined.ArrowBack, "Close preview", onDismiss, size = 40)
                    Column(Modifier.weight(1f)) {
                        Text(
                            name,
                            style = MaterialTheme.typography.titleMedium,
                            color = palette.ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            when {
                                isPdf && pageCount > 0 -> "PDF preview · ${pageIndex + 1} of $pageCount"
                                isPdf -> "PDF preview"
                                isImage -> "Image preview"
                                isText -> "Text preview"
                                else -> ext.uppercase().ifBlank { "FILE" }
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                    if (onShare != null) CircleIconButton(Icons.Outlined.Share, "Share file", onShare, size = 40)
                    if (onOpenWith != null) CircleIconButton(Icons.Outlined.OpenInNew, "Open with another app", onOpenWith, size = 40)
                }
                Spacer(Modifier.height(12.dp))

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentAlignment = Alignment.Center,
                ) {
                    when {
                        isPdf || isImage -> {
                            if (bitmap != null) {
                                Image(
                                    bitmap = bitmap.asImageBitmap(),
                                    contentDescription = name,
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .clip(RoundedCornerShape(22.dp))
                                        .border(1.dp, palette.rim.copy(alpha = 0.6f), RoundedCornerShape(22.dp))
                                        .then(
                                            if (isPdf && pageCount > 1) Modifier.pointerInput(pageCount) {
                                                var dragTotal = 0f
                                                detectHorizontalDragGestures(
                                                    onDragStart = { dragTotal = 0f },
                                                    onHorizontalDrag = { _, dragAmount -> dragTotal += dragAmount },
                                                    onDragEnd = {
                                                        if (dragTotal < -60f && pageIndex < pageCount - 1) pageIndex++
                                                        else if (dragTotal > 60f && pageIndex > 0) pageIndex--
                                                    },
                                                )
                                            } else Modifier
                                        ),
                                )
                            } else {
                                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    CircularProgressIndicator(color = palette.olive, strokeWidth = 2.dp, modifier = Modifier.size(28.dp))
                                    Text("Rendering preview…", style = MaterialTheme.typography.bodySmall, color = palette.muted)
                                }
                            }
                        }
                        isText -> {
                            val content = textContent
                            GlassCard(
                                modifier = Modifier.fillMaxSize(),
                                shape = RoundedCornerShape(24.dp),
                                contentPadding = PaddingValues(16.dp),
                            ) {
                                if (content == null) {
                                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                        CircularProgressIndicator(color = palette.olive, strokeWidth = 2.dp, modifier = Modifier.size(26.dp))
                                    }
                                } else {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .verticalScroll(rememberScrollState()),
                                    ) {
                                        Text(
                                            content.ifBlank { "(empty file)" },
                                            style = MaterialTheme.typography.bodySmall.copy(lineHeight = 18.sp),
                                            color = palette.inkSoft,
                                        )
                                    }
                                }
                            }
                        }
                        else -> {
                            GlassCard(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(28.dp),
                                contentPadding = PaddingValues(24.dp),
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    FileTypeBadge(name, size = 64)
                                    Text("In-app preview isn't available for this format", style = MaterialTheme.typography.titleMedium, color = palette.ink, textAlign = TextAlign.Center)
                                    Text(
                                        "Use Share or Open with to view ${name} in another app.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = palette.muted,
                                        textAlign = TextAlign.Center,
                                    )
                                }
                            }
                        }
                    }
                }

                if (isPdf && pageCount > 1) {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        PageNavButton(
                            icon = Icons.Outlined.ChevronLeft,
                            label = "Previous page",
                            enabled = pageIndex > 0,
                            onClick = { if (pageIndex > 0) pageIndex-- },
                        )
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                "${pageIndex + 1} / $pageCount",
                                style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
                                color = palette.ink,
                            )
                            Text("Swipe left or right to turn pages", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp), color = palette.muted)
                        }
                        PageNavButton(
                            icon = Icons.Outlined.ChevronRight,
                            label = "Next page",
                            enabled = pageIndex < pageCount - 1,
                            onClick = { if (pageIndex < pageCount - 1) pageIndex++ },
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
            }
        }
    }
}

@Composable
private fun PageNavButton(icon: ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    Box(
        modifier = Modifier
            .size(46.dp)
            .clip(CircleShape)
            .background(palette.glassTop.copy(alpha = if (palette.dark) 0.24f else 0.55f))
            .border(1.dp, palette.rim.copy(alpha = 0.55f), CircleShape)
            .clickable(
                enabled = enabled,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) {
                haptics.tick()
                onClick()
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, label, tint = if (enabled) palette.ink else palette.muted.copy(alpha = 0.4f), modifier = Modifier.size(24.dp))
    }
}

/**
 * Visual page picker used by page-based PDF tools. Renders real PDF page
 * thumbnails and lets the user tap pages to include or exclude them.
 */
@Composable
fun PdfPagePicker(
    pdfPath: String,
    selected: Set<Int>,
    onSelectionChange: (Set<Int>) -> Unit,
    modifier: Modifier = Modifier,
    maxPages: Int = 48,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val pageCount = rememberPdfPageCount(pdfPath)
    val pages = remember(pageCount, maxPages) { (1..pageCount.coerceAtMost(maxPages)).toList() }
    if (pageCount <= 0) return
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                "VISUAL PAGE PICKER · $pageCount PAGE${if (pageCount == 1) "" else "S"}",
                style = MaterialTheme.typography.labelSmall,
                color = palette.muted,
                letterSpacing = 0.8.sp,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                GlassPill(
                    text = "Select all",
                    onClick = { onSelectionChange(pages.toSet()) },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 5.dp),
                )
                GlassPill(
                    text = "Clear",
                    onClick = { onSelectionChange(emptySet()) },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 5.dp),
                )
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(pages, key = { it }) { page ->
                val isSelected = page in selected
                val shape = RoundedCornerShape(16.dp)
                Column(
                    modifier = Modifier
                        .width(88.dp)
                        .clip(shape)
                        .background(
                            if (isSelected) palette.olive.copy(alpha = if (palette.dark) 0.30f else 0.34f)
                            else palette.glassTop.copy(alpha = if (palette.dark) 0.20f else 0.50f)
                        )
                        .border(
                            width = if (isSelected) 1.5.dp else 1.dp,
                            color = if (isSelected) palette.olive else palette.rim.copy(alpha = 0.5f),
                            shape = shape,
                        )
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) {
                            haptics.tick()
                            onSelectionChange(if (isSelected) selected - page else selected + page)
                        }
                        .padding(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    FilePreviewThumb(
                        path = pdfPath,
                        name = "page.pdf",
                        pageIndex = page - 1,
                        maxWidth = 180,
                        corner = 11,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(104.dp),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (isSelected) {
                            Box(
                                Modifier
                                    .size(6.dp)
                                    .background(palette.positive, CircleShape)
                            )
                        }
                        Text(
                            "Page $page",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                            color = palette.ink,
                            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
        if (pageCount > maxPages) {
            Text(
                "Showing the first $maxPages pages — type a page range below for pages after $maxPages.",
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp),
                color = palette.muted,
            )
        }
    }
}
