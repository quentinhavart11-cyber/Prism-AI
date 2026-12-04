package com.prismai.app.ui.screens.chat

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.prismai.app.core.error.AiError
import com.prismai.app.domain.model.AiModel
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Conversation
import com.prismai.app.domain.repository.ChatRepository
import com.prismai.app.domain.repository.StreamEvent
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class ChatUiState(
    val isStreaming: Boolean = false,
    val error: AiError? = null,
)

@HiltViewModel
class ChatViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val chatRepository: ChatRepository,
) : ViewModel() {

    private val conversationId: Long = checkNotNull(savedStateHandle["conversationId"])

    val messages: StateFlow<List<ChatMessage>> = chatRepository.observeMessages(conversationId)
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = emptyList(),
        )

    val conversation: StateFlow<Conversation?> = chatRepository.observeConversation(conversationId)
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = null,
        )

    private val _uiState = MutableStateFlow(ChatUiState())
    val uiState: StateFlow<ChatUiState> = _uiState.asStateFlow()

    private var streamJob: Job? = null

    fun send(text: String) {
        if (text.isBlank() || _uiState.value.isStreaming) return
        _uiState.update { it.copy(isStreaming = true, error = null) }
        streamJob = viewModelScope.launch {
            try {
                chatRepository.sendMessage(conversationId, text.trim()).collect { event ->
                    when (event) {
                        is StreamEvent.Failed -> _uiState.update { it.copy(error = event.error) }
                        else -> Unit
                    }
                }
            } finally {
                _uiState.update { it.copy(isStreaming = false) }
            }
        }
    }

    fun cancelStreaming() {
        streamJob?.cancel()
    }

    fun changeModel(model: AiModel) {
        viewModelScope.launch {
            chatRepository.updateConversationModel(conversationId, model)
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(error = null) }
    }
}
