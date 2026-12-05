# Checklist de publication Google Play — Prism AI

## 1. Compte développeur (à faire une fois)

- [ ] Créer le compte sur https://play.google.com/console (25 $ USD, paiement unique)
- [ ] Compléter la vérification d'identité (délai : ~2 jours)
- [ ] Créer l'application : nom « Prism AI », langue par défaut : français

## 2. Assets store listing

- [ ] Icône app 512×512 px PNG (remplacer l'icône vectorielle de démo)
- [ ] Feature graphic 1024×500 px
- [ ] 2 à 8 captures d'écran téléphone (min. 2, recommandé : écran chat + réglages + thème sombre)
- [ ] Description courte (≤ 80 caractères) et description complète (≤ 4000)
- [ ] Politique de confidentialité hébergée en ligne (modèle : docs/PRIVACY_POLICY.md — à adapter et héberger, ex. GitHub Pages)

## 3. Build de production

- [ ] Créer un keystore : `keytool -genkeypair -v -keystore prism-release.keystore -alias prism -keyalg RSA -keysize 2048 -validity 10000`
- [ ] **Sauvegarder le keystore + mots de passe hors du repo** (irrécupérable sinon)
- [ ] Configurer la signature (sans commit du keystore) et vérifier : `./gradlew :app:bundleRelease`
- [ ] Tester l'AAB en local : `bundletool build-apks` + installation

## 4. Déclarations obligatoires (App content)

- [ ] Chiffrement des données : OUI (HTTPS)
- [ ] **Déclaration de confidentialité** : données collectées = contenu des messages (envoyé à Pollinations AI), photos attachées (compressées, transmises avec le message), réglages (locaux). Politique à jour : docs/PRIVACY_POLICY.md (remplacer les 2 mentions [À REMPLACER PAR TON EMAIL], puis l'héberger sur https://quentinhavart11-cyber.github.io/Prism-AI/PRIVACY_POLICY.md)
- [ ] Politique de contenu apps génératives (IA) :
- [x] **Mécanisme de signalement dans l'app** : bouton « ⚠️ Signaler » sous chaque réponse IA (livré v134) — raisons + détail, envoi par email si REPORT_EMAIL est renseigné dans docs/js/app.js, sinon copie du signalement dans le presse-papiers
  - [ ] Décrire la modération du contenu généré (modération côté fournisseur : Pollinations AI + filtres du moteur)
- [ ] Classification du contenu (questionnaire IARC)
- [ ] Public cible : 13+ (éviter « destiné aux enfants »)

## 5. Release

- [ ] Piste de test interne → test fermé → production
- [ ] Note de version claire
- [ ] Validation Google : prévoir de 1 à 7 jours (la première validation apps IA peut prendre plus de temps)

## 6. Après publication

- [ ] Surveiller Android Vitals (crashes, ANR)
- [ ] Répondre aux avis
- [ ] Mettre à jour `versionCode` à chaque envoi
