package com.prismai.app.ui.components

data class ContentSegment(
    val text: String? = null,
    val code: String? = null,
    val language: String = "",
)

object MessageParser {

    private const val FENCE = "```"
    private val fencedBlockRegex = Regex("```(\\w+)?[ \\t]*\\n?([\\s\\S]*?)```")

    fun parse(content: String): List<ContentSegment> {
        if (content.isBlank()) return emptyList()
        val fenceCount = content.split(FENCE).size - 1
        val normalized = if (fenceCount % 2 == 1) content + "\n" + FENCE else content

        val segments = mutableListOf<ContentSegment>()
        var index = 0
        fencedBlockRegex.findAll(normalized).forEach { match ->
            if (match.range.first > index) {
                segments += ContentSegment(text = normalized.substring(index, match.range.first))
            }
            segments += ContentSegment(
                code = match.groupValues[2].trimEnd('\n'),
                language = match.groupValues[1].ifBlank { "text" },
            )
            index = match.range.last + 1
        }
        if (index < normalized.length) {
            segments += ContentSegment(text = normalized.substring(index))
        }
        return segments.filter { !it.text.isNullOrBlank() || !it.code.isNullOrBlank() }
    }
}
