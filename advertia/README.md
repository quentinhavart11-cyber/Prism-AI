# ADVERTIA — Projet autonome

Ce dossier contient un projet commercial et un site statique distincts de l'application Prism AI.

## Livrables

- `index.html` : site responsive de présentation ADVERTIA.
- `assets/` : styles, icône et logique JavaScript sans dépendance.
- `dossier-commercial-advertia.pdf` : dossier commercial final, prêt à être relu et partagé.
- `dossier-commercial-advertia.md` : version modifiable du contenu.

Le site propose un générateur de brief éditorial fonctionnel dans le navigateur, avec copie et téléchargement en `.txt`. Il ne simule ni génération vidéo, ni analyse d'image, ni paiement.

## Vérification

```bash
node --check advertia/assets/brief.js
node --check advertia/assets/app.js
node advertia/tests/site-tests.js
```

Les tarifs et quotas sont des hypothèses de travail à valider. Le PDF et le site ne présentent pas ADVERTIA comme une application déjà opérationnelle et ne contiennent aucune statistique ou démonstration fictive.

## Déploiement

Le dossier `advertia/` est préparé comme racine statique autonome pour un hébergement statique distinct. La configuration GitHub Pages de Prism-AI (`main`, `/docs`) reste inchangée et ne publie pas ce site.

Aucun déploiement public n'est configuré ou activé dans cette branche. Pour mettre ADVERTIA en ligne, utiliser une cible de déploiement distincte et validée, sans modifier le site Prism AI existant.
