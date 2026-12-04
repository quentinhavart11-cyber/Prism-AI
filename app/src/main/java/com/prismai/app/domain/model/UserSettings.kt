package com.prismai.app.domain.model

data class UserSettings(
    val apiKey: String = "",
    val model: AiModel = AiModel.CODESTRAL,
    val personaId: String = Persona.DEFAULTS.first().id,
    val temperature: Float = 0.7f,
)
