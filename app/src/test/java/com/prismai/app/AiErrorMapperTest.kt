package com.prismai.app

import com.prismai.app.core.error.AiError
import com.prismai.app.core.error.AiErrorMapper
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class AiErrorMapperTest {

    @Test
    fun `maps 401 to auth error`() {
        assertTrue(AiErrorMapper.fromHttp(401, null) is AiError.Auth)
        assertTrue(AiErrorMapper.fromHttp(403, null) is AiError.Auth)
    }

    @Test
    fun `maps 429 to rate limit`() {
        assertTrue(AiErrorMapper.fromHttp(429, null) is AiError.RateLimit)
    }

    @Test
    fun `maps 5xx to server error with code`() {
        val error = AiErrorMapper.fromHttp(503, "unavailable") as AiError.Server
        assertEquals(503, error.code)
        assertEquals("unavailable", error.technical)
    }

    @Test
    fun `maps IOException to network error`() {
        assertTrue(AiErrorMapper.fromThrowable(IOException("timeout")) is AiError.Network)
    }

    @Test
    fun `maps SerializationException to parsing error`() {
        assertTrue(AiErrorMapper.fromThrowable(SerializationException("bad json")) is AiError.Parsing)
    }

    @Test
    fun `maps cancellation`() {
        assertTrue(AiErrorMapper.fromThrowable(CancellationException("user stop")) is AiError.Cancelled)
    }

    @Test
    fun `keeps AiError instances untouched`() {
        val original = AiError.MissingApiKey
        assertEquals(original, AiErrorMapper.fromThrowable(original))
    }

    @Test
    fun `maps unknown throwable`() {
        assertTrue(AiErrorMapper.fromThrowable(IllegalStateException("boom")) is AiError.Unknown)
    }
}
