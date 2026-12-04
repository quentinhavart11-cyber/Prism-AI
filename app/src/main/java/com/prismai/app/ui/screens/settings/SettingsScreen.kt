package com.prismai.app.ui.screens.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.Persona
import com.prismai.app.ui.theme.EmberAmber
import com.prismai.app.ui.theme.EmberRed
import com.prismai.app.ui.theme.MistGray
import com.prismai.app.ui.theme.MoonMist
import com.prismai.app.ui.theme.NightSurfaceHigh
import com.prismai.app.ui.theme.SteelBlue

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    viewModel: SettingsViewModel = hiltViewModel(),
) {
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    var apiKeyInput by remember(settings.apiKey) { mutableStateOf(settings.apiKey) }

    Scaffold(
        containerColor = Color.Transparent,
        topBar = {
            TopAppBar(
                title = { Text("Réglages", style = MaterialTheme.typography.titleLarge, color = MoonMist) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Retour",
                            tint = MoonMist,
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            ApiKeySection(
                apiKeyInput = apiKeyInput,
                onApiKeyChange = {
                    apiKeyInput = it
                    viewModel.setApiKey(it)
                },
            )

            SectionTitle("Modèle par défaut")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AiModel.entries.forEach { model ->
                    FilterChip(
                        selected = settings.model == model,
                        onClick = { viewModel.setModel(model) },
                        label = { Text(model.label, color = MoonMist) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = EmberRed.copy(alpha = 0.35f),
                            containerColor = NightSurfaceHigh,
                        ),
                    )
                }
            }

            SectionTitle("Persona")
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Persona.DEFAULTS.forEach { persona ->
                    FilterChip(
                        selected = settings.personaId == persona.id,
                        onClick = { viewModel.setPersona(persona) },
                        label = { Text(persona.label, color = MoonMist) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = EmberRed.copy(alpha = 0.35f),
                            containerColor = NightSurfaceHigh,
                        ),
                    )
                }
            }

            SectionTitle("Température : ${"%.1f".format(settings.temperature)}")
            Slider(
                value = settings.temperature,
                onValueChange = { viewModel.setTemperature(it) },
                colors = SliderDefaults.colors(
                    thumbColor = EmberAmber,
                    activeTrackColor = EmberRed,
                    inactiveTrackColor = NightSurfaceHigh,
                ),
            )
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleMedium,
        color = SteelBlue,
    )
}

@Composable
private fun ApiKeySection(
    apiKeyInput: String,
    onApiKeyChange: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionTitle("Clé API Mistral")
        OutlinedTextField(
            value = apiKeyInput,
            onValueChange = onApiKeyChange,
            placeholder = { Text("Colle ta clé ici (sk-…)", color = MistGray) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = MoonMist,
                unfocusedTextColor = MoonMist,
                cursorColor = EmberAmber,
                focusedBorderColor = EmberRed.copy(alpha = 0.6f),
                unfocusedBorderColor = com.prismai.app.ui.theme.NightOutline,
                focusedContainerColor = NightSurfaceHigh,
                unfocusedContainerColor = NightSurfaceHigh,
            ),
        )
        Text(
            text = "Stockée uniquement sur cet appareil, jamais envoyée ailleurs qu'à api.mistral.ai.",
            style = MaterialTheme.typography.bodyMedium,
            color = MistGray,
        )
        Text(
            text = "Obtenir une clé : console.mistral.ai → API Keys",
            style = MaterialTheme.typography.bodyMedium,
            color = SteelBlue,
        )
    }
}
