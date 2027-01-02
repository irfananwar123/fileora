package com.fileora.studio

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fileora.studio.data.FileoraRepository
import com.fileora.studio.data.PlanTier
import com.fileora.studio.network.AuthSession
import com.fileora.studio.network.FileoraApi
import kotlinx.coroutines.launch

sealed interface Route {
    data object Boot : Route
    data object Login : Route
    data object Lock : Route
    data object Main : Route
    data object History : Route
    data class Tool(
        val toolId: String,
        val presetUris: List<String> = emptyList(),
        val presetPaths: List<String> = emptyList(),
    ) : Route
}

enum class AppTab(val label: String) {
    Home("Home"),
    Files("Files"),
    Vault("Vault"),
    Plans("Plans"),
    Profile("Profile"),
}

class FileoraViewModel(application: Application) : AndroidViewModel(application) {
    val repository: FileoraRepository = (application as FileoraApp).repository

    var route by mutableStateOf<Route>(Route.Boot)
        private set
    var tab by mutableStateOf(AppTab.Home)
    var allToolsOpen by mutableStateOf(false)
    var allToolsQuery by mutableStateOf("")
    var allToolsCategory by mutableStateOf("all")
    var allToolsFocusSearch by mutableStateOf(false)
    var pricingFocus by mutableStateOf<PlanTier?>(null)
    var message by mutableStateOf<String?>(null)

    fun resolveStart() {
        if (route != Route.Boot) return
        val state = repository.state.value
        val user = state.user
        route = when {
            user == null -> Route.Login
            !user.isGuest && state.biometricEnabled && state.locked -> Route.Lock
            else -> Route.Main
        }
    }

    fun completeAuth(session: AuthSession) {
        repository.completeAuth(session)
        route = Route.Main
        tab = AppTab.Home
    }

    fun continueFree() {
        repository.continueFree()
        route = Route.Main
        tab = AppTab.Home
    }

    fun unlock() {
        repository.unlock()
        route = Route.Main
    }

    fun disableBiometricAndContinue() {
        repository.setBiometricEnabled(false)
        repository.unlock()
        route = Route.Main
    }

    fun goToLogin() {
        route = Route.Login
    }

    fun logout() {
        viewModelScope.launch {
            repository.logout()
            allToolsOpen = false
            route = Route.Login
            tab = AppTab.Home
        }
    }

    fun navigate(next: Route) {
        route = next
    }

    fun openTool(
        toolId: String,
        presetUris: List<String> = emptyList(),
        presetPaths: List<String> = emptyList(),
    ) {
        repository.rememberTool(toolId)
        allToolsOpen = false
        route = Route.Tool(toolId, presetUris, presetPaths)
    }

    /** Opens a follow-up tool with the finished output pre-selected (tool chaining). */
    fun continueWithTool(toolId: String, outputPath: String) {
        openTool(toolId, presetPaths = listOf(outputPath))
    }

    fun backFromTool() {
        route = Route.Main
    }

    fun openHistory() {
        allToolsOpen = false
        route = Route.History
    }

    fun closeHistory() {
        route = Route.Main
    }

    fun openPricing(focus: PlanTier? = null) {
        pricingFocus = focus
        tab = AppTab.Plans
        allToolsOpen = false
        route = Route.Main
    }

    fun openAllTools(category: String = "all", query: String = "", focusSearch: Boolean = false) {
        allToolsCategory = category
        allToolsQuery = query
        allToolsFocusSearch = focusSearch
        allToolsOpen = true
    }

    fun openFiles() {
        tab = AppTab.Files
        route = Route.Main
    }

    fun handleIncomingUris(uris: List<Uri>, mime: String? = null) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            val imported = uris.mapNotNull { uri ->
                val resolverMime = mime ?: runCatching { getApplication<Application>().contentResolver.getType(uri) }.getOrNull()
                repository.importUri(uri, mime = resolverMime)
            }
            if (imported.isEmpty()) {
                message = "Those files couldn't be opened. Try sharing them again."
                return@launch
            }
            repository.addInboxFiles(imported)
            message = if (imported.size == 1) "${imported.first().name} is ready in your inbox." else "${imported.size} files added to your inbox."
            if (route == Route.Boot) {
                resolveStart()
            } else {
                allToolsOpen = false
                route = Route.Main
                tab = AppTab.Home
            }
        }
    }

    fun dismissMessage() {
        message = null
    }

    companion object {
        fun guessMimeForName(name: String): String = FileoraApi.guessMime(name)
    }
}
