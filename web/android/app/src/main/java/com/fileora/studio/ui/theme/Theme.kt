package com.fileora.studio.ui.theme

import android.app.Activity
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fileora.studio.R

// ---------------------------------------------------------------------------
// Brand tokens — RonDesignLab "RunAway" liquid glass
// ---------------------------------------------------------------------------

val Olive = Color(0xFF9DB86B)
val Sky = Color(0xFF7CC4FA)
val Apricot = Color(0xFFF4A261)
val Lilac = Color(0xFFC3A6E8)
val DeepForest = Color(0xFF3A5644)
val InkDark = Color(0xFF0A0B0E)

@Immutable
data class FileoraPalette(
    val dark: Boolean,
    val bgTop: Color,
    val bgBottom: Color,
    val ink: Color,
    val inkSoft: Color,
    val muted: Color,
    val glass: Color,
    val glassTop: Color,
    val glassBottom: Color,
    val glassStrong: Color,
    val rim: Color,
    val rimSoft: Color,
    val hairline: Color,
    val olive: Color,
    val sky: Color,
    val apricot: Color,
    val lilac: Color,
    val primary: Color,
    val onPrimary: Color,
    val positive: Color,
    val warning: Color,
    val danger: Color,
    val shadow: Color,
    val field: Color,
    val barGlass: Color,
    val track: Color,
)

val LightPalette = FileoraPalette(
    dark = false,
    bgTop = Color(0xFFEBF0EC),
    bgBottom = Color(0xFFE9ECF2),
    ink = Color(0xFF101611),
    inkSoft = Color(0xFF25312A),
    muted = Color(0xFF5E6B62),
    glass = Color(0x6BFFFFFF), // rgba(255,255,255,0.42)
    glassTop = Color(0xB8FFFFFF),
    glassBottom = Color(0x52FFFFFF),
    glassStrong = Color(0xD9FFFFFF),
    rim = Color(0xE6FFFFFF),
    rimSoft = Color(0x4DFFFFFF),
    hairline = Color(0x1F1A2A1F),
    olive = Olive,
    sky = Sky,
    apricot = Apricot,
    lilac = Lilac,
    primary = Color(0xFF1B2A21),
    onPrimary = Color(0xFFF6F9F3),
    positive = Color(0xFF3D7A4D),
    warning = Color(0xFFC0742F),
    danger = Color(0xFFC24C3D),
    shadow = Color(0x1F233128),
    field = Color(0x8CFFFFFF),
    barGlass = Color(0xD9F7FAF5),
    track = Color(0x26101611),
)

val DarkPalette = FileoraPalette(
    dark = true,
    bgTop = Color(0xFF0A0B0E),
    bgBottom = Color(0xFF10140F),
    ink = Color(0xFFF3F6F1),
    inkSoft = Color(0xFFDDE5DC),
    muted = Color(0xFF9BA7A0),
    glass = Color(0x598C986E), // rgba(140,152,110,0.35)
    glassTop = Color(0x667D8F63),
    glassBottom = Color(0x293B4A36),
    glassStrong = Color(0x99707F5D),
    rim = Color(0x52FFFFFF),
    rimSoft = Color(0x1FFFFFFF),
    hairline = Color(0x24FFFFFF),
    olive = Color(0xFFB4CE83),
    sky = Color(0xFF8CCBF7),
    apricot = Color(0xFFF5B07A),
    lilac = Color(0xFFD0B8EF),
    primary = Color(0xFFC7DD9B),
    onPrimary = Color(0xFF172011),
    positive = Color(0xFF9BD3A9),
    warning = Color(0xFFF2B37B),
    danger = Color(0xFFFF9B8D),
    shadow = Color(0x66000000),
    field = Color(0x660D120E),
    barGlass = Color(0xE0141A15),
    track = Color(0x33FFFFFF),
)

val LocalFileoraPalette = staticCompositionLocalOf { LightPalette }

object FileoraTheme {
    val colors: FileoraPalette
        @Composable get() = LocalFileoraPalette.current
}

val SpaceGrotesk = FontFamily(
    Font(R.font.space_grotesk, FontWeight.Normal),
    Font(R.font.space_grotesk, FontWeight.Medium),
    Font(R.font.space_grotesk, FontWeight.SemiBold),
    Font(R.font.space_grotesk, FontWeight.Bold),
)

val Jakarta = FontFamily(
    Font(R.font.plus_jakarta_sans, FontWeight.Normal),
    Font(R.font.plus_jakarta_sans, FontWeight.Medium),
    Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
    Font(R.font.plus_jakarta_sans, FontWeight.Bold),
)

val FocalNumberStyle = TextStyle(
    fontFamily = SpaceGrotesk,
    fontWeight = FontWeight.SemiBold,
    fontSize = 48.sp,
    lineHeight = 50.sp,
    letterSpacing = (-2).sp,
    fontFeatureSettings = "tnum",
)

val FileoraTypography = androidx.compose.material3.Typography(
    displayLarge = FocalNumberStyle,
    displayMedium = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 42.sp, lineHeight = 44.sp, letterSpacing = (-1.4).sp, fontFeatureSettings = "tnum"),
    displaySmall = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 34.sp, lineHeight = 38.sp, letterSpacing = (-1).sp, fontFeatureSettings = "tnum"),
    headlineLarge = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 30.sp, lineHeight = 34.sp, letterSpacing = (-0.8).sp),
    headlineMedium = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 25.sp, lineHeight = 30.sp, letterSpacing = (-0.5).sp),
    headlineSmall = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 21.sp, lineHeight = 26.sp, letterSpacing = (-0.3).sp),
    titleLarge = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, lineHeight = 23.sp),
    titleMedium = TextStyle(fontFamily = SpaceGrotesk, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 21.sp),
    titleSmall = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 19.sp),
    bodyLarge = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Normal, fontSize = 13.5.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.Normal, fontSize = 12.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 18.sp, letterSpacing = 0.1.sp),
    labelMedium = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.2.sp),
    labelSmall = TextStyle(fontFamily = Jakarta, fontWeight = FontWeight.SemiBold, fontSize = 10.5.sp, lineHeight = 13.sp, letterSpacing = 0.7.sp),
)

@Composable
fun FileoraTheme(darkMode: Boolean? = null, content: @Composable () -> Unit) {
    val systemDark = isSystemInDarkTheme()
    val dark = darkMode ?: systemDark
    val palette = if (dark) DarkPalette else LightPalette
    val scheme = if (dark) {
        darkColorScheme(
            primary = palette.olive,
            onPrimary = palette.onPrimary,
            secondary = palette.sky,
            tertiary = palette.lilac,
            background = palette.bgTop,
            onBackground = palette.ink,
            surface = Color(0xFF121712),
            onSurface = palette.ink,
            surfaceVariant = Color(0xFF1B221C),
            onSurfaceVariant = palette.muted,
            outline = palette.rimSoft,
            error = palette.danger,
        )
    } else {
        lightColorScheme(
            primary = DeepForest,
            onPrimary = Color.White,
            secondary = Color(0xFF4F7A9B),
            tertiary = Color(0xFF6D5791),
            background = palette.bgTop,
            onBackground = palette.ink,
            surface = Color(0xFFF8FBF7),
            onSurface = palette.ink,
            surfaceVariant = Color(0xFFE3EAE4),
            onSurfaceVariant = palette.muted,
            outline = palette.hairline,
            error = palette.danger,
        )
    }
    CompositionLocalProvider(LocalFileoraPalette provides palette) {
        MaterialTheme(colorScheme = scheme, typography = FileoraTypography, content = content)
    }
}

// ---------------------------------------------------------------------------
// Haptics
// ---------------------------------------------------------------------------

class Haptics(private val view: View) {
    fun tap() {
        view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
    }

    fun tick() {
        view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    }

    fun confirm() {
        val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.LONG_PRESS
        view.performHapticFeedback(constant)
    }

    fun reject() {
        val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
        view.performHapticFeedback(constant)
    }
}

@Composable
fun rememberHaptics(): Haptics {
    val view = LocalView.current
    return remember(view) { Haptics(view) }
}

// ---------------------------------------------------------------------------
// Atmospheric radial mesh background with drifting blurred organic orbs
// ---------------------------------------------------------------------------

@Composable
fun AtmosphericBackground(
    modifier: Modifier = Modifier,
    dark: Boolean? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val palette = FileoraTheme.colors
    val transition = rememberInfiniteTransition(label = "atmosphere")
    val drift by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(animation = tween(14000), repeatMode = RepeatMode.Reverse),
        label = "drift",
    )
    val drift2 by transition.animateFloat(
        initialValue = 1f,
        targetValue = 0f,
        animationSpec = infiniteRepeatable(animation = tween(19000), repeatMode = RepeatMode.Reverse),
        label = "drift2",
    )
    val alphaBoost = if (dark == true || palette.dark) 0.34f else 0.46f

    Box(modifier = modifier.background(Brush.verticalGradient(listOf(palette.bgTop, palette.bgBottom)))) {
        // Soft radial mesh wash
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        colors = listOf(
                            palette.sky.copy(alpha = if (palette.dark) 0.10f else 0.22f),
                            Color.Transparent,
                        ),
                        center = Offset(820f, 160f),
                        radius = 900f,
                    )
                )
        )
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        colors = listOf(
                            palette.olive.copy(alpha = if (palette.dark) 0.13f else 0.26f),
                            Color.Transparent,
                        ),
                        center = Offset(80f, 1280f),
                        radius = 980f,
                    )
                )
        )

        // Blurred organic orbs
        Box(
            Modifier
                .graphicsLayer {
                    translationX = drift * 70f - 20f
                    translationY = drift2 * 52f
                    scaleX = 1f + drift * 0.12f
                    scaleY = 1f + drift * 0.12f
                }
                .padding(start = 230.dp, top = 38.dp)
                .align(Alignment.TopEnd)
                .size(220.dp)
                .blur(78.dp)
                .background(palette.olive.copy(alpha = alphaBoost), CircleShape)
        )
        Box(
            Modifier
                .graphicsLayer {
                    translationX = drift2 * 60f
                    translationY = drift * 80f
                    scaleX = 1f + drift2 * 0.10f
                    scaleY = 1f + drift2 * 0.10f
                }
                .padding(start = 20.dp, top = 120.dp)
                .align(Alignment.TopStart)
                .size(220.dp)
                .blur(84.dp)
                .background(palette.sky.copy(alpha = alphaBoost * 0.9f), CircleShape)
        )
        Box(
            Modifier
                .graphicsLayer {
                    translationX = drift * 85f
                    translationY = drift2 * 40f
                }
                .padding(end = 200.dp, bottom = 180.dp)
                .align(Alignment.BottomStart)
                .size(230.dp)
                .blur(86.dp)
                .background(palette.apricot.copy(alpha = alphaBoost * 0.78f), CircleShape)
        )
        Box(
            Modifier
                .graphicsLayer {
                    translationX = drift2 * 70f
                    translationY = drift * 40f
                    scaleX = 1f + drift * 0.08f
                    scaleY = 1f + drift * 0.08f
                }
                .padding(end = 10.dp, bottom = 70.dp)
                .align(Alignment.BottomEnd)
                .size(240.dp)
                .blur(92.dp)
                .background(palette.lilac.copy(alpha = alphaBoost * 0.9f), CircleShape)
        )
        content()
    }
}

// ---------------------------------------------------------------------------
// Liquid glass primitives
// ---------------------------------------------------------------------------

fun Modifier.glassSurface(
    shape: Shape,
    palette: FileoraPalette,
    strong: Boolean = false,
    tint: Color? = null,
): Modifier {
    val top = tint?.copy(alpha = if (palette.dark) 0.42f else 0.52f) ?: if (strong) palette.glassStrong else palette.glassTop
    val bottom = tint?.copy(alpha = if (palette.dark) 0.20f else 0.24f) ?: if (strong) palette.glassTop else palette.glassBottom
    return this
        .clip(shape)
        .background(Brush.verticalGradient(listOf(top, bottom)))
        .border(
            width = 1.dp,
            brush = Brush.linearGradient(
                listOf(palette.rim, palette.rimSoft, palette.rim.copy(alpha = minOf(1f, palette.rim.alpha * 0.7f)))
            ),
            shape = shape,
        )
}

@Composable
fun GlassCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(28.dp),
    tint: Color? = null,
    strong: Boolean = false,
    contentPadding: PaddingValues = PaddingValues(18.dp),
    onClick: (() -> Unit)? = null,
    onClickLabel: String? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && onClick != null) 0.972f else 1f,
        animationSpec = spring(dampingRatio = 0.62f, stiffness = 520f),
        label = "glassPress",
    )
    val clickModifier = if (onClick != null) {
        Modifier.clickable(
            interactionSource = interaction,
            indication = null,
            onClickLabel = onClickLabel,
            onClick = {
                haptics.tap()
                onClick()
            },
        )
    } else Modifier

    Box(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .glassSurface(shape, palette, strong = strong, tint = tint)
            .then(clickModifier)
            .padding(contentPadding),
        content = content,
    )
}

@Composable
fun GlassPill(
    text: String,
    selected: Boolean = false,
    onClick: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    leading: (@Composable () -> Unit)? = null,
    accent: Color? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
) {
    val palette = FileoraTheme.colors
    val shape = CircleShape
    val haptics = rememberHaptics()
    val pillInteraction = remember { MutableInteractionSource() }
    val fill = when {
        selected && accent != null -> accent
        selected -> palette.primary
        else -> null
    }
    val textColor = when {
        selected && accent != null -> Color(0xFF15200F)
        selected -> palette.onPrimary
        else -> palette.inkSoft
    }
    Box(
        modifier = modifier
            .clip(shape)
            .then(
                if (fill != null) Modifier.background(fill)
                else Modifier
                    .background(palette.glassTop.copy(alpha = if (palette.dark) 0.30f else 0.55f))
                    .border(1.dp, palette.rim.copy(alpha = 0.55f), shape)
            )
            .then(
                if (onClick != null) Modifier.clickable(
                    interactionSource = pillInteraction,
                    indication = null,
                ) {
                    haptics.tick()
                    onClick()
                } else Modifier
            )
            .padding(contentPadding),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            leading?.invoke()
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                color = textColor,
                maxLines = 1,
            )
        }
    }
}

@Composable
fun AccentButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leading: (@Composable () -> Unit)? = null,
    loading: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.965f else 1f,
        animationSpec = spring(dampingRatio = 0.58f, stiffness = 600f),
        label = "buttonPress",
    )
    val shape = RoundedCornerShape(22.dp)
    val fill = if (enabled) {
        Brush.linearGradient(listOf(palette.primary, if (palette.dark) Color(0xFF9FBE6A) else Color(0xFF324B3B)))
    } else {
        Brush.linearGradient(listOf(palette.track, palette.track))
    }
    Box(
        modifier = modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(shape)
            .background(fill)
            .border(1.dp, palette.rim.copy(alpha = if (palette.dark) 0.35f else 0.4f), shape)
            .clickable(
                enabled = enabled && !loading,
                interactionSource = interaction,
                indication = null,
            ) {
                haptics.confirm()
                onClick()
            }
            .padding(horizontal = 22.dp, vertical = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = palette.onPrimary,
                    strokeWidth = 2.dp,
                )
            } else {
                leading?.invoke()
            }
            Text(
                text = text,
                style = MaterialTheme.typography.titleMedium,
                color = if (enabled) palette.onPrimary else palette.muted,
                maxLines = 1,
            )
            trailing?.invoke()
        }
    }
}

@Composable
fun GlassButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leading: (@Composable () -> Unit)? = null,
    tint: Color? = null,
) {
    val palette = FileoraTheme.colors
    val shape = RoundedCornerShape(22.dp)
    GlassCard(
        modifier = modifier,
        shape = shape,
        tint = tint,
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 15.dp),
        onClick = if (enabled) onClick else null,
    ) {
        Row(
            modifier = Modifier.align(Alignment.Center),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            leading?.invoke()
            Text(text, style = MaterialTheme.typography.titleSmall, color = if (enabled) palette.ink else palette.muted)
        }
    }
}

@Composable
fun GlassTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    label: String? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    singleLine: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    enabled: Boolean = true,
    focusRequester: FocusRequester? = null,
) {
    val palette = FileoraTheme.colors
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val shape = RoundedCornerShape(20.dp)
    Column(modifier = modifier) {
        if (label != null) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = palette.muted,
                modifier = Modifier.padding(start = 6.dp, bottom = 6.dp),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(palette.field)
                .border(1.dp, if (focused) palette.olive else palette.rim.copy(alpha = 0.5f), shape)
                .padding(horizontal = 16.dp, vertical = 15.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            leading?.invoke()
            Box(Modifier.weight(1f)) {
                if (value.isEmpty() && placeholder.isNotEmpty()) {
                    Text(
                        placeholder,
                        style = MaterialTheme.typography.bodyLarge,
                        color = palette.muted.copy(alpha = 0.8f),
                        maxLines = if (singleLine) 1 else 4,
                    )
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    enabled = enabled,
                    modifier = Modifier.fillMaxWidth().then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = palette.ink),
                    singleLine = singleLine,
                    keyboardOptions = keyboardOptions,
                    visualTransformation = visualTransformation,
                    cursorBrush = Brush.verticalGradient(listOf(palette.olive, palette.apricot)),
                    interactionSource = interaction,
                )
            }
            trailing?.invoke()
        }
    }
}

@Composable
fun SpecularDivider(modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(
                Brush.horizontalGradient(
                    listOf(Color.Transparent, palette.rim.copy(alpha = 0.8f), Color.Transparent)
                )
            )
    )
}

@Composable
fun TopSpecularHighlight(modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    androidx.compose.foundation.Canvas(modifier = modifier.fillMaxSize()) {
        drawLine(
            brush = Brush.horizontalGradient(
                listOf(Color.Transparent, palette.rim, Color.Transparent),
                startX = size.width * 0.15f,
                endX = size.width * 0.85f,
            ),
            start = Offset(size.width * 0.18f, 0.8.dp.toPx()),
            end = Offset(size.width * 0.82f, 0.8.dp.toPx()),
            strokeWidth = 1.2.dp.toPx(),
            cap = StrokeCap.Round,
        )
    }
}


