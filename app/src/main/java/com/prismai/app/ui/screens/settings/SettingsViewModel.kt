package com.prismai.app.ui.screens.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.Persona
import com.prismai.app.domain.model.UserSettings
import com.prismai.app.domain.repository.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val settingsRepository: SettingsRepository,
) : ViewModel() {

    val settings: StateFlow<UserSettings> = settingsRepository.settings
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = UserSettings(),
        )

    fun setApiKey(value: String) {
        viewModelScope.launch { settingsRepository.setApiKey(value) }
    }

    fun setModel(value: AiModel) {
        viewModelScope.launch { settingsRepository.setModel(value) }
    }

    fun setPersona(value: Persona) {
        viewModelScope.launch { settingsRepository.setPersonaId(value.id) }
    }

    fun setTemperature(value: Float) {
        viewModelScope.launch { settingsRepository.setTemperature(value) }
    }
}
