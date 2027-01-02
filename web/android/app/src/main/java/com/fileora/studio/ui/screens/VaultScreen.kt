package com.fileora.studio.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fileora.studio.FileoraViewModel
import com.fileora.studio.data.AppState
import com.fileora.studio.data.VaultEntry
import com.fileora.studio.ui.components.CircleIconButton
import com.fileora.studio.ui.components.ErrorNotice
import com.fileora.studio.ui.components.FileTypeBadge
import com.fileora.studio.ui.components.ScreenHeader
import com.fileora.studio.ui.components.formatBytes
import com.fileora.studio.ui.components.formatDate
import com.fileora.studio.ui.theme.FileoraTheme
import com.fileora.studio.ui.theme.rememberHaptics
import com.fileora.studio.ui.theme.AccentButton
import com.fileora.studio.ui.theme.GlassCard
import com.fileora.studio.ui.theme.GlassPill
import com.fileora.studio.util.Biometrics
import com.fileora.studio.util.FileSharing
import com.fileora.studio.vault.VaultCrypto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun VaultScreen(vm: FileoraViewModel, state: AppState) {
    val palette = FileoraTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val vaultCrypto = remember { VaultCrypto(context.applicationContext) }

    var unlocked by rememberSaveable { mutableStateOf(false) }
    var authBusy by remember { mutableStateOf(false) }
    var authError by remember { mutableStateOf<String?>(null) }
    var actionError by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var pendingRemove by remember { mutableStateOf<VaultEntry?>(null) }

    // Vault contents re-lock whenever Fileora leaves the foreground.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                unlocked = false
                authBusy = false
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val addLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            adding = true
            actionError = null
            scope.launch {
                val entry = withContext(Dispatchers.IO) { vaultCrypto.addFromUri(vm.repository, uri) }
                adding = false
                if (entry != null) {
                    haptics.confirm()
                    vm.message = "${entry.name} encrypted and added to your vault."
                } else {
                    haptics.reject()
                    actionError = "That file couldn't be encrypted into the vault. Try another file."
                }
            }
        }
    }

    fun attemptUnlock() {
        val activity = context as? FragmentActivity
        if (activity == null) {
            authError = "Vault unlock needs an active screen."
            return
        }
        if (authBusy) return
        authBusy = true
        authError = null
        Biometrics.authenticate(
            activity = activity,
            title = "Unlock private vault",
            subtitle = "Confirm it's you to decrypt your vault files",
            onSuccess = {
                authBusy = false
                unlocked = true
                actionError = null
                haptics.confirm()
            },
            onError = { message ->
                authBusy = false
                authError = message
            },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().statusBarsPadding(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 132.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "header") {
            ScreenHeader(
                title = "Private vault",
                subtitle = "AES-256-GCM encrypted files · biometric unlock",
                trailing = {
                    if (unlocked) {
                        CircleIconButton(Icons.Outlined.LockOpen, "Lock vault", {
                            haptics.tick()
                            unlocked = false
                            actionError = null
                        })
                    }
                },
            )
        }

        if (!unlocked) {
            item(key = "locked-card") {
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(32.dp),
                    tint = palette.lilac.copy(alpha = 0.12f),
                    contentPadding = PaddingValues(24.dp),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(13.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(82.dp)
                                .clip(CircleShape)
                                .background(palette.lilac.copy(alpha = 0.28f))
                                .border(1.dp, palette.rim, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Rounded.Lock, null, tint = palette.ink, modifier = Modifier.size(38.dp))
                        }
                        Text("Your private vault is locked", style = MaterialTheme.typography.headlineSmall, color = palette.ink, textAlign = TextAlign.Center)
                        Text(
                            "Files in the vault are encrypted on this device with a key held by Android Keystore. Unlock with your fingerprint, face or device PIN to add, open or share them.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = palette.muted,
                            textAlign = TextAlign.Center,
                        )
                        if (state.vault.isNotEmpty()) {
                            GlassPill(
                                text = "${state.vault.size} encrypted file${if (state.vault.size == 1) "" else "s"} · ${formatBytes(state.vault.sumOf { it.sizeBytes })}",
                                leading = { Icon(Icons.Rounded.Shield, null, tint = palette.inkSoft, modifier = Modifier.size(15.dp)) },
                            )
                        }
                        if (authError != null) ErrorNotice(authError!!)
                        AccentButton(
                            text = if (authBusy) "Waiting for confirmation…" else "Unlock with biometrics",
                            onClick = { attemptUnlock() },
                            loading = authBusy,
                            enabled = !authBusy,
                            leading = { Icon(Icons.Rounded.Fingerprint, null, tint = palette.onPrimary, modifier = Modifier.size(20.dp)) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text(
                            "If biometrics aren't set up, add a screen lock in Android Settings first. The vault stays locked when Fileora is in the background.",
                            style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                            color = palette.muted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        } else {
            item(key = "unlocked-summary") {
                GlassCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(28.dp),
                    tint = palette.olive.copy(alpha = 0.12f),
                    contentPadding = PaddingValues(17.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(CircleShape)
                                    .background(palette.olive.copy(alpha = 0.34f))
                                    .border(1.dp, palette.rim.copy(alpha = 0.7f), CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Rounded.Shield, null, tint = palette.ink, modifier = Modifier.size(22.dp))
                            }
                            Column(Modifier.weight(1f)) {
                                Text("Vault unlocked", style = MaterialTheme.typography.titleLarge, color = palette.ink)
                                Text(
                                    "${state.vault.size} file${if (state.vault.size == 1) "" else "s"} · ${formatBytes(state.vault.sumOf { it.sizeBytes })} encrypted at rest",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = palette.muted,
                                )
                            }
                        }
                        AccentButton(
                            text = if (adding) "Encrypting…" else "Add file to vault",
                            onClick = {
                                haptics.tap()
                                actionError = null
                                addLauncher.launch(arrayOf("*/*"))
                            },
                            loading = adding,
                            enabled = !adding,
                            leading = { Icon(Icons.Outlined.Add, null, tint = palette.onPrimary, modifier = Modifier.size(19.dp)) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (actionError != null) ErrorNotice(actionError!!)
                    }
                }
            }

            if (state.vault.isEmpty()) {
                item(key = "vault-empty") {
                    GlassCard(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(26.dp),
                        contentPadding = PaddingValues(22.dp),
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Text("Nothing in the vault yet", style = MaterialTheme.typography.titleMedium, color = palette.ink)
                            Text(
                                "Add IDs, certificates, contracts or scans. They're encrypted before touching app storage and only decrypt while the vault is unlocked.",
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.muted,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
            } else {
                item(key = "vault-label") {
                    Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("ENCRYPTED FILES", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                        Text("${state.vault.size} items", style = MaterialTheme.typography.labelSmall, color = palette.muted)
                    }
                }
                items(state.vault, key = { it.id }) { entry ->
                    VaultEntryRow(
                        entry = entry,
                        onOpen = {
                            haptics.tap()
                            actionError = null
                            scope.launch {
                                val file = withContext(Dispatchers.IO) { vaultCrypto.exportToCache(entry) }
                                if (file != null) {
                                    if (!FileSharing.open(context, file, entry.mime)) {
                                        actionError = "No app on this phone can open ${entry.name}. Try sharing it instead."
                                    }
                                } else {
                                    haptics.reject()
                                    actionError = "Couldn't decrypt ${entry.name}. The vault key may have changed."
                                }
                            }
                        },
                        onShare = {
                            haptics.tap()
                            actionError = null
                            scope.launch {
                                val file = withContext(Dispatchers.IO) { vaultCrypto.exportToCache(entry) }
                                if (file != null) {
                                    if (!FileSharing.share(context, file, entry.mime)) {
                                        actionError = "Couldn't open the share sheet for ${entry.name}."
                                    }
                                } else {
                                    haptics.reject()
                                    actionError = "Couldn't decrypt ${entry.name} for sharing."
                                }
                            }
                        },
                        onRemove = {
                            haptics.tick()
                            pendingRemove = entry
                        },
                    )
                }
            }

            item(key = "vault-note") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(horizontal = 4.dp)) {
                    Icon(Icons.Rounded.Lock, null, tint = palette.muted, modifier = Modifier.size(14.dp))
                    Text(
                        "Decrypted copies for Open or Share are written to app cache only. Lock the vault and remove the file from your vault when you're done.",
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                        color = palette.muted,
                    )
                }
            }
        }
    }

    pendingRemove?.let { entry ->
        AlertDialog(
            onDismissRequest = { pendingRemove = null },
            containerColor = palette.bgTop,
            titleContentColor = palette.ink,
            textContentColor = palette.muted,
            title = { Text("Remove from vault?", style = MaterialTheme.typography.titleLarge) },
            text = { Text("${entry.name} will be permanently deleted from encrypted storage. This can't be undone.", style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    vm.repository.removeVaultEntry(entry.id)
                    pendingRemove = null
                    vm.message = "${entry.name} removed from the vault."
                }) {
                    Text("Remove", color = palette.danger, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptics.tick()
                    pendingRemove = null
                }) {
                    Text("Keep", color = palette.ink)
                }
            },
        )
    }
}

@Composable
private fun VaultEntryRow(
    entry: VaultEntry,
    onOpen: () -> Unit,
    onShare: () -> Unit,
    onRemove: () -> Unit,
) {
    val palette = FileoraTheme.colors
    GlassCard(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        contentPadding = PaddingValues(12.dp),
        onClick = onOpen,
        onClickLabel = "Open ${entry.name}",
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            FileTypeBadge(entry.name, size = 44)
            Column(Modifier.weight(1f)) {
                Text(entry.name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(2.dp))
                Text(
                    "${formatBytes(entry.sizeBytes)} · ${formatDate(entry.addedAt)}",
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp),
                    color = palette.muted,
                    maxLines = 1,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Rounded.Lock, null, tint = palette.positive, modifier = Modifier.size(11.dp))
                    Text("Encrypted with Keystore", style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp), color = palette.muted)
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Row {
                    CircleIconButton(Icons.Outlined.Share, "Share ${entry.name}", onShare, size = 34)
                    Spacer(Modifier.width(4.dp))
                    CircleIconButton(Icons.Outlined.DeleteOutline, "Remove ${entry.name}", onRemove, size = 34, tint = palette.danger)
                }
            }
        }
    }
}
