# Architecture technique — Prism AI

## Vue d'ensemble

Clean Architecture, MVVM, flux unidirectionnel (UDF) :

```
UI (Compose) ──événements──▶ ViewModel ──interfaces──▶ Repository ──▶ DataSources
     ▲                                                                      │
     └───────────────────── Flow / StateFlow réactif ───────────────────────┘
```

- **domain/** : modèles (`Conversation`, `ChatMessage`, `AiModel`, `Persona`, `Role`), interfaces `ChatRepository` / `SettingsRepository`, `StreamEvent`. Zéro dépendance Android.
- **data/** : implémentations. Sources : Room (`prism.db`), DataStore (`prism_settings`), réseau (OkHttp + SSE vers `api.mistral.ai`).
- **ui/** : Jetpack Compose, thème unique sombre, navigation Compose, Hilt pour l'injection.

## Gestion d'erreurs — stratégie « zéro crash »

1. **Erreurs typées** (`core/error/AiError.kt`) : `MissingApiKey`, `Auth`, `RateLimit`, `Server(code)`, `Network`, `Parsing`, `Cancelled`, `Unknown`.
2. **Frontière unique** : toutes les exceptions sont converties en `AiError` dans `ChatRepositoryImpl.sendMessage` (jamais dans l'UI). `CancellationException` est toujours relancée (respect des coroutines).
3. **UI** : les erreurs deviennent un `Snackbar` traduit en français (`ChatScreen.userMessage()`), l'état de streaming repasse à `false` dans un `finally`.
4. **Réseau** : timeouts (connexion 15 s, lecture 120 s), `retryOnConnectionFailure`, lecture ligne par ligne tolérante (ligne SSE invalide → ignorée, jamais de crash).
5. **Persistance partielle** : en cas d'annulation ou d'erreur à mi-flux, le texte déjà reçu est persisté en base (`finally`), rien n'est perdu.

## Streaming SSE

- `MistralStreamClient.stream()` : `Flow<StreamEvent>` sur `Dispatchers.IO`.
- Annulation : `currentCoroutineContext().job.invokeOnCompletion { call.cancel() }` — si le collecteur meurt, la connexion HTTP est fermée.
- Parsing pur et testable : `SseParser.parse(line)` (deltas, `[DONE]`, keep-alives ignorés, JSON malformé ignoré).
- Persistance Room throttlée : une écriture max toutes les 250 ms, l'UI reste fluide.

## Performances UI

- Fond animé : deux dégradés radiaux redessinés sur Canvas GPU, pas de bitmaps, pas de blur.
- Bulles : animations d'entrée (fade + slide + scale, ~260 ms) jouées une seule fois via `MutableTransitionState`.
- Coloration syntaxique : regex unique pré-compilée, `remember(code)` pour éviter les recalculs, `horizontalScroll` au lieu de wrapping coûteux.
- Listes : `LazyColumn` + `key = { it.id }` (diff stable), `collectAsStateWithLifecycle` (pas de collect en arrière-plan).

## Sécurité

- Clé API : DataStore local, exclue de la sauvegarde cloud et du transfert d'appareil (`data_extraction_rules.xml`, `backup_rules.xml`).
- Aucune clé en dur dans le code ; aucun log du contenu des messages.
- Communication HTTPS uniquement vers `api.mistral.ai`.

## Évolutions prévues (v1.1+)

- Exécution locale de Python (Chaquopy) : boucle « l'IA écrit → l'app exécute »
- Support vision (captures d'erreur)
- Export de conversation en texte/ZIP
- Éclatage en modules Gradle (`:core`, `:data`, `:domain`, `:feature-chat`)
