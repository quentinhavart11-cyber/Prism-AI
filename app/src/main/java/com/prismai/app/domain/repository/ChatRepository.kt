package com.prismai.app.domain.repository

import com.prismai.app.core.error.AiError
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Conversation
import kotlinx.coroutines.flow.Flow

sealed interface StreamEvent {
    data class Delta(val text: String) : StreamEvent
    data class Completed(val messageId: Long) : StreamEvent
    data class Failed(val error: AiError) : StreamEvent
}

interface ChatRepository {

    fun observeConversations(): Flow<List<Conversation>>

    fun observeConversation(conversationId: Long): Flow<Conversation?>

    fun observeMessages(conversationId: Long): Flow<List<ChatMessage>>

    suspend fun createConversation(title: String, model: AiModel, personaId: String): Long

    suspend fun renameConversation(conversationId: Long, title: String)

    suspend fun deleteConversation(conversationId: Long)

    suspend fun updateConversationModel(conversationId: Long, model: AiModel)

    fun sendMessage(conversationId: Long, text: String): Flow<StreamEvent>
}
