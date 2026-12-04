package com.prismai.app.core.error

import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import java.io.IOException

sealed interface AiError {
    data object MissingApiKey : AiError
    data class Auth(val technical: String? = null) : AiError
    data class RateLimit(val technical: String? = null) : AiError
    data class Server(val code: Int, val technical: String? = null) : AiError
    data class Network(val technical: String? = null) : AiError
    data class Parsing(val technical: String? = null) : AiError
    data object Cancelled : AiError
    data class Unknown(val technical: String? = null) : AiError
}

object AiErrorMapper {

    fun fromHttp(code: Int, body: String?): AiError = when (code) {
        401, 403 -> AiError.Auth(body)
        429 -> AiError.RateLimit(body)
        else -> AiError.Server(code, body)
    }

    fun fromThrowable(throwable: Throwable): AiError = when (throwable) {
        is CancellationException -> AiError.Cancelled
        is AiError -> throwable
        is IOException -> AiError.Network(throwable.message)
        is SerializationException -> AiError.Parsing(throwable.message)
        else -> AiError.Unknown(throwable.message)
    }
}
