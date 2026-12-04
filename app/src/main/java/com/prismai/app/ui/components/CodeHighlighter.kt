package com.prismai.app.ui.components

import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import com.prismai.app.ui.theme.CodeAnnotation
import com.prismai.app.ui.theme.CodeComment
import com.prismai.app.ui.theme.CodeKeyword
import com.prismai.app.ui.theme.CodeNumber
import com.prismai.app.ui.theme.CodeString

object CodeHighlighter {

    private val commonKeywords = setOf(
        "if", "else", "for", "while", "return", "break", "continue", "try", "catch",
        "finally", "throw", "true", "false", "null", "this", "super", "new", "in",
        "is", "as", "not", "and", "or", "import", "package", "class", "interface",
        "enum", "extends", "implements", "public", "private", "protected", "static",
        "final", "void", "int", "long", "float", "double", "boolean", "char", "byte",
        "short", "const", "let", "var", "function", "async", "await", "yield", "of",
        "elif", "def", "lambda", "pass", "None", "True", "False", "self", "from",
        "fun", "val", "when", "object", "suspend", "override", "data", "sealed",
        "companion", "internal", "init", "typealias", "abstract", "open", "operator",
    )

    private val tokenRegex = Regex(
        pattern = "(?<comment>//[^\\n\\r]*|#[^\\n\\r]*|/\\*[\\s\\S]*?\\*/)" +
            "|(?<string>\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`)" +
            "|(?<annotation>@\\w+)" +
            "|(?<number>\\b0x[0-9A-Fa-f]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[fFlLdDuU])?\\b)" +
            "|(?<keyword>\\b(?:${commonKeywords.joinToString("|") { Regex.escape(it) }})\\b)",
    )

    fun highlight(code: String, language: String): AnnotatedString {
        val builder = AnnotatedString.Builder(code)
        tokenRegex.findAll(code).forEach { match ->
            val tokenType = tokenTypeOf(match)
            if (tokenType != null) {
                builder.addStyle(
                    style = SpanStyle(color = colorFor(tokenType)),
                    start = match.range.first,
                    end = match.range.last + 1,
                )
            }
        }
        return builder.toAnnotatedString()
    }

    private fun tokenTypeOf(match: MatchResult): String? = when {
        match.groups["comment"] != null -> "comment"
        match.groups["string"] != null -> "string"
        match.groups["annotation"] != null -> "annotation"
        match.groups["number"] != null -> "number"
        match.groups["keyword"] != null -> "keyword"
        else -> null
    }

    private fun colorFor(tokenType: String) = when (tokenType) {
        "comment" -> CodeComment
        "string" -> CodeString
        "annotation" -> CodeAnnotation
        "number" -> CodeNumber
        "keyword" -> CodeKeyword
        else -> CodeKeyword
    }
}
