package com.prismai.app.data.local.db

import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Conversation
import com.prismai.app.domain.model.Role

fun ConversationEntity.toDomain(): Conversation = Conversation(
    id = id,
    title = title,
    model = AiModel.fromId(modelId),
    personaId = personaId,
    updatedAt = updatedAt,
)

fun MessageEntity.toDomain(): ChatMessage = ChatMessage(
    id = id,
    conversationId = conversationId,
    role = Role.from(role),
    content = content,
    createdAt = createdAt,
)

fun List<MessageEntity>.toMessageList(): List<ChatMessage> = map { it.toDomain() }

fun List<ConversationEntity>.toConversationList(): List<Conversation> = map { it.toDomain() }
