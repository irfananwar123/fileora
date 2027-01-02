package com.fileora.studio.ui.screens

import android.content.Intent
import android.provider.Settings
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Logout
import androidx.compose.material.icons.outlined.PrivacyTip
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.SettingsBrightness
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.fragment.app.FragmentActivity
import com.fileora.studio.BuildConfig
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.PlanTier
import com.fileora.studio.ui.components.AvatarBadge
import com.fileora.studio.ui.components.InfoNotice
import com.fileora.studio.ui.components.ScreenHeader
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.SpecularDivider
import com.fileora.studio.util.Biometrics
import kotlinx.coroutines.launch

@Composable
fun ProfileScreen(vm: FileoraViewModel, state: AppState) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val user = state.user
    val isGuest = user == null || user.isGuest
    val effectiveTier = user?.effectiveTier ?: PlanTier.FREE
    val themeMode = when (state.darkMode) {
        true -> "dark"
        false -> "light"
        else -> "system"
    }
    val biometricAvailable = remember { (context as? FragmentActivity)?.let { Biometrics.isAvailable(it) } ?: false }
    var refreshing by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var confirmLogout by remember { mutableStateOf(false) }
    var confirmForgetGuest by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = Modifier.fillMaxSize().statusBarsPadding(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 132.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "header") {
            ScreenHeader(
                title = "Profile",
                subtitle = "Account, appearance, privacy and security",
            )
        }

        item(key = "identity") {
            GlassCard(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(30.dp),
                tint = palette.olive.copy(alpha = 0.10f),
                contentPadding = PaddingValues(18.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(13.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                        AvatarBadge(user?.name ?: "Guest", size = 58)
                        Column(Modifier.weight(1f)) {
                            Text(
                                user?.name?.ifBlank { "Guest" } ?: "Guest",
                                style = MaterialTheme.typography.headlineSmall,
                                color = palette.ink,
                                maxLines = 1,
                            )
                            Text(
                                if (isGuest) "Local guest · files stay on this device" else user?.email?.ifBlank { user.phone.ifBlank { "Signed in" } } ?: "",
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.muted,
                                maxLines = 1,
                            )
                            Spacer(Modifier.height(6.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                TierBadge(effectiveTier)
                                if (user?.admin == true) {
                                    GlassPill(
                                        text = "ADMIN",
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                    )
                                }
                                if (user?.adsRemoved == true) {
                                    Text("Ad-free", style = MaterialTheme.typography.labelSmall, color = palette.positive)
                                }
                            }
                        }
                    }

                    if (user != null && !isGuest) {
                        SpecularDivider()
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            ProfileStat(
                                label = "Tasks today",
                                value = (state.tasksToday).toString(),
                                hint = effectiveTier.dailyTasks?.let { "of $it" } ?: "unlimited",
                                modifier = Modifier.weight(1f),
                            )
                            ProfileStat(
                                label = "File limit",
                                value = "${effectiveTier.maxFileMb}",
                                hint = "MB max",
                                modifier = Modifier.weight(1f),
                            )
                            ProfileStat(
                                label = "Batch",
                                value = "${effectiveTier.batch}",
                                hint = "files / run",
                                modifier = Modifier.weight(1f),
                            )
                        }
                        user.currentPeriodEnd?.takeIf { it.isNotBlank() }?.let { end ->
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                                Icon(Icons.Rounded.VerifiedUser, null, tint = palette.positive, modifier = Modifier.size(15.dp))
                                Text(
                                    "Subscription ${user.subscriptionStatus.lowercase()} · renews / ends $end",
                                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                                    color = palette.muted,
                                )
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            GlassPill(
                                text = if (refreshing) "Refreshing…" else "Refresh account",
                                leading = { Icon(Icons.Outlined.Refresh, null, tint = palette.inkSoft, modifier = Modifier.size(15.dp)) },
                                onClick = {
                                    if (refreshing) return@GlassPill
                                    refreshing = true
                                    notice = null
                                    scope.launch {
                                        val ok = vm.repository.refreshProfile()
                                        refreshing = false
                                        if (ok) {
                                            haptics.confirm()
                                            notice = "Account and plan refreshed from the server."
                                        } else {
                                            haptics.reject()
                                            notice = "Couldn't refresh right now. You may be offline; existing files and tools still work."
                                        }
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            )
                            GlassPill(
                                text = "Manage plan",
                                selected = effectiveTier.rank > 0,
                                leading = { Icon(Icons.Outlined.ChevronRight, null, tint = if (effectiveTier.rank > 0) palette.onPrimary else palette.inkSoft, modifier = Modifier.size(15.dp)) },
                                onClick = {
                                    haptics.tap()
                                    vm.openPricing()
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    } else {
                        InfoNotice("You're using Fileora as a guest. Offline tools work without an account; sign in to use the secure cloud and sync your plan across devices.")
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            AccentButton(
                                text = "Sign in",
                                onClick = {
                                    haptics.tap()
                                    vm.goToLogin()
                                },
                                modifier = Modifier.weight(1f),
                            )
                            GlassPill(
                                text = "See plans",
                                onClick = {
                                    haptics.tap()
                                    vm.openPricing()
                                },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 15.dp),
                            )
                        }
                    }
                }
            }
        }

        if (notice != null) {
            item(key = "notice") {
                InfoNotice(notice!!)
            }
        }

        item(key = "appearance") {
            SettingsCard(title = "Appearance", icon = Icons.Outlined.SettingsBrightness) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    ThemeOption(
                        label = "System",
                        icon = Icons.Outlined.SettingsBrightness,
                        selected = themeMode == "system",
                        onClick = {
                            haptics.tick()
                            vm.repository.setThemeMode("system")
                        },
                        modifier = Modifier.weight(1f),
                    )
                    ThemeOption(
                        label = "Light",
                        icon = Icons.Outlined.LightMode,
                        selected = themeMode == "light",
                        onClick = {
                            haptics.tick()
                            vm.repository.setThemeMode("light")
                        },
                        modifier = Modifier.weight(1f),
                    )
                    ThemeOption(
                        label = "Dark",
                        icon = Icons.Outlined.DarkMode,
                        selected = themeMode == "dark",
                        onClick = {
                            haptics.tick()
                            vm.repository.setThemeMode("dark")
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
                Text(
                    "Light uses the soft mint-sky mesh; Dark switches to the deep ink mesh with olive glass cards. The Plans tab always uses dark silk.",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = palette.muted,
                )
            }
        }

        item(key = "security") {
            SettingsCard(title = "Security & privacy", icon = Icons.Rounded.Shield) {
                ToggleRow(
                    title = "Biometric app lock",
                    subtitle = when {
                        isGuest -> "Sign in to enable lock on launch for returning users."
                        !biometricAvailable -> "Set up a fingerprint, face or screen lock in Android Settings first."
                        state.biometricEnabled -> "Returning users unlock with fingerprint, face or device PIN."
                        else -> "Off. Your workspace opens directly when you return."
                    },
                    enabled = !isGuest && biometricAvailable,
                    checked = !isGuest && state.biometricEnabled,
                    onToggle = {
                        haptics.tick()
                        val next = !state.biometricEnabled
                        if (next) {
                            val activity = context as? FragmentActivity
                            if (activity != null && Biometrics.isAvailable(activity)) {
                                Biometrics.authenticate(
                                    activity = activity,
                                    title = "Enable Fileora lock",
                                    subtitle = "Confirm it's you to turn on biometric unlock",
                                    onSuccess = {
                                        haptics.confirm()
                                        vm.repository.setBiometricEnabled(true)
                                        notice = "Biometric app lock is on for this device."
                                    },
                                    onError = { msg ->
                                        haptics.reject()
                                        notice = msg
                                    },
                                )
                            } else {
                                haptics.reject()
                                notice = "Biometrics aren't set up on this device. Add a screen lock in Android Settings."
                            }
                        } else {
                            vm.repository.setBiometricEnabled(false)
                            notice = "Biometric app lock is off."
                        }
                    },
                )
                SpecularDivider()
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(palette.lilac.copy(alpha = 0.25f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Outlined.Lock, null, tint = palette.ink, modifier = Modifier.size(19.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Private vault", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        Text(
                            "${state.vault.size} file${if (state.vault.size == 1) "" else "s"} · AES-256-GCM encrypted with Android Keystore",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                    GlassPill(
                        text = "Open",
                        onClick = {
                            haptics.tick()
                            vm.tab = com.fileora.studio.AppTab.Vault
                        },
                    )
                }
                SpecularDivider()
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(palette.olive.copy(alpha = 0.28f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Outlined.PrivacyTip, null, tint = palette.ink, modifier = Modifier.size(19.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text("On-device by default", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        Text(
                            "Local tools never upload. Cloud jobs use your bearer session and stay purgeable at 0 bytes.",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                }
                GlassPill(
                    text = "Open Android app settings",
                    leading = { Icon(Icons.Outlined.SettingsBrightness, null, tint = palette.inkSoft, modifier = Modifier.size(15.dp)) },
                    onClick = {
                        haptics.tick()
                        runCatching {
                            val intent = Intent(
                                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                android.net.Uri.parse("package:${context.packageName}"),
                            )
                            context.startActivity(intent)
                        }
                    },
                )
            }
        }

        item(key = "activity") {
            SettingsCard(title = "Activity & insights", icon = Icons.Outlined.Refresh) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "${state.activity.size} recorded run${if (state.activity.size == 1) "" else "s"}",
                            style = MaterialTheme.typography.titleSmall,
                            color = palette.ink,
                        )
                        Text(
                            "Weekly run chart, success rate, on-device vs cloud split and output timeline.",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                }
                GlassPill(
                    text = "Open activity hub",
                    leading = { Icon(Icons.Outlined.ChevronRight, null, tint = palette.inkSoft, modifier = Modifier.size(15.dp)) },
                    onClick = {
                        haptics.tap()
                        vm.openHistory()
                    },
                )
            }
        }

        item(key = "storage") {
            SettingsCard(title = "Storage on this device", icon = Icons.Outlined.DeleteOutline) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "${state.files.size} results · ${formatBytes(state.localUsedBytes)} used by Fileora",
                            style = MaterialTheme.typography.titleSmall,
                            color = palette.ink,
                        )
                        Text(
                            "${formatBytes(state.storageFreeBytes)} free of ${formatBytes(state.storageTotalBytes)} on device storage",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    GlassPill(
                        text = "Open library",
                        onClick = {
                            haptics.tick()
                            vm.tab = com.fileora.studio.AppTab.Files
                        },
                        modifier = Modifier.weight(1f),
                    )
                    GlassPill(
                        text = "Refresh storage",
                        onClick = {
                            haptics.tick()
                            vm.repository.refreshStorage()
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        item(key = "about") {
            SettingsCard(title = "About Fileora", icon = Icons.Outlined.PrivacyTip) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.weight(1f)) {
                        Text("Fileora Studio for Android", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        Text(
                            "Version ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · native Jetpack Compose",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                    }
                }
                Text(
                    "100% native app: no WebView, no website shell. 88 tools, 48 with an on-device engine, plus optional secure cloud processing and a 0-byte server purge shield.",
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.muted,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Icon(Icons.Rounded.Fingerprint, null, tint = palette.muted, modifier = Modifier.size(14.dp))
                    Text(
                        "Server: ${BuildConfig.API_BASE_URL.removePrefix("https://").removePrefix("http://")}",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                        color = palette.muted,
                        maxLines = 1,
                    )
                }
            }
        }

        item(key = "session") {
            if (!isGuest) {
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(24.dp),
                    contentPadding = PaddingValues(0.dp),
                    onClick = {
                        haptics.tick()
                        confirmLogout = true
                    },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 15.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Icon(Icons.Outlined.Logout, null, tint = palette.danger, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Sign out", style = MaterialTheme.typography.titleSmall, color = palette.danger)
                    }
                }
            } else {
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(24.dp),
                    contentPadding = PaddingValues(0.dp),
                    onClick = {
                        haptics.tick()
                        confirmForgetGuest = true
                    },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 15.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Icon(Icons.Outlined.Logout, null, tint = palette.danger, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Return to welcome screen", style = MaterialTheme.typography.titleSmall, color = palette.danger)
                    }
                }
            }
        }

        item(key = "footer") {
            Text(
                "Fileora Studio · built for privacy-first document work.",
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                color = palette.muted,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            containerColor = palette.bgTop,
            titleContentColor = palette.ink,
            textContentColor = palette.muted,
            title = { Text("Sign out of Fileora?", style = MaterialTheme.typography.titleLarge) },
            text = { Text("Your local files and encrypted vault stay on this device. Cloud tools and account sync will need you to sign in again.", style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    confirmLogout = false
                    vm.logout()
                }) {
                    Text("Sign out", color = palette.danger, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptics.tick()
                    confirmLogout = false
                }) {
                    Text("Cancel", color = palette.ink)
                }
            },
        )
    }

    if (confirmForgetGuest) {
        AlertDialog(
            onDismissRequest = { confirmForgetGuest = false },
            containerColor = palette.bgTop,
            titleContentColor = palette.ink,
            textContentColor = palette.muted,
            title = { Text("Return to welcome screen?", style = MaterialTheme.typography.titleLarge) },
            text = { Text("Local files stay in your library. You can continue as a guest again or sign in with an account.", style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    confirmForgetGuest = false
                    vm.logout()
                }) {
                    Text("Continue", color = palette.danger, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptics.tick()
                    confirmForgetGuest = false
                }) {
                    Text("Cancel", color = palette.ink)
                }
            },
        )
    }
}

@Composable
private fun ProfileStat(label: String, value: String, hint: String, modifier: Modifier = Modifier) {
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
private fun SettingsCard(
    title: String,
    icon: ImageVector,
    content: @Composable () -> Unit,
) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        contentPadding = PaddingValues(17.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Icon(icon, null, tint = palette.inkSoft, modifier = Modifier.size(18.dp))
                Text(title, style = MaterialTheme.typography.titleMedium, color = palette.ink)
            }
            content()
        }
    }
}

@Composable
private fun ThemeOption(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = FileoraTheme.colors
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier = modifier
            .clip(shape)
            .background(if (selected) palette.primary else palette.glassTop.copy(alpha = if (palette.dark) 0.24f else 0.52f))
            .border(1.dp, if (selected) palette.primary else palette.rim.copy(alpha = 0.55f), shape)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Icon(icon, null, tint = if (selected) palette.onPrimary else palette.inkSoft, modifier = Modifier.size(20.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = if (selected) palette.onPrimary else palette.inkSoft,
        )
    }
}

@Composable
private fun ToggleRow(
    title: String,
    subtitle: String,
    enabled: Boolean,
    checked: Boolean,
    onToggle: () -> Unit,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(CircleShape)
                .background(palette.olive.copy(alpha = 0.28f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.Fingerprint, null, tint = palette.ink, modifier = Modifier.size(19.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = palette.ink)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = palette.muted)
        }
        val shape = RoundedCornerShape(20.dp)
        Box(
            modifier = Modifier
                .clip(shape)
                .background(
                    if (checked) Brush.horizontalGradient(listOf(palette.olive, palette.sky))
                    else Brush.horizontalGradient(listOf(palette.track, palette.track))
                )
                .border(1.dp, palette.rim.copy(alpha = 0.55f), shape)
                .clickable(
                    enabled = enabled,
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                ) {
                    haptics.tick()
                    onToggle()
                }
                .padding(horizontal = 13.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (checked) "ON" else "OFF",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp, letterSpacing = 0.8.sp),
                color = if (checked) Color(0xFF15200F) else if (enabled) palette.inkSoft else palette.muted,
            )
        }
    }
}
