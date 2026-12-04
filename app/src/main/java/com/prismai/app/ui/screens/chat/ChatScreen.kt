package com.prismai.app.ui.screens.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.prismai.app.core.error.AiError
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Role
import com.prismai.app.ui.components.ChatBubble
import com.prismai.app.ui.components.StreamingCursor
import com.prismai.app.ui.theme.EmberAmber
import com.prismai.app.ui.theme.EmberRed
import com.prismai.app.ui.theme.MistGray
import com.prismai.app.ui.theme.MoonMist
import com.prismai.app.ui.theme.NightSurface
import com.prismai.app.ui.theme.NightSurfaceHigh

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    onBack: () -> Unit,
    viewModel: ChatViewModel = hiltViewModel(),
) {
    val messages by viewModel.messages.collectAsStateWithLifecycle()
    val conversation by viewModel.conversation.collectAsStateWithLifecycle()
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    var input by remember { mutableStateOf("") }
    val listState = rememberLazyListState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) {
            listState.animateScrollToItem(index = messages.size - 1)
        }
    }
    LaunchedEffect(uiState.error) {
        val error = uiState.error ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(message = error.userMessage())
        viewModel.dismissError()
    }

    Scaffold(
        containerColor = Color.Transparent,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = conversation?.title ?: "",
                        style = MaterialTheme.typography.titleMedium,
                        color = MoonMist,
                        maxLines = 1,
                    )
                },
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
                .imePadding(),
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(messages, key = { it.id }) { message ->
                    ChatBubble(
                        message = message,
                        isStreaming = uiState.isStreaming &&
                            message.id == messages.lastOrNull()?.id &&
                            message.role == Role.ASSISTANT,
                    )
                }
                if (uiState.isStreaming && messages.lastOrNull()?.content?.isBlank() == true) {
                    item(key = "streaming_placeholder") {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            StreamingCursor()
                        }
                    }
                }
            }

            ChatInputBar(
                value = input,
                onValueChange = { input = it },
                onSend = {
                    viewModel.send(input)
                    input = ""
                },
                onCancel = viewModel::cancelStreaming,
                isStreaming = uiState.isStreaming,
            )
        }
    }
}

@Composable
private fun ChatInputBar(
    value: String,
    onValueChange: (String) -> Unit,
    onSend: () -> Unit,
    onCancel: () -> Unit,
    isStreaming: Boolean,
) {
    Row(
        verticalAlignment = Alignment.Bottom,
        modifier = Modifier
            .fillMaxWidth()
            .background(NightSurface.copy(alpha = 0.92f))
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = { Text("Pose ta question, colle ton code…", color = MistGray) },
            modifier = Modifier
                .weight(1f)
                .widthIn(max = 400.dp),
            shape = RoundedCornerShape(22.dp),
            maxLines = 5,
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
        if (isStreaming) {
            IconButton(onClick = onCancel, modifier = Modifier.padding(start = 8.dp)) {
                Icon(
                    imageVector = Icons.Filled.Close,
                    contentDescription = "Arrêter",
                    tint = EmberRed,
                )
            }
        } else {
            IconButton(
                onClick = onSend,
                enabled = value.isNotBlank(),
                modifier = Modifier
                    .padding(start = 8.dp)
                    .size(44.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            brush = if (value.isNotBlank()) {
                                Brush.linearGradient(listOf(EmberRed, EmberAmber))
                            } else {
                                Brush.linearGradient(listOf(NightSurfaceHigh, NightSurfaceHigh))
                            },
                            shape = CircleShape,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.Send,
                        contentDescription = "Envoyer",
                        tint = if (value.isNotBlank()) Color.White else MistGray,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
    }
}

fun AiError.userMessage(): String = when (this) {
    AiError.MissingApiKey -> "Ajoute ta clé API Mistral dans les réglages pour discuter."
    is AiError.Auth -> "Clé API refusée. Vérifie-la dans les réglages."
    is AiError.RateLimit -> "Trop de requêtes. Patiente quelques instants."
    is AiError.Server -> "Le serveur IA rencontre un problème. Réessaie."
    is AiError.Network -> "Pas de connexion réseau. Vérifie Internet puis réessaie."
    is AiError.Parsing -> "Réponse illisible du serveur. Réessaie."
    AiError.Cancelled -> "Génération interrompue."
    is AiError.Unknown -> "Une erreur inattendue est survenue."
}
