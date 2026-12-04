package com.prismai.app.core.result

import com.prismai.app.core.error.AiError

sealed interface AppResult<out T> {
    data class Success<T>(val value: T) : AppResult<T>
    data class Failure(val error: AiError) : AppResult<Nothing>
}

inline fun <T> AppResult<T>.onSuccess(block: (T) -> Unit): AppResult<T> {
    if (this is AppResult.Success) block(value)
    return this
}

inline fun <T> AppResult<T>.onFailure(block: (AiError) -> Unit): AppResult<T> {
    if (this is AppResult.Failure) block(error)
    return this
}
