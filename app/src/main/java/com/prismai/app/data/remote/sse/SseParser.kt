package com.prismai.app.data.remote.sse

import com.prismai.app.data.remote.dto.ChatCompletionChunk
import kotlinx.serialization.json.Json

sealed interface SseLine {
    data class Delta(val content: String) : SseLine
    data object Done : SseLine
    data object Ignored : SseLine
}

object SseParser {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    fun parse(rawLine: String): SseLine {
        val line = rawLine.trim()
        if (!line.startsWith("data:")) return SseLine.Ignored
        val payload = line.removePrefix("data:").trim()
        if (payload.isEmpty()) return SseLine.Ignored
        if (payload == DONE_MARKER) return SseLine.Done
        return runCatching {
            json.decodeFromString<ChatCompletionChunk>(payload)
                .choices
                .firstOrNull()
                ?.delta
                ?.content
                .orEmpty()
        }.fold(
            onSuccess = { content -> if (content.isEmpty()) SseLine.Ignored else SseLine.Delta(content) },
            onFailure = { SseLine.Ignored },
        )
    }

    private const val DONE_MARKER = "[DONE]"
}
