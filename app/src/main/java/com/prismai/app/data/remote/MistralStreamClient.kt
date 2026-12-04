package com.prismai.app.data.remote

import com.prismai.app.core.error.AiError
import com.prismai.app.core.error.AiErrorMapper
import com.prismai.app.data.remote.dto.ApiErrorBody
import com.prismai.app.data.remote.dto.ChatCompletionRequest
import com.prismai.app.data.remote.sse.SseLine
import com.prismai.app.data.remote.sse.SseParser
import com.prismai.app.domain.repository.StreamEvent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.job
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class MistralStreamClient @Inject constructor(
    private val okHttpClient: OkHttpClient,
    private val json: Json,
) {

    fun stream(request: ChatCompletionRequest, apiKey: String): Flow<StreamEvent> = flow {
        if (apiKey.isBlank()) {
            emit(StreamEvent.Failed(AiError.MissingApiKey))
            return@flow
        }
        val payload = json.encodeToString(ChatCompletionRequest.serializer(), request)
        val httpRequest = Request.Builder()
            .url(ENDPOINT)
            .header("Authorization", "Bearer $apiKey")
            .header("Accept", "text/event-stream")
            .post(payload.toRequestBody(MEDIA_TYPE))
            .build()

        val call = okHttpClient.newCall(httpRequest)
        currentCoroutineContext().job.invokeOnCompletion { call.cancel() }

        try {
            call.execute().use { response ->
                if (!response.isSuccessful) {
                    throw AiErrorMapper.fromHttp(response.code, readErrorBody(response))
                }
                val source = response.body?.source()
                    ?: throw AiError.Network("Corps de réponse vide")
                while (true) {
                    val line = source.readUtf8Line() ?: break
                    when (val parsed = SseParser.parse(line)) {
                        is SseLine.Delta -> emit(StreamEvent.Delta(parsed.content))
                        SseLine.Done -> break
                        SseLine.Ignored -> Unit
                    }
                }
            }
        } finally {
            call.cancel()
        }
    }.flowOn(Dispatchers.IO)

    private fun readErrorBody(response: okhttp3.Response): String? = runCatching {
        val raw = response.body?.string()?.take(512) ?: return null
        json.decodeFromString<ApiErrorBody>(raw).message ?: raw
    }.getOrNull()

    private companion object {
        const val ENDPOINT = "https://api.mistral.ai/v1/chat/completions"
        val MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }
}
