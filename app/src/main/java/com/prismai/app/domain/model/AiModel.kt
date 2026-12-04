package com.prismai.app.domain.model

enum class AiModel(val apiId: String, val label: String, val hint: String) {
    CODESTRAL("codestral-latest", "Codestral", "Spécialiste code"),
    MISTRAL_LARGE("mistral-large-latest", "Mistral Large", "Le plus capable"),
    MISTRAL_SMALL("mistral-small-latest", "Mistral Small", "Rapide et économe");

    companion object {
        fun fromId(id: String?): AiModel = entries.firstOrNull { it.apiId == id } ?: CODESTRAL
    }
}
