package com.prismai.app.data.repository

import com.prismai.app.data.local.settings.SettingsDataStore
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.UserSettings
import com.prismai.app.domain.repository.SettingsRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SettingsRepositoryImpl @Inject constructor(
    private val dataStore: SettingsDataStore,
) : SettingsRepository {

    override val settings: Flow<UserSettings> = dataStore.settings

    override suspend fun setApiKey(value: String) = dataStore.setApiKey(value)

    override suspend fun setModel(value: AiModel) = dataStore.setModel(value)

    override suspend fun setPersonaId(value: String) = dataStore.setPersonaId(value)

    override suspend fun setTemperature(value: Float) = dataStore.setTemperature(value)
}
