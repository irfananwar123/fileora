package com.fileora.studio.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.fileora.studio.AppTab
import com.fileora.studio.BuildConfig
import com.fileora.studio.data.AppUser
import com.fileora.studio.data.PlanTier
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.glassSurface
import com.fileora.studio.ui.theme.rememberHaptics
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView

@Composable
fun TierBadge(
    tier: PlanTier,
    modifier: Modifier = Modifier,
    forceBright: Boolean = false,
    compact: Boolean = false,
) {
    val palette = FileoraTheme.colors
    val base = when (tier) {
        PlanTier.FREE -> palette.muted
        PlanTier.STARTER_3 -> palette.sky
        PlanTier.PLUS_5 -> palette.apricot
        PlanTier.PRO_10 -> palette.lilac
    }
    val labelColor = if (forceBright || palette.dark) base else Color(0xFF26332A)
    Box(
        modifier = modifier
            .clip(CircleShape)
            .background(base.copy(alpha = if (palette.dark || forceBright) 0.20f else 0.34f))
            .border(1.dp, base.copy(alpha = 0.55f), CircleShape)
            .padding(horizontal = if (compact) 7.dp else 9.dp, vertical = if (compact) 3.dp else 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Box(
                Modifier
                    .size(if (compact) 5.dp else 6.dp)
                    .background(base, CircleShape)
            )
            Text(
                text = tier.label.uppercase(),
                style = MaterialTheme.typography.labelSmall.copy(fontSize = if (compact) 9.sp else 10.sp, letterSpacing = 0.8.sp),
                color = labelColor,
                maxLines = 1,
            )
        }
    }
}

@Composable
fun PlanPill(user: AppUser?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    val tier = user?.effectiveTier ?: PlanTier.FREE
    val tint = when (tier) {
        PlanTier.FREE -> palette.inkSoft
        PlanTier.STARTER_3 -> palette.sky
        PlanTier.PLUS_5 -> palette.apricot
        PlanTier.PRO_10 -> palette.lilac
    }
    Box(
        modifier = modifier
            .clip(CircleShape)
            .background(tint.copy(alpha = if (palette.dark) 0.22f else 0.26f))
            .border(1.dp, palette.rim.copy(alpha = 0.6f), CircleShape)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 11.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.size(6.dp).background(if (tier == PlanTier.FREE) palette.olive else tint, CircleShape))
            Text(
                text = if (user?.admin == true) "Admin · Pro" else "${tier.label} plan",
                style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.2.sp),
                color = palette.ink,
                maxLines = 1,
            )
        }
    }
}

@Composable
fun AvatarBadge(name: String, modifier: Modifier = Modifier, size: Int = 42) {
    val palette = FileoraTheme.colors
    Box(
        modifier = modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(
                Brush.linearGradient(
                    listOf(
                        palette.olive.copy(alpha = 0.85f),
                        palette.sky.copy(alpha = 0.72f),
                    )
                )
            )
            .border(1.2.dp, palette.rim, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        val initials = name.trim().split(" ").filter { it.isNotEmpty() }.take(2)
            .joinToString("") { it.take(1).uppercase() }.ifBlank { "F" }
        Text(
            text = initials,
            style = MaterialTheme.typography.titleMedium,
            color = Color(0xFF132016),
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
fun SheetHandle(modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Box(
        modifier = modifier
            .padding(top = 10.dp, bottom = 12.dp)
            .width(42.dp)
            .height(4.5.dp)
            .background(palette.ink.copy(alpha = 0.22f), CircleShape)
    )
}

@Composable
fun SectionHeading(
    eyebrow: String,
    title: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable () -> Unit)? = null,
) {
    val palette = FileoraTheme.colors
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = eyebrow.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = palette.muted,
            )
            Spacer(Modifier.height(3.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.headlineSmall,
                color = palette.ink,
            )
        }
        trailing?.invoke()
    }
}

@Composable
fun ScreenHeader(
    title: String,
    subtitle: String? = null,
    modifier: Modifier = Modifier,
    titleColor: Color? = null,
    subtitleColor: Color? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val palette = FileoraTheme.colors
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        leading?.invoke()
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineMedium, color = titleColor ?: palette.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!subtitle.isNullOrBlank()) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = subtitleColor ?: palette.muted, maxLines = 2)
            }
        }
        trailing?.invoke()
    }
}

@Composable
fun CircleIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color? = null,
    size: Int = 42,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        if (pressed && enabled) 0.9f else 1f,
        spring(dampingRatio = 0.55f, stiffness = 650f),
        label = "iconPress",
    )
    Box(
        modifier = modifier
            .size(size.dp)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .glassSurface(CircleShape, palette, strong = false)
            .clickable(
                enabled = enabled,
                interactionSource = interaction,
                indication = null,
            ) {
                haptics.tap()
                onClick()
            },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = tint ?: if (enabled) palette.ink else palette.muted,
            modifier = Modifier.size((size * 0.46f).dp),
        )
    }
}

@Composable
fun FileTypeBadge(name: String, modifier: Modifier = Modifier, size: Int = 42) {
    val palette = FileoraTheme.colors
    val ext = extensionOf(name)
    val tint = when (ext) {
        "pdf" -> palette.apricot
        "docx", "doc" -> palette.sky
        "xlsx", "xls", "csv" -> palette.olive
        "pptx", "ppt" -> palette.apricot
        "jpg", "jpeg", "png", "webp" -> palette.lilac
        "zip" -> palette.sky
        "txt", "md", "html" -> palette.olive
        else -> palette.sky
    }
    Box(
        modifier = modifier
            .size(size.dp)
            .clip(RoundedCornerShape(13.dp))
            .background(tint.copy(alpha = if (palette.dark) 0.24f else 0.34f))
            .border(1.dp, palette.rim.copy(alpha = 0.65f), RoundedCornerShape(13.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = ext.uppercase().take(4).ifBlank { "FILE" },
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp, letterSpacing = 0.4.sp),
            color = if (palette.dark) tint else Color(0xFF223026),
            fontWeight = FontWeight.Bold,
        )
    }
}

// ---------------------------------------------------------------------------
// Floating glass bottom pill tab bar
// ---------------------------------------------------------------------------

private data class TabItem(val tab: AppTab, val icon: ImageVector, val selectedIcon: ImageVector)

private val TAB_ITEMS = listOf(
    TabItem(AppTab.Home, Icons.Outlined.Home, Icons.Rounded.Home),
    TabItem(AppTab.Files, Icons.Outlined.FolderOpen, Icons.Rounded.FolderOpen),
    TabItem(AppTab.Vault, Icons.Outlined.Lock, Icons.Rounded.Lock),
    TabItem(AppTab.Plans, Icons.Outlined.AutoAwesome, Icons.Rounded.AutoAwesome),
    TabItem(AppTab.Profile, Icons.Outlined.Person, Icons.Rounded.Person),
)

@Composable
fun BottomPillBar(
    active: AppTab,
    onSelect: (AppTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    Box(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 18.dp, vertical = 10.dp)
            .shadow(22.dp, CircleShape, ambientColor = palette.shadow, spotColor = palette.shadow)
            .clip(CircleShape)
            .background(Brush.verticalGradient(listOf(palette.barGlass, palette.barGlass.copy(alpha = 0.85f))))
            .border(
                1.dp,
                Brush.linearGradient(listOf(palette.rim, palette.rimSoft, palette.rim.copy(alpha = 0.6f))),
                CircleShape,
            )
            .padding(horizontal = 8.dp, vertical = 8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            TAB_ITEMS.forEach { item ->
                val selected = item.tab == active
                val tint by animateColorAsState(
                    targetValue = if (selected) palette.ink else palette.muted,
                    label = "tabTint",
                )
                val iconTint by animateColorAsState(
                    targetValue = if (selected) palette.ink else palette.muted,
                    label = "tabIconTint",
                )
                val highlight by animateFloatAsState(
                    targetValue = if (selected) 1f else 0f,
                    animationSpec = spring(dampingRatio = 0.72f, stiffness = 420f),
                    label = "tabHighlight",
                )
                val labelAlpha by animateFloatAsState(
                    targetValue = if (selected) 1f else 0.62f,
                    label = "tabAlpha",
                )
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(CircleShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) {
                            haptics.tick()
                            onSelect(item.tab)
                        }
                        .padding(vertical = 5.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    // Selected glass highlight
                    Box(
                        Modifier
                            .matchParentSize()
                            .padding(horizontal = 5.dp)
                            .graphicsLayer { alpha = highlight }
                            .clip(CircleShape)
                            .background(palette.olive.copy(alpha = if (palette.dark) 0.28f else 0.42f))
                            .border(1.dp, palette.rim.copy(alpha = 0.6f), CircleShape)
                    )
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(
                            imageVector = if (selected) item.selectedIcon else item.icon,
                            contentDescription = item.tab.label,
                            tint = iconTint,
                            modifier = Modifier.size(22.dp),
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = item.tab.label,
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, letterSpacing = 0.1.sp),
                            color = tint.copy(alpha = labelAlpha),
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Non-intrusive AdMob banner (rendered ONLY for free users)
// ---------------------------------------------------------------------------

@Composable
fun FreeUserAdBanner(modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    val unitId = BuildConfig.ADMOB_BANNER_UNIT_ID.ifBlank { "ca-app-pub-3940256099942544/6300978111" }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(palette.glassTop.copy(alpha = if (palette.dark) 0.22f else 0.5f))
            .border(1.dp, palette.rim.copy(alpha = 0.45f), RoundedCornerShape(18.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Text(
                "Ad",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp),
                color = palette.muted,
                modifier = Modifier.padding(end = 6.dp),
            )
            AndroidView(
                modifier = Modifier.widthIn(max = 320.dp).height(50.dp),
                factory = { ctx ->
                    AdView(ctx).apply {
                        setAdSize(AdSize.BANNER)
                        adUnitId = unitId
                        loadAd(AdRequest.Builder().build())
                    }
                },
                update = { adView ->
                    if (adView.adUnitId != unitId) adView.adUnitId = unitId
                },
            )
        }
    }
}

@Composable
fun ErrorNotice(text: String, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(palette.danger.copy(alpha = 0.12f))
            .border(1.dp, palette.danger.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 11.dp),
    ) {
        Text(text, style = MaterialTheme.typography.bodySmall, color = if (palette.dark) palette.danger else Color(0xFF8D2E22))
    }
}

@Composable
fun InfoNotice(text: String, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(palette.sky.copy(alpha = 0.13f))
            .border(1.dp, palette.sky.copy(alpha = 0.36f), RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 11.dp),
    ) {
        Text(text, style = MaterialTheme.typography.bodySmall, color = palette.inkSoft)
    }
}
