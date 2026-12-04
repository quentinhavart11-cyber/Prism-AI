package com.prismai.app.data.local.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.Persona
import com.prismai.app.domain.model.UserSettings
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "prism_settings")

class SettingsDataStore(private val context: Context) {

    private object Keys {
        val API_KEY = stringPreferencesKey("api_key")
        val MODEL_ID = stringPreferencesKey("model_id")
        val PERSONA_ID = stringPreferencesKey("persona_id")
        val TEMPERATURE = floatPreferencesKey("temperature")
    }

    val settings: Flow<UserSettings> = context.dataStore.data
        .catch { throwable ->
            if (throwable is IOException) emit(emptyPreferences()) else throw throwable
        }
        .map { prefs ->
            UserSettings(
                apiKey = prefs[Keys.API_KEY].orEmpty(),
                model = AiModel.fromId(prefs[Keys.MODEL_ID]),
                personaId = prefs[Keys.PERSONA_ID] ?: Persona.DEFAULTS.first().id,
                temperature = prefs[Keys.TEMPERATURE] ?: 0.7f,
            )
        }

    suspend fun setApiKey(value: String) {
        context.dataStore.edit { it[Keys.API_KEY] = value.trim() }
    }

    suspend fun setModel(value: AiModel) {
        context.dataStore.edit { it[Keys.MODEL_ID] = value.apiId }
    }

    suspend fun setPersonaId(value: String) {
        context.dataStore.edit { it[Keys.PERSONA_ID] = value }
    }

    suspend fun setTemperature(value: Float) {
        context.dataStore.edit { it[Keys.TEMPERATURE] = value.coerceIn(0f, 1f) }
    }
}
