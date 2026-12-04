package com.prismai.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.prismai.app.domain.model.ChatMessage
import com.prismai.app.domain.model.Role
import com.prismai.app.ui.theme.EmberAmber
import com.prismai.app.ui.theme.EmberDark
import com.prismai.app.ui.theme.EmberRed
import com.prismai.app.ui.theme.MistGray
import com.prismai.app.ui.theme.MoonMist
import com.prismai.app.ui.theme.NightSurfaceHigh
import kotlinx.coroutines.delay

@Composable
fun ChatBubble(
    message: ChatMessage,
    isStreaming: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val isUser = message.role == Role.USER
    val enterState = remember { MutableTransitionState(false).apply { targetState = true } }

    AnimatedVisibility(
        visibleState = enterState,
        enter = fadeIn(tween(220)) +
            slideInVertically(tween(260)) { it / 4 } +
            scaleIn(initialScale = 0.92f, animationSpec = tween(260)),
        modifier = modifier,
    ) {
        Column(
            horizontalAlignment = if (isUser) Alignment.End else Alignment.Start,
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (isUser) {
                UserBubbleContent(message)
            } else {
                AssistantBubbleContent(message, isStreaming)
            }
        }
    }
}

@Composable
private fun UserBubbleContent(message: ChatMessage) {
    val shape = RoundedCornerShape(18.dp, 18.dp, 6.dp, 18.dp)
    Box(
        modifier = Modifier
            .widthIn(max = 300.dp)
            .clip(shape)
            .background(Brush.linearGradient(listOf(EmberDark, NightSurfaceHigh)))
            .border(1.dp, EmberRed.copy(alpha = 0.45f), shape)
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        SelectionContainer {
            Text(
                text = message.content,
                style = MaterialTheme.typography.bodyLarge,
                color = MoonMist,
            )
        }
    }
}

@Composable
private fun AssistantBubbleContent(message: ChatMessage, isStreaming: Boolean) {
    val clipboard = LocalClipboardManager.current
    var showCopied by remember { mutableStateOf(false) }

    LaunchedEffect(showCopied) {
        if (showCopied) {
            delay(1_200)
            showCopied = false
        }
    }

    Column(modifier = Modifier.widthIn(max = 320.dp)) {
        val segments = remember(message.content) { MessageParser.parse(message.content) }
        segments.forEach { segment ->
            when {
                segment.code != null -> {
                    CodeBlock(
                        code = segment.code,
                        language = segment.language,
                        modifier = Modifier.padding(vertical = 6.dp),
                    )
                }
                segment.text != null -> {
                    Text(
                        text = segment.text,
                        style = MaterialTheme.typography.bodyLarge,
                        color = MoonMist,
                        modifier = Modifier.padding(vertical = 2.dp),
                    )
                }
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Start,
        ) {
            if (isStreaming) {
                StreamingCursor(modifier = Modifier.padding(end = 8.dp, top = 4.dp))
            }
            if (!isStreaming && message.content.isNotBlank()) {
                TextButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(message.content))
                        showCopied = true
                    },
                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                ) {
                    Text(
                        text = if (showCopied) "Copié !" else "Copier",
                        style = MaterialTheme.typography.labelSmall,
                        color = MistGray,
                    )
                }
            }
        }
    }
}

@Composable
fun StreamingCursor(modifier: Modifier = Modifier) {
    val transition = rememberInfiniteTransition(label = "cursor")
    val alpha by transition.animateFloat(
        initialValue = 0.15f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(500),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "cursor_alpha",
    )
    Box(
        modifier = modifier
            .size(width = 10.dp, height = 16.dp)
            .clip(RoundedCornerShape(2.dp))
            .background(EmberAmber.copy(alpha = alpha)),
    )
}

@Composable
fun PrismAvatar(modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .size(26.dp)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(EmberRed, EmberAmber))),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(MoonMist),
        )
    }
}
