# Prism AI

**Prism AI** est une application web (PWA) d'assistant IA qui code, explique et **exécute réellement le code**, installable sur téléphone et ordinateur, utilisable sans clé API, sans compte et sans installation.

🌐 **App** : https://quentinhavart11-cyber.github.io/Prism-AI/
🎮 **Jeu** : https://quentinhavart11-cyber.github.io/Prism-AI/jeu.html

---

## Fonctionnalités

### Assistant IA
- **Mode gratuit par défaut** : réponses en ligne sans clé, sans compte (streaming SSE, premiers mots en quelques secondes)
- **Chaîne de secours à 3 tentatives** : flux SSE → JSON → GET texte brut, avec reprise automatique quand le service gratuit est occupé (compte à rebours en direct)
- **Mode agent** : l'IA écrit du JavaScript, **l'exécute vraiment** dans un Web Worker isolé et utilise le vrai résultat (aucun calcul inventé)
- **Recherche web** intégrée (outil `search-web`)
- **Mode prof éducatif** : guide vers la réponse sans la donner (persona « Prof »)
- Code coloré syntaxiquement, blocs copiables, export `.md`, copie/partage de conversation
- Connaît la **date et l'heure** de l'appareil, et ses propres adresses officielles

### Vidéos TikTok
- Arc narratif complet : hook immédiat, escalade, twist et cliffhanger, avec un repli local cohérent si le moteur IA est indisponible.
- Mode **Drame sériel** original : personnages récurrents, secrets, trahisons, cliffhangers et votes des spectateurs.
- Bible de continuité commune : même héros, décor, accessoires, lumière et palette sur toutes les images, les poses et les parties suivantes.
- Graines de génération stables, légendes avec appel à l’action et hashtags pertinents pour faciliter le partage.
- Hook de 2,7 à 3,6 s selon la durée, durée totale respectée et transitions animées synchronisées avec la narration.
- Profils de voix narrateur, héros, mystère et science, avec audios de scène synchronisés à l’aperçu et à l’export.
- Voix IA neuronales Pollinations en priorité (`fable`, `onyx`, `echo`, `shimmer`, `nova`), avec instructions d’expressivité ; Google et la synthèse du navigateur restent des secours.
- Export CapCut direct : la vidéo MP4 ou WebM est téléchargée ou partagée sans ZIP ni fichiers texte superflus.
- Pipeline vidéo résilient : les verrous et tracks média sont libérés après une erreur ou un timeout ; Salade2fruit attend les sprites détournés et régénère les décors dupliqués avant l’export.
- Héros fruits convertis en personnages humanoïdes, avec leurs couleurs et leurs feuilles caractéristiques.
- Preset **Salade2fruit** : décors de danse cinématographiques, sprites humanoïdes adultes et chorégraphie, avec fallback natif si les images IA sont indisponibles.
- Fallback Salade2fruit amélioré : moteur de personnages adulte, lumière dorée, verrières et tour Eiffel, avec réparation des dialogues génériques des vieilles vidéos.
- En mode Salade2fruit, le héros et le compagnon disposent chacun de leurs propres sprites, prompts et poses, pour des dialogues et des chorégraphies cohérents.
- Remix **Salade2fruit** depuis une vidéo existante sans effacer l’original, avec des replis vocaux temporisés pour conserver la synchronisation.

### Confort & personnalisation
- **4 thèmes** : 🔥 Braise, 🌊 Océan, 🌲 Forêt, 🌸 Rose
- **Taille de texte réglable** (A / A+ / A++)
- Styles de réponse (court / équilibré / détaillé), créativité réglable
- Épinglage, duplication, recherche plein texte, brouillons auto-sauvegardés
- Statistiques d'usage, feedback 👍/👎 qui améliore les réponses futures
- Compte Prism portable par **code de sauvegarde** (aucun serveur, aucune donnée personnelle)

### Jeu intégré — Prism Flame
Arcade mobile dans l'univers visuel Prism : braises à attraper, éclats à esquiver, **power-ups** (🛡️ bouclier, 🧲 aimant, ✨ score x2), combos jusqu'à x5, top 5 des records, partage de score. 60 FPS, Canvas 2D, sons générés localement.

---

## Stack technique

- **Zéro build, zéro npm** : HTML/CSS/JS vanilla, modules UMD compatibles navigateur **et** Node (tests)
- `docs/` = site publié sur **GitHub Pages** (déploiement automatique à chaque push sur `main`)
- **PWA** : manifest + service worker (network-first pour le shell, cache versionné `prism-ai-vNN`, auto-reload à la mise à jour)
- Persistance : `localStorage` avec **fallback mémoire intégral** (l'app ne plante jamais, même en navigation privée)
- Moteurs IA : `free.js` (service gratuit en ligne, défaut), `local.js` (IA locale WebLLM/transformers.js, optionnel), `mistral.js` (cloud pro, optionnel)

```
docs/
├── index.html          # App (routage par hash : #/chat, #/settings, #/help, #/download)
├── jeu.html            # Prism Flame (jeu autonome)
├── css/style.css       # Thématisation 100% variables (--accent-rgb, --ember, --shine…)
├── js/
│   ├── parser.js       # Parseur Markdown/blocs de code (streaming-safe)
│   ├── highlight.js    # Coloration syntaxique
│   ├── store.js        # Réglages, conversations, messages, stats, thèmes, backup
│   ├── mistral.js      # Client cloud (erreurs typées : {type, prismaError})
│   ├── agent.js        # Mode agent (exécution réelle en Web Worker)
│   ├── local.js        # IA locale (watchdog 180 s, fallback wasm)
│   ├── free.js         # Moteur gratuit : SSE + keepalive + 3 fallbacks
│   ├── video-story.js  # Arc narratif et bible de continuité des vidéos
│   └── app.js          # Orchestrateur (états, streaming, rendu, événements)
├── sw.js               # Service worker (cache versionné)
└── tests/              # 4 suites, 360+ tests (Node pur)
```

## Tests

```bash
node docs/tests/run-tests.js              # Unitaires (parseur, store, thèmes, jeu, erreurs)
node docs/tests/run-agent-tests.js        # Mode agent
node docs/tests/run-integration-tests.js  # Streaming HTTP simulé
node docs/tests/run-robustness-tests.js   # Cas limites, exports, PWA et isolation
```

Chaque fonctionnalité est couverte : validation des réglages avec replis sûrs, chaîne de fallback du moteur gratuit, annulation de stream, records du jeu, intégrité du HTML du jeu.

## Déploiement

Push sur `main` → GitHub Pages build automatique. Vérification :

```bash
gh api repos/quentinhavart11-cyber/Prism-AI/pages/builds/latest --jq '{status, commit}'
```

## Vie privée

Tout vit sur l'appareil (conversations, réglages, records). La clé API optionnelle n'est jamais incluse dans les codes de sauvegarde. Voir [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md).
