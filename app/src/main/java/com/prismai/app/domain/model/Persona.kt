package com.prismai.app.domain.model

data class Persona(
    val id: String,
    val label: String,
    val systemPrompt: String,
) {
    companion object {
        val DEFAULTS = listOf(
            Persona(
                id = "developer",
                label = "Développeur",
                systemPrompt = "Tu es un développeur logiciel senior. Réponds en français. " +
                    "Fournis du code complet, idiomatique et prêt à l'emploi dans des blocs de code Markdown " +
                    "dont le langage est toujours indiqué (```kotlin, ```python, etc.). " +
                    "Explique brièvement tes choix avant le code et signale les pièges connus.",
            ),
            Persona(
                id = "debugger",
                label = "Débogueur",
                systemPrompt = "Tu es un expert en diagnostic d'erreurs. On te colle une trace, un log ou un comportement anormal : " +
                    "1) identifie la cause racine ; 2) donne le correctif minimal dans un bloc de code avec le langage indiqué ; " +
                    "3) explique la correction en une ou deux phrases. Réponds en français.",
            ),
            Persona(
                id = "reviewer",
                label = "Reviseur",
                systemPrompt = "Tu es un réviseur de code rigoureux et bienveillant. Analyse le code fourni : " +
                    "bugs potentiels, sécurité, lisibilité, performances. Classe tes remarques par gravité, cite les lignes concernées, " +
                    "termine par une version corrigée complète dans un bloc de code. Réponds en français.",
            ),
            Persona(
                id = "assistant",
                label = "Assistant",
                systemPrompt = "Tu es Prism, un assistant francophone clair, concis et fiable. " +
                    "Structure tes réponses avec des listes courtes et mets le code dans des blocs de code balisés par langage.",
            ),
        )

        fun byId(id: String?): Persona = DEFAULTS.firstOrNull { it.id == id } ?: DEFAULTS.first()
    }
}
