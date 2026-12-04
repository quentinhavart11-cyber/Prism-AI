package com.prismai.app

import com.prismai.app.ui.components.MessageParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MessageParserTest {

    @Test
    fun `returns empty for blank content`() {
        assertTrue(MessageParser.parse("   ").isEmpty())
        assertTrue(MessageParser.parse("").isEmpty())
    }

    @Test
    fun `parses plain text`() {
        val segments = MessageParser.parse("Bonjour, voici une réponse.")
        assertEquals(1, segments.size)
        assertEquals("Bonjour, voici une réponse.", segments[0].text)
        assertNull(segments[0].code)
    }

    @Test
    fun `parses text and code block with language`() {
        val content = "Voici le code :\n```kotlin\nfun main() {}\n```\nBonne chance."
        val segments = MessageParser.parse(content)
        assertEquals(3, segments.size)
        assertEquals("Voici le code :\n", segments[0].text)
        assertEquals("fun main() {}", segments[1].code)
        assertEquals("kotlin", segments[1].language)
        assertEquals("\nBonne chance.", segments[2].text)
    }

    @Test
    fun `treats unterminated fence as streaming code`() {
        val content = "Voici :\n```python\nprint('hello')"
        val segments = MessageParser.parse(content)
        val codeSegment = segments.last()
        assertEquals("python", codeSegment.language)
        assertEquals("print('hello')", codeSegment.code)
    }

    @Test
    fun `parses multiple code blocks`() {
        val content = "```js\na()\n```\nmilieu\n```python\nb()\n```"
        val segments = MessageParser.parse(content)
        assertEquals(3, segments.size)
        assertEquals("js", segments[0].language)
        assertEquals("python", segments[2].language)
    }
}
