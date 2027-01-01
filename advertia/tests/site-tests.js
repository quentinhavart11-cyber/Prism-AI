'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Brief = require('../assets/brief.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (error) {
    failed++;
    console.error('  ✗ ' + name + '\n    ' + error.message);
  }
}

const input = {
  business: 'Le Petit Bistrot',
  activity: 'Restaurant italien',
  audience: 'Familles et actifs',
  objective: 'clients',
  network: 'Instagram',
  duration: '20',
  style: 'gastronomique',
  description: 'Une publicité élégante pour découvrir nos plats.'
};

test('génère un brief à partir des informations saisies', () => {
  const brief = Brief.buildBrief(input);
  assert.strictEqual(brief.business, input.business);
  assert.strictEqual(brief.activity, input.activity);
  assert.ok(brief.hook.includes('Le Petit Bistrot'));
  assert.ok(brief.argument.includes('Restaurant italien'));
  assert.ok(brief.story.includes('20 secondes'));
  assert.ok(brief.story.includes('gastronomique'));
  assert.ok(brief.cta.includes('Le Petit Bistrot'));
});

test('adapte l’appel à l’action à l’objectif', () => {
  const brief = Brief.buildBrief(Object.assign({}, input, { objective: 'ventes' }));
  assert.ok(brief.cta.startsWith('Passer à l’action'));
  assert.strictEqual(brief.objectiveLabel, 'Générer des ventes');
});

test('utilise une clientèle par défaut si elle est absente', () => {
  const data = Object.assign({}, input);
  delete data.audience;
  const brief = Brief.buildBrief(data);
  assert.ok(brief.hook.includes('votre clientèle'));
});

test('refuse les champs obligatoires manquants', () => {
  assert.throws(() => Brief.buildBrief({ activity: 'Boulangerie' }), /nom ou l’enseigne/);
  assert.throws(() => Brief.buildBrief({ business: 'Maison Dupont' }), /activité/);
});

test('refuse les valeurs de configuration invalides', () => {
  assert.throws(() => Brief.buildBrief(Object.assign({}, input, { network: 'Inconnu' })), /réseau valide/);
  assert.throws(() => Brief.buildBrief(Object.assign({}, input, { duration: '60' })), /durée valide/);
});

test('nettoie les hashtags et évite les doublons', () => {
  const brief = Brief.buildBrief(Object.assign({}, input, { business: 'Le Petit Bistrot', activity: 'Restaurant italien', network: 'Instagram' }));
  const tags = brief.hashtags.split(' ');
  assert.ok(tags.includes('#lepetitbistrot'));
  assert.ok(tags.includes('#restaurantitalien'));
  assert.ok(tags.includes('#instagram'));
  assert.strictEqual(new Set(tags).size, tags.length);
});

test('exporte un texte lisible avec la mention de validation', () => {
  const brief = Brief.buildBrief(input);
  const text = Brief.briefToText(brief);
  assert.ok(text.startsWith('BRIEF ADVERTIA'));
  assert.ok(text.includes('Contexte : Une publicité élégante'));
  assert.ok(text.includes('À valider avant production'));
  assert.ok(!text.includes('vidéo générée'));
});

test('limite les champs pour éviter les entrées excessives', () => {
  assert.throws(() => Brief.buildBrief(Object.assign({}, input, { business: 'x'.repeat(81) })), /80 caractères/);
  assert.throws(() => Brief.buildBrief(Object.assign({}, input, { description: 'x'.repeat(501) })), /500 caractères/);
});

test('référence les fichiers statiques et le PDF depuis la page', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ['assets/styles.css', 'assets/brief.js', 'assets/app.js', 'assets/favicon.svg', 'dossier-commercial-advertia.pdf'].forEach((file) => {
    assert.ok(html.includes(file), 'référence manquante : ' + file);
    assert.ok(fs.existsSync(path.join(root, file)), 'fichier absent : ' + file);
  });
  ['brief-form', 'brief-output', 'copy-brief', 'download-brief', 'menu-toggle'].forEach((id) => {
    assert.ok(html.includes('id="' + id + '"'), 'élément absent : ' + id);
  });
});

console.log('\n' + passed + ' tests réussis, ' + failed + ' échec(s).');
if (failed) process.exitCode = 1;
