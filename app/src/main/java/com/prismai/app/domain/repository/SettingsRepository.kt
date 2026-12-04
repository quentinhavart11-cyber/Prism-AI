package com.prismai.app.domain.repository

import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.UserSettings
import kotlinx.coroutines.flow.Flow

interface SettingsRepository {
    val settings: Flow<UserSettings>

    suspend fun setApiKey(value: String)

    suspend fun setModel(value: AiModel)

    suspend fun setPersonaId(value: String)

    suspend fun setTemperature(value: Float)
}
