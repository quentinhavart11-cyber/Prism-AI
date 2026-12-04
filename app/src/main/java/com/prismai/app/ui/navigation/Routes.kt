package com.prismai.app.ui.navigation

object Routes {
    const val CONVERSATIONS = "conversations"
    const val CHAT = "chat/{conversationId}"
    const val SETTINGS = "settings"

    fun chat(conversationId: Long): String = "chat/$conversationId"
}
