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

---

# 🌐 Version Web (dans le navigateur)

Une **version web complète** de Prism AI vit dans `docs/` — mêmes fonctionnalités, même univers visuel « Shadow Fight », **zéro dépendance, zéro build** : HTML + CSS + JS vanilla.

## Ouvrir l'application

- **En ligne** : https://quentinhavart11-cyber.github.io/Prism-AI/ (GitHub Pages, servi depuis `docs/`)
- **En local** : double-clic sur `docs/index.html`, ou `python3 -m http.server -d docs 8080` puis http://localhost:8080

## Fonctionnalités web (identiques à la v1 Android)

- Conversations multiples persistantes (localStorage, repli mémoire si stockage indisponible)
- Streaming SSE temps réel avec curseur clignotant et **bouton stop** (AbortController)
- Mode Code : coloration syntaxique, blocs copiables, détection des blocs en cours d'écriture
- Personas (Développeur, Débogueur, Reviseur, Assistant), modèle (Codestral / Large / Small), température
- Clé API par l'utilisateur, stockée localement uniquement
- **Moteur local sans compte** : transformers.js (WASM universel, WebGPU optionnel avec repli automatique), modèle Qwen2.5-0.5B exécuté dans l'appareil — illimité, hors-ligne après le premier téléchargement
- Erreurs typées traduites en français (clé manquante, clé refusée, quota, réseau, serveur, parsing, annulation)
- Animations GPU (lueurs de fond, entrée des bulles), `prefers-reduced-motion` respecté
- Sécurité : tout contenu du modèle est échappé HTML (anti-injection), testé

## Vérifications exécutées

```
node docs/tests/run-tests.js   # 26 tests unitaires (parseurs, coloration, erreurs, réglages)
node --check sur chaque fichier JS
Smoke test HTTP : 7/7 ressources servies avec contenu attendu
```

## Utilisation

1. Ouvre l'app → bannière « Configurer ma clé »
2. Colle ta clé de [console.mistral.ai](https://console.mistral.ai) (gratuite)
3. Discute — le mode Code est le persona « Développeur » avec le modèle **Codestral**

---

# 📲 PWA — installable comme une vraie application

La version web est une **PWA complète** :
- Installable depuis Chrome/Edge/Samsung Internet (« Installer Prism AI » dans le menu)
- Fonctionne **hors-ligne** pour toute l'interface (service worker : shell en cache, les appels API ne sont jamais mis en cache)
- Icône, écran de démarrage, mode plein écran standalone

# ✨ Fonctionnalités web v1.1

- **Renommage inline** des conversations (crayon → Enter pour valider, Échap pour annuler)
- **Export** d'une conversation en `.txt` (bouton flèche dans le chat)
- **CI GitHub Actions** : syntaxe + 26 tests unitaires + 18 tests mode agent rejoués automatiquement à chaque push sur `docs/` (`.github/workflows/web-tests.yml`)

# ✨ Web v1.3 — optimisations et autonomie

- **Markdown riche** dans les réponses : titres, listes, **gras**, *italique*, `code inline`, liens cliquables (uniquement https, anti-XSS testé)
- **Rendu 60 FPS** : l'affichage du texte qui arrive est limité à un rendu par frame (`requestAnimationFrame`), quel que soit le débit
- **Bouton « ↻ Réessayer »** : en cas d'erreur réseau, un clic relance le dernier message
- **Recherche** dans les conversations (barre en haut de la liste)
- **Guide intégré** (#/help, aussi depuis l'accueil et les Réglages) : obtenir une clé, configurer, installer comme app, dépannage — l'app est autonome, sans assistance extérieure
- **58 tests automatisés** (33 unitaires + 18 agent + 7 intégration serveur simulé) rejoués par la CI

# 🤖 Mode agent (v1.2) — l'IA exécute réellement du code

Quand le **mode agent** est activé (Réglages → « Capacités agent », activé par défaut) :

1. Prism écrit un bloc ` ```run-js ` quand un calcul est nécessaire (maths, traitement de données, simulation, vérification) ;
2. l'app exécute ce code **réellement** dans un **Web Worker jetable** (jamais sur le thread principal, timeout 5 s → termination, donc une boucle infinie ne fige jamais l'interface) ;
3. le résultat (valeur `result` + `console.log`) est réinjecté au modèle, qui continue jusqu'à sa réponse finale (jusqu'à 4 tours) ;
4. chaque exécution apparaît dans la conversation sous forme de bloc repliable « ⚙️ Exécution de code » avec le code coloré et la sortie.

**Conséquence : l'IA n'invente plus jamais un résultat de calcul — elle l'exécute.** Le toggle se trouve dans Réglages si tu veux désactiver le comportement.

- Code d'exécution : `docs/js/runner.js` — boucle agent : `docs/js/agent.js`
- **18 tests dédiés** (`node docs/tests/run-agent-tests.js`) + **7 tests d'intégration** avec serveur Mistral simulé (`node docs/tests/run-integration-tests.js`), tous lancés par la CI
- Sécurité : le code tourne dans un worker isolé, sans accès au DOM ni au localStorage ; la clé API n'y est jamais injectée

# 🔒 Limites de l'environnement (transparence)

Les actions suivantes sont bloquées par la sandbox de l'agent, indépendamment des autorisations :
1. Activation de GitHub Pages (appel d'écriture à l'API GitHub) → 2 clics : Settings → Pages → branch `main`, dossier `/docs`
2. Création de dépôts et publication sur le Play Store
3. Toute écriture sur l'API GitHub (PR, commentaires…)
