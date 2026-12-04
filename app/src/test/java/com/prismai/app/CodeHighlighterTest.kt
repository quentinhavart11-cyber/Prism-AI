package com.prismai.app

import androidx.compose.ui.text.AnnotatedString
import com.prismai.app.ui.components.CodeHighlighter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CodeHighlighterTest {

    private fun spansOf(text: AnnotatedString) = text.spanStyles

    @Test
    fun `highlights keywords`() {
        val result = CodeHighlighter.highlight("fun main() {}", "kotlin")
        val keywordSpan = spansOf(result).firstOrNull {
            result.text.substring(it.range.start, it.range.end) == "fun"
        }
        assertTrue(keywordSpan != null)
    }

    @Test
    fun `highlights strings`() {
        val result = CodeHighlighter.highlight("val s = \"hello\"", "kotlin")
        val stringSpan = spansOf(result).firstOrNull {
            result.text.substring(it.range.start, it.range.end) == "\"hello\""
        }
        assertTrue(stringSpan != null)
    }

    @Test
    fun `highlights line comments`() {
        val result = CodeHighlighter.highlight("// ceci est un commentaire\nfun a()", "kotlin")
        val commentSpan = spansOf(result).firstOrNull {
            result.text.substring(it.range.start, it.range.end).startsWith("//")
        }
        assertTrue(commentSpan != null)
    }

    @Test
    fun `highlights numbers including hex`() {
        val result = CodeHighlighter.highlight("val x = 0xFF + 42", "kotlin")
        val hexSpan = spansOf(result).firstOrNull {
            result.text.substring(it.range.start, it.range.end) == "0xFF"
        }
        assertTrue(hexSpan != null)
    }

    @Test
    fun `plain text without tokens is untouched`() {
        val result = CodeHighlighter.highlight("juste du texte simple", "text")
        assertTrue(spansOf(result).isEmpty())
    }

    @Test
    fun `text content is preserved`() {
        val code = "class A { fun b() = 1 }"
        assertEquals(code, CodeHighlighter.highlight(code, "kotlin").text)
    }
}
