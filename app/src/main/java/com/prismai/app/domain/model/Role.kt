package com.prismai.app.domain.model

enum class Role {
    SYSTEM,
    USER,
    ASSISTANT;

    companion object {
        fun from(raw: String): Role = entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: ASSISTANT
    }
}
