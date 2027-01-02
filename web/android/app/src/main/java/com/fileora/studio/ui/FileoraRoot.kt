package com.fileora.studio.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import com.fileora.studio.AppTab
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.Route
import com.fileora.studio.data.AppState
import com.fileora.studio.data.AppUser
import com.fileora.studio.ui.components.BottomPillBar
import com.fileora.studio.ui.components.FreeUserAdBanner
import com.fileora.studio.ui.screens.AllToolsBottomSheet
import com.fileora.studio.ui.screens.BiometricLockScreen
import com.fileora.studio.ui.screens.FilesScreen
import com.fileora.studio.ui.screens.HistoryScreen
import com.fileora.studio.ui.screens.LoginScreen
import com.fileora.studio.ui.screens.PricingScreen
import com.fileora.studio.ui.screens.ProfileScreen
import com.fileora.studio.ui.screens.ToolRunnerScreen
import com.fileora.studio.ui.screens.ToolsHomeScreen
import com.fileora.studio.ui.screens.VaultScreen
import com.fileora.studio.ui.theme.AtmosphericBackground
import com.fileora.studio.ui.theme.FileoraTheme

@Composable
fun FileoraRoot(vm: FileoraViewModel) {
    val state by vm.repository.state.collectAsState()
    val systemDark = isSystemInDarkTheme()
    val dark = state.darkMode ?: systemDark
    val context = LocalContext.current
    val view = LocalView.current

    FileoraTheme(darkMode = state.darkMode) {
        val palette = FileoraTheme.colors

        // Edge-to-edge system bars: transparent and tuned to the active surface.
        SideEffect {
            val window = (view.context as? android.app.Activity)?.window
            if (window != null) {
                val controller = WindowCompat.getInsetsController(window, view)
                val pricingDark = vm.route == Route.Main && vm.tab == AppTab.Plans
                controller.isAppearanceLightStatusBars = !(dark || pricingDark)
                controller.isAppearanceLightNavigationBars = !dark
            }
        }

        LaunchedEffect(Unit) {
            vm.resolveStart()
        }

        LaunchedEffect(vm.message) {
            val msg = vm.message
            if (!msg.isNullOrBlank()) {
                Toast.makeText(context.applicationContext, msg, Toast.LENGTH_LONG).show()
                vm.dismissMessage()
            }
        }

        AnimatedContent(
            targetState = vm.route,
            transitionSpec = {
                fadeIn(spring(stiffness = 520f)) togetherWith fadeOut(spring(stiffness = 900f))
            },
            label = "route",
        ) { route ->
            when (route) {
                Route.Boot -> BootScreen()
                Route.Login -> {
                    BackHandler(enabled = true) {
                        // Keep the welcome screen as the root; the system back exits from here.
                    }
                    LoginScreen(vm)
                }
                Route.Lock -> {
                    val user = state.user
                    if (user == null || user.isGuest) {
                        LaunchedEffect(Unit) { vm.resolveStart() }
                        BootScreen()
                    } else {
                        BackHandler(enabled = true) {
                            // Lock screen blocks back navigation until unlocked or signed out.
                        }
                        BiometricLockScreen(vm, state, user)
                    }
                }
                Route.Main -> {
                    MainTabs(vm, state)
                }
                Route.History -> {
                    BackHandler(enabled = true) { vm.closeHistory() }
                    HistoryScreen(vm, state, onBack = { vm.closeHistory() })
                }
                is Route.Tool -> {
                    val toolRoute = route
                    BackHandler(enabled = true) {
                        vm.backFromTool()
                    }
                    ToolRunnerScreen(
                        vm = vm,
                        state = state,
                        toolId = toolRoute.toolId,
                        presetUris = toolRoute.presetUris,
                        presetPaths = toolRoute.presetPaths,
                    )
                }
            }
        }

        if (vm.allToolsOpen && vm.route == Route.Main) {
            AllToolsBottomSheet(
                vm = vm,
                state = state,
                onDismiss = { vm.allToolsOpen = false },
            )
        }
    }
}

@Composable
private fun MainTabs(vm: FileoraViewModel, state: AppState) {
    BackHandler(enabled = vm.tab != AppTab.Home && !vm.allToolsOpen) {
        vm.tab = AppTab.Home
    }
    AtmosphericBackground(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                when (vm.tab) {
                    AppTab.Home -> ToolsHomeScreen(vm, state)
                    AppTab.Files -> FilesScreen(vm, state)
                    AppTab.Vault -> VaultScreen(vm, state)
                    AppTab.Plans -> PricingScreen(vm, state)
                    AppTab.Profile -> ProfileScreen(vm, state)
                }
            }
            if (state.user?.adsRemoved != true) {
                FreeUserAdBanner(modifier = Modifier.padding(bottom = 2.dp))
            }
            BottomPillBar(
                active = vm.tab,
                onSelect = { next -> vm.tab = next },
            )
        }
    }
}

@Composable
private fun BootScreen() {
    val palette = FileoraTheme.colors
    AtmosphericBackground(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Box(
                modifier = Modifier
                    .size(74.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Brush.linearGradient(listOf(palette.primary, palette.olive)))
                    .border(1.dp, palette.rim, RoundedCornerShape(24.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "F",
                    style = MaterialTheme.typography.displaySmall,
                    color = palette.onPrimary,
                    fontWeight = FontWeight.Bold,
                )
            }
            Spacer(Modifier.height(18.dp))
            Text(
                "FILEORA",
                style = MaterialTheme.typography.titleLarge,
                color = palette.ink,
                letterSpacing = 3.sp,
            )
            Text(
                "STUDIO",
                style = MaterialTheme.typography.labelSmall,
                color = palette.muted,
                letterSpacing = 4.sp,
            )
            Spacer(Modifier.height(26.dp))
            CircularProgressIndicator(
                modifier = Modifier.size(24.dp),
                color = palette.olive,
                strokeWidth = 2.4.dp,
            )
            Spacer(Modifier.height(14.dp))
            Text(
                "Preparing your private workspace…",
                style = MaterialTheme.typography.bodySmall,
                color = palette.muted,
                textAlign = TextAlign.Center,
            )
        }
    }
}
