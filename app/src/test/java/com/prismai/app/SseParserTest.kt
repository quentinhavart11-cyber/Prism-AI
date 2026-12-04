package com.prismai.app

import com.prismai.app.data.remote.sse.SseLine
import com.prismai.app.data.remote.sse.SseParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SseParserTest {

    @Test
    fun `parses delta content`() {
        val line = """data: {"id":"1","choices":[{"index":0,"delta":{"content":"Bonjour"}}]}"""
        val result = SseParser.parse(line)
        assertTrue(result is SseLine.Delta)
        assertEquals("Bonjour", (result as SseLine.Delta).content)
    }

    @Test
    fun `parses done marker`() {
        assertEquals(SseLine.Done, SseParser.parse("data: [DONE]"))
    }

    @Test
    fun `ignores non data lines`() {
        assertEquals(SseLine.Ignored, SseParser.parse(": keep-alive"))
        assertEquals(SseLine.Ignored, SseParser.parse("event: ping"))
        assertEquals(SseLine.Ignored, SseParser.parse(""))
    }

    @Test
    fun `ignores malformed json`() {
        assertEquals(SseLine.Ignored, SseParser.parse("data: {not-json}"))
    }

    @Test
    fun `ignores empty content delta`() {
        val line = """data: {"id":"1","choices":[{"index":0,"delta":{"role":"assistant"}}]}"""
        assertEquals(SseLine.Ignored, SseParser.parse(line))
    }

    @Test
    fun `handles unknown json fields`() {
        val line = """data: {"id":"1","model":"mistral-small-latest","usage":{},"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}"""
        val result = SseParser.parse(line)
        assertTrue(result is SseLine.Delta)
        assertEquals("ok", (result as SseLine.Delta).content)
    }
}
