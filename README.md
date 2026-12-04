# Prism AI

Application Android de chatbot IA propulsée par l'**API Mistral**, avec un univers visuel sombre inspiré de l'esthétique « Shadow Fight » : fond nuit, accents rouge braise et ambre, lueurs animées.

## Fonctionnalités (v1)

- Conversations multiples persistantes (Room) avec historique complet
- Streaming des réponses en temps réel (SSE) avec curseur lumineux
- **Mode Code** : blocs de code avec coloration syntaxique (mots-clés, chaînes, commentaires, nombres, annotations), copie en un tap, détection des blocs en cours d'écriture pendant le streaming
- Personas intégrés : Développeur, Débogueur, Reviseur, Assistant
- Choix du modèle par défaut : Codestral, Mistral Large, Mistral Small
- Réglage de la température
- Clé API fournie par l'utilisateur, stockée localement (DataStore), **exclue des sauvegardes Android**
- Gestion d'erreurs exhaustive : réseau, auth, quota, serveur, parsing, annulation
- Thème sombre immersif avec fond animé léger (rendu GPU, Canvas)

## Architecture

Clean Architecture en 3 couches, MVVM, un seul module (suffisant pour ce périmètre, prêt à être éclaté en `:core`, `:data`, `:domain` si le projet grandit) :

```
app/src/main/java/com/prismai/app/
├── core/          # Erreurs typées (AiError), résultats
├── domain/        # Modèles métier + interfaces de dépôts (aucune dépendance framework)
├── data/          # Room, DataStore, client SSE Mistral, implémentations, DI
└── ui/            # Compose : thème, composants animés, écrans, navigation
```

Flux d'un message : `ChatScreen → ChatViewModel → ChatRepository → MistralStreamClient (OkHttp SSE)` → deltas émis en `Flow<StreamEvent>` → persistance Room throttlée (250 ms) → UI réactive via Flow Room.

Détails complets : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Build

Prérequis : Android Studio Ladybug+ (ou Gradle 8.10), JDK 17.

```bash
./gradlew :app:assembleDebug     # APK debug
./gradlew :app:bundleRelease     # AAB pour Google Play (nécessite un keystore)
./gradlew :app:testDebugUnitTest # Tests unitaires
```

> Note : le binaire `gradle-wrapper.jar` n'a pas pu être versionné depuis l'environnement de génération.
> Ouvre simplement le projet dans Android Studio : il propose d'ajouter le wrapper automatiquement (distribution Gradle 8.10.2 déjà déclarée dans `gradle/wrapper/gradle-wrapper.properties`), ou exécute `gradle wrapper --gradle-version 8.10.2` si Gradle est installé.

## Configuration de la clé API

1. Crée une clé sur [console.mistral.ai](https://console.mistral.ai) → API Keys
2. Dans l'app : Réglages → « Clé API Mistral » → colle la clé

La clé ne quitte jamais l'appareil sauf vers `api.mistral.ai` (en-tête `Authorization`). Elle est exclue des sauvegardes cloud et des transferts d'appareil.

## Stratégie de test

- `SseParserTest` : parsing SSE (deltas, [DONE], lignes ignorées, JSON malformé)
- `AiErrorMapperTest` : mapping HTTP/exceptions → erreurs typées
- `MessageParserTest` : extraction des blocs de code (fermés, en streaming, multiples)
- `CodeHighlighterTest` : coloration mots-clés/chaînes/commentaires/nombres, préservation du texte

Bonnes pratiques appliquées : erreurs typées jamais lancées hors du repository (zéro crash sur erreur réseau), annulation coopérative (bouton stop → `call.cancel()` via `invokeOnCompletion`), persistance partielle du texte en cas d'interruption, sauvegarde et restauration sûres.

## Publication Google Play

Voir [docs/PLAY_STORE_CHECKLIST.md](docs/PLAY_STORE_CHECKLIST.md) et le modèle de politique de confidentialité dans [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md).

## Licences et crédits

- API : [Mistral AI](https://mistral.ai) — conditions d'utilisation de l'API applicables à ta clé
- Univers visuel : inspiration esthétique originale (aucun asset du jeu Shadow Fight n'est utilisé)
