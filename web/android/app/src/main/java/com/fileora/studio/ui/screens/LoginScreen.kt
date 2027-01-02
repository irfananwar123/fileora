package com.fileora.studio.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.fragment.app.FragmentActivity
import com.fileora.studio.BuildConfig
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.AppUser
import com.fileora.studio.data.PlanTier
import com.fileora.studio.network.ApiException
import com.fileora.studio.network.AuthSession
import com.fileora.studio.ui.components.AvatarBadge
import com.fileora.studio.ui.components.ErrorNotice
import com.fileora.studio.ui.components.InfoNotice
import com.fileora.studio.ui.components.SheetHandle
import com.fileora.studio.ui.components.TierBadge
import com.fileora.studio.ui.theme.AtmosphericBackground
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.ui.theme.GlassTextField
import com.fileora.studio.util.Biometrics
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch

// ---------------------------------------------------------------------------
// Login / onboarding
// ---------------------------------------------------------------------------

@Composable
fun LoginScreen(vm: FileoraViewModel) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var sheetOpen by remember { mutableStateOf(false) }
    var googleBusy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    AtmosphericBackground(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 22.dp),
        ) {
            Spacer(Modifier.height(18.dp))
            // Brand lockup
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                Box(
                    modifier = Modifier
                        .size(42.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Brush.linearGradient(listOf(palette.primary, palette.olive)))
                        .border(1.dp, palette.rim, RoundedCornerShape(14.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("F", style = MaterialTheme.typography.headlineSmall, color = palette.onPrimary, fontWeight = FontWeight.Bold)
                }
                Column {
                    Text("FILEORA", style = MaterialTheme.typography.titleMedium, color = palette.ink, letterSpacing = 2.2.sp)
                    Text("STUDIO · NATIVE ANDROID", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp), color = palette.muted, letterSpacing = 1.2.sp)
                }
            }

            Spacer(Modifier.height(34.dp))
            Text(
                text = "Your documents,\nbeautifully handled.",
                style = MaterialTheme.typography.displaySmall.copy(fontSize = 39.sp, lineHeight = 41.sp, letterSpacing = (-1.6).sp),
                color = palette.ink,
            )
            Spacer(Modifier.height(12.dp))
            Text(
                text = "Merge, compress, scan, sign and convert PDFs right on your phone. Fast local engine, private vault, and a 0-byte server purge whenever you use the cloud.",
                style = MaterialTheme.typography.bodyLarge,
                color = palette.muted,
            )

            Spacer(Modifier.height(22.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                MiniFeature("On-device", "engine", Modifier.weight(1f))
                MiniFeature("0-byte", "server purge", Modifier.weight(1f))
                MiniFeature("AES vault", "private files", Modifier.weight(1f))
            }

            Spacer(Modifier.height(24.dp))
            GlassCard(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(32.dp),
                contentPadding = PaddingValues(20.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Welcome to Fileora", style = MaterialTheme.typography.titleLarge, color = palette.ink)
                    Text(
                        "Sign in to sync plans across devices, or skip straight to the offline tools.",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                    )

                    // Google One-Tap / Credential Manager
                    GoogleButton(
                        busy = googleBusy,
                        onClick = {
                            if (googleBusy) return@GoogleButton
                            val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
                            if (clientId.isBlank()) {
                                haptics.reject()
                                notice = null
                                error = "Google sign-in isn't configured in this build yet. Use Email/Phone or continue free — every offline tool works without an account."
                                return@GoogleButton
                            }
                            scope.launch {
                                googleBusy = true
                                error = null
                                notice = null
                                try {
                                    val idToken = requestGoogleIdToken(context, clientId)
                                    val session = vm.repository.api.loginWithGoogle(idToken)
                                    haptics.confirm()
                                    vm.completeAuth(session)
                                } catch (e: Exception) {
                                    haptics.reject()
                                    error = friendlyGoogleError(e)
                                } finally {
                                    googleBusy = false
                                }
                            }
                        },
                    )

                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(Modifier.weight(1f).height(1.dp).background(palette.hairline))
                        Text("or", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                        Box(Modifier.weight(1f).height(1.dp).background(palette.hairline))
                    }

                    AccentButton(
                        text = "Continue with Email or Phone",
                        onClick = {
                            error = null
                            notice = null
                            sheetOpen = true
                        },
                        leading = { Icon(Icons.Outlined.AlternateEmail, null, tint = palette.onPrimary, modifier = Modifier.size(20.dp)) },
                        modifier = Modifier.fillMaxWidth(),
                    )

                    GlassCard(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(22.dp),
                        contentPadding = PaddingValues(0.dp),
                        onClick = {
                            haptics.tick()
                            vm.continueFree()
                        },
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 15.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                        ) {
                            Text("Skip · Continue Free", style = MaterialTheme.typography.titleSmall, color = palette.ink)
                        }
                    }

                    if (error != null) ErrorNotice(error!!)
                    if (notice != null) InfoNotice(notice!!)
                }
            }

            Spacer(Modifier.height(16.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
            ) {
                Icon(Icons.Outlined.Shield, null, tint = palette.muted, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    "Returning users unlock with fingerprint, face or device PIN. No web view, no browser.",
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.muted,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(26.dp))
        }
    }

    if (sheetOpen) {
        AuthSheet(
            vm = vm,
            onDismiss = { sheetOpen = false },
            onFallbackNotice = { msg -> error = msg },
        )
    }
}

@Composable
private fun MiniFeature(title: String, subtitle: String, modifier: Modifier = Modifier) {
    val palette = FileoraTheme.colors
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(palette.glassTop.copy(alpha = if (palette.dark) 0.22f else 0.46f))
            .border(1.dp, palette.rim.copy(alpha = 0.55f), RoundedCornerShape(18.dp))
            .padding(horizontal = 10.dp, vertical = 10.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1)
        Text(subtitle, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = palette.muted, maxLines = 1)
    }
}

@Composable
private fun GoogleButton(busy: Boolean, onClick: () -> Unit) {
    val palette = FileoraTheme.colors
    val shape = RoundedCornerShape(24.dp)
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(palette.glassStrong.copy(alpha = if (palette.dark) 0.72f else 0.92f))
            .border(1.2.dp, palette.rim, shape)
            .clickable(enabled = !busy, interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), color = palette.ink, strokeWidth = 2.dp)
            } else {
                Text(
                    "G",
                    style = MaterialTheme.typography.titleLarge.copy(fontSize = 21.sp),
                    color = Color(0xFF4285F4),
                    fontWeight = FontWeight.Bold,
                )
            }
            Text(
                if (busy) "Connecting to Google…" else "Continue with Google",
                style = MaterialTheme.typography.titleMedium,
                color = palette.ink,
            )
        }
    }
}

private suspend fun requestGoogleIdToken(context: android.content.Context, serverClientId: String): String {
    val credentialManager = CredentialManager.create(context)
    val option = GetGoogleIdOption.Builder()
        .setFilterByAuthorizedAccounts(false)
        .setServerClientId(serverClientId)
        .setAutoSelectEnabled(false)
        .build()
    val request = GetCredentialRequest.Builder()
        .addCredentialOption(option)
        .build()
    val response = credentialManager.getCredential(context, request)
    val credential = response.credential
    if (credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
        throw IllegalStateException("Google didn't return an ID token. Try another sign-in method.")
    }
    val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
    return googleCredential.idToken
}

private fun friendlyGoogleError(e: Exception): String {
    val raw = e.message.orEmpty()
    return when {
        raw.contains("cancel", ignoreCase = true) -> "Google sign-in was cancelled."
        raw.contains("No credentials", ignoreCase = true) || raw.contains("no credential", ignoreCase = true) ->
            "No Google account is available on this device. Add one in Android Settings or use Email/Phone."
        raw.contains("network", ignoreCase = true) -> "Couldn't reach Google. Check your connection and try again."
        e is ApiException -> e.message ?: "Google sign-in couldn't be completed."
        raw.isNotBlank() -> raw.take(180)
        else -> "Google sign-in isn't available right now. Use Email/Phone or continue free."
    }
}

// ---------------------------------------------------------------------------
// Email / Phone OTP + password fallback bottom sheet
// ---------------------------------------------------------------------------

private enum class AuthMode { OTP, PASSWORD }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AuthSheet(
    vm: FileoraViewModel,
    onDismiss: () -> Unit,
    onFallbackNotice: (String) -> Unit,
) {
    val palette = FileoraTheme.colors
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var mode by remember { mutableStateOf(AuthMode.OTP) }
    var channel by remember { mutableStateOf("email") }
    var target by remember { mutableStateOf("") }
    var otpSent by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    var otpBusy by remember { mutableStateOf(false) }
    var otpError by remember { mutableStateOf<String?>(null) }
    var otpInfo by remember { mutableStateOf<String?>(null) }

    var registerMode by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var passBusy by remember { mutableStateOf(false) }
    var passError by remember { mutableStateOf<String?>(null) }

    val finish: (AuthSession) -> Unit = { session ->
        haptics.confirm()
        onDismiss()
        vm.completeAuth(session)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = Color.Transparent,
        scrimColor = Color.Black.copy(alpha = 0.42f),
        dragHandle = null,
        tonalElevation = 0.dp,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp))
                .background(Brush.verticalGradient(listOf(palette.bgTop, palette.bgBottom)))
                .border(1.dp, palette.rim.copy(alpha = 0.7f), RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp))
                .imePadding()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 22.dp)
                .padding(bottom = 22.dp),
        ) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { SheetHandle() }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(CircleShape)
                        .background(palette.olive.copy(alpha = 0.26f))
                        .border(1.dp, palette.rim.copy(alpha = 0.7f), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (mode == AuthMode.OTP) Icons.Outlined.MailOutline else Icons.Outlined.Lock,
                        null,
                        tint = palette.ink,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        if (mode == AuthMode.OTP) "Sign in with a one-time code" else if (registerMode) "Create your account" else "Sign in with password",
                        style = MaterialTheme.typography.titleLarge,
                        color = palette.ink,
                    )
                    Text(
                        if (mode == AuthMode.OTP) "Email or SMS · no password needed" else "Uses your existing Fileora account",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                    )
                }
                com.fileora.studio.ui.components.CircleIconButton(Icons.Outlined.Close, "Close", onDismiss, size = 38)
            }
            Spacer(Modifier.height(18.dp))

            AnimatedContent(
                targetState = mode to otpSent,
                transitionSpec = { fadeIn(spring(stiffness = 500f)) togetherWith fadeOut() },
                label = "authMode",
            ) { (currentMode, sent) ->
                if (currentMode == AuthMode.OTP && !sent) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            GlassPill(
                                text = "Email code",
                                selected = channel == "email",
                                leading = { Icon(Icons.Outlined.AlternateEmail, null, tint = if (channel == "email") palette.onPrimary else palette.muted, modifier = Modifier.size(15.dp)) },
                                onClick = { channel = "email"; otpError = null },
                                modifier = Modifier.weight(1f),
                            )
                            GlassPill(
                                text = "Phone SMS code",
                                selected = channel == "phone",
                                leading = { Icon(Icons.Outlined.PhoneAndroid, null, tint = if (channel == "phone") palette.onPrimary else palette.muted, modifier = Modifier.size(15.dp)) },
                                onClick = { channel = "phone"; otpError = null },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        GlassTextField(
                            value = target,
                            onValueChange = { target = it; otpError = null },
                            label = if (channel == "email") "Email address" else "Phone number",
                            placeholder = if (channel == "email") "you@example.com" else "+91 98765 43210",
                            leading = {
                                Icon(
                                    if (channel == "email") Icons.Outlined.AlternateEmail else Icons.Outlined.PhoneAndroid,
                                    null,
                                    tint = palette.muted,
                                    modifier = Modifier.size(19.dp),
                                )
                            },
                            keyboardOptions = KeyboardOptions(
                                keyboardType = if (channel == "email") KeyboardType.Email else KeyboardType.Phone,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (otpError != null) ErrorNotice(otpError!!)
                        if (otpInfo != null) InfoNotice(otpInfo!!)
                        AccentButton(
                            text = "Send 6-digit code",
                            loading = otpBusy,
                            enabled = target.isNotBlank() && !otpBusy,
                            onClick = {
                                val trimmed = target.trim()
                                val valid = if (channel == "email") {
                                    Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$").matches(trimmed)
                                } else {
                                    Regex("^\\+?[0-9][0-9 ()\\-]{6,18}$").matches(trimmed)
                                }
                                if (!valid) {
                                    haptics.reject()
                                    otpError = if (channel == "email") "Enter a valid email address like you@example.com." else "Enter a valid phone number including country code."
                                    return@AccentButton
                                }
                                scope.launch {
                                    otpBusy = true
                                    otpError = null
                                    otpInfo = null
                                    try {
                                        vm.repository.api.requestOtp(trimmed, channel)
                                        haptics.confirm()
                                        otpSent = true
                                    } catch (e: ApiException) {
                                        haptics.reject()
                                        if (e.statusCode == 404 || e.statusCode == 405 || e.statusCode == 501) {
                                            onFallbackNotice("One-time codes aren't enabled on the server yet, so we switched to password sign-in.")
                                            passError = "One-time codes aren't enabled on this server yet. Sign in with your email and password below."
                                            mode = AuthMode.PASSWORD
                                        } else {
                                            otpError = e.message ?: "Couldn't send the code."
                                        }
                                    } catch (e: Exception) {
                                        haptics.reject()
                                        otpError = "Couldn't reach the sign-in service. Check your connection or use password sign-in below."
                                    } finally {
                                        otpBusy = false
                                    }
                                }
                            },
                            leading = { Icon(Icons.Outlined.MailOutline, null, tint = palette.onPrimary, modifier = Modifier.size(19.dp)) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            GlassPill(
                                text = "Use password sign-in instead",
                                onClick = {
                                    mode = AuthMode.PASSWORD
                                    otpError = null
                                    otpInfo = null
                                },
                            )
                        }
                    }
                } else if (currentMode == AuthMode.OTP && sent) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Code sent to $target", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                        Text(
                            "Enter the 6-digit code we just sent. It expires shortly, so use the newest one.",
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.muted,
                        )
                        GlassTextField(
                            value = code,
                            onValueChange = { raw -> code = raw.filter { it.isDigit() }.take(6); otpError = null },
                            label = "6-digit verification code",
                            placeholder = "••••••",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (otpError != null) ErrorNotice(otpError!!)
                        if (otpInfo != null) InfoNotice(otpInfo!!)
                        AccentButton(
                            text = "Verify & sign in",
                            loading = otpBusy,
                            enabled = code.length == 6 && !otpBusy,
                            onClick = {
                                scope.launch {
                                    otpBusy = true
                                    otpError = null
                                    try {
                                        val session = vm.repository.api.verifyOtp(target.trim(), channel, code)
                                        finish(session)
                                    } catch (e: ApiException) {
                                        haptics.reject()
                                        otpError = e.message ?: "That code couldn't be verified."
                                    } catch (e: Exception) {
                                        haptics.reject()
                                        otpError = "Couldn't verify the code right now. Check your connection and try again."
                                    } finally {
                                        otpBusy = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            GlassPill(
                                text = "Change email / phone",
                                onClick = { otpSent = false; code = ""; otpError = null },
                                modifier = Modifier.weight(1f),
                            )
                            GlassPill(
                                text = "Use password",
                                onClick = { mode = AuthMode.PASSWORD; otpError = null },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            GlassPill(
                                text = "Sign in",
                                selected = !registerMode,
                                onClick = { registerMode = false; passError = null },
                                modifier = Modifier.weight(1f),
                            )
                            GlassPill(
                                text = "Create account",
                                selected = registerMode,
                                onClick = { registerMode = true; passError = null },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        if (registerMode) {
                            GlassTextField(
                                value = name,
                                onValueChange = { name = it; passError = null },
                                label = "Full name",
                                placeholder = "Aarav Sharma",
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        GlassTextField(
                            value = email,
                            onValueChange = { email = it; passError = null },
                            label = "Email address",
                            placeholder = "you@example.com",
                            leading = { Icon(Icons.Outlined.AlternateEmail, null, tint = palette.muted, modifier = Modifier.size(19.dp)) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        GlassTextField(
                            value = password,
                            onValueChange = { password = it; passError = null },
                            label = "Password",
                            placeholder = if (registerMode) "At least 8 characters" else "Your password",
                            leading = { Icon(Icons.Outlined.Lock, null, tint = palette.muted, modifier = Modifier.size(19.dp)) },
                            trailing = {
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .clickable(
                                            interactionSource = remember { MutableInteractionSource() },
                                            indication = null,
                                        ) {
                                            haptics.tick()
                                            showPassword = !showPassword
                                        },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                        if (showPassword) "Hide password" else "Show password",
                                        tint = palette.muted,
                                        modifier = Modifier.size(19.dp),
                                    )
                                }
                            },
                            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (passError != null) ErrorNotice(passError!!)
                        AccentButton(
                            text = if (registerMode) "Create account & continue" else "Sign in",
                            loading = passBusy,
                            enabled = email.isNotBlank() && password.length >= (if (registerMode) 8 else 1) && (if (registerMode) name.isNotBlank() else true) && !passBusy,
                            onClick = {
                                val trimmedEmail = email.trim()
                                if (!Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$").matches(trimmedEmail)) {
                                    haptics.reject()
                                    passError = "Enter a valid email address."
                                    return@AccentButton
                                }
                                scope.launch {
                                    passBusy = true
                                    passError = null
                                    try {
                                        val session = if (registerMode) {
                                            vm.repository.api.register(name.trim(), trimmedEmail, password)
                                        } else {
                                            vm.repository.api.login(trimmedEmail, password)
                                        }
                                        finish(session)
                                    } catch (e: ApiException) {
                                        haptics.reject()
                                        passError = e.message ?: "Sign-in failed. Check your details and try again."
                                    } catch (e: Exception) {
                                        haptics.reject()
                                        passError = "Couldn't reach the sign-in service. Check your connection and try again."
                                    } finally {
                                        passBusy = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (!registerMode) {
                            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                                GlassPill(
                                    text = "Use a one-time code instead",
                                    onClick = { mode = AuthMode.OTP; otpSent = false; passError = null },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Biometric unlock gate for returning users
// ---------------------------------------------------------------------------

@Composable
fun BiometricLockScreen(vm: FileoraViewModel, state: AppState, user: AppUser) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val haptics = rememberHaptics()
    var error by remember { mutableStateOf<String?>(null) }
    var prompting by remember { mutableStateOf(false) }
    var attemptCount by remember { mutableIntStateOf(0) }
    val available = remember { (context as? FragmentActivity)?.let { Biometrics.isAvailable(it) } ?: false }

    val attempt: () -> Unit = {
        val activity = context as? FragmentActivity
        if (activity == null || prompting) {
            // ignore
        } else if (!Biometrics.isAvailable(activity)) {
            error = "Biometric unlock isn't set up on this device. You can continue without it and re-enable it later in Profile."
        } else {
            error = null
            prompting = true
            Biometrics.authenticate(
                activity = activity,
                title = "Unlock Fileora",
                subtitle = "Confirm it's you to open ${user.name.ifBlank { "your workspace" }}",
                onSuccess = {
                    prompting = false
                    haptics.confirm()
                    vm.unlock()
                },
                onError = { message ->
                    prompting = false
                    error = message
                },
            )
        }
    }

    LaunchedEffect(attemptCount) {
        attempt()
    }

    AtmosphericBackground(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            AvatarBadge(user.name, size = 84)
            Spacer(Modifier.height(18.dp))
            Text(
                "Welcome back, ${user.name.substringBefore(' ').ifBlank { "there" }}",
                style = MaterialTheme.typography.headlineMedium,
                color = palette.ink,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TierBadge(user.effectiveTier)
                if (user.adsRemoved) {
                    Text("Ad-free", style = MaterialTheme.typography.labelSmall, color = palette.positive)
                }
            }
            Spacer(Modifier.height(22.dp))
            GlassCard(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(32.dp),
                contentPadding = PaddingValues(horizontal = 22.dp, vertical = 24.dp),
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        modifier = Modifier
                            .size(68.dp)
                            .clip(CircleShape)
                            .background(palette.olive.copy(alpha = 0.25f))
                            .border(1.dp, palette.rim, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (prompting) {
                            CircularProgressIndicator(Modifier.size(28.dp), color = palette.ink, strokeWidth = 2.5.dp)
                        } else {
                            Icon(Icons.Rounded.Fingerprint, null, tint = palette.ink, modifier = Modifier.size(34.dp))
                        }
                    }
                    Text(
                        if (prompting) "Waiting for biometric confirmation…" else "Biometric unlock is on",
                        style = MaterialTheme.typography.titleMedium,
                        color = palette.ink,
                        textAlign = TextAlign.Center,
                    )
                    Text(
                        "Use your fingerprint, face or device PIN to unlock your workspace. Files stay on this device.",
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.muted,
                        textAlign = TextAlign.Center,
                    )
                    if (error != null) ErrorNotice(error!!)
                    AccentButton(
                        text = if (prompting) "Authenticating…" else "Unlock with biometrics",
                        loading = prompting,
                        onClick = {
                            if (!prompting) {
                                attemptCount += 1
                            }
                        },
                        leading = { Icon(Icons.Rounded.Lock, null, tint = palette.onPrimary, modifier = Modifier.size(19.dp)) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (!available || error != null) {
                        GlassPill(
                            text = "Continue without biometrics",
                            onClick = {
                                haptics.tick()
                                vm.disableBiometricAndContinue()
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    GlassPill(
                        text = "Sign out instead",
                        onClick = {
                            haptics.tick()
                            vm.logout()
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}
