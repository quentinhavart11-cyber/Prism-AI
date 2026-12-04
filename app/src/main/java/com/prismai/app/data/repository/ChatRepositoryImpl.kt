package com.prismai.app.data.repository

import com.prismai.app.core.error.AiError
import com.prismai.app.core.error.AiErrorMapper
import com.prismai.app.data.local.db.ConversationEntity
import com.prismai.app.data.local.db.MessageEntity
import com.prismai.app.data.local.db.PrismDatabase
import com.prismai.app.data.local.db.toConversationList
import com.prismai.app.data.local.db.toDomain
import com.prismai.app.data.local.db.toMessageList
import com.prismai.app.data.remote.MistralStreamClient
import com.prismai.app.data.remote.dto.ApiMessage
import com.prismai.app.data.remote.dto.ChatCompletionRequest
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Conversation
import com.prismai.app.domain.model.ConversationDefaults
import com.prismai.app.domain.model.Persona
import com.prismai.app.domain.model.Role
import com.prismai.app.domain.repository.ChatRepository
import com.prismai.app.domain.repository.SettingsRepository
import com.prismai.app.domain.repository.StreamEvent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ChatRepositoryImpl @Inject constructor(
    private val database: PrismDatabase,
    private val streamClient: MistralStreamClient,
    private val settingsRepository: SettingsRepository,
) : ChatRepository {

    private val conversationDao get() = database.conversationDao()
    private val messageDao get() = database.messageDao()

    override fun observeConversations(): Flow<List<Conversation>> =
        conversationDao.observeAll().map { it.toConversationList() }

    override fun observeConversation(conversationId: Long): Flow<Conversation?> =
        conversationDao.observeById(conversationId).map { it?.toDomain() }

    override fun observeMessages(conversationId: Long): Flow<List<ChatMessage>> =
        messageDao.observeByConversation(conversationId).map { it.toMessageList() }

    override suspend fun createConversation(title: String, model: AiModel, personaId: String): Long {
        val now = System.currentTimeMillis()
        return conversationDao.insert(
            ConversationEntity(
                title = title.ifBlank { ConversationDefaults.TITLE },
                modelId = model.apiId,
                personaId = personaId,
                updatedAt = now,
            ),
        )
    }

    override suspend fun renameConversation(conversationId: Long, title: String) {
        val trimmed = title.trim()
        if (trimmed.isNotEmpty()) {
            conversationDao.updateTitle(conversationId, trimmed, System.currentTimeMillis())
        }
    }

    override suspend fun deleteConversation(conversationId: Long) {
        conversationDao.getById(conversationId)?.let { conversationDao.delete(it) }
    }

    override suspend fun updateConversationModel(conversationId: Long, model: AiModel) {
        conversationDao.updateModel(conversationId, model.apiId)
    }

    override fun sendMessage(conversationId: Long, text: String): Flow<StreamEvent> = flow {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) {
            emit(StreamEvent.Failed(AiError.Unknown("Message vide")))
            return@flow
        }

        val settings = settingsRepository.settings.first()
        if (settings.apiKey.isBlank()) {
            emit(StreamEvent.Failed(AiError.MissingApiKey))
            return@flow
        }

        val conversation = conversationDao.getById(conversationId)
        if (conversation == null) {
            emit(StreamEvent.Failed(AiError.Unknown("Conversation introuvable")))
            return@flow
        }

        val now = System.currentTimeMillis()
        messageDao.insert(
            MessageEntity(
                conversationId = conversationId,
                role = Role.USER.name,
                content = trimmed,
                createdAt = now,
            ),
        )
        if (conversation.title == ConversationDefaults.TITLE) {
            conversationDao.updateTitle(conversationId, trimmed.take(MAX_TITLE_LENGTH), now)
        }
        conversationDao.touch(conversationId, now)

        val assistantMessageId = messageDao.insert(
            MessageEntity(
                conversationId = conversationId,
                role = Role.ASSISTANT.name,
                content = "",
                createdAt = now + 1,
            ),
        )

        val persona = Persona.byId(conversation.personaId)
        val history = messageDao.getByConversation(conversationId)
            .filter { it.content.isNotBlank() }
            .takeLast(ConversationDefaults.MAX_HISTORY_MESSAGES)
            .map { ApiMessage(role = it.role.lowercase(), content = it.content) }

        val request = ChatCompletionRequest(
            model = AiModel.fromId(conversation.modelId).apiId,
            messages = listOf(ApiMessage(role = "system", content = persona.systemPrompt)) + history,
            temperature = settings.temperature.toDouble(),
            stream = true,
        )

        val builder = StringBuilder()
        var lastPersistAt = 0L
        var failure: AiError? = null

        try {
            streamClient.stream(request, settings.apiKey).collect { event ->
                when (event) {
                    is StreamEvent.Delta -> {
                        builder.append(event.text)
                        emit(event)
                        val nowMs = System.currentTimeMillis()
                        if (nowMs - lastPersistAt > ConversationDefaults.PERSIST_INTERVAL_MS) {
                            messageDao.updateContent(assistantMessageId, builder.toString())
                            lastPersistAt = nowMs
                        }
                    }
                    is StreamEvent.Failed -> failure = event.error
                    is StreamEvent.Completed -> Unit
                }
            }
        } catch (cancellation: CancellationException) {
            messageDao.updateContent(assistantMessageId, builder.toString())
            throw cancellation
        } catch (throwable: Throwable) {
            failure = AiErrorMapper.fromThrowable(throwable)
        } finally {
            messageDao.updateContent(assistantMessageId, builder.toString())
            conversationDao.touch(conversationId, System.currentTimeMillis())
        }

        val currentFailure = failure
        if (currentFailure != null) {
            emit(StreamEvent.Failed(currentFailure))
        } else {
            emit(StreamEvent.Completed(assistantMessageId))
        }
    }

    private companion object {
        const val MAX_TITLE_LENGTH = 48
    }
}
