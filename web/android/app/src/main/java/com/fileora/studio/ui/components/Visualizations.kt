package com.fileora.studio.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.fileora.studio.data.ToolSpec
import com.fileora.studio.ui.theme.FileoraTheme
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

enum class VizKind { ARC, SPLIT, WAVE, SHEETS, SPLINE, SCAN }

fun vizKindFor(tool: ToolSpec): VizKind = when (tool.id) {
    "merge-pdf", "pdf-portfolio", "create-pdf-form", "docx-to-pdf", "pptx-to-pdf", "image-to-pdf", "txt-to-pdf", "combine" -> VizKind.SHEETS
    "split-pdf", "split-pdf-by-size", "split-odd-even", "extract-pdf-pages", "delete-pages", "duplicate-pages", "split-pdf-color" -> VizKind.SPLIT
    "compress-pdf", "pdf-to-text", "ocr-pdf", "summarize-pdf", "pdf-to-audio", "pdf-to-podcast", "pdf-to-mindmap" -> VizKind.WAVE
    "inspect-pdf", "protect-pdf", "unlock-pdf", "protect-unlock-pdf", "redact-pdf", "flatten-pdf", "clean-pdf", "qr-verify-stamp" -> VizKind.ARC
    "scan-enhance", "id-card-maker", "remove-blank-pages", "watermark-pdf", "bates-number", "add-page-numbers", "add-text" -> VizKind.SCAN
    "pdf-to-docx", "pdf-to-word", "pdf-link-checker", "pdf-reader-notes", "compare-pdf", "extract-form-data", "pdf-to-html" -> VizKind.SPLINE
    else -> VizKind.entries[tool.vizSeed % VizKind.entries.size]
}

@Composable
fun vizAccent(tool: ToolSpec): Color {
    val palette = FileoraTheme.colors
    val bases = listOf(palette.olive, palette.sky, palette.apricot, palette.lilac)
    return bases[(tool.vizSeed + tool.category.length) % bases.size]
}

@Composable
fun ArcGauge(
    progress: Float,
    modifier: Modifier = Modifier,
    color: Color = FileoraTheme.colors.olive,
    trackColor: Color = FileoraTheme.colors.track,
    strokeWidth: Dp = 12.dp,
    startAngle: Float = 138f,
    sweepAngle: Float = 264f,
    content: @Composable BoxScope.() -> Unit = {},
) {
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { started = true }
    val animated by animateFloatAsState(
        targetValue = if (started) progress.coerceIn(0f, 1f) else 0f,
        animationSpec = tween(durationMillis = 1100, easing = FastOutSlowInEasing),
        label = "gauge",
    )
    Box(modifier = modifier, contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = strokeWidth.toPx()
            val inset = stroke / 2f + 2.dp.toPx()
            val arcSize = Size(size.width - inset * 2, size.height - inset * 2)
            val topLeft = Offset(inset, inset)
            drawArc(
                color = trackColor,
                startAngle = startAngle,
                sweepAngle = sweepAngle,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = stroke, cap = StrokeCap.Round),
            )
            if (animated > 0.001f) {
                drawArc(
                    brush = Brush.sweepGradient(
                        0f to color.copy(alpha = 0.72f),
                        0.5f to color,
                        1f to Color.White.copy(alpha = 0.92f),
                    ),
                    startAngle = startAngle,
                    sweepAngle = sweepAngle * animated,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = stroke, cap = StrokeCap.Round),
                )
                val angle = (startAngle + sweepAngle * animated) * (PI / 180.0)
                val radius = arcSize.width / 2f
                val cx = size.width / 2f + cos(angle).toFloat() * radius
                val cy = size.height / 2f + sin(angle).toFloat() * radius
                drawCircle(color = color.copy(alpha = 0.35f), radius = stroke * 1.15f, center = Offset(cx, cy))
                drawCircle(color = Color.White, radius = stroke * 0.48f, center = Offset(cx, cy))
                drawCircle(color = color, radius = stroke * 0.25f, center = Offset(cx, cy))
            }
        }
        content()
    }
}

@Composable
fun DualSplitSlider(
    primary: Float,
    secondary: Float,
    modifier: Modifier = Modifier,
    colorA: Color = FileoraTheme.colors.olive,
    colorB: Color = FileoraTheme.colors.sky,
) {
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { started = true }
    val reveal by animateFloatAsState(
        targetValue = if (started) 1f else 0f,
        animationSpec = tween(900, easing = FastOutSlowInEasing),
        label = "split",
    )
    val a by animateFloatAsState(primary.coerceIn(0.08f, 0.9f), spring(dampingRatio = 0.75f, stiffness = 110f), label = "splitA")
    val b by animateFloatAsState(secondary.coerceIn(0.06f, 0.7f), spring(dampingRatio = 0.75f, stiffness = 110f), label = "splitB")
    Canvas(modifier) {
        val h = size.height
        val gap = 4.dp.toPx()
        val trackH = 11.dp.toPx()
        val y = h / 2f - trackH / 2f
        drawRoundRect(
            color = colorA.copy(alpha = 0.13f),
            topLeft = Offset(0f, y),
            size = Size(size.width, trackH),
            cornerRadius = CornerRadius(trackH / 2f),
        )
        val usable = size.width
        val wA = (usable * a * reveal).coerceAtLeast(trackH)
        val wB = (usable * b * reveal).coerceAtLeast(trackH * 0.8f)
        if (a + b > 0.96f) {
            // Keep both segments readable even when the motifs are close to 100%.
        }
        val xA = 0f
        drawRoundRect(
            brush = Brush.horizontalGradient(listOf(colorA.copy(alpha = 0.65f), colorA)),
            topLeft = Offset(xA, y),
            size = Size(wA, trackH),
            cornerRadius = CornerRadius(trackH / 2f),
        )
        val xB = (wA + gap).coerceAtMost(usable - wB)
        drawRoundRect(
            brush = Brush.horizontalGradient(listOf(colorB.copy(alpha = 0.65f), colorB)),
            topLeft = Offset(xB, y),
            size = Size(wB, trackH),
            cornerRadius = CornerRadius(trackH / 2f),
        )
        // Knobs
        val knobR = 7.dp.toPx()
        val knobY = h / 2f
        drawCircle(color = Color.White.copy(alpha = 0.9f), radius = knobR + 2.dp.toPx(), center = Offset(wA, knobY))
        drawCircle(color = colorA, radius = knobR, center = Offset(wA, knobY))
        drawCircle(color = colorB.copy(alpha = 0.25f), radius = knobR + 4.dp.toPx(), center = Offset(xB + wB, knobY))
        drawCircle(color = Color.White.copy(alpha = 0.9f), radius = knobR + 2.dp.toPx(), center = Offset(xB + wB, knobY))
        drawCircle(color = colorB, radius = knobR, center = Offset(xB + wB, knobY))
        // Tick marks
        val ticks = 14
        for (i in 0..ticks) {
            val x = usable * i / ticks
            drawLine(
                color = colorA.copy(alpha = 0.22f),
                start = Offset(x, h - 2.dp.toPx()),
                end = Offset(x, h),
                strokeWidth = 1.dp.toPx(),
            )
        }
    }
}

@Composable
fun Waveform(
    seed: Int,
    progress: Float = 1f,
    modifier: Modifier = Modifier,
    color: Color = FileoraTheme.colors.olive,
    colorEnd: Color? = null,
    barCount: Int = 24,
    minBarFraction: Float = 0.16f,
) {
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { started = true }
    val reveal by animateFloatAsState(
        targetValue = if (started) progress.coerceIn(0f, 1f) else 0f,
        animationSpec = tween(900, easing = FastOutSlowInEasing),
        label = "wave",
    )
    val secondary = colorEnd ?: color.copy(alpha = 0.55f)
    Canvas(modifier) {
        val count = max(4, barCount)
        val gap = size.width * 0.22f / count
        val barW = (size.width - gap * (count - 1)) / count
        val cx = size.width / 2f
        for (i in 0 until count) {
            val phase = i * 0.62f + seed * 0.71f
            val envelope = sin((i + 0.5f) / count * PI).toFloat().coerceIn(0.25f, 1f)
            val raw = 0.28f + 0.72f * abs(sin(phase) * 0.65f + cos(phase * 0.37f + seed) * 0.35f)
            val visible = reveal * count
            val barReveal = (visible - i).coerceIn(0f, 1f)
            val fraction = (minBarFraction + (raw * envelope).coerceIn(0f, 1f) * (1f - minBarFraction)) * barReveal
            val h = (size.height * fraction).coerceAtLeast(barW * 0.5f)
            val x = i * (barW + gap)
            val top = (size.height - h) / 2f
            drawRoundRect(
                brush = Brush.verticalGradient(
                    listOf(secondary, color),
                    startY = top,
                    endY = top + h,
                ),
                topLeft = Offset(x, top),
                size = Size(barW, h),
                cornerRadius = CornerRadius(barW / 2f),
            )
        }
    }
}

@Composable
fun StackedSheets(
    seed: Int,
    modifier: Modifier = Modifier,
    colors: List<Color> = listOf(FileoraTheme.colors.olive, FileoraTheme.colors.sky, Color.White),
) {
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { started = true }
    val reveal by animateFloatAsState(if (started) 1f else 0f, tween(900, easing = FastOutSlowInEasing), label = "sheets")
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val sheetW = w * 0.56f
        val sheetH = h * 0.72f
        val cx = w * 0.5f
        val cy = h * 0.52f
        val specs = listOf(
            Triple(-11f, -16f, 0),
            Triple(0f, 0f, 1),
            Triple(12f, 16f, 2),
        )
        specs.forEachIndexed { index, (angle, dx, colorIndex) ->
            val localReveal = ((reveal * 3f) - (2 - index) * 0.55f).coerceIn(0f, 1f)
            if (localReveal <= 0f) return@forEachIndexed
            val base = colors[colorIndex % colors.size]
            val pivot = Offset(cx + dx * localReveal, cy + (dx * 0.45f) * localReveal)
            val topLeft = Offset(pivot.x - sheetW / 2f, pivot.y - sheetH / 2f)
            val r = CornerRadius(14.dp.toPx())
            rotate(degrees = angle * localReveal, pivot = pivot) {
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.18f + 0.10f * index),
                    topLeft = topLeft,
                    size = Size(sheetW, sheetH),
                    cornerRadius = r,
                )
                drawRoundRect(
                    brush = Brush.verticalGradient(
                        listOf(base.copy(alpha = 0.55f), base.copy(alpha = 0.14f)),
                        startY = topLeft.y,
                        endY = topLeft.y + sheetH,
                    ),
                    topLeft = topLeft,
                    size = Size(sheetW, sheetH),
                    cornerRadius = r,
                )
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.55f),
                    topLeft = topLeft,
                    size = Size(sheetW, sheetH),
                    cornerRadius = r,
                    style = Stroke(width = 1.1.dp.toPx()),
                )
                // Text lines on the front sheet
                if (index == 2) {
                    val lineX = topLeft.x + sheetW * 0.16f
                    val lineW = sheetW * 0.68f
                    for (line in 0..3) {
                        val ly = topLeft.y + sheetH * (0.24f + line * 0.12f)
                        drawRoundRect(
                            color = if (line == 0) base.copy(alpha = 0.85f) else Color.White.copy(alpha = 0.42f),
                            topLeft = Offset(lineX, ly),
                            size = Size(lineW * (if (line == 3) 0.55f else 1f), 3.2.dp.toPx()),
                            cornerRadius = CornerRadius(2.dp.toPx()),
                        )
                    }
                    drawCircle(
                        color = base.copy(alpha = 0.85f),
                        radius = sheetW * 0.075f,
                        center = Offset(topLeft.x + sheetW * 0.24f, topLeft.y + sheetH * 0.78f),
                    )
                }
            }
        }
    }
}

@Composable
fun SplineCurve(
    seed: Int,
    modifier: Modifier = Modifier,
    color: Color = FileoraTheme.colors.olive,
    secondary: Color = FileoraTheme.colors.sky,
) {
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { started = true }
    val reveal by animateFloatAsState(if (started) 1f else 0f, tween(1000, easing = FastOutSlowInEasing), label = "spline")
    Canvas(
        modifier.graphicsLayer {
            alpha = reveal
            scaleY = 0.72f + 0.28f * reveal
            transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0f, 1f)
        }
    ) {
        val w = size.width
        val h = size.height
        val bottom = h * 0.92f
        val top = h * 0.08f
        val phase = (seed % 7) * 0.45f
        val a = Offset(w * 0.04f, h * (0.62f + 0.12f * sin(phase)))
        val b = Offset(w * 0.34f, h * (0.34f + 0.12f * cos(phase * 1.4f)))
        val c = Offset(w * 0.62f, h * (0.68f + 0.10f * sin(phase + 1.2f)))
        val d = Offset(w * 0.96f, h * (0.24f + 0.08f * cos(phase * 0.8f)))

        val path = Path().apply {
            moveTo(a.x, a.y)
            cubicTo(w * 0.16f, a.y - h * 0.12f, w * 0.24f, b.y + h * 0.22f, b.x, b.y)
            cubicTo(w * 0.44f, b.y - h * 0.10f, w * 0.52f, c.y + h * 0.14f, c.x, c.y)
            cubicTo(w * 0.74f, c.y + h * 0.02f, w * 0.84f, d.y + h * 0.16f, d.x, d.y)
        }
        val fill = Path().apply {
            addPath(path)
            lineTo(w * 0.96f, bottom)
            lineTo(w * 0.04f, bottom)
            close()
        }
        drawPath(
            path = fill,
            brush = Brush.verticalGradient(
                listOf(color.copy(alpha = 0.36f), color.copy(alpha = 0.02f)),
                startY = top,
                endY = bottom,
            ),
        )
        // Baseline
        drawLine(
            color = color.copy(alpha = 0.22f),
            start = Offset(0f, bottom),
            end = Offset(w, bottom),
            strokeWidth = 1.dp.toPx(),
        )
        drawPath(
            path = path,
            brush = Brush.horizontalGradient(listOf(color, secondary)),
            style = Stroke(width = 2.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
        listOf(a, b, c, d).forEachIndexed { index, point ->
            if (reveal > (index + 0.2f) / 4.6f) {
                drawCircle(color = Color.White.copy(alpha = 0.92f), radius = 5.2.dp.toPx(), center = point)
                drawCircle(color = if (index % 2 == 0) color else secondary, radius = 3.2.dp.toPx(), center = point)
            }
        }
    }
}

@Composable
fun ScanMatrix(
    seed: Int,
    modifier: Modifier = Modifier,
    color: Color = FileoraTheme.colors.olive,
) {
    val transition = rememberInfiniteTransition(label = "scan")
    val scan by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2600, easing = LinearEasing), RepeatMode.Reverse),
        label = "scanline",
    )
    Canvas(modifier) {
        val cols = 9
        val rows = 4
        val gap = 4.dp.toPx()
        val cellW = (size.width - gap * (cols - 1)) / cols
        val cellH = (size.height - gap * (rows - 1)) / rows
        val cell = min(cellW, cellH)
        val startX = (size.width - (cell * cols + gap * (cols - 1))) / 2f
        val startY = (size.height - (cell * rows + gap * (rows - 1))) / 2f
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                val hash = (r * 31 + c * 17 + seed * 13) % 11
                val active = hash < 4
                val x = startX + c * (cell + gap)
                val y = startY + r * (cell + gap)
                drawRoundRect(
                    color = if (active) color.copy(alpha = 0.30f + 0.48f * (1f - abs(c / (cols - 1f) - scan))) else Color.White.copy(alpha = 0.26f),
                    topLeft = Offset(x, y),
                    size = Size(cell, cell),
                    cornerRadius = CornerRadius(4.dp.toPx()),
                )
            }
        }
        val scanX = startX + (size.width - startX * 2f) * scan
        drawLine(
            brush = Brush.verticalGradient(listOf(Color.Transparent, color, Color.Transparent)),
            start = Offset(scanX, 0f),
            end = Offset(scanX, size.height),
            strokeWidth = 2.dp.toPx(),
            cap = StrokeCap.Round,
        )
    }
}

@Composable
fun ToolVisualization(tool: ToolSpec, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    val kind = vizKindFor(tool)
    val accent = vizAccent(tool)
    val secondary = when {
        accent == palette.olive -> palette.sky
        accent == palette.sky -> palette.lilac
        accent == palette.apricot -> palette.olive
        else -> palette.apricot
    }
    val seed = tool.vizSeed
    Box(modifier = modifier) {
        when (kind) {
            VizKind.ARC -> ArcGauge(
                progress = 0.42f + (seed % 5) * 0.11f,
                modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 6.dp),
                color = accent,
                strokeWidth = 9.dp,
                content = {},
            )
            VizKind.SPLIT -> DualSplitSlider(
                primary = 0.34f + (seed % 4) * 0.09f,
                secondary = 0.18f + (seed % 3) * 0.07f,
                modifier = Modifier.fillMaxSize().padding(horizontal = 2.dp, vertical = 16.dp),
                colorA = accent,
                colorB = secondary,
            )
            VizKind.WAVE -> Waveform(
                seed = seed,
                modifier = Modifier.fillMaxSize().padding(horizontal = 2.dp, vertical = 10.dp),
                color = accent,
                colorEnd = secondary,
                barCount = 18 + (seed % 5) * 2,
            )
            VizKind.SHEETS -> StackedSheets(
                seed = seed,
                modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp, vertical = 2.dp),
                colors = listOf(accent, secondary, palette.ink),
            )
            VizKind.SPLINE -> SplineCurve(
                seed = seed,
                modifier = Modifier.fillMaxSize().padding(vertical = 6.dp),
                color = accent,
                secondary = secondary,
            )
            VizKind.SCAN -> ScanMatrix(
                seed = seed,
                modifier = Modifier.fillMaxSize().padding(horizontal = 4.dp, vertical = 14.dp),
                color = accent,
            )
        }
    }
}

@Composable
fun MiniBars(
    seed: Int,
    modifier: Modifier = Modifier,
    color: Color = FileoraTheme.colors.olive,
    bars: Int = 6,
) {
    Canvas(modifier) {
        val gap = 3.dp.toPx()
        val w = (size.width - gap * (bars - 1)) / bars
        for (i in 0 until bars) {
            val f = 0.32f + 0.68f * abs(sin(seed * 0.9f + i * 1.13f))
            val h = size.height * f
            drawRoundRect(
                color = color.copy(alpha = 0.45f + 0.5f * f),
                topLeft = Offset(i * (w + gap), size.height - h),
                size = Size(w, h),
                cornerRadius = CornerRadius(w / 2f),
            )
        }
    }
}

@Composable
fun CheckBadge(modifier: Modifier = Modifier, color: Color = FileoraTheme.colors.positive) {
    Canvas(modifier) {
        drawCircle(color = color.copy(alpha = 0.18f))
        val path = Path().apply {
            moveTo(size.width * 0.28f, size.height * 0.53f)
            lineTo(size.width * 0.44f, size.height * 0.68f)
            lineTo(size.width * 0.73f, size.height * 0.35f)
        }
        drawPath(path, color = color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}
