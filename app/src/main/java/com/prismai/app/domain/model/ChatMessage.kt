package com.prismai.app.domain.model

data class ChatMessage(
    val id: Long,
    val conversationId: Long,
    val role: Role,
    val content: String,
    val createdAt: Long,
)
