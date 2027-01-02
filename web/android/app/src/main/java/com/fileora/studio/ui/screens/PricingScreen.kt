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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.fileora.studio.data.AppState
import com.fileora.studio.data.PRICING_PLANS
import com.fileora.studio.data.PlanTier
import com.fileora.studio.data.PlanUi
import com.fileora.studio.ui.components.ErrorNotice
import com.fileora.studio.ui.components.InfoNotice
import com.fileora.studio.ui.components.ScreenHeader
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.util.FileSharing
import kotlinx.coroutines.launch

private const val SITE_PRICING_URL = "https://www.filetopdf.in/pricing"

@Composable
fun PricingScreen(vm: FileoraViewModel, state: AppState) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val user = state.user
    val effectiveTier = user?.effectiveTier ?: PlanTier.FREE
    var refreshing by remember { mutableStateOf(false) }
    var statusNote by remember { mutableStateOf<String?>(null) }

    val yearlyPlan = remember { PRICING_PLANS.first { it.yearly } }
    val monthlyPlans = remember { PRICING_PLANS.filter { !it.yearly } }
    val listState = rememberLazyListState()

    LaunchedEffect(vm.pricingFocus) {
        val focused = vm.pricingFocus
        if (focused != null && focused.rank > 0) {
            statusNote = "Your ${focused.label} plan includes every tool unlocked at that tier. Pick the billing option that fits you."
            // Jump to the focused tier card (Pro focuses on the yearly value card too).
            val monthlyPaid = monthlyPlans.filter { it.tier != PlanTier.FREE }
            val targetIndex = if (focused == PlanTier.PRO_10) {
                7
            } else {
                4 + monthlyPaid.indexOfFirst { it.tier == focused }.coerceAtLeast(0)
            }
            listState.animateScrollToItem(targetIndex)
        }
    }

    fun checkout(plan: PlanUi) {
        if (plan.tier == PlanTier.FREE) {
            haptics.tick()
            vm.tab = com.fileora.studio.AppTab.Home
            return
        }
        if (user == null || user.isGuest) {
            haptics.reject()
            statusNote = "Sign in with your Fileora account first, then finish the secure checkout in your browser and come back to refresh your plan."
            vm.goToLogin()
            return
        }
        val planKey = if (plan.yearly) "pro-yearly" else when (plan.tier) {
            PlanTier.STARTER_3 -> "starter"
            PlanTier.PLUS_5 -> "plus"
            PlanTier.PRO_10 -> "pro"
            PlanTier.FREE -> "free"
        }
        val url = "$SITE_PRICING_URL?plan=$planKey"
        if (FileSharing.openUrl(context, url)) {
            haptics.tap()
            statusNote = "Secure checkout opened in your browser. After payment, tap “Refresh plan” — paid plans are verified server-side and remove all ads."
        } else {
            haptics.reject()
            statusNote = "Couldn't open the secure checkout. Visit $SITE_PRICING_URL in your browser."
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        // Dark-silk surface is intentional on the Plans tab in both themes.
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0xFF0A0B0E), Color(0xFF11160F), Color(0xFF0A0B0E))
                    )
                )
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        listOf(Color(0x559DB86B), Color.Transparent),
                        radius = 900f,
                    )
                )
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        listOf(Color(0x447CC4FA), Color.Transparent),
                        radius = 760f,
                    )
                )
        )

        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize().statusBarsPadding(),
            contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 132.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item(key = "header") {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    ScreenHeader(
                        title = "Plans & privacy",
                        titleColor = Color(0xFFF3F6F1),
                        subtitle = "Every paid plan is 100% ad-free. Cloud files stay purged at 0 bytes unless you keep them.",
                        subtitleColor = Color(0xFFB7C3B8),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TierBadge(effectiveTier, forceBright = true)
                        Text(
                            if (user == null || user.isGuest) "Browsing as guest" else "Signed in as ${user.email.ifBlank { user.name }}",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFFB7C3B8),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            item(key = "hero") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(32.dp))
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFF1B2419), Color(0xFF101510), Color(0xFF0D121C))
                            )
                        )
                        .border(
                            1.dp,
                            Brush.linearGradient(listOf(Color(0x66FFFFFF), Color(0x1FFFFFFF), Color(0x33C3A6E8))),
                            RoundedCornerShape(32.dp),
                        )
                        .padding(20.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(13.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(CircleShape)
                                    .background(Color(0x339DB86B))
                                    .border(1.dp, Color(0x55FFFFFF), CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Rounded.AutoAwesome, null, tint = Color(0xFFC7DD9B), modifier = Modifier.size(22.dp))
                            }
                            Column(Modifier.weight(1f)) {
                                Text("SILK PRICING", style = MaterialTheme.typography.labelSmall, color = Color(0xFF9BA7A0), letterSpacing = 1.3.sp)
                                Text("One studio. 88 tools. Zero ads.", style = MaterialTheme.typography.headlineSmall, color = Color(0xFFF3F6F1))
                            }
                        }
                        Text(
                            "Free forever for offline tools with light, non-intrusive ads. Paid tiers unlock more tools, bigger batches, higher limits and remove ads completely.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color(0xFFC3CEC4),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            SilkPerk("0-byte", "server purge", Icons.Outlined.CloudDone, Modifier.weight(1f))
                            SilkPerk("On-device", "PDF engine", Icons.Outlined.Lock, Modifier.weight(1f))
                            SilkPerk("Verified", "entitlements", Icons.Rounded.VerifiedUser, Modifier.weight(1f))
                        }
                    }
                }
            }

            item(key = "free") {
                val free = monthlyPlans.first { it.tier == PlanTier.FREE }
                PlanCard(
                    plan = free,
                    current = user != null && effectiveTier == PlanTier.FREE,
                    highlighted = false,
                    onSelect = { checkout(free) },
                    cta = when {
                        user == null || user.isGuest -> "Continue free"
                        effectiveTier == PlanTier.FREE -> "Your current plan"
                        else -> "Free tier"
                    },
                )
            }

            item(key = "paid-label") {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp, start = 4.dp, end = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("AD-FREE PLANS", style = MaterialTheme.typography.labelSmall, color = Color(0xFF9BA7A0))
                    Text("All paid plans remove ads", style = MaterialTheme.typography.labelSmall, color = Color(0xFFC7DD9B))
                }
            }

            items(monthlyPlans.filter { it.tier != PlanTier.FREE }, key = { "plan-${it.name}" }) { plan ->
                PlanCard(
                    plan = plan,
                    current = user != null && !user.admin && effectiveTier == plan.tier,
                    highlighted = plan.featured || vm.pricingFocus == plan.tier,
                    onSelect = { checkout(plan) },
                    cta = when {
                        user != null && !user.admin && effectiveTier == plan.tier -> "Current plan"
                        else -> "Get ${plan.name} · ${plan.price}"
                    },
                )
            }

            item(key = "yearly") {
                PlanCard(
                    plan = yearlyPlan,
                    current = false,
                    highlighted = vm.pricingFocus == PlanTier.PRO_10,
                    highlightedAccent = Color(0xFFC3A6E8),
                    onSelect = { checkout(yearlyPlan) },
                    cta = "Get Pro Yearly · $24",
                    badge = "BEST VALUE",
                )
            }

            if (statusNote != null) {
                item(key = "status") {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(Color(0x337CC4FA))
                            .border(1.dp, Color(0x557CC4FA), RoundedCornerShape(18.dp))
                            .padding(horizontal = 14.dp, vertical = 11.dp),
                    ) {
                        Text(statusNote!!, style = MaterialTheme.typography.bodySmall, color = Color(0xFFE4EEF5))
                    }
                }
            }

            item(key = "admin") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(24.dp))
                        .background(Color(0x26000000))
                        .border(1.dp, Color(0x26FFFFFF), RoundedCornerShape(24.dp))
                        .padding(16.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("How billing works", style = MaterialTheme.typography.titleMedium, color = Color(0xFFF3F6F1))
                        Text(
                            "• Plans: Free $0, Starter $3, Plus $5, Pro $10 (30 days each) and Pro Yearly $24 (365 days).\n" +
                                "• Admin accounts automatically receive Pro and are ad-free.\n" +
                                "• Paid entitlements are verified on the server. If a subscription lapses or is revoked, the account returns to Free immediately.\n" +
                                "• Checkout is completed on the secure Fileora website; return here and refresh your plan.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFFB7C3B8),
                        )
                        GlassPill(
                            text = if (refreshing) "Refreshing…" else "Refresh plan",
                            selected = true,
                            accent = Color(0xFFC7DD9B),
                            leading = { Icon(Icons.Outlined.OpenInNew, null, tint = Color(0xFF15200F), modifier = Modifier.size(14.dp)) },
                            onClick = {
                                if (refreshing) return@GlassPill
                                if (user == null || user.isGuest) {
                                    haptics.reject()
                                    statusNote = "Sign in first to verify a paid plan."
                                } else {
                                    refreshing = true
                                    statusNote = null
                                    scope.launch {
                                        val ok = vm.repository.refreshProfile()
                                        refreshing = false
                                        if (ok) {
                                            haptics.confirm()
                                            val fresh = vm.repository.state.value.user
                                            statusNote = if (fresh?.adsRemoved == true) {
                                                "Plan verified: ${fresh.planLabel} · ads removed and premium tools unlocked."
                                            } else {
                                                "No active paid subscription found yet for this account. If you just paid, wait a moment and refresh again."
                                            }
                                        } else {
                                            haptics.reject()
                                            statusNote = "Couldn't refresh your plan. Check your connection and try again."
                                        }
                                    }
                                }
                            },
                        )
                    }
                }
            }

            item(key = "footnote") {
                Text(
                    "Prices shown in USD. Local taxes may apply at checkout. Fileora never sells your files and keeps local tools offline.",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = Color(0xFF8C998F),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                )
            }
        }
    }
}

@Composable
private fun SilkPerk(label: String, value: String, icon: androidx.compose.ui.graphics.vector.ImageVector, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Color(0x1AFFFFFF))
            .border(1.dp, Color(0x26FFFFFF), RoundedCornerShape(18.dp))
            .padding(horizontal = 9.dp, vertical = 9.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(icon, null, tint = Color(0xFFC7DD9B), modifier = Modifier.size(15.dp))
        Text(label, style = MaterialTheme.typography.titleSmall.copy(fontSize = 12.sp), color = Color(0xFFF3F6F1), maxLines = 1)
        Text(value, style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp), color = Color(0xFF9BA7A0), maxLines = 1)
    }
}

@Composable
private fun PlanCard(
    plan: PlanUi,
    current: Boolean,
    highlighted: Boolean,
    onSelect: () -> Unit,
    cta: String,
    highlightedAccent: Color = Color(0xFFC7DD9B),
    badge: String? = null,
) {
    val accentColor = when (plan.tier) {
        PlanTier.FREE -> Color(0xFFB7C3B8)
        PlanTier.STARTER_3 -> Color(0xFF8CCBF7)
        PlanTier.PLUS_5 -> Color(0xFFF5B07A)
        PlanTier.PRO_10 -> Color(0xFFD0B8EF)
    }
    val shape = RoundedCornerShape(30.dp)
    val isHighlighted = highlighted || badge != null
    val borderBrush = if (isHighlighted) {
        Brush.linearGradient(listOf(highlightedAccent.copy(alpha = 0.95f), Color(0x44FFFFFF), accentColor.copy(alpha = 0.6f)))
    } else {
        Brush.linearGradient(listOf(Color(0x66FFFFFF), Color(0x14FFFFFF), Color(0x22FFFFFF)))
    }
    val bgBrush = if (isHighlighted) {
        Brush.verticalGradient(listOf(Color(0xFF1D261B), Color(0xFF11150F), Color(0xFF0E131A)))
    } else {
        Brush.verticalGradient(listOf(Color(0xFF151A16), Color(0xFF0E110F)))
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(bgBrush)
            .border(1.dp, borderBrush, shape)
            .padding(18.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text(plan.name, style = MaterialTheme.typography.titleLarge, color = Color(0xFFF3F6F1))
                        if (current) {
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(Color(0x339DB86B))
                                    .border(1.dp, Color(0x669DB86B), CircleShape)
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Outlined.Check, null, tint = Color(0xFFC7DD9B), modifier = Modifier.size(11.dp))
                                    Text("CURRENT", style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp), color = Color(0xFFC7DD9B))
                                }
                            }
                        }
                        if (badge != null) {
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(highlightedAccent.copy(alpha = 0.20f))
                                    .border(1.dp, highlightedAccent.copy(alpha = 0.6f), CircleShape)
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Text(badge, style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.5.sp), color = highlightedAccent)
                            }
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        plan.idealFor,
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF9BA7A0),
                    )
                }
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(
                        plan.price,
                        style = MaterialTheme.typography.displayMedium.copy(
                            fontSize = if (plan.price.length > 2) 46.sp else 52.sp,
                            lineHeight = 50.sp,
                            letterSpacing = (-2).sp,
                            fontFeatureSettings = "tnum",
                        ),
                        color = if (current) Color(0xFFC7DD9B) else Color(0xFFF3F6F1),
                    )
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(1.dp)
                    .background(Brush.horizontalGradient(listOf(Color.Transparent, Color(0x55FFFFFF), Color.Transparent)))
            )

            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                FeatureLine(plan.period.replaceFirstChar { it.uppercase() }, accentColor)
                plan.tier.limits.forEach { line ->
                    FeatureLine(line, accentColor)
                }
                plan.tier.unlocks.forEachIndexed { index, line ->
                    if (index < 2) FeatureLine(line, accentColor)
                }
            }

            if (plan.tier == PlanTier.FREE) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(Color(0x14FFFFFF))
                        .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(20.dp))
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        cta,
                        style = MaterialTheme.typography.titleSmall,
                        color = Color(0xFFE7EEE8),
                    )
                }
            } else if (current) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(highlightedAccent.copy(alpha = 0.18f))
                        .border(1.dp, highlightedAccent.copy(alpha = 0.55f), RoundedCornerShape(20.dp))
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        Icon(Icons.Rounded.CheckCircle, null, tint = highlightedAccent, modifier = Modifier.size(17.dp))
                        Text("Active on your account", style = MaterialTheme.typography.titleSmall, color = highlightedAccent)
                    }
                }
            } else {
                val shapeBtn = RoundedCornerShape(20.dp)
                val haptics = rememberHaptics()
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(shapeBtn)
                        .background(
                            if (isHighlighted) {
                                Brush.horizontalGradient(listOf(highlightedAccent, Color(0xFFA8D8C0)))
                            } else {
                                Brush.horizontalGradient(listOf(Color(0xFFF3F6F1), Color(0xFFCED8CF)))
                            }
                        )
                        .border(1.dp, Color(0x66FFFFFF), shapeBtn)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = {
                                haptics.tap()
                                onSelect()
                            },
                        )
                        .padding(horizontal = 18.dp, vertical = 15.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text(cta, style = MaterialTheme.typography.titleSmall, color = Color(0xFF15200F), fontWeight = FontWeight.Bold)
                        Icon(Icons.Outlined.OpenInNew, null, tint = Color(0xFF15200F), modifier = Modifier.size(15.dp))
                    }
                }
            }

            Text(
                if (plan.tier == PlanTier.FREE) "Offline tools stay free. Free users may see a small non-intrusive banner ad."
                else "Ad-free · verified server-side · no auto-renew trap",
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.5.sp),
                color = Color(0xFF879389),
            )
        }
    }
}

@Composable
private fun FeatureLine(text: String, accent: Color) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(
            modifier = Modifier
                .padding(top = 5.dp)
                .size(13.dp)
                .clip(CircleShape)
                .background(accent.copy(alpha = 0.22f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.Check, null, tint = accent, modifier = Modifier.size(9.dp))
        }
        Text(text, style = MaterialTheme.typography.bodySmall, color = Color(0xFFD5DED6))
    }
}
