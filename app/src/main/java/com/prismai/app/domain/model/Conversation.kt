package com.prismai.app.domain.model

data class Conversation(
    val id: Long,
    val title: String,
    val model: AiModel,
    val personaId: String,
    val updatedAt: Long,
)

object ConversationDefaults {
    const val TITLE = "Nouvelle conversation"
    const val MAX_HISTORY_MESSAGES = 30
    const val PERSIST_INTERVAL_MS = 250L
}
