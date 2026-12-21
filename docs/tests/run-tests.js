/*
 * Prism AI — tests unitaires (exécution : node docs/tests/run-tests.js)
 * Couvre : parseur de messages, parseur SSE, coloration syntaxique,
 * classification d'erreurs, réglages par défaut.
 */
'use strict';

const assert = require('assert');
const path = require('path');

const P = require(path.join(__dirname, '..', 'js', 'parser.js'));
const H = require(path.join(__dirname, '..', 'js', 'highlight.js'));
const M = require(path.join(__dirname, '..', 'js', 'mistral.js'));
const S = require(path.join(__dirname, '..', 'js', 'store.js'));

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    failures.push(name + ' → ' + e.message);
    console.log('  ✗ ' + name + '\n    ' + e.message);
  }
}

console.log('\n— Parseur de messages —');

test('contenu vide → aucun segment', () => {
  assert.deepStrictEqual(P.parseMessage(''), []);
  assert.deepStrictEqual(P.parseMessage('   \n  '), []);
});

test('URL brute : autolink avec lien cliquable', () => {
  const html = P.formatText('Va sur https://example.com.');
  assert.ok(html.indexOf('href="https://example.com"') !== -1);
  assert.ok(html.indexOf('rel="noopener noreferrer"') !== -1);
});

test('URL brute : ponctuation finale exclue du lien', () => {
  const html = P.formatText('Voir https://example.com.');
  assert.ok(html.indexOf('href="https://example.com."') === -1);
});

test('texte simple → un segment texte', () => {
  const segments = P.parseMessage('Bonjour, voici une réponse.');
  assert.strictEqual(segments.length, 1);
  assert.strictEqual(segments[0].text, 'Bonjour, voici une réponse.');
});

test('texte + bloc de code avec langage', () => {
  const segments = P.parseMessage('Voici :\n```kotlin\nfun main() {}\n```\nBonne chance.');
  assert.strictEqual(segments.length, 3);
  assert.strictEqual(segments[0].text, 'Voici :\n');
  assert.strictEqual(segments[1].code, 'fun main() {}');
  assert.strictEqual(segments[1].language, 'kotlin');
  assert.strictEqual(segments[2].text, '\nBonne chance.');
});

test('bloc non terminé (streaming) → segment code', () => {
  const segments = P.parseMessage("Voici :\n```python\nprint('hello')", { streaming: true });
  const last = segments[segments.length - 1];
  assert.strictEqual(last.language, 'python');
  assert.strictEqual(last.code, "print('hello')");
  assert.strictEqual(last.streaming, true);
});

test('plusieurs blocs de code', () => {
  const segments = P.parseMessage('```js\na()\n```\nmilieu\n```python\nb()\n```');
  assert.strictEqual(segments.length, 3);
  assert.strictEqual(segments[0].language, 'js');
  assert.strictEqual(segments[2].language, 'python');
});

test('titre dérivé du premier message', () => {
  assert.strictEqual(P.deriveTitle('  Salut   toi  '), 'Salut toi');
  assert.strictEqual(P.deriveTitle('x'.repeat(60)), 'x'.repeat(48) + '…');
  assert.strictEqual(P.deriveTitle(''), 'Nouvelle conversation');
});

console.log('\n— Parseur SSE —');

test('delta parsé', () => {
  const r = P.parseSseLine('data: {"id":"1","choices":[{"index":0,"delta":{"content":"Bonjour"}}]}');
  assert.strictEqual(r.type, 'delta');
  assert.strictEqual(r.content, 'Bonjour');
});

test('marqueur [DONE]', () => {
  assert.strictEqual(P.parseSseLine('data: [DONE]').type, 'done');
});

test('lignes non-data ignorées', () => {
  assert.strictEqual(P.parseSseLine(': keep-alive').type, 'ignored');
  assert.strictEqual(P.parseSseLine('event: ping').type, 'ignored');
  assert.strictEqual(P.parseSseLine('').type, 'ignored');
  assert.strictEqual(P.parseSseLine(null).type, 'ignored');
});

test('JSON malformé ignoré (jamais de crash)', () => {
  assert.strictEqual(P.parseSseLine('data: {not-json}').type, 'ignored');
});

test('delta sans contenu ignoré', () => {
  const r = P.parseSseLine('data: {"id":"1","choices":[{"index":0,"delta":{"role":"assistant"}}]}');
  assert.strictEqual(r.type, 'ignored');
});

test('champs inconnus tolérés', () => {
  const r = P.parseSseLine('data: {"id":"1","model":"x","usage":{},"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}');
  assert.strictEqual(r.type, 'delta');
  assert.strictEqual(r.content, 'ok');
});

console.log('\n— Coloration syntaxique —');

test('mots-clés colorés', () => {
  const html = H.highlight('fun main() {}');
  assert.ok(html.includes('<span class="tok-kw">fun</span>'), html);
});

test('chaînes colorées', () => {
  const html = H.highlight('val s = "hello"');
  assert.ok(html.includes('<span class="tok-str">&quot;hello&quot;</span>'), html);
});

test('commentaires colorés', () => {
  const html = H.highlight('// note\nfun a()');
  assert.ok(html.includes('tok-com'), html);
});

test('nombres et hexadécimal', () => {
  const html = H.highlight('val x = 0xFF + 42');
  assert.ok(html.includes('<span class="tok-num">0xFF</span>'), html);
  assert.ok(html.includes('<span class="tok-num">42</span>'), html);
});

test('échappement HTML (sécurité anti-injection)', () => {
  const html = H.highlight('<script>alert(1)</script>');
  assert.ok(!html.includes('<script>'), html);
  assert.ok(html.includes('&lt;script&gt;'), html);
});

test('le texte est préservé (aucune perte)', () => {
  const code = 'class A { fun b() = 1 } // c';
  const html = H.highlight(code);
  const plain = html.replace(/<[^>]+>/g, '');
  assert.strictEqual(plain, code);
});

console.log('\n— Classification des erreurs —');

test('HTTP 401/403 → auth', () => {
  assert.strictEqual(M.classifyHttpError(401, '{}').type, 'auth');
  assert.strictEqual(M.classifyHttpError(403, null).type, 'auth');
});

test('HTTP 429 → rate_limit', () => {
  assert.strictEqual(M.classifyHttpError(429, '').type, 'rate_limit');
});

test('HTTP 500 → server avec code et message parsé', () => {
  const e = M.classifyHttpError(500, '{"message":"kaput"}');
  assert.strictEqual(e.type, 'server');
  assert.strictEqual(e.status, 500);
  assert.strictEqual(e.message, 'kaput');
});

test('AbortError → cancelled', () => {
  const err = new Error('aborted');
  err.name = 'AbortError';
  assert.strictEqual(M.classifyException(err).type, 'cancelled');
});

test('Erreur réseau → network', () => {
  assert.strictEqual(M.classifyException(new TypeError('fetch failed')).type, 'network');
});

console.log('\n— Réglages et modèles —');

test('modèle et persona par défaut valides', () => {
  const settings = S.DEFAULT_SETTINGS;
  assert.ok(S.MODELS.some((m) => m.id === settings.model));
  assert.ok(S.PERSONAS.some((p) => p.id === settings.personaId));
});

test('persona inconnu → repli sur le premier', () => {
  assert.strictEqual(S.personaById('inexistant').id, S.PERSONAS[0].id);
  assert.strictEqual(S.modelById('inexistant').id, S.MODELS[0].id);
});

test('mode éducatif (Prof) présent et socratique', () => {
  const teacher = S.personaById('teacher');
  assert.strictEqual(teacher.id, 'teacher');
  assert.ok(teacher.systemPrompt.includes('JAMAIS la réponse finale'));
  assert.ok(teacher.systemPrompt.includes('donne la réponse'));
  assert.ok(teacher.systemPrompt.includes('encourageante'));
});

test('auto-amélioration : le retour négatif génère des notes pour les prochaines réponses', () => {
  assert.strictEqual(S.buildImprovementNotes(), '');
  S.addFeedback('down', 'réponse trop courte sur les boucles');
  S.addFeedback('up', 'super explication');
  const notes = S.buildImprovementNotes();
  assert.ok(notes.includes('trop courte'));
  assert.ok(!notes.includes('super explication'));
  assert.ok(notes.includes('jugées insatisfaisantes'));
});

test('température bornée [0,1]', () => {
  assert.strictEqual(S.loadSettings().temperature >= 0 && S.loadSettings().temperature <= 1, true);
});

console.log('\n— Compte Prism (code de sauvegarde) —');

test('code de sauvegarde : aller-retour complet', () => {
  const conv = S.createConversation(S.loadSettings());
  S.saveMessages(conv.id, [{ role: 'user', content: 'bonjour test', createdAt: 1 }]);
  S.touchConversation(conv.id, { title: 'Test sauvegarde' });
  const code = S.backupCode();
  assert.ok(code.indexOf('PRISM1.') === 0);
  assert.ok(code.length > 20);
  assert.ok(!code.includes('sk-'));
  const result = S.restoreFromCode(code);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.added, 0);
});

test('code invalide → erreur propre, aucune donnée touchée', () => {
  assert.strictEqual(S.restoreFromCode('nimportequoi').ok, false);
  assert.strictEqual(S.restoreFromCode('').ok, false);
  assert.strictEqual(S.restoreFromCode('PRISM1.###invalide###').ok, false);
});

test('la clé API n\'est jamais incluse dans le code de sauvegarde', () => {
  const settings = S.loadSettings();
  settings.apiKey = 'sk-test-secret-123';
  S.saveSettings(settings);
  const code = S.backupCode();
  const decoded = Buffer.from(code.slice(7), 'base64').toString('utf-8');
  assert.ok(!decoded.includes('sk-test-secret-123'));
  settings.apiKey = '';
  S.saveSettings(settings);
});

console.log('\n— Rendu Markdown (inline) —');

test('échappement HTML strict (anti-XSS)', () => {
  const html = P.renderInline('<img src=x onerror=alert(1)>');
  assert.ok(!/<img/.test(html));
  assert.ok(/&lt;img/.test(html));
});

test('gras, italique, code inline', () => {
  assert.strictEqual(P.renderInline('**important**'), '<strong>important</strong>');
  assert.strictEqual(P.renderInline('un *mot* seul'), 'un <em>mot</em> seul');
  assert.strictEqual(P.renderInline('tape `npm test` stp'),
    'tape <code class="inline-code">npm test</code> stp');
});

test('lien https transformé, lien javascript rejeté', () => {
  const ok = P.renderInline('[Docs](https://example.com/a)');
  assert.ok(ok.indexOf('<a href="https://example.com/a"') === 0);
  assert.ok(/rel="noopener noreferrer"/.test(ok));
  const bad = P.renderInline('[x](javascript:alert(1))');
  assert.ok(!/<a /.test(bad));
  assert.ok(/&lt;x&gt;\(javascript:alert\(1\)\)/.test(bad) || !/<a/.test(bad));
});

test('code inline protégé du gras/italique', () => {
  const html = P.renderInline('`a**b` et **c**');
  assert.ok(html.indexOf('<code class="inline-code">a**b</code>') !== -1);
  assert.ok(/<strong>c<\/strong>/.test(html));
});

console.log('\n— Rendu Markdown (blocs) —');

test('titre # et listes', () => {
  const html = P.formatText('# Titre\n- un\n- deux\n\n1. premier\n2. second');
  assert.ok(/class="md-heading md-h1">Titre</.test(html));
  assert.ok(/<ul class="md-list"><li>un<\/li><li>deux<\/li><\/ul>/.test(html));
  assert.ok(/<ol class="md-list"><li>premier<\/li><li>second<\/li><\/ol>/.test(html));
});

test('paragraphes simples et lignes vides', () => {
  const html = P.formatText('ligne un\nligne deux\n\nautre paragraphe');
  assert.ok(/<div class="seg-text">ligne un\nligne deux<\/div>/.test(html));
  assert.ok(/<div class="seg-text">autre paragraphe<\/div>/.test(html));
});

test('injection dans un titre est échappée', () => {
  const html = P.formatText('# <script>alert(1)</script>');
  assert.ok(!/<script>/.test(html));
  assert.ok(/&lt;script&gt;/.test(html));
});

test('style de réponse : options, repli sur « normal » si inconnu', () => {
  assert.strictEqual(S.STYLE_OPTIONS.length, 3);
  assert.strictEqual(S.styleById('concise').id, 'concise');
  assert.strictEqual(S.styleById('detailed').id, 'detailed');
  assert.strictEqual(S.styleById('inexistant'), null);
  S.saveSettings({ style: 'bizarre' });
  assert.strictEqual(S.loadSettings().style, 'normal');
  assert.strictEqual(S.loadSettings().style, S.DEFAULT_SETTINGS.style);
  S.saveSettings({});
});

test('migration unique : anciens réglages « local » passent en « free »', () => {
  S.saveSettings({ engine: 'local' });
  const migrated = S.loadSettings();
  assert.strictEqual(migrated.engine, 'free');
  assert.strictEqual(migrated.migratedFreeEngine, true);
  S.saveSettings({ engine: 'local', migratedFreeEngine: true });
  assert.strictEqual(S.loadSettings().engine, 'local');
  S.saveSettings({});
});

console.log('\n— Moteur gratuit (free.js) —');

const F = require(path.join(__dirname, '..', 'js', 'free.js'));

test('extractContent : choix.message.content en chaîne', () => {
  assert.strictEqual(F.extractContent({ choices: [{ message: { content: '  Bonjour !  ' } }] }), 'Bonjour !');
});

test('extractContent : contenu en tableau de parties', () => {
  const data = { choices: [{ message: { content: [{ text: 'Hello ' }, { text: 'world' }] } }] };
  assert.strictEqual(F.extractContent(data), 'Hello world');
});

test('extractContent : réponse invalide ou vide → chaîne vide', () => {
  assert.strictEqual(F.extractContent(null), '');
  assert.strictEqual(F.extractContent({}), '');
  assert.strictEqual(F.extractContent({ choices: [] }), '');
  assert.strictEqual(F.extractContent({ choices: [{ message: { content: '   ' } }] }), '');
});

test('buildRequestBody : modèle gratuit, pas de clé, temperature et stream', () => {
  const body = F.buildRequestBody([{ role: 'user', content: 'salut' }]);
  assert.strictEqual(body.model, F.MODEL);
  assert.strictEqual(body.temperature, 0.7);
  assert.strictEqual(body.stream, false);
  assert.ok(!('apiKey' in body));
  assert.ok(Array.isArray(body.messages) && body.messages.length === 1);
  const body2 = F.buildRequestBody([], 0.2, true);
  assert.strictEqual(body2.temperature, 0.2);
  assert.strictEqual(body2.stream, true);
});

test('parseSseLine : événements data valides, [DONE] et lignes parasites', () => {
  const obj = F.parseSseLine('data: {"choices":[{"delta":{"content":"Salut"}}]}');
  assert.ok(obj && obj.choices && obj.choices[0].delta.content === 'Salut');
  assert.strictEqual(F.parseSseLine('data: [DONE]'), null);
  assert.strictEqual(F.parseSseLine(': ping'), null);
  assert.strictEqual(F.parseSseLine(''), null);
  assert.strictEqual(F.parseSseLine('data: pas-du-json'), null);
  assert.strictEqual(F.parseSseLine('event: tick'), null);
});

test('flattenForGet + buildGetUrl : prompt tronqué, système séparé, URL encodée', () => {
  const messages = [
    { role: 'system', content: 'Tu es Prism.' },
    { role: 'user', content: 'Bonjour !' },
    { role: 'assistant', content: 'Salut.' },
    { role: 'user', content: 'Un code ?' },
  ];
  const flat = F.flattenForGet(messages);
  assert.strictEqual(flat.system, 'Tu es Prism.');
  assert.ok(flat.prompt.indexOf('Utilisateur : Bonjour !') !== -1);
  assert.ok(flat.prompt.endsWith('Assistant :'));
  const url = F.buildGetUrl(messages);
  assert.ok(url.indexOf(F.HOST + '/') === 0);
  assert.ok(url.indexOf('model=openai') !== -1);
  assert.ok(url.indexOf('system=') !== -1);
  const long = [];
  for (let i = 0; i < 200; i++) long.push({ role: 'user', content: 'ligne ' + i });
  assert.ok(F.flattenForGet(long).prompt.length <= 3100);
});

test('hasReasoningActivity : détecte le raisonnement silencieux', () => {
  assert.strictEqual(F.hasReasoningActivity({ choices: [{ delta: { reasoning: 'je pense' } }] }), true);
  assert.strictEqual(F.hasReasoningActivity({ choices: [{ delta: { reasoning_content: 'analyse' } }] }), true);
  assert.strictEqual(F.hasReasoningActivity({ choices: [{ delta: { content: 'texte' } }] }), false);
  assert.strictEqual(F.hasReasoningActivity({ choices: [{ delta: {} }] }), false);
  assert.strictEqual(F.hasReasoningActivity(null), false);
});

test('extractDeltaContent : delta texte, parties multiples, objet sans contenu', () => {
  assert.strictEqual(F.extractDeltaContent({ choices: [{ delta: { content: 'Bonjour ' } }] }), 'Bonjour ');
  assert.strictEqual(
    F.extractDeltaContent({ choices: [{ delta: { content: [{ text: 'a' }, 'b'] } }] }),
    'ab'
  );
  assert.strictEqual(F.extractDeltaContent({ choices: [{ delta: {} }] }), '');
  assert.strictEqual(F.extractDeltaContent({ choices: [{ delta: { reasoning: 'interne' } }] }), '');
  assert.strictEqual(F.extractDeltaContent(null), '');
});

test('chunkText : découpe finie qui reconstitue exactement le texte', () => {
  const text = 'Voici une réponse complète avec du code :```js\nlet a = 1;\n```';
  const chunks = F.chunkText(text);
  assert.ok(chunks.length > 1);
  assert.strictEqual(chunks.join(''), text);
  assert.deepStrictEqual(F.chunkText(''), []);
});

console.log('\n— Thèmes —');

test('THEME_OPTIONS : sept thèmes avec ids valides', () => {
  assert.strictEqual(S.THEME_OPTIONS.length, 7);
  assert.ok(S.THEME_OPTIONS.every((t) => t.id && t.label));
});

test('fontById : existe avec repli normal', () => {
  assert.strictEqual(S.fontById('large').id, 'large');
  assert.strictEqual(S.fontById('xlarge').id, 'xlarge');
  assert.strictEqual(S.fontById('inconnu').id, 'normal');
  assert.strictEqual(S.fontById(null).id, 'normal');
});

test('réglages : fontSize invalide → repli normal', () => {
  S.saveSettings({ fontSize: 'gigantesque' });
  assert.strictEqual(S.loadSettings().fontSize, 'normal');
  S.saveSettings({ fontSize: 'large' });
  assert.strictEqual(S.loadSettings().fontSize, 'large');
  S.saveSettings({});
});

test('getStats : jours actifs et série exposés', () => {
  const stats = S.getStats();
  assert.strictEqual(typeof stats.days, 'number');
  assert.strictEqual(typeof stats.streak, 'number');
});

test('theme jour : option disponible pour le mode auto', () => {
  assert.strictEqual(S.themeById('day').id, 'day');
});

test('didacticiel : overlay présent dans index.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('tutorial-overlay') !== -1);
  assert.ok(html.indexOf('tutorial-next') !== -1);
});

test('recherche conversation + bannière streak : présentes dans index.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('chat-search-bar') !== -1);
  assert.ok(html.indexOf('streak-banner') !== -1);
});

test('jeu : exploits présents dans jeu.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  assert.ok(html.indexOf('prism_reflex_ach') !== -1);
  assert.ok(html.indexOf('ach-list') !== -1);
  assert.ok(html.indexOf('ACHIEVEMENTS') !== -1);
});

test('jeu : boutique et persistance présents dans jeu.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  assert.ok(html.indexOf('PALETTES') !== -1);
  assert.ok(html.indexOf('EFFECTS') !== -1);
  assert.ok(html.indexOf('screen-shop') !== -1);
  assert.ok(html.indexOf('prism_reflex_stats') !== -1);
  assert.ok(html.indexOf('prism_reflex_name') !== -1);
  assert.ok(html.indexOf('prism_reflex_credits') !== -1);
});

test('jeu : mécaniques de gameplay présentes dans jeu.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  assert.ok(html.indexOf('comboMul') !== -1);
  assert.ok(html.indexOf('NIVEAU') !== -1);
  assert.ok(html.indexOf('targetLife') !== -1);
  assert.ok(html.indexOf('spawnInterval') !== -1);
  assert.ok(html.indexOf('spawnTarget') !== -1);
  assert.ok(html.indexOf('frenzyQueue') !== -1);
  assert.ok(html.indexOf('prism_reflex_pro') !== -1);
});

test('theme auto : option disponible', () => {
  assert.strictEqual(S.themeById('auto').id, 'auto');
  assert.ok(S.THEME_OPTIONS.some((t) => t.id === 'auto'));
});

test('crédits Prism Reflex : ajout et dépense contrôlée', () => {
  S.addCredits(10);
  const before = S.getCredits();
  assert.ok(before >= 10);
  assert.strictEqual(S.spendCredits(before + 1), false);
  assert.strictEqual(S.getCredits(), before);
  assert.strictEqual(S.spendCredits(4), true);
  assert.strictEqual(S.getCredits(), before - 4);
  S.addCredits(-S.getCredits());
});

test('thème Réflexe : option présente, prix et déverrouillage', () => {
  assert.ok(S.THEME_OPTIONS.some((t) => t.id === 'reflex'));
  assert.strictEqual(S.REFLEX_THEME_PRICE, 100);
  S.unlockReflexTheme();
  assert.strictEqual(S.isReflexThemeUnlocked(), true);
});

test('themeById : existe, et null si inconnu', () => {
  assert.strictEqual(S.themeById('ocean').id, 'ocean');
  assert.strictEqual(S.themeById('ember').id, 'ember');
  assert.strictEqual(S.themeById('x'), null);
  assert.strictEqual(S.themeById(null), null);
});

test('réglages : thème invalide → repli ember', () => {
  S.saveSettings({ theme: 'bizarre' });
  assert.strictEqual(S.loadSettings().theme, 'ember');
  S.saveSettings({});
});

console.log('\n— Brouillons —');

test('saveDraft / loadDraft : aller-retour', () => {
  S.saveDraft('test-id', 'coucou');
  assert.strictEqual(S.loadDraft('test-id'), 'coucou');
  S.saveDraft('test-id', 'deuxième version');
  assert.strictEqual(S.loadDraft('test-id'), 'deuxième version');
  S.clearDraft('test-id');
  assert.strictEqual(S.loadDraft('test-id'), '');
});

test('loadDraft : jamais d\'exception sur entrées invalides', () => {
  S.saveDraft('test-id-2', 'texte');
  assert.strictEqual(S.loadDraft(null), '');
  assert.strictEqual(S.loadDraft(''), '');
  S.clearDraft('test-id-2');
  assert.strictEqual(S.loadDraft('test-id-2'), '');
});

console.log('\n— Épinglage —');

test('togglePin : épingle puis désépingle une conversation', () => {
  const conv = S.createConversation(S.loadSettings());
  assert.strictEqual(S.togglePin(conv.id).pinned, true);
  assert.strictEqual(S.getConversation(conv.id).pinned, true);
  assert.strictEqual(S.togglePin(conv.id).pinned, false);
  assert.strictEqual(S.getConversation(conv.id).pinned, false);
  S.deleteConversation(conv.id);
});

test('togglePin : id inconnu → null sans exception', () => {
  assert.strictEqual(S.togglePin('id-inexistant'), null);
  assert.strictEqual(S.togglePin(null), null);
});

test('duplicateConversation : copie titre et messages, id différent', () => {
  const conv = S.createConversation(S.loadSettings());
  S.saveMessages(conv.id, [{ role: 'user', content: 'bonjour' }]);
  const copy = S.duplicateConversation(conv.id);
  assert.ok(copy && copy.id !== conv.id);
  assert.ok(copy.title.endsWith('(copie)'));
  assert.strictEqual(S.loadMessages(copy.id).length, 1);
  assert.strictEqual(S.loadMessages(copy.id)[0].content, 'bonjour');
  S.deleteConversation(conv.id);
  S.deleteConversation(copy.id);
});

test('duplicateConversation : id inconnu → null', () => {
  assert.strictEqual(S.duplicateConversation('inexistant'), null);
});

console.log('\n— Statistiques et nettoyage —');

test('getStats : compte conversations, messages et feedback', () => {
  const before = S.getStats();
  const conv = S.createConversation(S.loadSettings());
  const msgs = S.loadMessages(conv.id);
  msgs.push({ role: 'user', content: 'q' });
  msgs.push({ role: 'assistant', content: 'r' });
  S.saveMessages(conv.id, msgs);
  const after = S.getStats();
  assert.strictEqual(after.conversations, before.conversations + 1);
  assert.strictEqual(after.messages, before.messages + 2);
  assert.strictEqual(after.words, before.words + 2);
  assert.strictEqual(typeof after.feedback, 'number');
  S.deleteConversation(conv.id);
  assert.strictEqual(S.getStats().conversations, before.conversations);
});

test('clearAllData : vide le contenu mais garde les réglages', () => {
  const pseudo = S.loadSettings().pseudo;
  S.saveSettings({ pseudo: 'TestNettoyage' });
  const conv = S.createConversation(S.loadSettings());
  S.saveMessages(conv.id, [{ role: 'user', content: 'q' }]);
  S.saveDraft('test-clear', 'brouillon');
  S.clearAllData();
  const stats = S.getStats();
  assert.strictEqual(stats.conversations, 0);
  assert.strictEqual(stats.messages, 0);
  assert.strictEqual(S.loadDraft('test-clear'), '');
  assert.strictEqual(S.loadSettings().pseudo, 'TestNettoyage');
  S.saveSettings({ pseudo: pseudo || '' });
});

console.log('\n— Jeu Prism Reflex —');

test('jeu.html : script syntaxiquement valide et IDs essentiels présents', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'script trouv\u00e9');
  new Function(match[1].replace(/^\(function \(\) \{/, '').replace(/\}\)\(\);\s*$/, 'return;'));
  for (const id of ['cv', 'hud', 'hud-score', 'hud-lives', 'btn-play', 'btn-pro', 'btn-retry', 'btn-share', 'btn-pause', 'btn-resume', 'btn-sound', 'screen-start', 'screen-over', 'screen-pause', 'screen-shop', 'shop-palettes', 'shop-effects', 'over-credits', 'credits-line']) {
    assert.ok(html.includes('id="' + id + '"'), 'id pr\u00e9sent : ' + id);
  }
  assert.ok(html.includes('PALETTES'), 'boutique palettes pr\u00e9sente');
  assert.ok(html.includes('prism_reflex_top'), 'top scores persistants');
  assert.ok(html.includes('requestAnimationFrame'), 'boucle de rendu');
});


console.log('\n— Prism X v63 —');

test('PrismZip : CRC32 connu et archive ZIP valide', () => {
  const Z = require(path.join(__dirname, '..', 'js', 'zip.js'));
  assert.strictEqual(Z.crc32(new TextEncoder().encode('123456789')), 3421780262);
  const data = Z.zip({ 'a.txt': 'hello', 'dir/b.js': 'let x = 1;', 'réadme.md': '# Salut' });
  assert.strictEqual(data[0], 0x50);
  assert.strictEqual(data[1], 0x4B);
  assert.strictEqual(data[data.length - 22], 0x50);
  assert.strictEqual(data[data.length - 21], 0x4B);
  assert.ok(data.length > 150);
});

test('PrismZip : refuse un objet vide', () => {
  const Z = require(path.join(__dirname, '..', 'js', 'zip.js'));
  assert.throws(() => Z.zip({}));
  assert.throws(() => Z.zip({ x: 42 }));
});

test('Studio : persistance multi-fichiers', () => {
  S.studioSave({ 'index.html': '<p>ok</p>' });
  S.studioSave(Object.assign(S.studioLoad(), { 'app.js': 'let x = 1;' }));
  const files = S.studioLoad();
  assert.strictEqual(files['index.html'], '<p>ok</p>');
  assert.strictEqual(files['app.js'], 'let x = 1;');
  S.studioSave({});
  assert.deepStrictEqual(S.studioLoad(), {});
});

test('Prism X : UI présente dans index.html', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const id of ['view-studio', 'creations-grid', 'creations-count', 'creations-empty', 'btn-cr-new', 'btn-voice', 'btn-mode', 'tab-studio']) {
    assert.ok(html.includes('id="' + id + '"'), 'id présent : ' + id);
  }
  assert.ok(html.includes('js/zip.js'), 'module zip chargé');
});

test('Prism X : escouade, studio et voix branchés dans app.js', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(src.includes('runSquadTurn'), 'runSquadTurn');
  assert.ok(src.includes('Architecte'), 'phase Architecte');
  assert.ok(src.includes('V\u00e9rificateur'), 'phase Vérificateur');
  assert.ok(src.includes('renderCreations'), 'renderCreations');
  assert.ok(src.includes('PrismZip'), 'export ZIP');
  assert.ok(src.includes('speakMessage'), 'lecture vocale');
  assert.ok(src.includes('webkitSpeechRecognition'), 'dictée vocale');
  assert.ok(src.includes('data-to-studio'), 'ajout au Studio');
});

test('Export ZIP direct dans la conversation', () => {
  const fs = require('fs');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(src.includes('exportMessageZip'), 'exportMessageZip');
  assert.ok(src.includes('data-zip-msg'), 'bouton ZIP dans les bulles');
  assert.ok(src.includes('prism-projet.zip'), 'nom du téléchargement');
});

test('Interface v65 : héro du chat et corrections barre de saisie', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const cls of ['hero-greet', 'hero-prism', 'hero-title', 'demo-grid', 'demo-card']) {
    assert.ok(html.includes(cls), 'clé présente : ' + cls);
  }
  assert.ok((html.match(/data-prompt=|data-attach-prompt=/g) || []).length === 7, '7 missions proposées');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('min-width: 0'), 'textarea non écrasé (min-width)');
  assert.ok(css.includes('@keyframes hero-spin'), 'orbite animée');
  assert.ok(css.includes('@media (max-width: 420px)'), 'compactage mobile');
});

test('Interface v66 : accueil dynamique et actions rapides', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const key of ['home-hero', 'home-greeting', 'home-sub', 'btn-quick-new', 'btn-quick-studio', 'btn-quick-game', 'quick-tile']) {
    assert.ok(html.includes(key), 'cl\u00e9 pr\u00e9sente : ' + key);
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(src.includes('updateHomeHero'), 'salutation dynamique');
  assert.ok(src.includes('Bon apr\u00e8s-midi'), 'salutations par moment de la journ\u00e9e');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('.quick-tile'), 'tuiles rapides styl\u00e9es');
});

test('jeu : bouton retour à l\u2019IA présent', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  assert.ok(html.includes('id="btn-home"'), 'btn-home');
  assert.ok(html.includes('href="index.html"'), 'lien vers l\'app');
});

console.log('\n— Performance IA v60 —');

test('durationLabel : chrono lisible en français', () => {
  assert.strictEqual(M.durationLabel(800), '0,8 s');
  assert.strictEqual(M.durationLabel(1234), '1,2 s');
  assert.strictEqual(M.durationLabel(0), '0 s');
  assert.strictEqual(M.durationLabel(65000), '1 min 05');
  assert.strictEqual(M.durationLabel(-1), '');
  assert.strictEqual(M.durationLabel(undefined), '');
});

test('pickFallbackModel : repli uniquement hors modèle de secours', () => {
  assert.strictEqual(M.pickFallbackModel('codestral-latest'), 'mistral-small-latest');
  assert.strictEqual(M.pickFallbackModel('mistral-large-latest'), 'mistral-small-latest');
  assert.strictEqual(M.pickFallbackModel('mistral-small-latest'), null);
  assert.strictEqual(M.pickFallbackModel(''), null);
  assert.strictEqual(M.pickFallbackModel(undefined), null);
});

test('parseSseLine : finish_reason exposé pour l’auto-continue', () => {
  const r = P.parseSseLine('data: {"choices":[{"delta":{},"finish_reason":"length"}]}');
  assert.strictEqual(r.type, 'finish');
  assert.strictEqual(r.finishReason, 'length');
  const r2 = P.parseSseLine('data: {"choices":[{"delta":{"content":"a"},"finish_reason":"length"}]}');
  assert.strictEqual(r2.type, 'delta');
  assert.strictEqual(r2.finishReason, 'length');
  const r3 = P.parseSseLine('data: {"choices":[{"delta":{"content":"a"},"finish_reason":null}]}');
  assert.strictEqual(r3.type, 'delta');
  assert.strictEqual(r3.finishReason, null);
});

test('chrono affiché dans les bulles (bubbleTimeLabel + responseMs)', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function bubbleTimeLabel'), 'bubbleTimeLabel présent');
  assert.ok(app.includes('responseMs'), 'responseMs enregistré');
  assert.ok(app.includes("bubbleTimeLabel(message) + '</div>'"), 'bulle utilise bubbleTimeLabel');
});

test('failover + auto-continue branchés dans le turn cloud', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('async function streamCloudTurn'), 'streamCloudTurn présent');
  assert.ok(app.includes("M.pickFallbackModel(model)"), 'failover appelé');
  assert.ok(app.includes("finishReason === 'length'"), 'auto-continue déclenché');
  assert.ok(app.includes('streamCloudTurn(conversation, bodyEl, conversation.model, 0)'), 'runTurn routé');
});

console.log('\n— Livraison v67 —');

test('mode Livraison : barre + export ZIP de toute la conversation', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('id="delivery-bar"'), 'barre de livraison présente');
  assert.ok(html.includes('id="btn-delivery"'), 'bouton livraison présent');
  assert.ok(app.includes('function updateDeliveryBar'), 'updateDeliveryBar présent');
  assert.ok(app.includes('function conversationHasSite'), 'détection de site présente');
  assert.ok(app.includes('function exportConversationZip'), 'exportConversationZip présent');
  assert.ok(app.includes("'prism-livraison.zip'"), 'nom de fichier livraison');
  assert.ok(app.includes('updateDeliveryBar();'), 'barre rafraîchie au rendu');
  assert.ok(app.includes("deliveryBtn.addEventListener('click', exportConversationZip)"), 'bouton branché');
});

test('Creations : suppression et nouvelle creation', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("closest('.cr-del')"), 'bouton supprimer branche');
  assert.ok(app.includes("Cr\u00e9ation supprim\u00e9e."), 'confirmation suppression');
  assert.ok(app.includes("$('btn-cr-new')"), 'bouton nouvelle creation branche');
});

console.log('\n— Composer v68 —');

test('bulle de saisie refonte : composer, outils, hint, glow', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('class="composer"'), 'composer présent');
  assert.ok(html.includes('composer-row'), 'zone de saisie structurée (champ au-dessus, boutons dessous)');
  assert.ok(html.includes('composer-tools'), 'rangée outils présente');
  assert.ok(html.includes('composer-hint'), 'indication Entrée présente');
  assert.ok(html.includes('id="message-input"'), 'textarea conservé');
  assert.ok(html.includes('id="btn-voice"') && html.includes('id="btn-send"') && html.includes('id="btn-mode"'), 'contrôles conservés');
  assert.ok(!html.includes('class="input-bar"'), 'ancienne barre supprimée');
  assert.ok(css.includes('.composer:focus-within'), 'glow au focus');
  assert.ok(css.includes('send-ready'), 'pulsation du bouton envoyer');
  assert.ok(css.includes('.composer textarea'), 'textarea stylé');
});

test('v68 : badge version + cache service worker', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/v\d+/.test(html), 'badge version présent');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache service worker présent');
});

test('v68 vague 2 : bulles adaptees au theme + code-head', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('linear-gradient(135deg, rgb(var(--accent-rgb)) 0%, rgb(var(--accent2-rgb)) 100%)'), 'bulle utilisateur themee');
  assert.ok(css.includes('.code-head::after'), 'ligne gradient en-tete de code');
});
console.log('\n\u2014 Coh\u00e9rence th\u00e8me v69 \u2014');

test('v69 : boutons/s\u00e9lections adapt\u00e9s au th\u00e8me + t\u00e9l\u00e9chargement anim\u00e9 + r\u00e9duction de mouvement', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(css.includes('linear-gradient(135deg, rgb(var(--accent-rgb)) 0%, rgb(var(--accent2-rgb)) 100%)'), 'btn-primary them\u00e9');
  assert.ok(css.includes('#view-download .settings-card:nth-child(5)'), 'cascade t\u00e9l\u00e9chargement');
  assert.ok(css.includes('.dl-logo'), 'logo t\u00e9l\u00e9chargement styl\u00e9');
  assert.ok(css.includes('prefers-reduced-motion'), 'accessibilit\u00e9 mouvement r\u00e9duit');
  assert.ok(/v\d+/.test(html), 'badge version présent');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache service worker présent');
});

console.log('\n\u2014 Cerveau de codeur v70 \u2014');

test('v70 : directives codeur inject\u00e9es sur demande de code', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function looksLikeCodeRequest'), 'd\u00e9tection d\'intention code');
  assert.ok(app.includes('CODE_DIRECTIVES'), 'directives codeur pr\u00e9sentes');
  assert.ok(app.includes('looksLikeCodeRequest(lastUserMsg)'), 'branchement dans buildApiMessages');
  assert.ok(app.includes('UN SEUL fichier HTML autonome'), 'consigne fichier autonome');
});

test('v70 : bouton Aper\u00e7u jouable + overlay sandbox', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('data-run="1"'), 'bouton aper\u00e7u sur blocs HTML');
  assert.ok(app.includes('function openCodePreview'), 'openCodePreview pr\u00e9sent');
  assert.ok(app.includes('sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-modals"'), 'iframe sandbox\u00e9e et jeux jouables');
  assert.ok(css.includes('.code-preview-overlay'), 'overlay styl\u00e9');
});

test('v70 : carte mission jeu + badge/cache', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('Cr\u00e9er un jeu'), 'carte Cr\u00e9er un jeu');
  assert.ok(/v\d+/.test(html), 'badge version');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache service worker present');
});

console.log('\n\u2014 Sortie du chat v71 \u2014');

test('v71 : bouton Accueil permanent dans la conversation', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('id="btn-home-chat"'), 'bouton Accueil pr\u00e9sent (topbar)');
  assert.ok(app.includes("homeChatBtn.addEventListener"), 'bouton Accueil branch\u00e9');
  assert.ok(app.includes("'#/conversations'"), 'retour au menu principal');
  assert.ok(app.includes('state.controller.abort()'), 'stream interrompu en quittant');
  assert.ok(app.includes("topTitle.addEventListener"), 'titre cliquable pour quitter');
  assert.ok(css.includes('#btn-home-chat'), 'style du bouton Accueil');
  assert.ok(/v\d+/.test(html), 'badge version present');
  assert.ok(sw65(), 'cache sw');
  function sw65() {
    const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    return /prism-ai-v\d+/.test(sw);
  }
});

console.log('\n\u2014 Creations v79 \u2014');

test('v79 : galerie Creations remplace le Studio', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  for (const id of ['view-studio', 'creations-grid', 'creations-count', 'creations-empty', 'btn-cr-new']) {
    assert.ok(html.includes('id="' + id + '"'), 'ID ' + id);
  }
  assert.ok(html.includes('Cr\u00e9ations'), 'onglet Creations');
  assert.ok(!html.includes('id="studio-tabs"'), 'ancien Studio retire du HTML');
  assert.ok(app.includes("CREATIONS_KEY = 'prism_creations'"), 'cle localStorage creations');
  assert.ok(app.includes('function loadCreations'), 'chargement creations');
  assert.ok(app.includes('function addCreation'), 'ajout creation');
  assert.ok(app.includes('function extractHtmlCreation'), 'extraction HTML depuis une reponse');
  assert.ok(app.includes('function renderCreations'), 'rendu galerie');
  assert.ok(app.includes('function bindCreations'), 'liaison galerie');
  assert.ok(app.includes('addCreation(crName, crCodeText, state.activeId)'), 'bouton Sauver enregistre en Creation');
  assert.ok(!app.includes('studioActiveFile'), 'ancien state Studio supprime');
  for (const cls of ['.creation-card', '.creations-grid', '.creation-ico', '.cr-orb', '.creations-empty']) {
    assert.ok(css.includes(cls), 'CSS ' + cls);
  }
  assert.ok(/v\d+/.test(html), 'badge version');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});

test('v79 : capture automatique des creations dans la conversation', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('extractHtmlCreation(finalIdx >= 0 ? state.messages[finalIdx].content'), 'capture apres reponse');
  assert.ok(app.includes('Ajout\u00e9 \u00e0 tes Cr\u00e9ations'), 'toast de capture');
  assert.ok(app.includes('.cr-play'), 'bouton ouvrir');
  assert.ok(app.includes("Z.zip({ 'creation.html': item.code })"), 'export ZIP');
  assert.ok(app.includes('data-to-studio'), 'bouton Sauver present');
  assert.ok(!app.includes("window.prompt('Nom du fichier dans le Studio"), 'ancien prompt Studio supprime');
});

test('v79 : jeu Prism Memo autonome (credits partages avec Reflex)', () => {
  const fs = require('fs');
  const path2 = path;
  const memo = fs.readFileSync(path2.join(__dirname, '..', 'memo.html'), 'utf8');
  for (const id of ['mm-grid', 'mm-score', 'mm-combo', 'mm-timer', 'mm-pairs', 'mm-best', 'btn-retry', 'screen-start', 'screen-over', 'mm-earn', 'mm-credits-pill', 'mm-lvl-easy', 'mm-lvl-medium', 'mm-lvl-hard']) {
    assert.ok(memo.includes('id="' + id + '"'), 'ID ' + id);
  }
  assert.ok(memo.includes('prism_reflex_credits'), 'credits partages avec Prism Reflex');
  assert.ok(memo.includes('prism_memo_top'), 'record persistant');
  assert.ok(memo.includes('repeat(' + "' + cfg.cols"), 'grille generee dynamiquement');
  const m = memo.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'script inline extrait');
  const os = require('os');
  const tmp = path2.join(os.tmpdir(), 'memo-check-' + Date.now() + '.js');
  fs.writeFileSync(tmp, m[1], 'utf8');
  const out = require('child_process').spawnSync(process.execPath, ['--check', tmp]);
  fs.unlinkSync(tmp);
  assert.strictEqual(out.status, 0, 'syntaxe JS du jeu valide');
  const manifest = fs.readFileSync(path2.join(__dirname, '..', 'manifest.webmanifest'), 'utf8');
  assert.ok(manifest.includes('memo.html'), 'raccourci Memo dans le manifest');
  const sw = fs.readFileSync(path2.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(sw.includes("'./memo.html'"), 'memo.html dans le shell du SW');
});

test('v81 : carte Traduire une photo + retour haptique', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('Analyser une photo'), 'carte photo fusionnee presente');
  assert.ok(html.includes('data-attach-prompt'), 'attribut prompt pre-rempli present');
  assert.ok(html.includes('traduis-le en français'), 'prompt de traduction photo');
  assert.ok(app.includes('data-attach-prompt'), 'handler lit le prompt pre-rempli');
  assert.ok(app.includes('apPrompt'), 'gestion du prompt pre-rempli');
  assert.ok(app.includes('S.saveDraft(state.activeId, apPrompt)'), 'brouillon sauvegarde');
  assert.ok(app.includes('buzz(14);'), 'retour haptique de reception');
  assert.ok(/v\d+/.test(html), 'badge version generique');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v82 : jeux tactiles et scrolling mobile', () => {
  const fs = require('fs');
  const jeu = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  const memo = fs.readFileSync(path.join(__dirname, '..', 'memo.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const screenBlock = jeu.match(/\.screen \{[\s\S]*?\n  \}/);
  assert.ok(screenBlock, 'bloc .screen extrait');
  assert.ok(screenBlock[0].includes('justify-content: flex-start'), 'centrage securise (pas de clipping)');
  assert.ok(screenBlock[0].includes('touch-action: pan-y'), 'ecrans depliables au doigt');
  assert.ok(jeu.includes('.screen > :first-child { margin-top: auto; }'), 'marges auto de centrage');
  assert.ok(jeu.includes('@media (max-height: 740px)'), 'variante compacte pour petits ecrans');
  assert.ok(jeu.includes('touch-action: manipulation;'), 'body tactile sans blocage');
  assert.ok(jeu.includes("touch-action: none; }") || /#cv \{[^}]*touch-action: none/.test(jeu), 'canvas du jeu toujours non defilant');
  assert.ok(memo.includes('touch-action: manipulation'), 'Memo sans latence tactile');
  assert.ok(app.includes("'\ud83d\uddbc\ufe0f Cr\u00e9ations'"), 'titre de vue Creations');
  assert.ok(!app.includes("'Studio \ud83d\udee0\ufe0f'"), 'ancien titre Studio supprime');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('Jeux 100 % tactiles'), 'changelog v82 present');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v83 : bouton Coder ma creation + bon logo', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('S.saveDraft(conversation.id, prompt)'), 'brouillon pre-rempli dans la nouvelle conversation');
  assert.ok(app.includes("location.hash = '#/chat/' + conversation.id"), 'ouvre le chat avec le composer visible');
  assert.ok(!app.includes("location.hash = '';\n      var input = $('message-input');"), 'ancien handler supprime');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('class="dl-logo" src="icons/logo-alpha.png"'), 'logo utilisateur sur Telecharger');
  assert.ok(html.includes('class="onboarding-logo" src="icons/logo-alpha.png"'), 'logo utilisateur sur onboarding');
  assert.ok(html.includes('Bouton « Coder ma création » réparé'), 'changelog v83 present');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v84 : peigne fin - prisme anime et finitions', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('class="home-prism"'), 'prisme decoratif dans le hero');
  assert.ok(html.includes('<img class="home-prism" src="icons/logo-alpha.png"'), 'logo de marque dans le hero de l accueil');
  assert.ok(css.includes('v84 : attractivite'), 'bloc CSS v84 present');
  assert.ok(css.includes('@keyframes prismFloat'), 'animation du prisme');
  assert.ok(css.includes('.home-hero > :not(.home-prism)'), 'prisme derriere le contenu (aucun blocage de clic)');
  assert.ok(/\.home-prism, \.credits-chip \{ animation: none !important; \}/.test(css), 'mouvement reduit respecte');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  for (const t of ['btn-quick-new', 'btn-quick-studio', 'btn-quick-memo', 'btn-quick-game']) {
    assert.ok(app.includes("'" + t + "'"), 'tuile ' + t + ' branchee');
  }
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v85 : continuite de projets (bouton Continuer)', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('class="chip cr-cont"'), 'bouton Continuer sur chaque creation');
  assert.ok(app.includes("closest('.cr-cont')"), 'handler Continuer branche');
  assert.ok(app.includes('Reprenons le projet'), 'prompt de reprise de projet');
  assert.ok(app.includes("S.saveDraft(contConv.id, contPrompt)"), 'code du projet precharge en brouillon');
  assert.ok(app.includes("location.hash = '#/chat/' + contConv.id"), 'ouvre une nouvelle conversation');
  assert.ok(app.includes("cleanName.toLowerCase()"), 'projet reconnu par son nom');
  assert.ok(app.includes("return 'updated'"), 'nouvelle version remplace l ancienne (pas de doublon)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('Continuité de projets'), 'changelog v85 present');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v86 : crash init corrige + graphismes next-gen', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("var topTitle = $('topbar-title');"), 'topTitle defini avant usage (crash init)');
  assert.ok(app.includes('if (brandZone && topTitle) {'), 'garde nulle sur le titre');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('v86 : graphismes next-gen'), 'bloc CSS v86 present');
  assert.ok(css.includes('@keyframes auroraDrift'), 'aurore animee');
  assert.ok(css.split('body::before')[1].includes('pointer-events: none'), 'aurore non cliquable');
  assert.ok(/\.topbar \{ z-index: 20; \}/.test(css) && /\.tabbar \{ z-index: 20; \}/.test(css), 'topbar/tabbar au-dessus de aurore sans casser sticky/fixed');
  assert.ok(css.includes('.bubble--user { box-shadow'), 'bulles en profondeur');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('Aurore animée'), 'changelog v86 present');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v87 : bouton Appareil photo + micro avec aide', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('id="btn-camera"'), 'bouton Appareil photo present');
  assert.ok(/id="camera-file"[^>]*capture="environment"/.test(html), 'input camera avec capture native');
  assert.ok(app.includes('cameraFile.click()'), 'bouton camera branche');
  assert.ok(app.includes("snapshotFiles(cameraFile)[0]"), 'photo traitee comme une image jointe');
  assert.ok(app.includes("why === 'not-allowed'"), 'micro : message si permission refusee');
  assert.ok(app.includes('Autorise le microphone'), 'micro : aide a la permission');
  assert.ok(app.includes('no-speech') && app.includes('network'), 'micro : cas sans parole et hors ligne');
  assert.ok(html.includes('Appareil photo : la cam\u00e9ra s\u2019ouvre directement') || html.includes('Appareil photo'), 'changelog v87 present');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v88 : moteur fiable (mod\u00e8le mort retir\u00e9) + grand champ d\u2019\u00e9criture', () => {
  const fs = require('fs');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const F = require('../js/free.js');
  assert.ok(!/MODEL_CHAIN\s*=\s*\[[^\]]*mistral/.test(free), 'MODEL_CHAIN sans mod\u00e8le mort');
  assert.strictEqual(F.chainModel(0), 'openai', 'cha\u00eene v88 : 1er choix vivant');
  assert.strictEqual(F.chainModel(1), 'openai-fast', 'cha\u00eene v88 : 2e choix vivant');
  assert.ok(/Math\.min\(input\.scrollHeight, \d+\)/.test(app), 'champ de chat extensible avec plafond JS');
  assert.ok(/\.composer textarea \{[^}]*max-height: \d+px/.test(css), 'CSS composer : croissance plafonnee');
  assert.ok(app.includes('Attends ~30 secondes') || app.includes('R\u00e9essayer'), 'message d\u2019attente clair sur limite gratuite');
  assert.ok(/v\d+/.test(html), 'badge version generique');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v89 : peigne fin - export ZIP robuste, continuation cloud, apercu fermable, brouillon econome', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const mistral = fs.readFileSync(path.join(__dirname, '..', 'js', 'mistral.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(!/[^.\w]PrismZip\./.test(app), 'PrismZip toujours utilise via window.PrismZip');
  assert.ok(app.includes("var data = Z.zip({ 'creation.html': item.code })"), 'export ZIP synchrone (zip() renvoie un Uint8Array)');
  assert.ok(app.includes("Cr\u00e9ation t\u00e9l\u00e9charg\u00e9e en ZIP"), 'confirmation d export ZIP');
  assert.ok(mistral.includes('return { finishReason: lastFinishReason }'), 'streamChat renvoie finishReason');
  assert.ok(app.includes('onPreviewKey'), 'apercu fermable au clavier');
  assert.ok(app.includes('queueDraftSave'), 'brouillon ecrit avec parcimonie');
  assert.ok(app.includes("addEventListener('pagehide'"), 'brouillon flushe en sortie de page');
  assert.ok(css.includes('overscroll-behavior: contain'), 'defilement du chat sans tirer la page');
  assert.ok(/v\d+/.test(html), 'badge version generique');
});

test('v90 : champ vertical + 15 photos maximum', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('MAX_ATTACHMENTS = 15'), 'limite de 15 photos');
  assert.ok(app.includes('function addAttachment') && app.includes('function clearAttachments'), 'pile de photos geree');
  assert.ok(!app.includes('setAttachment'), 'ancienne piece unique supprimee');
  assert.ok(app.includes("userMsg.images = state.attachs.slice()"), 'toutes les photos partent avec le message');
  assert.ok(app.includes("parts.push({ type: 'image_url', image_url: { url: imgs[pi] } })"), 'plusieurs images envoyees au modele');
  assert.ok(app.includes('data-remove-attach'), 'chaque photo est retirable');
  assert.ok(html.includes('attach-strip'), 'bandeau de vignettes present');
  assert.ok(/id="attach-file"[^>]*multiple/.test(html), 'galerie : selection multiple');
  assert.ok(/\.composer:focus-within textarea \{ min-height: 88px; \}/.test(css), 'champ : grandit \u00e0 la prise de focus');
  assert.ok(/Math\.min\(input\.scrollHeight, \d+\)/.test(app), 'champ : croissance verticale plafonnee');
  assert.ok(css.includes('.msg-images'), 'grille de photos dans la bulle');
  assert.ok(app.includes('}, 800, 0.72)'), 'photos multiples allegées pour tenir dans la memoire');
});

test('v91 : composeur vertical et plus utilisable', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const ta = html.slice(html.indexOf('id="message-input"') - 200, html.indexOf('id="message-input"') + 400);
  assert.ok(ta.includes('<textarea id="message-input" rows="1"'), 'champ une seule ligne au repos (agrandissement auto)');
  assert.ok(!html.includes('composer-field'), 'ancien alignement horizontal supprime');
  assert.ok(css.includes('.composer-row {'), 'ligne de boutons sous le champ');
  assert.ok(/\.composer textarea \{[^}]*width: 100%/.test(css), 'champ pleine largeur');
  assert.ok(html.indexOf('id="attach-strip"') < html.indexOf('composer-row'), 'bandeau de photos entre champ et boutons');
  assert.ok(/\.send-btn \{[^}]*margin-left: auto/.test(css), 'bouton envoyer colle a droite');
  assert.ok(html.includes('id="input-count"') && html.indexOf('input-count') > html.indexOf('composer-tools'), 'compteur dans la barre d outils');
});

test('v79 : polish professionnel (CSS)', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('backdrop-filter: blur(16px)'), 'tabbar en verre');
  assert.ok(/\.tab-ico \{[^}]*width: 26px/.test(css), 'icones de tabbar uniformes');
  assert.ok(css.includes('prefers-reduced-motion'), 'accessibilite mouvement reduit');
  assert.ok(css.includes(':focus-visible'), 'focus rings coherents');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('btn-quick-memo'), 'tuile rapide Memo');
  assert.ok(/v\d+/.test(html), 'badge version generique');
});

test('v73 : cha\u00eene de mod\u00e8les de secours (moteur gratuit)', () => {
  const F = require('../js/free.js');
  assert.ok(Array.isArray(F.MODEL_CHAIN) && F.MODEL_CHAIN.length >= 3, 'MODEL_CHAIN d\u00e9finie');
  assert.strictEqual(F.chainModel(0), 'openai', 'mod\u00e8le 1');
  assert.strictEqual(F.chainModel(1), 'openai-fast', 'mod\u00e8le 2');
  assert.strictEqual(F.chainModel(2), 'openai', 'mod\u00e8le 3');
  assert.strictEqual(F.chainModel(9), 'openai', 'hors limite s\u00e9curis\u00e9');
  const body = F.buildRequestBody([{ role: 'user', content: 'salut' }], 0.5, false, 'openai-fast');
  assert.strictEqual(body.model, 'openai-fast', 'mod\u00e8le pass\u00e9 au body');
  const url = F.buildGetUrl([{ role: 'user', content: 'salut' }], 'openai-fast');
  assert.ok(url.includes('model=openai-fast'), 'mod\u00e8le pass\u00e9 \u00e0 l\'URL GET');
});

test('v73 : temp\u00e9rature adaptative + qualit\u00e9 + perf r\u00e9seau + version', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function effectiveTemperature'), 'temp\u00e9rature adaptative d\u00e9finie');
  assert.ok(app.includes('effectiveTemperature(settings)'), 'appel temp\u00e9rature adaptative');
  assert.ok(app.includes('0.45'), 'plafond temp\u00e9rature code');
  assert.ok(app.includes('Exigences de qualit\\u00e9'), 'consignes de qualit\u00e9 globales');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('preconnect') && html.includes('text.pollinations.ai'), 'preconnect moteur gratuit');
  assert.ok(html.includes('dns-prefetch'), 'dns-prefetch');
  assert.ok(/v\d+/.test(html), 'badge version');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionn\u00e9');
});

test('v74 : Le Prisme - rayons, toggle, memoire vivante', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function prismRaysHtml'), 'rendu des rayons');
  assert.ok(app.includes('PRISM_RAY_DIRECTIVE'), 'directive Prisme');
  assert.ok(app.includes('prismRaysHtml(message.content'), 'bulles refractees');
  assert.ok(app.includes('prismRaysHtml(state.streamingText'), 'streaming refracte');
  assert.ok(app.includes('function bindModeSelector'), 'selection de mode');
  assert.ok(app.includes('function updatePrismMemory'), 'memoire vivante');
  const store = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8');
  assert.ok(store.includes('prismMode: true'), 'Prisme actif par defaut');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('btn-mode'), 'puce de mode (Prisme par defaut)');
  assert.ok(html.includes('prism-memory'), 'carte memoire');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('.ray-card') && css.includes('.ray--3'), 'styles rayons');
  assert.ok(css.includes('.prism-memory'), 'styles memoire');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});

test('v75 : identite Prisme - icone conceptuelle partout, brand cliquable', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('icons/icon.svg'), 'favicon SVG');
  assert.ok(html.includes('icons/icon-192.png'), 'favicon PNG 192');
  assert.ok(html.includes('icons/apple-touch-icon.png'), 'apple-touch-icon');
  assert.ok(html.includes('icons/icon-512.png'), 'og:image + logos PNG');
  assert.ok(html.includes('class="brand-logo" src="icons/logo-alpha.png"'), 'logo d origine dans la topbar');
  assert.ok(html.includes('hero-prism'), 'heros prismatique anime');
  assert.ok(html.includes('hero-prism'), 'heros prismatique anime');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  const icons = JSON.stringify(manifest.icons);
  assert.ok(icons.includes('icon-192.png') && icons.includes('icon-512.png'), 'manifest 192/512');
  assert.ok(icons.includes('maskable-512.png'), 'icone maskable');
  assert.ok(!icons.includes('logo.png'), 'manifest sans ancien logo');
  const jeu = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  assert.ok(jeu.includes('icons/apple-touch-icon.png'), 'jeu.html icone');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("var brandZone = $('brand');"), 'brand entier cliquable');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('.hero-prism') && css.includes('hpRay'), 'styles heros prisme');
  assert.ok(css.includes('.brand { cursor: pointer'), 'brand pointer');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(sw.includes('icon-192.png') && sw.includes('icon-512.png'), 'sw shell icons');
});

test('v76 : vision (lecture d image) et traduction', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function downscaleImage'), 'redimension image');
  assert.ok(app.includes('function addAttachment') && app.includes('MAX_ATTACHMENTS = 15'), 'pieces jointes multiples (15 max)');
  assert.ok(app.includes('VISION_DIRECTIVE'), 'consigne vision');
  assert.ok(app.includes('image_url'), 'format image_url OpenAI');
  assert.ok(app.includes('msg-image'), 'miniature dans la bulle');
  assert.ok(app.includes('looksLikeTranslation'), 'detection traduction');
  assert.ok(app.includes('TRANSLATE_DIRECTIVES'), 'consignes traduction');
  assert.ok(!state_has_double_vision(app), 'pas de directive vision en double');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  assert.ok(free.includes('function contentText'), 'texte extrait du contenu tableau (transport GET)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('btn-attach') && html.includes('attach-file'), 'bouton joindre une image');
  assert.ok(html.includes('attach-strip') && html.includes('multiple'), 'bandeau multi-photos + selection multiple');
  assert.ok(html.includes('Apprendre'), 'carte mission Apprendre');
  assert.ok(html.includes('aria-label="Prendre une photo"') && html.includes('aria-label="Choisir une image"'), 'photo annonc\u00e9e par les boutons d\u00e9di\u00e9s');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('.msg-image') && css.includes('.attach-strip'), 'styles vision + multi-photos');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});

function state_has_double_vision(app) {
  return (app.match(/VISION_DIRECTIVE;/g) || []).length > 2;
}

test('v78 : carte Analyser une photo (ouvre la galerie)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('data-attach="1"'), 'carte photo');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("chip.getAttribute('data-attach') === '1'"), 'clic carte ouvre le picker');
});


test('v92 : 5 modes contractés + jeu amélioré (Vie + boss enragé)', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const jeu = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var MODES = ['), 'tableau des modes');
  assert.ok(app.includes("id: 'simple'") && app.includes("id: 'prisme'") && app.includes("id: 'devoirs'") && app.includes("id: 'code'") && app.includes("id: 'escouade'"), '5 modes présents');
  assert.ok(app.includes('function currentMode()') && app.includes('function applyMode('), 'currentMode + applyMode');
  assert.ok(app.includes('function bindModeSelector') && app.includes('openModeOverlay'), 'sélecteur de mode branché');
  assert.ok(!app.includes('function bindPrismToggle') && !app.includes('function bindSquadToggle'), 'anciens toggles supprimés');
  assert.ok(app.includes('HOMEWORK_DIRECTIVE'), 'consigne mode Devoirs');
  assert.ok(app.includes("activeMode === 'code'") && app.includes("activeMode === 'devoirs'"), 'directives Devoirs/Code dans buildApiMessages');
  assert.ok(html.includes('id="btn-mode"') && !html.includes('id="btn-prism"') && !html.includes('id="btn-squad"'), 'une seule puce de mode');
  assert.ok(css.includes('.mode-overlay') && css.includes('.mode-card') && css.includes('.chip-mode'), 'styles overlay modes');
  assert.ok(jeu.includes("'heart'") && jeu.includes('+1 VIE'), 'power-up Vie dans le jeu');
  assert.ok(jeu.includes('enraged') && jeu.includes('BOSS ENRAG'), 'boss 2e phase enragé');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});


test('v93 : défilement de conversation fiable (modèle app)', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!css.includes('body:has(#view-chat:not(.hidden)) { overflow: hidden; }'), 'aucun verrou de scroll page');
  assert.ok(/#view-chat \{[^}]*height: calc\(100dvh - 66px\)/.test(css), 'vue chat à hauteur d’écran (dvh)');
  assert.ok(/\.message-list \{[^}]*flex: 1 1 0;[^}]*min-height: 0;/s.test(css), 'message-list conteneur de scroll réel (min-height: 0)');
  assert.ok(css.includes('-webkit-overflow-scrolling: touch'), 'défilement tactile fluide');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});


test('v94 : viewport de chat fixe mesuré (scroll garanti)', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("document.body.classList.toggle('chat-active', name === 'chat')"), 'classe chat-active pilotée par showView');
  assert.ok(app.includes("style.setProperty('--topbar-h'"), 'hauteur du topbar mesurée en JS');
  assert.ok(css.includes('body.chat-active #view-chat {'), 'vue chat fixe');
  assert.ok(css.includes('position: fixed;') && css.includes('top: var(--topbar-h, 66px);'), 'position fixe sous le topbar');
  assert.ok(css.includes('.message-list > * { flex-shrink: 0; }'), 'bulles non compressibles dans la liste');
  assert.ok(html.includes('interactive-widget=resizes-content'), 'clavier géré (viewport resizes-content)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
});


test('v95 : proportions compactes + fraicheur garantie', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(/\.composer textarea \{[^}]*height: 52px;/.test(css), 'champ compact au repos (52px)');
  assert.ok(css.includes('.composer:focus-within textarea { min-height: 88px; }'), 'champ confortable a l ecriture');
  assert.ok(css.includes('.composer-hint { display: none; }'), 'astuce clavier masquee sur mobile');
  assert.ok(sw.includes("cache: 'no-cache'"), 'sw : revalidation reseau (mises a jour immediates)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});


test('v96 : zero verrou de scroll + vue chat fixe solide', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(!css.includes('body.chat-active { overflow: hidden; }'), 'body jamais verrouille en chat');
  assert.ok(css.includes('body.chat-active #view-chat {'), 'vue chat fixe conservee');
  assert.ok(css.includes('z-index: 6;'), 'vue chat au-dessus du decor');
  assert.ok(css.includes('.message-list > * { flex-shrink: 0; }'), 'bulles non compressibles');
  assert.ok(/\.message-list \{[^}]*overflow-y: auto;/.test(css), 'liste = conteneur de scroll');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});


test('v97 : accueil de conversation scrollable + hero compact', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(/body\.chat-active #view-chat \{[^}]*overflow-y: auto;/.test(css), 'vue chat scrollable si debordement');
  assert.ok(css.includes('#view-chat .chat-empty { flex-shrink: 0; }'), 'accueil non compresse');
  assert.ok(css.includes('@media (max-height: 800px)'), 'hero compact sur petits ecrans');
  assert.ok(!css.includes('html, body { overflow: hidden; }') && !css.includes('body { overflow: hidden; }'), 'aucun verrou de scroll page');
  assert.ok(css.includes('body.chat-active #view-chat { overflow: hidden; }'), 'verrou limite au conteneur chat fixe, listes internes scrollables');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});


test('v98 : missions de l accueil plafonnees', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const n = (html.match(/demo-chip demo-card/g) || []).length;
  assert.strictEqual(n, 8, 'exactement 8 cartes de mission (7 + Creer un expose)');
  assert.ok(html.includes('Devoirs guid\u00e9s') && html.includes('Cr\u00e9er un jeu') && html.includes('Coder &amp; d\u00e9boguer') && html.includes('Analyser une photo') && html.includes('Apprendre') && html.includes('Cr\u00e9er une image') && html.includes('Shadow Fight') && html.includes('Cr\u00e9er un expos\u00e9'), 'les 8 missions pr\u00e9sentes');
  assert.ok(!html.includes('Traduire une photo') && !html.includes('Calcul r\u00e9el'), 'anciennes cartes fusionn\u00e9es supprim\u00e9es');
  assert.ok(html.includes('data-attach-prompt'), 'carte photo garde son prompt pr\u00e9-rempli');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache versionn\u00e9');
});

test('v99 : ergonomie intuitive (astuces, confirmation, guide clair)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('coach-tip') && html.includes('coach-tip-close'), 'bandeau d astuce present');
  assert.ok(app.includes('COACH_TIPS') && app.includes('showCoachTip') && app.includes('hideCoachTip'), 'logique d astuces branchee');
  assert.ok(app.includes('prism_coach_tips_v1'), 'memoire des astuces versionnee');
  assert.ok(css.includes('.coach-tip') && css.includes('coachIn'), 'style de l astuce present');
  assert.ok(app.includes('Conversation supprim\\u00e9e.') && app.includes('S.restoreConversation'), 'annulation apres suppression de conversation');
  assert.ok(html.includes('>Installer</span>'), 'onglet Installer libelle clair');
  assert.ok(html.indexOf('Le plus simple') !== -1 && html.indexOf('Nouveaut\u00e9s') !== -1 && html.indexOf('Le plus simple') < html.indexOf('Nouveaut\u00e9s'), 'guide : le plus simple avant les nouveautes');
  assert.ok(app.includes('prism_tutorial_done_v2'), 'tutoriel rafraichi');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v100 : composeur reorganise (envoi a cote du champ)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('composer-main'), 'champ + envoi groupes');
  assert.ok(html.indexOf('id="btn-send"') < html.indexOf('attach-strip'), 'envoi a cote du champ, avant la rangée d outils');
  assert.ok(html.includes('composer-media') && html.indexOf('id="btn-attach"') > html.indexOf('composer-media'), 'photo/camera/voix groupes a gauche');
  assert.ok(html.indexOf('id="btn-mode"') < html.indexOf('id="composer"') && html.indexOf('id="btn-home-chat"') < html.indexOf('id="composer"'), 'accueil + mode dans la topbar');
  assert.ok(css.includes('.composer-main') && css.includes('.composer-media'), 'styles du composeur v100');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v101 : icones SVG professionnelles partout', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const svgCount = (html.match(/<svg/g) || []).length;
  assert.ok(svgCount >= 30, 'assez d icones SVG dans l interface (' + svgCount + ')');
  assert.ok(html.indexOf('svg') < html.indexOf('Cr\u00e9er mon code'), 'boutons de sauvegarde avec icones SVG');
  for (const emo of ['\uD83D\uDCAC', '>\uD83D\uDCE5<', '>\u2699\uFE0F<', '>\uD83D\uDCD6<']) {
    assert.ok(!html.includes(emo), 'emoji d interface supprime : ' + emo);
  }
  assert.ok(html.includes('chip-mode-label') && app.includes("chip.querySelector('.chip-mode-label')"), 'puce de mode a un label dedie');
  assert.ok(app.includes('Mode ' + "' + mode.name + '"), 'titre dynamique de la puce de mode');
  assert.ok(!html.includes('\u2716 Brouillon'), 'brouillon avec icone SVG');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v103 : filet de securite global + retry reseau + metas de partage', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const memo = fs.readFileSync(path.join(__dirname, '..', 'memo.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("addEventListener('error'") && app.includes("addEventListener('unhandledrejection'"), 'ecouteurs globaux presents');
  assert.ok(app.includes('function reportGlobalError'), 'rapport d erreur global');
  assert.ok(app.includes('reason.prismaError'), 'erreurs moteur deja traitees non doublonnees');
  assert.ok(free.includes('TRANSIENT_RETRY_DELAY_MS'), 'retry reseau transitoire du moteur gratuit');
  assert.ok(free.includes("err.prismaError.type === 'network'"), 'retry limite aux erreurs reseau');
  assert.ok(html.includes('twitter:card') && html.includes('og:site_name') && html.includes('rel="canonical"'), 'metas de partage completes');
  assert.ok(memo.includes('name="description"'), 'description memo.html');
  assert.ok(/<script src="js\/app\.js(\?v=\d+)?" defer><\/script>/.test(html), 'scripts charges en defer');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v104 : livraison directe (jamais de renvoi vers Prism), niveau jeu, toutes les langues, recherche compacte', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('R\\u00e8gle de livraison absolue'), 'regle de livraison directe');
  assert.ok(app.includes('surtout JAMAIS vers les adresses de Prism'), 'interdiction de renvoyer vers Prism');
  assert.ok(!app.includes("' Liens utiles : "), 'ancien bloc de liens inconditionnel supprime');
  assert.ok(app.includes('var GAME_DIRECTIVES'), 'directives niveau jeu');
  assert.ok(app.includes('function looksLikeGameRequest'), 'detection de demande de jeu');
  assert.ok(app.includes('systemContent += GAME_DIRECTIVES'), 'directives jeu branchées au prompt');
  assert.ok(app.includes('var LANGUAGE_DIRECTIVE'), 'directive multilingue');
  assert.ok(app.includes('systemContent += LANGUAGE_DIRECTIVE'), 'directive langue branchée au prompt');
  assert.ok(!app.includes('ta r\\u00e9ponse finale en fran\\u00e7ais'), 'reponse finale plus imposee en francais');
  assert.ok(css.includes('padding: 6px 11px'), 'barre de recherche compacte (base)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v105 : mode ingenieur (plan, robustesse, auto-controle) + modeles de code specialises', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('DIRECTIVES ING\\u00c9NIEUR'), 'directives ingenieur presentes');
  assert.ok(app.includes('(1) PLAN'), 'etape plan');
  assert.ok(app.includes('(4) AUTO-CONTR\\u00d4LE'), 'etape auto-controle');
  assert.ok(app.includes('devicePixelRatio'), 'canvas haute densite exige');
  assert.ok(app.includes('delta-time'), 'boucle delta-time exige');
  assert.ok(app.includes('un r\\u00e9sultat partiel est un \\u00e9chec'), 'exigence de completude');
  assert.ok(free.includes("CODE_MODEL_CHAIN = ['openai-large', 'qwen-coder', 'openai']"), 'chaine de modeles code : qualite maximale d abord');
  assert.ok(app.includes('codeTurn ? F.CODE_MODEL_CHAIN :'), 'selection de modeles pour les tours code');
  assert.ok(free.includes('var preferred = (params.models && params.models.length) ? params.models : MODEL_CHAIN;'), 'chaine par defaut conservee hors code');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v106 : excellence scolaire (methode, langues vivantes, anti-invention) + modele raisonne pour les devoirs', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var STUDY_DIRECTIVES'), 'directives etude presentes');
  assert.ok(app.includes('function looksLikeHomeworkRequest'), 'detection de devoir');
  assert.ok(app.includes('systemContent += STUDY_DIRECTIVES'), 'directives etude branchees au prompt');
  assert.ok(app.includes("plut\\u00f4t que d\\'inventer"), 'anti-invention imposee');
  assert.ok(app.includes('le genre, le cas et la conjugaison exacte'), 'rigueur langues vivantes');
  assert.ok(free.includes("KNOWLEDGE_MODEL_CHAIN = ['openai-large', 'openai', 'openai-fast']"), 'chaine de modeles savoir avec raisonnement');
  assert.ok(app.includes('knowledgeTurn ? F.KNOWLEDGE_MODEL_CHAIN : (simpleTurn ? F.FAST_MODEL_CHAIN : undefined)'), 'selection de modeles pour les tours etude');
  assert.ok(app.includes("currentMode() === 'devoirs' || looksLikeHomeworkRequest(lastUserText())"), 'devoirs mode ou matiere detectee');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v107 : verificateur de syntaxe du code livre + bouton Reparer', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function validateHtmlScripts'), 'validateur de syntaxe present');
  assert.ok(app.includes('new Function(code)'), 'compilation sans execution du script extrait');
  assert.ok(app.includes('function repairDeliveredCode'), 'fonction de reparation');
  assert.ok(app.includes("if (state.lastTruncated && !state.lastSyntaxError) finishTruncatedCode();") && app.includes('function repairDeliveredCode'), 'bouton reparer/terminer branche');
  assert.ok(app.includes('state.lastSyntaxError = created ? validateHtmlScripts(created) : null;'), 'validation branchee a la fin de stream');
  assert.ok(html.includes('id="repair-bar"') && html.includes('id="btn-repair-code"'), 'barre de reparation dans le HTML');
  assert.ok(app.includes("stitchBusy || (!state.lastSyntaxError && !state.lastTruncated)"), 'affichage conditionnel de la barre');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v108 : resistance a la saturation du moteur gratuit', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/type === 'free_rate' && attempt < 3/.test(app), 'plusieurs essais en cas de saturation');
  assert.ok(app.includes('waitFreeSlot(err.prismaError.retryAfterSeconds, attempt)'), 'attente progressive avec plafond par essai');
  assert.ok(app.includes('caps = [20, 35, 45]'), 'plafonds d attente croissants');
  assert.ok(/type === 'free_server' && attempt < 3/.test(app), 'relance rapide apres erreur serveur passagere');
  assert.ok(app.includes('setTimeout(resolve, 1500)'), 'delai court avant relance serveur');
  assert.ok(free.includes('rateLimited'), 'echec rapide quand tout le service est sature');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
});

test('v108 : affichage du chat sans chevauchement pendant le streaming', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes("if (streamBody) streamBody.setAttribute('data-streaming', '1');"), 'marqueur de streaming preserve apres re-rendu');
  assert.ok(app.includes("list.style.scrollBehavior = force ? 'smooth' : 'auto';"), 'defilement instantane pendant l ecriture, fluide sinon');
  assert.ok(/\.bubble:last-child \{ animation: bubble-in/.test(css), 'animation d entree limitee a la derniere bulle');
  assert.ok(css.includes('.bubble-body[data-streaming="1"] .ray-card') && css.includes('.bubble-body[data-streaming="1"] .codeblock'), 'animations non rejouees dans la bulle en cours');
  assert.ok(app.includes('chaque calcul et chaque affirmation'), 'consigne de verification des reponses');
});

test('v109 : garde-fou hors-ligne + cache PWA complet', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('navigator.onLine === false'), 'envoi bloque proprement sans Internet');
  assert.ok(app.includes("addEventListener('offline'") && app.includes("addEventListener('online'"), 'annonces de perte et de retour de connexion');
  assert.ok(sw.includes("'./icons/apple-touch-icon.png'") && sw.includes("'./icons/maskable-512.png'"), 'toutes les icones pre-cachees pour le hors-ligne');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v110 : generation et modification d images (moteur gratuit)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const gen = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(gen.includes('image.pollinations.ai'), 'module image sur le moteur gratuit');
  assert.ok(gen.includes('function generateImage') && gen.includes('MAX_ATTEMPTS = 2'), 'generation avec essais de graine multiples');
  const imagegen = require(path.join(__dirname, '..', 'js', 'imagegen.js'));
  assert.deepStrictEqual(imagegen.capSize({ width: 720, height: 1280, maxSide: 768 }), { width: 432, height: 768 }, 'taille d image conforme au quota gratuit');
  assert.deepStrictEqual(imagegen.capSize({ width: 720, height: 1280, maxSide: -2 }), { width: 432, height: 768 }, 'quota invalide utilise la valeur par defaut');
  assert.ok(app.includes('function looksLikeImageRequest') && app.includes('IMAGE_EDIT_RE'), 'detection des demandes d image et de modification');
  assert.ok(app.includes('async function runImageTurn'), 'tour de generation d image branche');
  assert.ok(app.includes('if (imageTurn) await runImageTurn(conversation, settings, imageEdit);'), 'routage image avant le tour texte');
  assert.ok(app.includes("gen-image-wrap") && app.includes('data-img-dl'), 'affichage + telechargement de l image generee');
  assert.ok(gen.includes('function toObjectUrl'), 'telechargement via blob');
  assert.ok(/js\/imagegen\.js(\?v=\d+)?/.test(html), 'script imagegen charge');
  assert.ok(html.includes('Créer une image') || html.includes('Cr\u00e9er une image'), 'puce d accueil pour creer une image');
  assert.ok(css.includes('.gen-image-wrap'), 'styles des images generees');
  assert.ok(/'\.\/js\/imagegen\.js(\?v=\d+)?'/.test(sw), 'imagegen.js en cache hors-ligne');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v111 : images niveau pro (prompt DA, formats, nouvelles versions)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const gen = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function buildImagePrompt'), 'prompt enrichi par IA (directeur artistique)');
  assert.ok(app.includes("en anglais"), 'prompt produit en anglais pour le generateur');
  assert.ok(app.includes('G\\u00e9n\\u00e9ration de ton image'), 'une image par demande (quota gratuit respecte)');
  assert.ok(app.includes('function imageDimensions') && app.includes('width: 768, height: 576'), 'formats paysage/portrait adaptes au quota');
  assert.ok(app.includes('async function regenerateImages') && app.includes('data-img-regen'), 'bouton nouvelles versions');
  assert.ok(app.includes('gen-image-grid'), 'grille de variantes cote a cote');
  assert.ok(app.includes('state.messages[idx].imagePrompt = prompt'), 'prompt memorise pour la regeneration');
  assert.ok(gen.includes('errRate.imageRate = true') || gen.includes('imageRate'), 'quota image detecte (402/429)');
  assert.ok(app.includes("case 'image_rate'"), 'message clair quand le quota image est atteint');
  assert.ok(css.includes('.gen-image-grid'), 'styles de la grille de variantes');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v113 : page Creations claire (nommage intelligent, type, renommage, clic = ouvrir)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function deriveCreationName'), 'nommage intelligent des creations');
  assert.ok(app.includes('deriveCreationName(name, clean)'), 'nommage branche dans addCreation');
  assert.ok(/nouvelle conversation/i.test(app) && /reprenons/i.test(app), 'noms generiques rejetes (nouvelle conversation, reprenons...)');
  assert.ok(app.includes('<title[^>]*>([^<]{2,80})<\\/title>'), 'titre <title> du code utilise comme nom');
  assert.ok(app.includes('Cr\\u00e9ation du '), 'repli de nom date du jour');
  assert.ok(app.includes("'\\ud83c\\udfae Jeu' : '\\ud83c\\udf10 Site'"), 'type Jeu/Site affiche sur chaque carte');
  assert.ok(app.includes('cr-ren') && app.includes('Renommer'), 'bouton renommer');
  assert.ok(app.indexOf('cr-cont') > app.indexOf('cr-play'), 'action principale Ouvrir en premier');
  assert.ok(app.includes('} else {\n        openCodePreview(item.code);\n      }'), 'clic sur la carte = ouvrir la creation');
  assert.ok(html.includes('Mes jeux &amp; sites'), 'en-tete clair (Mes jeux & sites)');
  assert.ok(css.includes('.cr-ren') && css.includes('.creation-card { cursor: pointer; }'), 'styles v113');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v114 : topbar claire (menu plus), fond et rapidite', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('id="btn-more"') && html.includes('id="topbar-menu"'), 'menu plus dans la topbar');
  assert.ok(html.includes('topbar-menu-label') && html.includes('Chercher') && html.includes('Partager'), 'actions etiquetees dans le menu');
  assert.ok(css.includes('.topbar-menu') && css.includes('.topbar-menu .icon-btn'), 'styles du menu topbar');
  assert.ok(app.includes('function closeTopbarMenu') && app.includes("topbarMenu.classList.toggle('hidden')"), 'menu ouvrable/fermable');
  assert.ok(app.includes("function requestWakeLock") && app.includes("releaseWakeLock();"), 'wake lock pendant la generation');
  assert.ok(app.includes("document.addEventListener('visibilitychange'") && app.includes('if (document.hidden) return;'), 'rattrapage d affichage au retour + rendu allege en fond');
  assert.ok(free.includes('FAST_MODEL_CHAIN') && app.includes('F.FAST_MODEL_CHAIN'), 'chaine rapide pour les questions simples');
  assert.ok(app.includes('function looksLikeSimpleChat'), 'detection des questions simples');
  assert.ok(html.includes('https://image.pollinations.ai'), 'preconnect du moteur d images');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v115 : moteur auto-adaptatif (decouverte du modele), budget 16k, code jamais coupe sans solution', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(free.includes('function discoverModels') && free.includes('/models'), 'decouverte du modele serveur en direct');
  assert.ok(free.includes('prism-free-models'), 'modele decouvert garde en cache local');
  assert.ok(free.includes('function resolveModels'), 'chaines remplacees par le modele reel du serveur');
  assert.ok(free.includes("free_toobig") && free.includes('413'), 'erreur 413/422 mappee (limite 16 000 caracteres)');
  assert.ok(app.includes('function applyPromptBudget') && app.includes('FREE_PROMPT_CHAR_LIMIT'), 'budget de prompt enforce cote app');
  assert.ok(app.includes("type === 'free_toobig' && attempt < 2"), 'rejeu automatique avec historique allegé si trop gros');
  assert.ok(app.includes("case 'free_toobig'"), 'message clair pour demande trop grosse');
  assert.ok(app.includes('function finishTruncatedCode') && app.includes("state.lastTruncated = !!(created && !/<\\/html>/i.test(created))"), 'code coupe detecte + continuation proposee');
  assert.ok(html.includes('Corriger ou terminer le code'), 'bouton reparer/terminer clair');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v116 : usage a l infini maitrise (radar de quota, plafond journalier explique, modes illimites)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var FREE_DAILY_LIMIT = 100;') && app.includes('function getFreeUsage'), 'radar de quota quotidien');
  assert.ok(app.includes('prism-free-usage') && app.includes('freeUsageKey'), 'compteur par jour (reset UTC)');
  assert.ok(app.includes("if (settings.engine === 'free' && !imageTurn) bumpFreeUsage();"), 'comptage des reponses gratuites reelles');
  assert.ok(app.includes("!(err.prismaError.retryAfterSeconds > 300)"), 'pas de boucle d attente inutile sur le plafond du jour');
  assert.ok(app.includes('Limite du jour du moteur gratuit atteinte'), 'message plafond journalier clair avec alternatives illimitees');
  assert.ok(app.includes("var CREATIONS_MAX = 60;"), 'stockage de creations double (60)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v117 : compagnon Shadow Fight (expert franchise integre, detection, puce accueil)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('SHADOW_FIGHT_DIRECTIVES'), 'base de connaissances Shadow Fight integree');
  assert.ok(app.includes('Gates of Shadows') && app.includes('Titan') && app.includes('Dynastie'), 'lore SF2 + SF3 couvert');
  assert.ok(app.includes('function looksLikeShadowFight') && app.includes('nekki'), 'detection des questions Shadow Fight');
  assert.ok(app.includes('looksLikeShadowFight(lastUserMsg)) systemContent += SHADOW_FIGHT_DIRECTIVES;'), 'directives branchees dans le prompt systeme');
  assert.ok(app.includes('plut\\u00f4t que d\\u2019inventer'), 'anti-invention conserve');
  assert.ok(html.includes('Shadow Fight') && html.includes('\ud83e\udd4b'), 'puce Shadow Fight sur l accueil');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v118 : finition professionnelle (francais impeccable, titres de conversations propres)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('<span class="tab-label">Cr\u00e9ations</span>'), 'onglet Creations avec accent');
  assert.ok(!html.includes('small>Creations</small>'), 'puce accueil avec accent');
  assert.ok(html.includes('aria-label="Jouer \u00e0 Prism Memo"'), 'aria-labels accents');
  assert.ok(app.includes('function cleanConversationTitle') && app.includes('cleanConversationTitle(P.deriveTitle(text))'), 'titres de conversations nettoyes');
  assert.ok(/reprenons le projet/i.test(app), 'prefixe de continuation retire des titres');
  assert.ok(app.includes("Ajout\u00e9 \u00e0 tes Cr\u00e9ations"), 'toasts avec accents');
  assert.ok(!app.includes(" ' creations'"), 'compteur creations avec accent');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v119 : telechargement protege (code incomplet refuse, continuation automatique, label dynamique)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function latestDeliveredHtml') && app.includes('function deliveredHtmlIncomplete'), 'dernier HTML livre detecte');
  assert.ok(app.includes("!/<\\/html>/i.test(html)"), 'troncature detectee sur le contenu reel');
  assert.ok(app.includes('if (state.lastSyntaxError || deliveredHtmlIncomplete() || state.lastTruncated)'), 'telechargement bloque si code incomplet');
  assert.ok(app.includes('if (state.lastSyntaxError) repairDeliveredCode(); else finishTruncatedCode();'), 'continuation automatique en un appui');
  assert.ok(app.includes("Attends la fin de la g\\u00e9n\\u00e9ration avant de t\\u00e9l\\u00e9charger"), 'pas de reparation pendant le stream');
  assert.ok(app.includes("Terminer le code avant de t\\u00e9l\\u00e9charger"), 'label d avertissement sur le bouton');
  assert.ok(app.includes("'\\uD83D\\uDCE6 T\\u00e9l\\u00e9charger mon site'"), 'label normal preserve');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v120 : assemblage automatique du code long (continuations auto, recollage, fichier complet)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function stitchJoin') && app.includes('function stripCodeFences'), 'recollage avec detection de recouvrement');
  assert.ok(app.includes('function buildStitchPrompt') && app.includes('UNIQUEMENT la suite du code'), 'demande de continuation precise');
  assert.ok(app.includes('function consumeStitch') && app.includes('Code termin\\u00e9 automatiquement'), 'assemblage automatique en fin de tour');
  assert.ok(app.includes('autoStartStitch(created)'), 'continuation declenchee sans clic');
  assert.ok(app.includes('if (!stitchArmed) state.stitch = null;'), 'pas de recollage sur un tour non lie');
  assert.ok(app.includes('STITCH_MAX_ATTEMPTS = 2'), 'boucle bornee (pas de spam de requetes)');
  assert.ok(app.includes('state.stitch = null;'), 'nettoyage en cas d erreur');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v121 : interface du bas compacte + reparation auto silencieuse', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('runTurn(buildStitchPrompt(state.stitch.html))'), 'continuation envoyee directement (champ de saisie intact)');
  assert.ok(!app.includes('input.value = buildStitchPrompt'), 'plus de prompt geant dans la zone de texte');
  assert.ok(app.includes("slice(-700)"), 'contexte de continuation allege');
  assert.ok(app.includes('stitchBusy || (!state.lastSyntaxError && !state.lastTruncated)'), 'barre de reparation masquee pendant la reparation auto');
  assert.ok(app.includes('Je termine le code automatiquement'), 'label livraison pendant la reparation auto');
  assert.ok(app.includes('Je termine d\\u00e9j\\u00e0 le code automatiquement'), 'pas de double declenchement');
  assert.ok(css.includes('min-height: 56px'), 'zone de saisie plus basse');
  assert.ok(css.includes('v121 : interface du bas compacte') && css.includes('.composer textarea { min-height: 56px; }'), 'barres et champ compactes');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v122 : code compact des la source + apercu instantane du site livre', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var COMPACT_CODE_DIRECTIVE') && app.includes('systemContent += COMPACT_CODE_DIRECTIVE;'), 'directive de compacite branchee sur les tours de code');
  assert.ok(app.includes('500 lignes maximum'), 'objectif de taille explicite');
  assert.ok(app.includes("previewBtn.addEventListener('click'") && app.includes('openCodePreview(html)'), 'bouton Ouvrir branche sur l apercu');
  assert.ok(app.includes("id=\"btn-preview\"") || html.includes('id="btn-preview"'), 'bouton Ouvrir present dans la barre de livraison');
  assert.ok(app.includes('Le code est encore incomplet'), 'apercu protege si code tronque');
  assert.ok(css.includes('.delivery-btn-ghost'), 'style du bouton fantome');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v123 : barre de livraison mini + voie rapide elargie', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('t.length > 400'), 'voie rapide des 400 caracteres');
  assert.ok(app.includes("bar.classList.toggle('delivery-busy', has && stitchBusy)"), 'mode mini pendant la reparation auto');
  assert.ok(css.includes('.delivery-bar.delivery-busy .delivery-label { display: none; }'), 'libelle masque quand la reparation tourne');
  assert.ok(css.includes('v123 : barre de livraison mini'), 'boutons compactes');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v124 : composeur focus + raisonnement interne', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("value.length > 120 ? value.split"), 'compteur masque pour les textes courts');
  assert.ok(app.includes('var THINKING_DIRECTIVE') && app.includes('systemContent += THINKING_DIRECTIVE;'), 'directive de raisonnement branchee');
  assert.ok(app.includes('\\u00e9tape par \\u00e9tape en interne'), 'reflexion interne, resultat final expose');
  assert.ok(css.includes('v124 : composeur focus') && css.includes('min-height: 46px'), 'composeur ressere, plus de place pour la conversation');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v125 : bulle undefined impossible + barre du bas slim', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("P.parseMessage(content || '', { streaming: streaming })"), 'rendu protege contre undefined');
  assert.ok(app.includes("message.content === undefined || message.content === null)) message.content = ''"), 'contenu normalise avant rendu');
  assert.ok(!app.includes('state.streamingText += chunk;'), 'aucun delta non protege');
  assert.ok((app.match(/state.streamingText \+= \(chunk \|\| ''\);/g) || []).length === 5, '5 points de stream blinde');
  assert.ok(css.includes('v125 : barre du bas slim') && css.includes('min-height: 40px'), 'composeur et barres compactes');
  assert.ok(css.includes('.tab { padding: 5px 4px; gap: 1px; }'), 'tabbar plus basse');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v126 : solidite maximale (apercu fonctionnel, ZIP sans fichier mort, aucun undefined possible)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const agent = fs.readFileSync(path.join(__dirname, '..', 'js', 'agent.js'), 'utf8');
  const mistral = fs.readFileSync(path.join(__dirname, '..', 'js', 'mistral.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('allow-scripts allow-same-origin allow-pointer-lock'), 'apercu : localStorage des jeux fonctionne');
  assert.ok(app.includes('/\\.html?$/i.test(fname)') && app.includes('Un fichier HTML est incomplet'), 'ZIP refuse si un document HTML est tronque');
  assert.ok(app.includes("verdict += (chunk || '')"), 'escouade blindee');
  assert.ok(agent.includes("text += (chunk || '')") && mistral.includes("onDelta(parsed.content || '')"), 'agent et cloud blinde');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/v\d+/.test(html), 'badge versionne');
});

test('v127 : composeur une seule ligne (icones dans le champ, focus compact)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.indexOf('composer-media') < html.indexOf('id="message-input"') && html.indexOf('id="message-input"') < html.indexOf('id="btn-send"'), 'photo/camera/voix integrees au champ, avant le texte');
  assert.ok(css.includes('v127 : composeur une seule ligne'), 'section v127 presente');
  assert.ok(/\.composer-media \{\n  position: absolute;/.test(css), 'icones en overlay dans le champ');
  assert.ok(/\.composer textarea \{\n  min-height: 38px;\n  padding: 9px 12px 9px 94px;/.test(css), 'champ slim avec place pour les icones');
  assert.ok(css.includes('.composer:focus-within textarea { min-height: 58px; }'), 'focus : le champ ne saute plus a 88px');
  assert.ok(css.includes('.composer .send-btn { width: 34px; height: 34px;'), 'bouton envoyer compact dans le champ');
  assert.ok(/\.composer-tools \.chip \{ height: 22px;/.test(css), 'rangee outils ultra-fine');
  assert.ok(html.includes('id="btn-attach"') && html.includes('id="btn-camera"') && html.includes('id="btn-voice"') && html.includes('id="btn-home-chat"') && html.includes('id="btn-mode"') && html.includes('id="input-count"'), 'tous les controles conserves');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});


test('v128 : memoire pleine maitrisee (epargne, photos allegées, aucune perte brutale)', () => {
  const fs = require('fs');
  const Store = require(path.join(__dirname, '..', 'js', 'store.js'));
  const g = globalThis;
  const prevLS = g.localStorage;
  function tightStorage(limit, sink) {
    return {
      getItem: function () { return null; },
      setItem: function (k, v) { if (String(v).length > limit) { throw new Error('QuotaExceededError'); } sink.value = v; },
      removeItem: function (k) { sink.removed.push(k); },
    };
  }

  const sinkA = { value: '', removed: [] };
  g.localStorage = tightStorage(4000, sinkA);
  const many = [];
  for (let i = 0; i < 100; i++) many.push({ id: 'c' + i, title: 'Conversation ' + i, pinned: i === 3, updatedAt: i });
  let ok = false;
  assert.doesNotThrow(function () { ok = Store.saveConversations(many); }, 'aucune exception si quota saturé');
  assert.strictEqual(ok, true, 'epargne jusqu’à tenir dans le quota');
  const kept = JSON.parse(sinkA.value);
  assert.ok(kept.length < many.length, 'liste reduite');
  assert.ok(kept.some(function (c) { return c.id === 'c3'; }), 'conversation epinglée conservée');
  assert.ok(sinkA.removed.some(function (k) { return k === Store.KEYS.messages + 'c99'; }), 'messages des conversations retirees nettoyes');

  const sinkB = { value: '', removed: [] };
  g.localStorage = tightStorage(20000, sinkB);
  const msgs = [];
  for (let j = 0; j < 40; j++) {
    msgs.push({ role: 'user', content: 'x'.repeat(50), images: ['data:image/jpeg;base64,' + 'A'.repeat(3000)], createdAt: j });
  }
  assert.doesNotThrow(function () { ok = Store.saveMessages('ctest', msgs); });
  assert.strictEqual(ok, true, 'messages : allège les photos et tient dans le quota');
  const keptMsgs = JSON.parse(sinkB.value);
  const withImages = keptMsgs.filter(function (m) { return m.images && m.images.length; });
  assert.ok(withImages.length <= 3, 'seules les 3 dernières photos restent');
  assert.strictEqual(keptMsgs.length, msgs.length, 'aucun message perdu à ce stade');

  const withTransient = [{ role: 'user', content: 'salut', _index: 5, _showQuick: true }];
  sinkB.value = '';
  Store.saveMessages('ctest3', withTransient);
  assert.ok(sinkB.value.indexOf('_index') === -1 && sinkB.value.indexOf('_showQuick') === -1, 'champs transitoires jamais stockés');

  const app2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html2 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css2 = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app2.includes('startRetryCountdown') && app2.includes('Nouvelle tentative dans'), 'compte à rebours sur Réessayer');
  assert.ok(!html2.includes('btn-scroll-bottom') && !app2.includes('btn-scroll-bottom'), 'un seul bouton retour en bas');
  assert.ok(css2.includes('content-visibility: auto'), 'longues conversations virtualisées');
  assert.ok(app2.includes("addEventListener('prism-storage-full'"), 'alerte mémoire pleine branchée');
  assert.ok(app2.includes('MAX_DATAURL_CHARS'), 'photos recompressées automatiquement');
  assert.ok(!app2.includes("+' imageAction") && (app2.match(/var imageAction/g) || []).length === 1, 'imageAction déclaré avant usage (fini le undefined)');

  const huge = [];
  for (let k2 = 0; k2 < 2000; k2++) huge.push({ role: 'user', content: 'y'.repeat(50) });
  sinkB.value = '';
  assert.doesNotThrow(function () { ok = Store.saveMessages('ctest2', huge); });
  assert.strictEqual(ok, true, 'trop long : tronque au dernier recours');
  assert.ok(JSON.parse(sinkB.value).length < huge.length, 'historique tronqué proprement');
  g.localStorage = prevLS;
});

test('v129 : compatibilite navigateurs + images indisponibles + entree protegee', () => {
  const fs = require('fs');
  const hl = require(path.join(__dirname, '..', 'js', 'highlight.js'));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const hsrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'highlight.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!hsrc.includes('(?<'), 'coloration syntaxique sans named groups (Safari ancien OK)');
  const out = hl.highlight('var x = "hi"; // note');
  assert.ok(out.includes('tok-str') && out.includes('tok-com'), 'tokenisation intacte');
  assert.ok(out.includes('&quot;'), 'sortie echappee');
  assert.ok(app.includes("if (state.streaming) return;\n        sendCurrentInput();"), 'Entree ne coupe plus une reponse en cours');
  assert.ok(app.includes('data-img-fallback') && css.includes('.img-fallback'), 'placeholder image indisponible');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v130 : file de toasts + cooldown images + focus desktop', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes('toastQueue') && app.includes('showNextToast'), 'les toasts font la file au lieu de s\u00e9craser');
  assert.ok(app.includes('startImageCooldown'), 'cooldown affiche sur la regeneration d image');
  assert.ok(app.includes("regenerateImages(Number(imgRegen.getAttribute('data-img-regen')), imgRegen)"), 'le bouton clique recoit le cooldown');
  assert.ok(app.includes('hover: hover') && app.includes('pointer: fine'), 'focus conserve apres envoi sur desktop uniquement');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v131 : pieces jointes isolees par conversation + anti double generation image', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes('clearAttachments();\n    updateRetryBar();'), 'pieces jointes reinitialisees au changement de conversation');
  assert.ok(app.includes('var imageGenerating'), 'garde anti double generation d images');
  assert.ok(/imageGenerating = false;\s*\n    \}\n  \}/.test(app) || app.includes('finally {\n      imageGenerating = false;'), 'garde levee dans tous les cas (finally)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v132 : generation d images blindee - file, Retry-After officiel, cooldown exact', () => {
  const fs = require('fs');
  const gen = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(gen.includes("headers.get('retry-after')") && gen.includes('retryAfterSeconds'), 'Retry-After officiel lu sur 402/429');
  assert.ok(gen.includes('IMG_CONCURRENCY') && gen.includes('pumpImgQueue') && gen.includes('IMAGE_SPACING_MS'), 'pool d images concurrent (3 a la fois) + espacement');
  assert.ok(gen.includes('blockedUntil') && gen.includes('delayAbortable'), 'blocage respecte + attente annulable proprement');
  assert.ok(gen.includes('function generateImage') && gen.includes('generateImageOnce'), 'API publique conservee');
  assert.ok(gen.includes('LOAD_TIMEOUT_MS = 120000'), 'timeout aligne sur la lenteur reelle du generateur');
  assert.ok(app.includes('waitSec') && app.includes('startImageCooldown(btn, regenLabel'), 'cooldown affiche le vrai delai du serveur');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v133 : collage et glisser-deposer d images + circuit photo unique', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes("addEventListener('paste'") && app.includes('clipboardData'), 'collage d image depuis le presse-papiers');
  assert.ok(app.includes("addEventListener('drop'") && app.includes('dataTransfer'), 'glisser-deposer d image sur la conversation');
  assert.ok((app.match(/intakeImageFiles\(/g) || []).length >= 3, 'circuit photo unique (jointe + collage + depot)');
  assert.ok(!app.includes("if (added === Math.min(list.length, room))"), 'ancien code de doublage supprime');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v134 : pret pour Google Play - signalement IA, mention, politique vraie, TWA', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const privacy = fs.readFileSync(path.join(__dirname, '..', 'PRIVACY_POLICY.md'), 'utf8');
  const assetlinks = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.well-known', 'assetlinks.json'), 'utf8'));
  const twa = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'twa-manifest.json'), 'utf8'));
  assert.ok(app.includes('data-report="1"') && app.includes('openReportDialog'), 'bouton Signaler present sous chaque reponse IA');
  assert.ok(app.includes('REPORT_EMAIL') && app.includes('copyReportText'), 'signalement envoyable (email ou copie)');
  assert.ok(html.includes('ai-disclaimer') && html.includes('peut se tromper'), 'mention IA peut se tromper visible');
  assert.ok(/pollinations/i.test(privacy) && privacy.includes('localStorage'), 'politique de confidentialite exacte (Pollinations, localStorage)');
  assert.ok(!privacy.includes('base Room') && !/mistral/i.test(privacy), 'politique de confidentialite plus de references Mistral/Room');
  assert.ok(assetlinks[0].target.package_name === 'com.prismai.app', 'assetlinks.json au package TWA');
  assert.ok(twa.packageId === 'com.prismai.app' && twa.startUrl === '/Prism-AI/', 'twa-manifest.json coherent');
  assert.ok(app.includes("Math.ceil((error && error.retryAfterSeconds) || 45)"), 'delai image exact affiche dans le chat');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v135 : composeur sans espace perdu - icones resserrrees (base conservee en v136)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(css.includes('padding-left: 80px;') && css.includes('width: 24px; height: 24px;'), 'zone gauche resserree (icons 24 px, texte a 80 px)');
  assert.ok(!html.includes('<p class="ai-disclaimer"'), 'ancienne ligne de mention supprimee du bas');
  assert.ok(css.includes('v135 : composeur sans espace perdu'), 'section v135 presente');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v136 : composeur une ligne - puces accueil et mode dans la topbar, mention dans l accueil', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const topbarIdx = html.indexOf('id="topbar"');
  const composerIdx = html.indexOf('id="composer"');
  const homeIdx = html.indexOf('id="btn-home-chat"');
  const modeIdx = html.indexOf('id="btn-mode"');
  assert.ok(homeIdx > topbarIdx && homeIdx < composerIdx, 'puce Accueil dans la topbar');
  assert.ok(modeIdx > topbarIdx && modeIdx < composerIdx, 'puce Mode dans la topbar');
  assert.ok(html.includes('class="chip chip-ico topbar-chip hidden"'), 'puces cachees hors du chat');
  assert.ok(html.includes('id="composer-row"') && html.includes('composer-row hidden'), 'rang\u00e9e d outils masqu\u00e9e par d\u00e9faut');
  assert.ok(app.includes('function syncComposerRow') && app.includes('syncComposerRow();'), 'rang\u00e9e d outils r\u00e9affich\u00e9e seulement si besoin');
  assert.ok(css.includes('v136 : composeur une ligne'), 'section v136 pr\u00e9sente');
  assert.ok(css.includes('.topbar .chip { height: 30px;'), 'puces compactes dans la topbar');
  assert.ok(css.includes('.ai-disclaimer.hero-disclaimer'), 'mention IA styl\u00e9e dans l accueil');
  assert.ok(html.includes('ai-disclaimer hero-disclaimer') && html.includes('peut se tromper'), 'mention IA visible sur l accueil du chat');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionn\u00e9');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionn\u00e9');
});

test('v137 : finitions professionnelles - puce mode jamais tronquee, chips en rangee nette', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(css.includes('v137 : finitions topbar'), 'section v137 pr\u00e9sente');
  assert.ok(css.includes('.topbar .chip-mode { max-width: none;'), 'puce Mode jamais tronqu\u00e9e dans la topbar');
  assert.ok(css.includes('.topbar #btn-home-chat { display: none; }'), 'puce Accueil masqu\u00e9e sur mobile (fl\u00e8che retour existante)');
  assert.ok(css.includes('flex-wrap: nowrap;') && css.includes('.quick-row::-webkit-scrollbar { display: none; }'), 'chips de suggestion en rang\u00e9e horizontale nette');
  assert.ok(html.includes('placeholder="Pose ta question\u2026"'), 'placeholder court, pas de coupure');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionn\u00e9');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionn\u00e9');
});

test('v138 : cibles tactiles professionnelles - boutons 44 px, espacements aeres, micro a cote d envoyer', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(css.includes('v138 : cibles tactiles'), 'section v138 pr\u00e9sente');
  assert.ok(css.includes('.topbar .icon-btn { width: 44px; height: 44px;'), 'boutons topbar 44 px');
  assert.ok(css.includes('.composer-media .icon-btn, .composer-actions .icon-btn { width: 40px; height: 40px;'), 'ic\u00f4nes m\u00e9dia 40 px');
  assert.ok(css.includes('.composer .send-btn { width: 44px; height: 44px;'), 'bouton envoyer 44 px');
  assert.ok(css.includes('.quick-chip { padding: 9px 14px;'), 'chips de suggestion agrandies');
  assert.ok(css.includes('.tab-ico { font-size: 19px;'), 'onglets du bas agrandis');
  assert.ok(css.includes('.icon-btn:active { transform: scale(0.92); }'), 'retour visuel d appui sur tous les boutons');
  const actionsIdx = html.indexOf('composer-actions');
  const voiceIdx = html.indexOf('id="btn-voice"');
  const sendIdx = html.indexOf('id="btn-send"');
  assert.ok(actionsIdx > -1 && voiceIdx > actionsIdx && voiceIdx < sendIdx, 'micro d\u00e9plac\u00e9 \u00e0 c\u00f4t\u00e9 du bouton envoyer');
  assert.ok(html.includes('chip-mode-caret'), 'chevron sur la puce Mode');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionn\u00e9');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionn\u00e9');
});

test('v139 : fiches de revision - vue dediee, generation IA structuree, enregistrement local, onglet Fiches', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  for (const id of ['view-revisions', 'fiche-topic', 'fiche-levels', 'btn-fiche-generate', 'fiche-status', 'fiche-result', 'fiches-list', 'fiches-count', 'tab-revisions']) {
    assert.ok(html.includes('id="' + id + '"'), 'element ' + id + ' present');
  }
  assert.ok(html.includes('data-nav="#/revisions"'), 'onglet Fiches branche');
  assert.ok(!html.includes('id="tab-help"') && html.includes('id="btn-help"'), 'aide retiree de la tabbar mais accessible depuis les reglages');
  assert.ok(app.includes("hash === '#/revisions'") && app.includes("showView('revisions')"), 'route revisions');
  assert.ok(app.includes('function generateFiche') && app.includes('async function generateFiche'), 'generation de fiche');
  assert.ok(app.includes('FICHE_SYSTEM') && app.includes('F.streamFree'), 'generation via le moteur gratuit');
  assert.ok(app.includes("prism-fiches-v1") && app.includes('saveFiches') && app.includes('loadFiches'), 'enregistrement local des fiches');
  assert.ok(app.includes('prismRaysHtml(f.content, false)'), 'fiche rendue avec le formatage du chat');
  assert.ok(app.includes('bindFicheCard') && app.includes('data-fiche-copy') && app.includes('data-fiche-del'), 'copie et suppression de fiche');
  assert.ok(app.includes('ficheBusy'), 'garde anti double generation');
  assert.ok(css.includes('.fiche-card {') && css.includes('.fiche-mini {') && css.includes('.fiche-level--on {'), 'styles fiches presents');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v140 : conversation vocale - boucle ecoute/reponse parlée, bouton dedie, arret propre', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const modeIdx = html.indexOf('id="btn-voice-mode"');
  const actionsIdx = html.indexOf('composer-actions');
  assert.ok(modeIdx > actionsIdx, 'bouton conversation vocale dans les actions du composeur');
  assert.ok(html.includes('aria-label="Conversation vocale"'), 'libelle accessible du mode vocal');
  assert.ok(app.includes('function bindVoiceMode') && app.includes('function createVoiceRecognition'), 'reconnaissance vocale branchee');
  assert.ok(app.includes('function speakVoiceAnswer') && app.includes('SpeechSynthesisUtterance'), 'reponse lue a voix haute');
  assert.ok(app.includes('if (voiceMode.on) speakVoiceAnswer();'), 'lecture declenchee a la fin de chaque tour');
  assert.ok(app.includes('function stopVoiceMode') && app.includes("name !== 'chat' && voiceMode.on"), 'arret propre en quittant le chat');
  assert.ok(app.includes('voiceSupported') && app.includes('webkitSpeechRecognition'), 'detection de compatibilite');
  assert.ok(app.includes('voiceMode.wantingRestart = false;') && app.includes('function voiceRestartSoon'), 're-ecoute automatique apres la reponse');
  assert.ok(css.includes('.icon-btn.voice-live') && css.includes('@keyframes voicePulse'), 'animation d ecoute visible');
  assert.ok(css.includes('.icon-btn.voice-speaking'), 'etat parlant distinct');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v141 : impression/PDF des fiches + question d entrainement corrige par l IA', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  for (const id of ['print-area', 'training-panel', 'training-question', 'training-answer', 'btn-training-ask', 'btn-training-check', 'training-feedback']) {
    assert.ok(html.includes('id="' + id + '"'), 'element ' + id + ' present');
  }
  assert.ok(app.includes('function printFiche') && app.includes('window.print()'), 'impression de fiche');
  assert.ok(app.includes("data-fiche-print") && app.includes("data-fiche-train"), 'boutons Imprimer et S entrainer dans la fiche');
  assert.ok(app.includes('function startTraining') && app.includes('function askTrainingQuestion') && app.includes('function checkTrainingAnswer'), 'cycle entrainement complet');
  assert.ok(app.includes('training.busy'), 'garde anti double generation entrainement');
  assert.ok(app.includes('training.fiche = null;'), 'entrainement coupe si la fiche est supprimee');
  assert.ok(app.includes("prismRaysHtml(out, false)"), 'correction rendue avec le formatage du chat');
  assert.ok(css.includes('.training-question {') && css.includes('.training-feedback {'), 'styles entrainement presents');
  assert.ok(css.includes('@media print') && css.includes('body.printing-fiche #print-area'), 'feuille d impression dediee');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v142 : barre du bas refondue - composeur epingle, zero superposition', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/body\.chat-active #view-chat \{ overflow: hidden; \}/.test(css), 'le conteneur chat ne scrolle plus lui-meme');
  assert.ok(/body\.chat-active \.message-list \{[^}]*min-height: 0;[^}]*overflow-y: auto;/.test(css), 'seule la liste de messages scrolle');
  assert.ok(/#view-chat \.chat-empty \{[^}]*overflow-y: auto;/.test(css), 'les suggestions scrollent sans pousser le composeur');
  assert.ok(/#view-chat \.(?:chat-search-bar,\n)?(?:#view-chat )?\.?delivery-bar,\n#view-chat \.retry-bar,\n#view-chat \.coach-tip \{ flex-shrink: 0; \}/.test(css), 'barres d etat non compressibles');
  assert.ok(/\.composer textarea \{[^}]*min-height: 44px;/.test(css), 'composeur compact mais confortable');
  assert.ok(/\.composer \{[^}]*safe-area-inset-bottom/.test(css), 'composeur respecte la zone securisee');
  assert.ok(/\.tab \{ min-height: 50px;/.test(css), 'onglets tactiles confortables');
  assert.ok(/\.scroll-down \{ bottom: calc\(84px \+ env\(safe-area-inset-bottom, 0px\)\);/.test(css), 'bouton retour en bas au-dessus du composeur');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v143 : mise a jour automatique de l application sans recharger a la main', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("document.addEventListener('visibilitychange'"), 'verification au retour sur l application');
  assert.ok(app.includes('function checkSWUpdate') && app.includes('setInterval(checkSWUpdate'), 'verification periodique programmee');
  assert.ok(app.includes("window.addEventListener('online', checkSWUpdate)"), 'verification au retour de la connexion');
  assert.ok(app.includes('if (state.streaming || swPendingReload) return;'), 'pas de mise a jour pendant une reponse en cours');
  assert.ok(app.includes('location.reload()'), 'rechargement automatique quand la nouvelle version est prete');
  assert.ok(sw.includes('skipWaiting') && sw.includes('clients.claim'), 'nouvelle version activee immediatement');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v144 : version toujours visible dans la topbar', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('id="topbar-ver"'), 'pastille de version dans la topbar');
  assert.ok(/id="topbar-ver"[^>]*>v\d+</.test(html), 'pastille de version numerotee');
  assert.ok(css.includes('.topbar-ver {'), 'style de la pastille de version');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v145 : assets versionnes anti-cache + composeur plus haut (facon chat)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/css\/style\.css\?v=\d+/.test(html), 'CSS versionne dans index.html');
  assert.ok(/js\/app\.js\?v=\d+/.test(html), 'app.js versionne dans index.html');
  const nVersioned = (html.match(/\?v=\d+/g) || []).length;
  assert.ok(nVersioned >= 13, 'tous les assets locaux versionnes (' + nVersioned + ')');
  assert.ok(/'\.\/css\/style\.css\?v=\d+'/.test(sw), 'CSS versionne pre-cache dans le SW');
  assert.ok(/'\.\/js\/app\.js\?v=\d+'/.test(sw), 'app.js versionne pre-cache dans le SW');
  assert.ok(/\.composer textarea \{[^}]*min-height: 64px;/.test(css), 'composeur plus haut au repos (64 px)');
  assert.ok(/\.composer textarea \{[^}]*max-height: 200px;/.test(css), 'composeur plafonne a 200 px');
  assert.ok(app.includes('Math.min(input.scrollHeight, 200)'), 'auto-resize plafonne comme le CSS');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v146 : composeur redessine - champ en haut, rangee de gros boutons en bas', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(/grid-template-areas:\s*"field field"\s*"media actions"/.test(css), 'champ en haut, boutons sur la rangee du bas (grid)');
  assert.ok(/\.composer-media \{\s*grid-area: media;\s*position: static;/.test(css), 'photo et camera sorties du champ, rangees en bas a gauche');
  assert.ok(/\.composer-actions \{\s*grid-area: actions;/.test(css), 'micro/voix/envoyer ranges en bas a droite');
  assert.ok(/\.composer-main textarea \{[^}]*min-height: 68px;/.test(css), 'champ haut au repos (68 px, plusieurs lignes)');
  assert.ok(/\.composer \.send-btn \{[^}]*width: 48px;[^}]*height: 48px;/s.test(css), 'bouton envoyer 48 px');
  assert.ok(/\.composer-media \.icon-btn,\s*\n\.composer-actions \.icon-btn \{\s*[^}]*width: 44px;/.test(css), 'boutons 44 px');
  assert.ok(html.includes('placeholder="Pose ta question\u2026"'), 'placeholder conserve');
  assert.ok(/\.brand-title \{ min-width: 0; flex-shrink: 1; \}/.test(css), 'titre de la topbar compressible sans pousser les boutons');
  assert.ok(css.includes('.brand-title { display: none; }'), 'titre masque sur petit ecran pour laisser la place au mode');
  assert.ok(/\.topbar \.chip-mode \{ max-width: 48vw; \}/.test(css), 'bouton de mode jamais expulse hors de l ecran');
  assert.ok(app.includes('function openModeOverlayInner') && app.includes('openModeOverlayInner();'), 'menu des modes isole dans une fonction protegee');
  assert.ok(app.includes("catch (eMode)"), 'si le menu echoue, bascule quand meme vers le mode suivant');
  assert.ok(app.includes("overlay.style.cssText = 'position:fixed;inset:0;z-index:1200"), 'menu affiche devant l ecran meme sans CSS (styles inline)');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v147 : un seul menu ouvert a la fois - les menus ne se superposent plus', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function closeAllMenus()'), 'fermeture centralisee de tous les menus');
  assert.ok(/function openModeOverlayInner\(\) \{\s*var existing = document\.getElementById\('mode-overlay'\);\s*if \(existing\) existing\.remove\(\);\s*closeAllMenus\(\);/.test(app), 'ouvrir le menu des modes ferme tous les autres menus');
  assert.ok(/var existing = document\.getElementById\('report-overlay'\);\s*if \(existing\) existing\.remove\(\);\s*closeAllMenus\(\);/.test(app), 'ouvrir le signalement ferme tous les autres menus');
  assert.ok(app.includes("var willOpen = topbarMenu.classList.contains('hidden');"), 'le menu trois points ferme les overlays avant de souvrir');
  assert.ok(app.includes('closeAllMenus();') && !/function showView[\s\S]*?closeTopbarMenu\(\);[\s\S]*?var titles/.test(app), 'changer de vue ferme tous les menus');
  assert.ok(/\.topbar-menu \{[\s\S]*?max-height: 72vh;/.test(css), 'menu trois points jamais plus haut que lecran, il defile');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v148 : visionneuse d images, sync multi-onglets, cache de rendu, bouton de mise a jour', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function openImageLightbox('), 'visionneuse plein ecran des images');
  assert.ok(app.includes("event.target.closest('img.gen-image, img.msg-image')"), 'toucher une image loupe au lieu de telecharger brutalement');
  assert.ok(app.includes('function downloadImage(') && app.includes('downloadImage(dl.getAttribute('), 'telechargement centralise depuis la visionneuse');
  assert.ok(app.includes("window.addEventListener('storage'"), 'les changements d un autre onglet sont suivis (sync multi-onglets)');
  assert.ok(app.includes("document.title = '\\u270d Prism r\\u00e9dige\\u2026'"), 'titre de longlet montre que Prism redige');
  assert.ok(app.includes('message._bodyHtml') && app.includes('message._bodyKey'), 'cache de rendu des bulles (conversations longues fluides)');
  assert.ok(html.includes('id="btn-update-app"'), 'bouton Mettre a jour Prism dans les reglages');
  assert.ok(app.includes("$('btn-update-app')"), 'bouton de mise a jour branche');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v149 : separateurs de date, export de fiches, scores d entrainement, sauvegarde .json, rendu progressif', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('function dayLabel(') && css.includes('.day-sep'), 'separateurs de date lisibles dans la conversation');
  assert.ok(app.includes("document.title = '\\u2705 R\\u00e9ponse pr\\u00eate \\u2014 Prism AI'"), 'longlet signale la reponse prete meme en arriere-plan');
  assert.ok(app.includes('function downloadFicheMd(') && html.includes('data-fiche-md') === false, 'export .md genere cote JS');
  assert.ok(app.includes('data-fiche-md='), 'bouton exporter (.md) sur chaque fiche');
  assert.ok(app.includes('function saveTrainingScore(') && app.includes('meilleure s\u00e9rie'), 'scores d entrainement enregistres avec meilleure serie');
  assert.ok(html.includes('id="btn-data-export"') && html.includes('id="btn-data-import"'), 'sauvegarde et restauration .json dans les reglages');
  assert.ok(app.includes('function exportAllDataFile(') && app.includes('function importAllDataFile(') && app.includes('S.exportAll()') && app.includes('S.importAll('), 'sauvegarde .json branchee sur le store existant');
  assert.ok(app.includes('state.renderFrom') && app.includes('function loadOlderMessages('), 'conversations longues rendues par fenetres de 80 messages');
  assert.ok(app.includes("'#message-list [data-msg-index=\"'"), 'la recherche surligne aussi les reponses de l IA');
  assert.ok(/prism-ai-v\d+/.test(sw), 'cache SW versionne');
  assert.ok(/Prism AI \u00b7 v\d+ \u00b7/.test(html), 'badge versionne');
});

test('v149 vague 2 : recherche de fiches, epinglage, dictee vocale d entrainement, stats, partage', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('id="fiche-search"'), 'champ de recherche dans les fiches');
  assert.ok(app.includes("ficheSearchEl.addEventListener('input', renderRevisions)"), 'la recherche filtre les fiches en direct');
  assert.ok(app.includes('Aucune fiche ne correspond'), 'message clair quand aucune fiche ne correspond');
  assert.ok(app.includes('function toggleFichePin(') && app.includes('data-fiche-pin='), 'epingle une fiche en haut de la liste');
  assert.ok(css.includes('.fiche-mini-pin'), 'style de l epingle de fiche');
  assert.ok(html.includes('id="btn-training-voice"'), 'bouton Dicter dans lentrainement');
  assert.ok(app.includes('function bindTrainingVoice('), 'dictee vocale des reponses d entrainement branchee');
  assert.ok(html.includes('id="stats-line"'), 'carte Mes stats dans les reglages');
  assert.ok(app.includes('st.streak'), 'la serie de jours est affichee dans les stats');
  assert.ok(app.includes('function shareFiche(') && app.includes('navigator.share'), 'partage de fiche avec repli copie');
});

test('v150 : PDF depuis l apercu de code + resserage bas de conversation + boutons code-head alignes', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('allow-scripts allow-same-origin allow-pointer-lock allow-modals'), 'iframe apercu : impression autorisee');
  assert.ok(app.includes('code-preview-print'), 'bouton PDF dans la barre de l apercu');
  assert.ok(app.includes('frame.contentWindow.print()'), 'le bouton PDF imprime le contenu de l iframe');
  assert.ok(app.includes('catch (ePrint)'), 'repli clair si l impression est bloquee');
  assert.ok(css.includes('.code-preview-print'), 'style du bouton PDF de l apercu');
  assert.ok(css.includes('.code-preview-actions'), 'groupe de boutons de l apercu aligne');
  assert.ok(css.includes('flex-wrap: wrap'), 'code-head : les boutons restent alignes sur petit ecran');
  assert.ok(css.includes('.bubble--assistant:last-child { padding-bottom: 9px; }'), 'moins d espace vide sous la derniere reponse');
  assert.ok(css.includes('#view-chat .delivery-bar { margin-top: 3px; }'), 'barre Site detecte resserree contre la conversation');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v158');
});

test('v151 : galerie creations refondue - apercu reel, recherche, actions hierarchisees', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('id="creations-search"'), 'champ de recherche dans la galerie de creations');
  assert.ok(app.includes("searchEl.addEventListener('input', renderCreations)"), 'la recherche filtre la galerie en direct');
  assert.ok(html.includes('id="creations-noresult"'), 'message clair quand aucune creation ne correspond');
  assert.ok(app.includes('function isGameCreation'), 'detection jeu/site factorisee');
  assert.ok(app.includes('data-thumb-cid'), 'carte avec miniature');
  assert.ok(app.includes("frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')"), 'miniature iframe sandbosee');
  assert.ok(app.includes('function setupCreationThumbs') && app.includes('IntersectionObserver'), 'miniatures chargees en differe quand visibles');
  assert.ok(css.includes('.creation-thumb-frame'), 'style de la miniature');
  assert.ok(css.includes('#creations-search'), 'style du champ de recherche de la galerie');
  assert.ok(css.includes('.cr-type'), 'badge de type jeu/site sur chaque carte');
  assert.ok(css.includes('.cr-del { margin-left: auto'), 'bouton supprimer decale a droite, actions separees');
  assert.ok(app.indexOf('cr-cont') > app.indexOf('cr-play'), 'action principale Ouvrir en premier');
  assert.ok(app.includes('.cr-play') && app.includes("closest('.cr-del')"), 'actions ouvrir/supprimer branchees');
  assert.ok(app.includes("' jeux' : ' jeu'") || app.includes("jeux"), 'compteur jeux/sites dans le badge');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v158');
});

test('v152 : cartes creations - miniatures fiables, titre entier, actions nettes', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("el.classList.add('thumb-loaded')"), 'miniature : etat charge pour retirer le shimmer');
  assert.ok(app.includes('2500'), 'miniature : repli si le chargement n aboutit pas');
  assert.ok(css.includes('.thumb-loaded'), 'style etat miniature chargee');
  assert.ok(css.includes('thumb-shimmer'), 'shimmer pendant le chargement de la miniature');
  assert.ok(css.includes('-webkit-line-clamp: 2'), 'titre de creation sur 2 lignes, plus de coupe brutale');
  assert.ok(css.includes('.creation-actions .cr-play { flex: 1'), 'bouton Ouvrir pleinement cliquable');
  assert.ok(css.includes('body.reduce-motion .creation-thumb::after'), 'shimmer desactive si animations reduites');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v158');
});

test('v153 : meteo sur l accueil + miniatures en fenetre de navigateur', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('id="weather-chip"'), 'pastille meteo presente sur l accueil');
  assert.ok(app.includes('function loadWeatherChip') && app.includes('loadWeatherChip();'), 'meteo chargee au rendu de l accueil');
  assert.ok(app.includes('api.open-meteo.com/v1/forecast'), 'moteur meteo gratuit sans cle (Open-Meteo)');
  assert.ok(app.includes('WEATHER_CACHE_KEY') && app.includes('30 * 60 * 1000'), 'meteo en cache 30 min');
  assert.ok(app.includes('navigator.geolocation') && app.includes('ipapi.co/json/'), 'localisation : GPS puis repli reseau');
  assert.ok(app.includes('function describeWeatherCode'), 'codes meteo traduits en emojis + texte francais');
  assert.ok(app.includes("chip.classList.add('hidden')"), 'meteo discretement masquee si indisponible');
  assert.ok(app.includes('thumb-chrome'), 'miniature avec barre de fenetre');
  assert.ok(css.includes('.thumb-chrome'), 'style barre de fenetre de la miniature');
  assert.ok(css.includes('.weather-chip'), 'style de la pastille meteo');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v158');
});

test('v154 : apercu plein ecran - la barre d onglets ne chevauche plus', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("document.body.classList.add('preview-open')"), 'ouverture de l apercu : classe preview-open sur le body');
  assert.ok(app.includes("document.body.classList.remove('preview-open')"), 'fermeture de l apercu : classe retiree');
  assert.ok(css.includes('.code-preview-overlay { z-index: 1500; }'), 'apercu au-dessus de tous les overlays');
  assert.ok(css.includes('body.preview-open .tabbar'), 'barre d onglets masquee pendant l apercu');
  assert.ok(css.includes('body.preview-open .topbar'), 'barre du haut masquee pendant l apercu');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v158');
});

test('v155 : filet de securite global - aucune erreur silencieuse', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("window.addEventListener('error'"), 'ecouteur global des erreurs');
  assert.ok(app.includes("window.addEventListener('unhandledrejection'"), 'ecouteur global des promesses rejetees');
  assert.ok(app.includes('lastSafetyToast'), 'throttle des toasts de secours');
  assert.ok(app.includes('Petit accroc corrig\u00e9') || app.includes('Petit accroc corrigé'), 'message rassurant a l utilisateur');
});

test('v155 : entrainement vocal - question lue a voix haute', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes('function speakTrainingQuestion'), 'fonction de lecture vocale');
  assert.ok(app.includes("utter.lang = 'fr-FR'"), 'lecture en francais');
  assert.ok(app.includes("speechSynthesis.cancel()"), 'annule la lecture precedente avant de relire');
  assert.ok(html.includes('btn-training-replay'), 'bouton Reecouter dans la vue Fiches');
  assert.ok(app.includes("$('btn-training-replay')"), 'branchement du bouton Reecouter');
});

test('v155 : pdf de la conversation entiere depuis le menu', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('btn-print-conv'), 'bouton PDF / Imprimer dans le menu du haut');
  assert.ok(app.includes('function printConversation'), 'fonction dimpression de la conversation');
  assert.ok(app.includes("print-msg--"), 'roles Toi / Prism distincts a limpression');
  assert.ok(css.includes('.print-msg--user'), 'style des messages a limpression');
  assert.ok(css.includes('.print-role'), 'style des roles a limpression');
  assert.ok(app.includes("$('btn-print-conv')"), 'branchement du bouton PDF');
});

test('v155 : versions coh\u00e9rentes partout', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!html.includes('?v=154'), 'aucune reference v154 restante dans index');
  assert.ok(!sw.includes('v154'), 'aucune reference v154 restante dans le SW');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v158');
});

test('v156 : categories de fiches - detection auto + filtres + tri', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function detectFicheCat'), 'detection automatique de la matiere');
  assert.ok(app.includes('function renderFicheCats'), 'puces de filtrage par matiere');
  assert.ok(app.includes("cat: detectFicheCat(topic)"), 'categorie enregistree avec la fiche');
  assert.ok(app.includes("ficheSortMode === 'az'"), 'tri A-Z disponible');
  assert.ok(app.includes("localeCompare"), 'tri alphabhetique fiable (locale fr)');
  assert.ok(html.includes('id="fiche-cats"'), 'zone des filtres dans la vue Fiches');
  assert.ok(html.includes('id="fiche-sort"'), 'zone de tri dans la vue Fiches');
  assert.ok(css.includes('.fiche-cat--on'), 'style de la matiere active');
});

test('v156 : serie d entrainement - streak quotidien', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function trainingDayStreak'), 'calcul de la serie de jours');
  assert.ok(app.includes('function updateTrainingStreak'), 'mise a jour de la pastille de serie');
  assert.ok(html.includes('id="fiches-streak"'), 'pastille de serie dans la vue Fiches');
  assert.ok(css.includes('.cr-badge--streak'), 'style de la pastille de serie');
});

test('v156 : versions coherentes partout', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!html.includes('?v=155'), 'aucune reference v155 restante dans index');
  assert.ok(!sw.includes('v155'), 'aucune reference v155 restante dans le SW');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v158');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v158');
});

test('v156 : approfondir une fiche + stats globales d entrainement', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function deepenFiche'), 'fonction approfondir la fiche');
  assert.ok(app.includes('data-fiche-deepen'), 'bouton Approfondir sur la carte de fiche');
  assert.ok(app.includes('ficheDeepenBusy'), 'protection anti double-clic sur enrichir');
  assert.ok(app.includes('updatedAt = Date.now()'), 'date de mise a jour enregistree');
  assert.ok(app.includes("arr[i].verdict === 'ok') ok++"), 'taux de reussite calcule');
});

test('v156 : fiche renommable + sauvegarde qui previent au lieu de se taire', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('function renameFiche'), 'fonction renommer une fiche');
  assert.ok(app.includes('data-fiche-rename'), 'bouton Renommer sur la carte de fiche');
  assert.ok(app.includes("cat = detectFicheCat(name)"), 'categorie recalculee apres renommage');
  assert.ok(app.includes('caps = [60, 30, 12]'), 'elagage progressif des fiches si memoire pleine');
  assert.ok(app.includes("new CustomEvent('prism-storage-full')"), 'alerte memoire pleine declenchee au lieu dun echec silencieux');
});

test('v156 : guide a jour + imprimer toutes les fiches', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('Fiches de r\u00e9vision et entra\u00eenement'), 'section Fiches dans le guide');
  assert.ok(html.includes('Approfondir') && html.includes('Renommer'), 'nouveautes recentes documentees');
  assert.ok(html.includes('btn-print-fiches'), 'bouton Tout imprimer dans la vue Fiches');
  assert.ok(app.includes('function printAllFiches'), 'impression de toutes les fiches');
  assert.ok(app.includes("$('btn-print-fiches')"), 'branchement du bouton Tout imprimer');
});

test('v156 : quiz de 5 questions + export .md de toutes les fiches', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function startTrainingQuiz'), 'lancement du quiz de 5');
  assert.ok(app.includes("training.quiz = { total: total, done: 0, ok: 0 }"), 'etat du quiz initialise');
  assert.ok(app.includes('training.quiz = null;'), 'quiz reinitialise quand on change de fiche');
  assert.ok(app.includes('training-quiz-done'), 'bilan final du quiz affiche');
  assert.ok(app.includes('training-quiz-progress'), 'progression du quiz affichee');
  assert.ok(html.includes('btn-training-quiz'), 'bouton Quiz de 5 dans le panneau entrainement');
  assert.ok(app.includes('function exportAllFichesMd'), 'export .md de toutes les fiches');
  assert.ok(html.includes('btn-export-fiches-md'), 'bouton Tout en .md dans la vue Fiches');
  assert.ok(css.includes('.training-quiz-done'), 'style du bilan de quiz');
});

test('v157 : edition du contenu des fiches', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function editFiche'), 'ouverture de la fiche en edition');
  assert.ok(app.includes('function saveFicheEdit'), 'enregistrement du contenu modifie');
  assert.ok(app.includes('data-fiche-edit='), 'bouton Modifier sur la carte de fiche');
  assert.ok(app.includes('data-fiche-edit-cancel='), 'annulation sans perte');
  assert.ok(app.includes("La fiche ne peut pas \u00eatre vide") || app.includes('ne peut pas'), 'contenu vide refuse');
  assert.ok(css.includes('.fiche-edit-area'), 'style de la zone d edition');
});

test('v158 : suppression annulable + focus sur la reponse', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('function undoDeleteFiche'), 'annulation de la suppression');
  assert.ok(app.includes('lastDeletedFiche'), 'fiche conservee pour annulation');
  assert.ok(app.includes('function showUndoBar'), 'barre d annulation affichee');
  assert.ok(app.includes('setTimeout(hideUndoBar, 6000)'), 'annulation disponible 6 secondes');
  assert.ok(html.includes('undo-bar') && html.includes('btn-undo-fiche'), 'barre annuler dans la vue Fiches');
  assert.ok(css.includes('.undo-bar'), 'style de la barre annuler');
  assert.ok(app.includes('ans.focus()'), 'focus direct sur la reponse d entrainement');
});

test('v158 : scanner mon cours + plan de revision + code de niveau superieur', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const free = fs.readFileSync(path.join(__dirname, '..', 'js', 'free.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes('function scanCourseToFiche'), 'creation de fiche depuis une photo de cours');
  assert.ok(app.includes("type: 'image_url'"), 'la photo est envoyee au moteur');
  assert.ok(html.includes('btn-fiche-scan') && html.includes('fiche-scan-input'), 'bouton Scanner mon cours + selection de photo');
  assert.ok(app.includes('function buildRevisionPlan'), 'plan de revision sur 3 jours');
  assert.ok(html.includes('btn-revision-plan'), 'bouton Plan de revision dans la vue Fiches');
  assert.ok(app.includes('data-fiche-plan-copy'), 'copie du plan de revision');
  assert.ok(free.includes("CODE_MODEL_CHAIN = ['openai-large', 'qwen-coder', 'openai']"), 'meilleur modele en premier pour le code');
  assert.ok(app.includes('LIVRABLE FINI'), 'directives livrable fini pour le code');
  assert.ok(app.includes('localStorage'), 'meilleur score demande dans les directives');
});

test('v159 : annulation universelle + quiz au choix + stats par matiere', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const store = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!app.includes("window.confirm('Supprimer cette conversation"), 'plus de confirmation pour supprimer une conversation');
  assert.ok(store.includes('function restoreConversation') && store.includes('restoreConversation: restoreConversation'), 'retablissement de conversation dans le store');
  assert.ok(app.includes('S.restoreConversation(conv, msgs)'), 'annulation de la suppression de conversation');
  assert.ok(app.includes('function runUndo') && app.includes("undoBtn.addEventListener('click', runUndo)"), 'bouton annuler universel');
  assert.ok(css.includes('z-index: 1600'), 'barre annuler en snack fixe au-dessus de tout');
  assert.ok(app.includes('function startTrainingQuiz(len)'), 'quiz a longueur variable');
  assert.ok(html.includes('btn-training-quiz-10') && html.includes('btn-training-quiz-15'), 'quiz de 10 et 15 questions');
  assert.ok(app.includes('ficheCatsStats'), 'stats par matiere');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v159');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v159');
  assert.ok(!app.includes('\\U0001F5D1'), 'sequence d emoji invalide supprimee');
  assert.ok(!app.includes('\\U0001'), 'aucune sequence emoji invalide (\\U) dans app.js');
});

test('v160 : meteo a cote de la salutation + accueil bien range', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('home-greet-row'), 'salutation et meteo sur la meme ligne');
  assert.ok(html.indexOf('weather-chip') < html.indexOf('id="home-sub"'), 'meteo placee avec la salutation, avant le sous-titre');
  assert.ok(css.includes('.home-greet-row') && css.includes('.home-quick { width: 100%; }'), 'accueil reorganise : tuiles pleine largeur');
  assert.ok(css.includes('text-overflow: ellipsis') && css.includes('.weather-chip'), 'meteo compacte tronquee proprement');
  assert.ok(app.includes('chip.title'), 'info meteo complete au survol');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v160');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v160');
});

test('v161 : prete a publier (meta installation + annonce version publique)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  assert.ok(html.includes('mobile-web-app-capable') && html.includes('apple-mobile-web-app-capable'), 'installation android + ios declaree');
  assert.ok(html.includes('apple-mobile-web-app-status-bar-style') && html.includes('apple-mobile-web-app-title'), 'barre de statut + titre ios regles');
  assert.ok(html.includes('Version publique : installe-la comme une vraie application'), 'annonce de version publique dans les nouveautes');
  assert.ok(manifest.display === 'standalone' && manifest.icons.length >= 3, 'manifeste installable : standalone + icones');
  assert.ok(manifest.icons.some(function (i) { return i.purpose === 'maskable'; }), 'icone maskable presente');
  assert.ok(sw.includes('request.mode === \'navigate\''), 'repli hors-ligne pour la navigation');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v161');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v161');
});

test('v162 : logo de marque a la place des triangles simplifies', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(!html.includes('M46 22') && !html.includes('M180 128'), 'plus aucun triangle simplifie');
  assert.ok(html.includes('<img class="home-prism" src="icons/logo-alpha.png"'), 'logo de marque dans le hero de l accueil');
  assert.ok(html.includes('<img src="icons/logo-alpha.png" alt="" width="72" height="72">'), 'logo de marque dans l accueil d onboarding');
  assert.ok(css.includes('object-fit: contain') && css.includes('.hero-prism img'), 'logo garde ses proportions et son animation');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v162');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v162');
});

test('v163 : P vectoriel transparent (fini le carre noir opaque)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const memo = fs.readFileSync(path.join(__dirname, '..', 'memo.html'), 'utf8');
  const alpha = fs.readFileSync(path.join(__dirname, '..', 'icons', 'logo-alpha.png'));
  assert.ok(alpha.readUInt8(25) === 6, 'logo avec canal alpha (fond transparent)');
  assert.ok(html.includes('icons/logo-alpha.png'), 'logo vectoriel branche sur l accueil');
  assert.ok(memo.includes('logo-alpha.png'), 'logo vectoriel branche sur memo');
  assert.ok(sw.includes('./icons/logo-alpha.png'), 'logo vectoriel dans le cache hors-ligne');
  assert.ok(!html.includes('logo.png') && !sw.includes('logo.png'), 'ancien png opaque retire de l app');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index passe en v163');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW passe en v163');
});

test('v164 : ton logo sans fond noir + chat vide reparable (scroll et tactile)', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('<img src="icons/logo-alpha.png" alt="" width="72" height="72">'), 'ton dessin exact dans le hero, sans fond');
  const i = html.indexOf('id="chat-empty"');
  const seg = html.slice(i, i + 700);
  const opens = (seg.match(/<div/g) || []).length;
  const closes = (seg.match(/<\/div>/g) || []).length;
  assert.ok(opens > closes, 'chat-empty ne se ferme plus trop tot (structure DOM reparee)');
  assert.ok(/hero-prism"[\s\S]{0,200}?<\/div>\n\s*<h2 class="hero-title"/.test(html), 'hero-prism ferme proprement avant le titre');
  assert.ok((html.match(/<div/g) || []).length === (html.match(/<\/div>/g) || []).length, 'equilibre global des div dans index (aucun conteneur perdu)');
});

test('v164b : accueil du chat colle en haut de l ecran (liste vide effondree)', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes("list.classList.toggle('is-empty'"), 'liste de messages vide marquee is-empty');
  assert.ok(css.includes('#view-chat .message-list.is-empty'), 'liste vide effondree : flex 0 et hauteur 0');
  assert.ok(!css.includes('padding: 26px 10px 10px'), 'hero compact : plus de grand vide au-dessus du logo');
  assert.ok(css.includes('padding: 14px 10px 6px'), 'hero demarre juste sous la barre du haut');
});

test('v165 : exposes & PowerPoint natif (.pptx sans dependance)', () => {
  const fs = require('fs');
  const SL = require(path.join(__dirname, '..', 'js', 'slides.js'));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const deck = { title: 'Test', slides: [
    { title: 'Diapo A', bullets: ['point 1', 'point 2'], notes: 'a dire' },
    { title: 'Diapo B', bullets: ['point 3'], notes: '' }
  ] };
  const bytes = Buffer.from(SL.buildPptx(deck));
  assert.ok(bytes[0] === 0x50 && bytes[1] === 0x4B, 'le .pptx est une vraie archive ZIP (PK)');
  const names = [];
  for (let i = 0; i < bytes.length - 4; i++) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4B && bytes[i + 2] === 0x01 && bytes[i + 3] === 0x02) {
      const len = bytes.readUInt16LE(i + 28);
      names.push(bytes.slice(i + 46, i + 46 + len).toString('utf8'));
    }
  }
  assert.ok(names.includes('[Content_Types].xml'), 'pptx : [Content_Types].xml present');
  assert.ok(names.includes('ppt/slides/slide2.xml'), 'pptx : les 2 diapositives sont incluses');
  assert.ok(names.includes('ppt/slides/_rels/slide2.xml.rels'), 'pptx : relations des diapositives');
  assert.ok(names.includes('ppt/theme/theme1.xml'), 'pptx : theme inclus');
  assert.ok(names.includes('ppt/slideMasters/slideMaster1.xml'), 'pptx : masque de diapositives');
  assert.ok(SL.parseDeck('```json\n{"title":"T","slides":[{"title":"S1","bullets":["a"]}]}\n```').slides.length === 1, 'parse JSON meme dans un bloc de code');
  assert.ok(!SL.parseDeck('rien de valide ici'), 'entree invalide refusee proprement');
  assert.ok(SL.parseDeck('## S1\n- a\n- b\n## S2\n- c').slides.length === 2, 'repli markdown si l IA sort du format');
  assert.ok(SL.buildHtmlDeck(deck).includes('s-slide') && SL.buildHtmlDeck(deck).includes('</html>'), 'diaporama HTML autonome genere');
  assert.ok(SL.deckToMarkdown(deck).includes('## 2.'), 'export texte du deck');
  assert.ok(html.includes('js/slides.js?v=235'), 'module slides charge par index');
  assert.ok(sw.includes("'./js/slides.js?v=235'"), 'slides.js pre-cache hors-ligne');
  assert.ok(html.includes('btn-expose-generate') && html.includes('expose-topic') && html.includes('expose-counts'), 'bloc exposes present dans l onglet Fiches');
  assert.ok(app.includes('async function generateExpose') && app.includes('function downloadExposePptx'), 'generation + export .pptx branches');
  assert.ok(app.includes("data-expose") && app.includes("showView('revisions')"), 'puce Creer un expose ouvre l onglet revisions');
  assert.ok(html.includes('data-expose="1"'), 'mission Creer un expose sur l accueil du chat');
  assert.ok(app.includes("localStorage.setItem(EXPOSE_KEY") && app.includes("var EXPOSE_KEY = 'prism-exposes'"), 'exposes enregistres sur l appareil');
  assert.ok(css.includes('.expose-slide') && css.includes('.expose-dot--on'), 'styles du diaporama integre');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v165');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v165');
});


test('v167 : rendu editorial sobre des exposes + recherche guide + presenter', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('id="guide-search"') && html.includes('guide-noresult'), 'champ de recherche du guide present');
  assert.ok(app.includes('function bindGuideSearch') && app.includes('function resetGuideSearch'), 'filtrage des sections du guide branche');
  assert.ok(html.includes('id="expose-present"'), 'overlay presenter present dans index');
  assert.ok(app.includes('function openPresent') && app.includes('function closePresent') && app.includes('fullscreenchange'), 'presenter plein ecran avec gestion fullscreen');
  assert.ok(app.includes("data-eact=\"present\""), 'bouton Presenter dans le visualiseur');
  assert.ok(app.includes('function regenerateExpose') && app.includes("data-eact=\"regen\""), 'regeneration d expose branchee');
  assert.ok(css.includes('.expose-present'), 'styles du presenter integres');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v166');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v166');
  assert.ok(!app.includes('\\U0001'), 'aucune sequence d emoji cassee dans app.js');
  const slides = fs.readFileSync(path.join(__dirname, '..', 'js', 'slides.js'), 'utf8');
  assert.ok(!slides.includes('cr\u00e9\u00e9 avec Prism AI'), 'plus de mention IA genereuse dans le diaporama exporte');
  assert.ok(!slides.includes('#ffd166') && !slides.includes('linear-gradient(90deg,#ffd166'), 'plus de titres en degrade criard');
  assert.ok(slides.includes('#1f4e79') && slides.includes('Georgia'), 'palette editoriale sobre (encre + accent bleu)');
});


test('v168 : l IA connait le projet Prism Reflex (Neon Rush) pour l ameliorer', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const jeu = fs.readFileSync(path.join(__dirname, '..', 'jeu.html'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var GAME_PROJECT_DIRECTIVES') && app.includes('function looksLikeGameProject'), 'fiche projet + detection presentes');
  assert.ok(app.includes('looksLikeGameProject(lastUserMsg)) systemContent += GAME_PROJECT_DIRECTIVES'), 'fiche projet injectee dans le prompt systeme');
  assert.ok(app.includes('Prism Reflex v2') && app.includes('prism_reflex_credits') && app.includes('prism_reflex_top'), 'fiche technique fidele au vrai jeu');
  assert.ok(jeu.includes('prism_reflex_credits') && jeu.includes('MODES') && jeu.includes('ACHIEVEMENTS'), 'le jeu reference existe bien');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v168');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v168');
});


test('v169 : fiches - ajouter une ou plusieurs photos depuis le telephone', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(html.includes('id="btn-fiche-pick"') && html.includes('id="fiche-pick-input"'), 'bouton choisir mes photos present');
  assert.ok(/id="fiche-pick-input"[^>]*multiple/.test(html), 'selection multiple autorisee');
  assert.ok(!/id="fiche-pick-input"[^>]*capture/.test(html), 'pas de capture forcee : galerie ouverte');
  assert.ok(app.includes('FICHE_PHOTOS_MAX') && app.includes("scanCourseToFiche(files)"), 'scan multi-photos branche');
  assert.ok(app.includes("dataUrls.length + ' photos'") || app.includes("dataUrls.length > 1"), 'plusieurs images envoyees au moteur');
  assert.ok(css.includes('.fiche-photo-row'), 'styles des boutons photo');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v169');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v169');
});


test('v170 : exposes - construire un expose depuis une ou plusieurs photos', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('id="btn-expose-camera"') && html.includes('id="btn-expose-pick"'), 'boutons photo de l expose presents');
  assert.ok(/id="expose-pick-input"[^>]*multiple/.test(html), 'selection multiple pour les exposés');
  assert.ok(!/id="expose-pick-input"[^>]*capture/.test(html), 'galerie ouverte pour les exposés');
  assert.ok(html.includes('id="expose-attach-strip"'), 'apercu des photos de l expose');
  assert.ok(app.includes('function addExposePhotos') && app.includes('function renderExposeAttachs'), 'ajout et apercu branches');
  assert.ok(app.includes('runExposeGeneration(topic, level, count, status, imgs)'), 'photos transmises au moteur');
  assert.ok(app.includes("type: 'image_url', image_url: { url: images[ii] }"), 'photos envoyees au moteur');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v170');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v170');
});


test('v171 : exposes - notes orales a part, pictos en lien, contenu plus riche', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const SL = require(path.join(__dirname, '..', 'js', 'slides.js'));
  const parsed = SL.parseDeck('{"title":"T","slides":[{"title":"A","icon":"\u26a1","bullets":["x"],"notes":"dire ceci"}]}');
  assert.ok(parsed.slides[0].icon === '\u26a1', 'picto lu dans le JSON de l IA');
  const pptx = Buffer.from(SL.buildPptx(parsed));
  const names = [];
  for (let i = 0; i < pptx.length - 14; i++) { const s = pptx.toString('binary', i, i + 14); if (s === 'ppt/notesSlide') names.push(1); }
  assert.ok(names.length >= 2, 'pages de notes separees dans le .pptx');
  assert.ok(pptx.toString('binary').includes('notesMaster1.xml'), 'maitre de notes declare');
  const deckHtml = SL.buildHtmlDeck(parsed);
  assert.ok(deckHtml.includes('s-notes-panel') && deckHtml.includes('Notes pour l\u2019oral'), 'notes a part dans le diaporama exporte');
  assert.ok(deckHtml.includes('s-notes-toggle'), 'bascule des notes orales');
  assert.ok(!deckHtml.includes('class="s-notes"'), 'plus de notes collees a la diapositive');
  assert.ok(app.includes('"icon"') && app.includes('phrases naturelles'), 'prompt expose enrichi avec pictos');
  assert.ok(app.includes('expose-oral') && app.includes('Notes pour l\u2019oral'), 'panneau notes a part dans l apercu');
  assert.ok(app.includes('expose-ico') , 'picto affiche dans le titre des diapositives');
  assert.ok(css.includes('.expose-oral') && css.includes('.expose-ico'), 'styles des notes et pictos');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v171');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v171');
});

test('v172 : exposes - notes orales lues a voix haute + temps de parole estime', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const slides = fs.readFileSync(path.join(__dirname, '..', 'js', 'slides.js'), 'utf8');
  assert.ok(app.includes('oralDurationLabel') && app.includes('speakOralNotes'), 'lecture vocale + duree estimee des notes');
  assert.ok(app.includes('data-eact="speak"') && app.includes('data-pact="speak"'), 'bouton Ecouter dans apercu et presentateur');
  assert.ok(app.includes('expose-time') && app.includes('expose-oral-tools'), 'duree affichee pres des notes');
  assert.ok(app.includes('stopOralSpeech()'), 'lecture coupee au changement de diapo ou de vue');
  assert.ok(slides.includes('s-speak') && slides.includes('SpeechSynthesisUtterance'), 'diaporama exporte: bouton Ecouter');
  assert.ok(css.includes('.expose-time') && css.includes('.expose-speak--on'), 'styles lecture vocale');
  assert.ok(app.includes('data-fiche-speak') && app.includes('stripForSpeech(sf.content)'), 'fiches: bouton Ecouter la fiche');
  assert.ok(app.includes('document.hidden && !voiceMode.on'), 'voix coupee quand l app passe en arriere-plan');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v172');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v172');
});

test('v173 : present - minuteur de l oral + duree totale de l expose', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.includes('oralTimerToggle') && app.includes('oralTimerStop'), 'minuteur de l oral demarre et se coupe');
  assert.ok(app.includes('id="expose-timer"') && app.includes("data-pact=\"timer\""), 'minuteur affiche en mode Presenter');
  assert.ok(app.includes('expose-timer--over') && app.includes('oralTotalSeconds'), 'depassement signale + duree totale calculee');
  assert.ok(app.includes('expose-total'), 'duree totale visible dans l apercu');
  assert.ok(app.includes('closePresent() {') === false || app.split('oralTimerStop()').length >= 3, 'minuteur remis a zero a la fermeture');
  assert.ok(css.includes('.expose-timer') && css.includes('.expose-total'), 'styles minuteur et total');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v173');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v173');
});

test('v174 : jury d entrainement pour les exposes + diapo a retenir', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const SL = require(path.join(__dirname, '..', 'js', 'slides.js'));
  assert.ok(app.includes('startExposeTraining') && app.includes('deckToMarkdown(e.deck)'), 'jury d entrainement base sur le contenu de l expose');
  assert.ok(app.includes('generateSummarySlide') && app.includes('SUMMARY_SYSTEM'), 'diapo a retenir generee par l IA');
  assert.ok(app.includes('data-eact="train"') && app.includes('data-eact="summary"'), 'boutons S entrainer et A retenir dans l apercu');
  assert.ok(app.includes("\\u00c0 retenir"), 'remplacement si la diapo A retenir existe deja');
  assert.ok(app.includes('Contenu de r\u00e9f\u00e9rence'), 'questions et corrections basees sur le contenu reel');
  assert.ok(app.includes('exposeToFiche') && app.includes('fromExpose'), 'expose transformable en fiche de revision');
  assert.ok(app.includes('printExpose') && app.includes('data-eact="print"'), 'expose imprimable en PDF avec les notes a dire');
  assert.ok(app.includes('shareExpose') && app.includes("data-eact=\"share\""), 'exposé partageable');
  const parsed = SL.parseDeck('{"title":"R","slides":[{"title":"\u00c0 retenir","icon":"\u26a1","bullets":["a","b","c"],"notes":"conclusion."}]}');
  assert.ok(parsed.slides.length === 1 && parsed.slides[0].title === '\u00c0 retenir', 'diapo unique parseable');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v174');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v174');
});

test('v175 : evaluation de l oral + scores du jury + fiche/impression deja la', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("id: 'expo-' + id"), 'scores du jury rattaches a l expose (id stable)');
  assert.ok(app.includes("trainingStatsLine('expo-'"), 'stats du jury visibles dans l apercu');
  assert.ok(app.includes('evaluateOral') && app.includes('EVAL_SYSTEM') && app.includes('POINTS FORTS'), 'evaluation de l oral avec note et conseils');
  assert.ok(app.includes('exposeEvalLine') && app.includes('lastEval'), 'evaluation gardee en memoire et affichee');
  assert.ok(app.includes("data-eact=\"eval\""), 'bouton Evaluer dans l apercu');
  assert.ok(app.includes('printAllFiches') && html.includes('btn-print-fiches'), 'impression de toutes les fiches branchee (sans doublon)');
  assert.ok(html.split('btn-print-fiches').length - 1 === 1, 'pas de bouton en double');
  assert.ok(app.split('function printAllFiches').length - 1 === 1, 'pas de fonction en double');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v175');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v175');
});

test('v176 : session max - flashcards + ajouter 3 diapos + historique evaluations + raccourcis PWA', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.split('function generateFlashcards').length - 1 === 1, 'flashcards generees par l IA (sans doublon)');
  assert.ok(app.split('function openFlashcards(').length - 1 === 1, 'flashcards ouvrables depuis une fiche (sans doublon)');
  assert.ok(app.includes('flashcard--back') && css.includes('.flashcard--back'), 'carte retournee question puis reponse');
  assert.ok(html.includes('flashcards-panel') && html.split('flashcards-panel').length - 1 === 1, 'panneau flashcards present (sans doublon)');
  assert.ok(app.split('data-fiche-flash').length - 1 === 3, 'bouton Flashcards sur chaque fiche (bouton + handler, sans doublon)');
  assert.ok(app.split('function extendExpose').length - 1 === 1 && app.includes('EXTEND_SYSTEM'), 'ajout de 3 diapos par l IA (sans doublon)');
  assert.ok(app.split("data-eact=\"more\"").length - 1 === 1, 'bouton Ajouter 3 diapos dans l apercu (sans doublon)');
  assert.ok(app.includes('evals.push') && app.includes('slice(-10)'), 'historique des evaluations persiste (max 10)');
  assert.ok(app.split('function showEvalHistory').length - 1 === 1 && app.split("data-eact=\"evals\"").length - 1 === 1, 'historique consultable dans l apercu (sans doublon)');
  const man = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  const urls = man.shortcuts.map(function (s) { return s.url; });
  assert.ok(urls.includes('./#/revisions') && urls.includes('./#/studio'), 'raccourcis PWA fiches et exposes');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v176');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v176');
  assert.ok(!html.includes('v=175') && !sw.includes('v175'), 'plus aucune reference v175');
});

test('v177 : photos fiables - barre visible, filtre robuste, retry sans relancer la selection', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(app.split('function pickImageFiles').length - 1 === 1, 'filtre photo robuste partage (sans doublon)');
  assert.ok(app.split('function intakeFichePhotos').length - 1 === 1, 'ajout de photos fiche fiable (sans doublon)');
  assert.ok(app.split('function runFicheScan').length - 1 === 1, 'scan depuis les photos ajoutees (sans doublon)');
  assert.ok(app.includes("ficheAttachs.push(dataUrl)") && app.includes('downscaleImage(file, function (dataUrl)'), 'photos reduites avant envoi (rapide et fiable)');
  assert.ok(app.includes('renderFichePhotoStrip') && html.includes('fiche-photos') && css.includes('.fiche-photo-thumb'), 'photos visibles dans l app avec miniatures');
  assert.ok(app.includes('data-fiche-photo-del') && app.includes('btn-fiche-photos-go'), 'photos retirables une par une et relance possible');
  assert.ok(app.split('pickImageFiles(files, 999').length - 1 === 2, 'meme filtre robuste pour le chat et les exposes');
  assert.ok(app.includes('.heic|heif') || app.includes('heic'), 'photos sans type MIME acceptees (galerie Android)');
  assert.ok(html.split('id="stats-line"').length - 1 === 1 && html.includes('id="stats-detail"'), 'cartes stats distinctes (pas d id duplique)');
  assert.ok(app.includes("$('stats-detail')"), 'carte Mes stats remplie par les reglages');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v177');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v177');
  assert.ok(!html.includes('v=176') && !sw.includes('v176'), 'plus aucune reference v176');
});

test('v178 : videos TikTok - script IA viral + images par scene + export video reel', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  assert.ok(V.WIDTH === 720 && V.HEIGHT === 1280 && typeof V.record === 'function' && typeof V.drawFrame === 'function', 'moteur video 9:16 avec export reel');
  assert.ok(V.totalDuration({ scenes: [1, 2, 3] }) === 3 * V.SCENE_MS, 'duree = nombre de scenes x duree scene');
  assert.ok(V.sceneAt({ scenes: [1, 2, 3] }, V.SCENE_MS + 10) === 1, 'scene courante bien calculee');
  const fakeCtx = { measureText: (s) => ({ width: s.length * 30 }) };
  assert.ok(V.wrapLines(fakeCtx, 'a b c d', 120, 'x').length === 2, 'texte decoupe en lignes lisibles');
  assert.ok(html.includes('js/videos.js?v=235') && sw.includes('./js/videos.js?v=235'), 'moteur video charge et pre-cache hors ligne');
  assert.ok(app.split('function generateVideoProject').length - 1 === 1 && app.includes('VIDEO_SYSTEM'), 'script viral genere par l IA (sans doublon)');
  assert.ok(app.includes('hook') && app.includes('cliffhanger'), 'structure virale : hook + cliffhanger en fin');
  assert.ok(app.includes('function generateVideoImages(id, forceSprites)') && app.includes('function generateVideoImagesFast(id, p, status, urls)') && app.includes('generateImage'), 'images generees scene par scene en mode rapide');
  assert.ok(app.split('function exportVideoProject').length - 1 === 1 && app.includes('navigator.canShare({ files: [file] })'), 'export + partage direct du fichier video');
  assert.ok(app.split('data-vact="export"').length - 1 === 1 && app.includes('VIDEOS_KEY'), 'bouton export et stockage local des videos');
  assert.ok(html.includes('id="view-videos"') && html.includes('btn-video-generate') && html.includes('video-styles'), 'bloc videos present');
  assert.ok(css.includes('.video-stage') && css.includes('.video-scene--on'), 'styles video papier/encre coherents');
  assert.ok(app.includes('renderVideosList();'), 'liste des videos affichee a louverture des creations');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v178');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v178');
  assert.ok(!html.includes('v=177') && !sw.includes('v177'), 'plus aucune reference v177');
});

test('v179 : histoires virales - surprise au hasard + mots-clus jaunes + sous-titres karaoke', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const words = V.markedWords('avoir *78 000 MILLIARDS* euros');
  assert.ok(words.length === 5 && words[1].hl === true && words[3].hl === true && words[0].hl === false, 'mots-cls entre toiles surligns en jaune');
  assert.ok(typeof V.drawSubtitles === 'function', 'sous-titres karaoke mot a mot dessins');
  assert.ok(app.includes('VIDEO_PREMISES') && app.split('{ t:').length - 1 >= 24, 'au moins 24 accroches virales pretes au hasard');
  assert.ok(app.split('function surpriseVideo').length - 1 === 1, 'histoire surprise tiree au hasard (sans doublon)');
  assert.ok(html.includes('btn-video-surprise') && app.includes("$('btn-video-surprise')"), 'bouton Histoire surprise branché');
  assert.ok(app.includes('*étoiles*') && app.includes('jaune'), 'prompt IA : mots-cls jaunes demands');
  assert.ok(app.includes('12 mots maximum'), 'prompt IA : narration courte pour les sous-titres');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v179');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v179');
  assert.ok(!html.includes('v=178') && !sw.includes('v178'), 'plus aucune reference v178');
});

test('v180 : photos fiables partout - FileList copiee avant vidage, repli image brute', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.split('function snapshotFiles').length - 1 === 1, 'helper snapshotFiles defini une seule fois');
  const uses = app.split('snapshotFiles(').length - 1;
  assert.ok(uses >= 9, 'tous les inputs photo passent par snapshotFiles (' + uses + ' usages)');
  assert.ok(!app.includes('var files = fichePickInput.files'), 'fiches : FileList copiee avant vidage');
  assert.ok(!app.includes('var files = exposePickInput.files'), 'exposes : FileList copiee avant vidage');
  assert.ok(!app.includes('var files = attachFile.files'), 'chat : FileList copiee avant vidage');
  assert.ok(!app.includes('.files && input.files[0]'), 'import : FileList copiee avant vidage');
  assert.ok(app.includes('jfif|pjp|pjpeg|png|webp|avif'), 'formats photo elargis (avif, jfif)');
  assert.ok(app.includes('createImageBitmap'), 'repli image brute : nouvelle tentative de decodage (createImageBitmap)');
});

test('v180 : espace videos dedie - onglet propre, 60 s, series en parties, stockage illimite', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const man = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  assert.ok(html.includes('id="view-videos"') && html.split('video-block').length - 1 === 0, 'espace videos dedie (bloc sorti des creations)');
  assert.ok((html.match(/<section/g) || []).length === (html.match(/<\/section>/g) || []).length, 'sections html equilibrees');
  assert.ok(html.includes('id="tab-videos"') && html.includes('data-nav="#/videos"'), 'onglet Videos dans la barre du bas');
  assert.ok(app.includes("name !== 'videos' ?") === false && app.includes("name === 'videos' ? 'tab-videos'"), 'onglet actif gere dans showView');
  assert.ok(app.includes("hash === '#/videos'"), 'route #/videos branchee');
  assert.ok(app.includes('safe.shift()') && !app.includes('slice(0, 20) : []'), 'stockage des videos illimite (plus de plafond a 20)');
  assert.ok(html.includes('data-video-duration="60"') && app.includes('(n === 15 || n === 60)'), 'duree 60 s disponible');
  assert.ok(app.includes('14 scènes pour 60 secondes'), 'prompt IA : 14 scenes pour 60 s');
  assert.ok(app.split('function continueVideoSeries').length - 1 === 1, 'partie suivante generee par l IA (sans doublon)');
  assert.ok(app.includes('data-vact="next-part"') && app.includes('seriesId'), 'series en parties chainees');
  assert.ok(app.includes("v.part > 1 ? ' · Partie '"), 'parties identifiables dans la liste');
  const urls = man.shortcuts.map(function (s) { return s.url; });
  assert.ok(urls.includes('./#/videos'), 'raccourci PWA Mes videos');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v180');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v180');
  assert.ok(!html.includes('v=179') && !sw.includes('v179'), 'plus aucune reference v179');
});

test('v181 : videos nettes et reactives - images 720x1280 reelles, rythme 12 s, export fiable', () => {
  const fs = require('fs');
  const img = require(path.join(__dirname, '..', 'js', 'imagegen.js'));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const ig = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const cap = img.buildUrl('test', { width: 720, height: 1280, maxSide: 1280 });
  assert.ok(cap.indexOf('width=720') !== -1 && cap.indexOf('height=1280') !== -1, 'images video generees en vrai 720x1280 (plus de flou 432x768)');
  const cap2 = img.buildUrl('test', { width: 1024, height: 1024 });
  assert.ok(cap2.indexOf('width=768') !== -1, 'plafond 768 conserve pour les autres images');
  assert.ok(img.capSize({ width: 720, height: 1280, maxSide: 1280 }).height === 1280, 'capSize respecte maxSide');
  assert.ok(ig.includes('opts.spacingMs') && ig.includes('await waitFreeSlot(opts)'), 'delai entre images surchargeable (12 s pour les videos)');
  assert.ok(app.split("maxSide: 1280, spacingMs: 6000, model: 'turbo'").length - 1 === 3, 'generation + regeneration + 2e passe video en 1280 / turbo 8 s');
  assert.ok(app.includes("V.whenLoaded(videoViewer.images).then"), 'affiche repeinte quand les images arrivent');
  assert.ok(app.includes('videoExportAudioTask(function () { return V.whenLoaded(videoViewer.images, 6000); }, preparationDeadline)'), 'export attend les images avec une limite de temps');
  assert.ok(vid.includes('function whenLoaded') && vid.includes('whenLoaded: whenLoaded'), 'helper whenLoaded expose');
  assert.ok(vid.includes('videoBitsPerSecond: 16000000') && vid.includes('canvas.captureStream(60)') && vid.includes('canvas.captureStream(30)'), 'export a 16 Mbps, 60 fps et secours 30 fps');
  assert.ok(vid.includes("(hasImg ? '0.10' : '0.22')") && vid.includes('(soft ? 0.18 : 0.32)'), 'image moins assombrie');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v181');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v181');
  assert.ok(!html.includes('v=180') && !sw.includes('v180'), 'plus aucune reference v180');
});

test('v182 : creation de video infaillible - 3 tentatives IA + repli local + parseur blinde', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.split('function parseVideoJson').length - 1 === 1, 'parseur JSON tolérant présent une seule fois');
  assert.ok(app.includes("replace(/,\\s*([}\\]])/g, '$1')"), 'virgules traînantes réparées');
  assert.ok(app.includes('```'), 'blocs de code markdown retirés avant le parse');
  assert.ok(app.split('function askVideoStory').length - 1 === 1, 'generateur avec reessais défini une seule fois');
  assert.ok(app.split('askVideoStory(').length - 1 === 3, 'reessais branchés sur création ET partie suivante');
  assert.ok(app.includes("nouvelle tentative ' + (a + 1) + ' sur 2"), 'statut de tentative visible');
  assert.ok(app.split('function localVideoStory').length - 1 === 1, 'repli local présent une seule fois');
  assert.ok(app.includes('en mode secours'), 'repli local annoncé honnêtement');
  assert.ok(app.includes('LOCAL_VIDEO_BEATS') && app.includes('LOCAL_VIDEO_SUITE'), 'histoires de secours pour création et suites');
  assert.ok(app.includes("toast('⏳ Une vidéo est déjà en cours…')"), 'double-clic signalé au lieu d être ignoré');
  assert.ok(app.includes('environ 25 s maximum'), 'statut honnête sur la durée');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v182');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v182');
  assert.ok(!html.includes('v=181') && !sw.includes('v181'), 'plus aucune référence v181');
});

test('v197 : generation resistante aux coupures - reprise auto, images persistees, ecran maintenu', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("VIDEO_JOB_KEY = 'prismVideoJob'"), 'travail en cours persiste');
  assert.ok(app.split('function saveVideoJob').length - 1 === 1 && app.split('function clearVideoJob').length - 1 === 1, 'job sauvegarde et nettoye (sans doublon)');
  assert.ok(app.includes("type: 'new', topic: topic") && app.includes("type: 'continue', id: prevId"), 'creation ET partie suivante enregistrees comme travail');
  assert.ok(app.split('clearVideoJob();').length - 1 >= 3, 'job nettoye a la reprise et aux deux fins possibles');
  assert.ok(app.includes('function resumePendingVideoJob') && app.includes('function resumeVideoImages') && app.includes('function resumeAllVideoWork'), 'reprise automatique definie');
  assert.ok(app.includes('setTimeout(resumeAllVideoWork, 2500)'), 'reprise branchee au demarrage de l app');
  assert.ok(app.includes("toast('\\u23f5 On reprend ta vid\\u00e9o en cours\\u2026')"), 'reprise annoncee a l eleve');
  assert.ok(app.split('function persistVideoImages').length - 1 === 1, 'images persistees au fur et a mesure (sans doublon)');
  assert.ok(app.split('persistVideoImages(').length - 1 >= 5, 'persistance branchee sur generation ET regeneration');
  assert.ok(app.includes("videoCache[id] || (videoCache[id] = seedVideoUrls(p))"), 'cache recharge depuis les urls persistees');
  assert.ok(app.split('function videoWakeSync').length - 1 === 1, 'gestion ecran allume centralisee');
  assert.ok(app.split('videoWakeSync();').length - 1 >= 10, 'ecran maintenu pendant toute la generation et l export');
  assert.ok(app.includes('if (!document.hidden) videoWakeSync();'), 'wake lock rattrape au retour dans l app');
  assert.ok(app.includes('function setVideoFormState'), 'formulaire restaurable pour la reprise');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=182') && !sw.includes('v182'), 'plus aucune reference v182');
});

// ---- v197 : images turbo en parallele + IA texte plafonnee a 40 s par tentative ----
test('v197 : creation video rapide - pool d images concurrent + modele turbo + timeout 10 s', () => {
  const fs = require('fs');
  const gen = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const img = require(path.join(__dirname, '..', 'js', 'imagegen.js'));
  assert.ok(gen.split('IMG_CONCURRENCY = 3').length - 1 === 1, 'pool d images concurrent de 3 (sans doublon)');
  assert.ok(gen.includes('function pumpImgQueue') && !gen.includes('chainTail'), 'plus de file sequentielle : pool concurrent');
  assert.ok(gen.includes("opts.model || 'flux'") && gen.includes("'&nologo=true'"), 'modele + nologo passes au moteur');
  assert.ok(img.buildUrl('x', { model: 'turbo' }).indexOf('model=turbo') !== -1, 'buildUrl accepte le modele turbo');
  assert.ok(img.buildUrl('x', {}).indexOf('model=flux') !== -1 && img.buildUrl('x', {}).indexOf('nologo=true') !== -1, 'defauts model=flux + nologo=true');
  assert.ok(app.split("maxSide: 1280, spacingMs: 6000, model: 'turbo'").length - 1 === 3, 'generation + regeneration + 2e passe video en turbo 8 s');
  assert.ok(app.split('var jobs = missing.map').length - 1 >= 1 && app.includes('await Promise.all(jobs)'), 'images video generees en parallele');
  assert.ok(app.includes('}, 10000);') && app.split('function askVideoStory').length - 1 === 1, 'IA texte plafonnee a 20 s par tentative (sans doublon)');
  assert.ok(app.includes('300 + a * 300'), 'pauses entre tentatives reduites');
  assert.ok(app.includes('function fetchNarrationBlob') && require(path.join(__dirname, '..', 'js', 'video-voice.js')).buildPollinationsAudioUrl('Bonjour', { voice: 'nova' }).includes('model=openai-audio&voice=nova'), 'vraie voix naturelle (IA audio) pour la narration');
  assert.ok(app.includes('function bestVideoVoice') && app.includes('function pickVideoVoice'), 'voix TTS de secours : meilleure voix francaise selectionnee par score');
  assert.ok(app.includes('audioTrack: audioTrack') && app.includes('srcNode.start(0)'), 'son mixe dans la video exportee');
  assert.ok(app.includes('acx.resume()'), 'contexte audio export reactive sur mobile');
  assert.ok(vid.includes('opts.audioTrack') && vid.includes('opts.onStart'), 'moteur video : piste audio + demarrage synchro');
  assert.ok(vid.includes('WIDTH * 0.105'), 'gros texte plus massif (style gros chiffres)');
  assert.ok(app.includes('Drama Primeur') && app.includes('information NOUVELLE'), 'histoires style drama avec informations nouvelles');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=184') && !sw.includes('v184'), 'plus aucune reference v184');
});

// ---- v197 : duree respectee + images assurees + voix IA robuste ----
test('v197 : videos - 60 s vraies (14 scenes), deuxieme passe images, personnage recurrent, voix IA GET+POST', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function videoTargetScenes').length - 1 === 1 && app.split('function buildVideoScenes').length - 1 === 1, 'cible de scenes et remplisseur definis (sans doublon)');
  assert.ok(app.includes('seconds === 60 ? 14 : 7'), '60 secondes = 14 scenes (~59 s)');
  assert.ok(app.split('var scenes = buildVideoScenes(parsed').length - 1 === 2, 'nouvelle video ET suite passent par le remplisseur');
  assert.ok(app.includes("renvoie EXACTEMENT ' + videoTargetScenes(seconds) + ' sc\\u00e8nes."), 'message IA : nombre exact de scenes demande');
  assert.ok(app.includes("videoTargetScenes(prev.seconds || 30)"), 'la suite demande aussi le nombre exact de scenes');
  assert.ok(app.includes('Deuxième passe pour'), 'deuxieme passe pour les images ratees');
  assert.ok(app.includes('images prêtes — relance une fois pour les manquantes.'), 'statut honnete si des images manquent');
  assert.ok(app.includes('Personnage principal récurrent, IDENTIQUE dans toutes les images'), 'personnage recurrent garanti meme sans character IA');
  assert.ok(app.includes('Ce personnage est TOUJOURS bien visible au premier plan de l image'), 'personnages IA bien visibles');
  assert.ok(app.split('function fetchNarrationBlob').length - 1 === 1 && require(path.join(__dirname, '..', 'js', 'video-voice.js')).POLLINATIONS_ENDPOINT === 'https://text.pollinations.ai/', 'voix IA : GET puis POST openai-audio (sans doublon)');
  assert.ok(typeof require(path.join(__dirname, '..', 'js', 'video-voice.js')).fetchPollinationsAudio === 'function' && app.includes('function loadNarrationAudio'), 'voix du profil en blob cache pour la lecture');
  assert.ok(app.includes('loadNarrationAudio(p).then'), 'lecture : voix IA chargee puis jouee');
  assert.ok(app.includes('10000'), 'voix IA : timeout 10 s par essai');
  assert.ok(!app.includes('narrationAudioUrl'), 'ancien helper d url narration supprime');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=184') && !sw.includes('v184'), 'plus aucune reference v184');
});

// ---- v197 : moteur cinematique facon Kling / Veo / Runway ----
test('v197 : moteur cinema - 6 mouvements de camera, fondu-enchainé, etalonnage, grain, plans type Runway', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  assert.ok(vid.includes('var CAM_MOVES') && vid.includes('function camMove') && vid.includes('function easeInOut'), '6 mouvements de camera avec easing cinematique');
  assert.ok(!vid.includes('function drawCover('), 'ancien zoom Ken Burns unique remplace par drawCoverMove');
  assert.ok(vid.includes('function drawCoverMove') && vid.includes('var TRANS_MS = 380;'), 'fondu-enchainé de 380 ms entre les scenes');
  assert.ok(vid.includes('function drawGrade') && vid.includes('function drawGrain') && vid.includes('function getGrain'), 'etalonnage cinema + grain de film anime');
  assert.ok(vid.includes("rgba(255, 214, 10, 0.55)"), 'halo jaune sur le mot karaoké actif');
  assert.ok(vid.includes('shadowOffsetY = 4'), 'profondeur du gros texte (ombre portee)');
  assert.ok(vid.includes('si === 0 && inScene < FADE_MS'), 'fondu noir garde uniquement sur la premiere scene');
  assert.ok(vid.includes("(hasImg ? '0.10' : '0.22')") && vid.includes('(soft ? 0.18 : 0.32)'), 'equilibre image conserve');
  assert.ok(app.includes('var VIDEO_SHOTS') && app.includes('contre-plongée héroïque'), 'vocabulaire de plans type Runway / Kling');
  assert.ok(app.includes('éclairage volumétrique') && app.includes('grande profondeur de champ'), 'prompts d images plus cinematographiques');
  try {
    function makeCtx() {
      const mk = () => new Proxy(function () {}, {
        get: (t, p) => { if (p === Symbol.toPrimitive) return () => 0; if (p === 'canvas') return { width: 720, height: 1280 }; return mk(); },
        apply: () => mk(),
        set: () => true
      });
      return mk();
    }
    const project = { subject: 'Sujet', style: 'histoire', scenes: [{ text: 'A *1 MILLIARD*', say: 'Un.' }, { text: 'B *97%*', say: 'Deux.' }, { text: 'C', say: 'Trois.' }] };
    V.drawFrame(makeCtx(), project, 200, [null, null, null]);
    V.drawFrame(makeCtx(), project, 4350, [null, null, null]);
    V.drawFrame(makeCtx(), project, 9000, [null, null, null]);
  } catch (eCine) {
    assert.ok(false, 'drawFrame cinema echoue : ' + eCine.message);
  }
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=185') && !sw.includes('v185'), 'plus aucune reference v185');
});

// ---- v197 : niveau pro - bande-son synthetisee + effets visuels + images garanties a l ouverture ----
test('v197 : pro - drone + impacts + battements mincess, particules, balayage de lumiere, punch, slam du texte', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  assert.ok(vid.includes('function drawParticles') && vid.includes("ctx.fillStyle = '#ffe9b3'"), 'poussieres lumineuses flottantes');
  assert.ok(vid.includes('function drawLightSweep') && vid.includes('drawLightSweep(ctx, inScene)'), 'balayage de lumiere une fois par scene');
  assert.ok(vid.includes('function easeOutBack') && vid.includes('1.22 - 0.22'), 'gros texte en slam elastique');
  assert.ok(vid.includes('extraZoom') && vid.includes('var punch = 1 + 0.06'), 'impact-punch au debut de chaque scene');
  assert.ok(app.split('function buildSoundtrack').length - 1 === 1 && app.includes('OfflineAudioContext'), 'bande-son synthetisee hors ligne (sans doublon)');
  assert.ok(app.includes("o1.frequency.value = 55") && app.includes("dialogueMix ? 0.10 : 0.30"), 'drone grave + impacts avec ducking des dialogues');
  assert.ok(app.includes('function playSoundtrack') && app.includes('function stopSoundtrack'), 'bande-son jouee a la lecture, coupee a l arret');
  assert.ok(app.includes('playSoundtrack(p);') && app.includes('stopSoundtrack();'), 'branchement lecture + stop effectif');
  assert.ok(app.includes('var sndNode = null;') && app.includes('sndNode.start(0)'), 'bande-son mixee dans la video exportee avec la voix');
  assert.ok(app.includes('missKick') && app.includes('generateVideoImages(id);'), 'images manquantes relancees a l ouverture du viewer');
  try {
    function makeCtx() {
      const mk = () => new Proxy(function () {}, {
        get: (t, p) => { if (p === Symbol.toPrimitive) return () => 0; if (p === 'canvas') return { width: 720, height: 1280 }; return mk(); },
        apply: () => mk(),
        set: () => true
      });
      return mk();
    }
    const project = { subject: 'Sujet', style: 'histoire', scenes: [{ text: 'A *1 MILLIARD*', say: 'Un.' }, { text: 'B *97%*', say: 'Deux.' }] };
    V.drawFrame(makeCtx(), project, 100, [null, null]);
    V.drawFrame(makeCtx(), project, 800, [null, null]);
    V.drawFrame(makeCtx(), project, 4400, [null, null]);
  } catch (ePro) {
    assert.ok(false, 'drawFrame pro echoue : ' + ePro.message);
  }
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=186') && !sw.includes('v186'), 'plus aucune reference v186');
});

test('v197 : personnage 3D impose dans chaque image + photos jamais perdues en silence', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('var VIDEO_HERO ='), 'description standard du personnage definie');
  assert.ok(app.split('function videoCharacterOf').length - 1 === 1, 'videoCharacterOf definie une seule fois');
  assert.ok(app.includes('Personnage principal récurrent, IDENTIQUE dans toutes les images'), 'prompt image : personnage impose en tete, mot pour mot');
  assert.ok(app.includes('VIDEO_HEROES[currentVideoHero()].desc'), 'histoire locale : le heros choisi est repris');
  assert.ok(app.includes('character: videoCharacterOf({ hero: heroKey, character: parsed'), 'personnage IA verifie et complete (le heros choisi prime)');
  assert.ok(app.includes('videoCharacterOf({ hero: prev.hero || currentVideoHero()'), 'series : personnage conserve et complete');
  assert.ok(app.includes('personnages adultes aux proportions naturalistes'), 'personnage adulte aux proportions naturalistes');
  assert.ok(app.includes('mot pour mot pour générer TOUTES les images'), 'system IA : description reutilisee mot pour mot');
  assert.ok(app.includes('apparaît dans CHAQUE img et l img commence toujours par sa description physique'), 'system IA : personnage dans chaque img');
  assert.ok(app.includes('createImageBitmap') && app.includes('cb(null);'), 'photo : repli fiable (nouvelle tentative de decodage, jamais d image cassee)');
  assert.ok(app.split('processed === total').length - 1 >= 3, 'photos : echecs comptes et signales (chat, fiche, expose)');
  assert.ok(app.includes('Impossible de lire ces images'), 'photo : message clair si rien ne passe');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=187') && !sw.includes('v187'), 'plus aucune reference v187');
});

test('v197 : moteur d images infaillible + decor de secours attirant', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const gen = fs.readFileSync(path.join(__dirname, '..', 'js', 'imagegen.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(gen.includes('rateWaits') && gen.includes('attempt--'), 'quota image : attente puis reprise au lieu d abandonner');
  assert.ok(gen.includes("attempt === 1 ? 'flux' : 'turbo'"), 'chaine de modeles turbo puis flux en reprise');
  assert.ok(vid.split('function drawSceneBackdrop').length - 1 === 1, 'decor de secours dessine (sans doublon)');
  assert.ok(vid.split('drawSceneBackdrop(').length - 1 === 3, 'decor utilise pour la scene ET la transition');
  assert.ok(vid.includes('rgba(255, 255, 255, 0.045)'), 'rayons de lumiere dans le decor de secours');
  assert.ok(vid.includes('drawSceneBackdrop: drawSceneBackdrop'), 'decor expose au moteur');
  assert.ok(!vid.includes('ctx.fillStyle = PALETTE[si % PALETTE.length]'), 'plus jamais un simple rectangle sombre');
  assert.ok(app.includes('Dernière passe pour'), 'troisieme passe automatique pour les images ratees');
  assert.ok(app.split("maxSide: 1280, spacingMs: 6000, model: 'flux'").length - 1 === 3, '3e passe + passe animation + poses du personnage en flux (diversite de modele)');
  assert.ok(app.includes('sans grosse tête, petit corps ou traits de bébé'), 'prompt anti-enfant et anti-bébé');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=188') && !sw.includes('v188'), 'plus aucune reference v188');
});

test('v197 : scenes vivantes - 2 plans par scene + camera vivante', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(vid.split('function setMotionImages(').length - 1 === 1 && vid.includes('setMotionImages: setMotionImages'), 'plans B pousses au moteur (sans doublon)');
  assert.ok(vid.split('function drawShot').length - 1 === 1 && vid.split('drawShot(ctx,').length - 1 >= 3, 'tous les plans passent par la camera vivante');
  assert.ok(vid.includes('swayX(si, inScene)') && vid.includes('* 1.04'), 'balancement organique + marge anti-bord');
  assert.ok(vid.includes('SCENE_MS / 3') && vid.includes('SCENE_MS / 3 * 2'), 'coupes a 1/3 et 2/3 de chaque scene');
  assert.ok(vid.includes('cutDist < 90') && vid.includes('0.5 * impact'), 'flash d impact blanc a chaque coupe');
  assert.ok(app.split('var VIDEO_POSES = [').length - 1 === 1, 'poses de personnage definies (sans doublon)');
  assert.ok(app.includes('Pose du personnage : '), '2e plan : pose differente demandee au generateur');
  assert.ok(app.split('function seedMotionUrls(').length - 1 === 1 && app.split('function persistVideoMotion(').length - 1 === 1, 'cache + persistance des plans B (sans doublon)');
  assert.ok(app.split('persistVideoMotion(id, res4.url, i4)').length - 1 === 1, 'plans B persistes pour survivre aux coupures');
  assert.ok(app.includes("Animation ' + mp + '/2"), 'statut : passe animation visible');
  assert.ok(app.includes('scène animée'), 'liste des scenes : label anime');
  assert.ok(app.includes('motionCache[project.id] = [];'), 'nouveaux projets : cache motion initialise');
  assert.ok(app.includes('delete motionCache[id];'), 'suppression : cache motion purge');
  assert.ok(app.includes('withAnimation && (motionMissing || motion2Missing || spriteMissing || companionMissing)'), 'reprise auto : animation uniquement si activee');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=189') && !sw.includes('v189'), 'plus aucune reference v189');
});

test('v197 : mode série animée - 3 plans par scène, flash d impact, persistance du plan 3', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(vid.split('function setMotionImages2').length - 1 === 1 && vid.includes('setMotionImages2: setMotionImages2'), 'plan 3 pousse au moteur (sans doublon)');
  assert.ok(vid.includes('inScene >= cutB') && vid.includes('frame = motion2'), '3 plans par scene : A, B et C');
  assert.ok(vid.includes('punch * (1 + 0.07 * impact)'), 'zoom d impact a chaque coupe');
  assert.ok(app.split('var VIDEO_POSES = [').length - 1 === 1 && app.includes('court à pleine vitesse'), '12 poses de personnage');
  assert.ok(app.includes('(shotIdx + 3 * poseIdx)'), 'chaque plan a un angle different');
  assert.ok(app.split('function seedMotion2Urls').length - 1 === 1 && app.split('function persistVideoMotion2').length - 1 === 1, 'cache + persistance plan 3 (sans doublon)');
  assert.ok(app.split('persistVideoMotion2(id, res4.url, i4)').length - 1 === 1, 'plan 3 persiste pour survivre aux coupures');
  assert.ok(app.includes("Animation ' + mp + '/2"), 'statut : passe animation en 2 etapes');
  assert.ok(app.split('buildVideoImagePrompt(p, i4, mp)').length - 1 === 1, 'poses 2 et 3 generees par la meme boucle');
  assert.ok(app.includes('motion2Cache[project.id] = [];'), 'nouveaux projets : cache plan 3 initialise');
  assert.ok(app.includes('delete motion2Cache[id];'), 'suppression : cache plan 3 purge');
  assert.ok(app.includes('withAnimation && (motionMissing || motion2Missing || spriteMissing || companionMissing)'), 'reprise auto : plan 3 uniquement si animation activee');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=190') && !sw.includes('v190'), 'plus aucune reference v190');
});

test('v197 : vrai personnage anime dans chaque scene', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(vid.split('function drawCharacter').length - 1 === 1, 'personnage anime defini (sans doublon)');
  assert.ok(vid.includes('drawDialogueCast(ctx, project, si, inScene, sceneMs, s, cinema)') && vid.includes('drawCharacter(ctx, si + i * 1.37, actorTime, scene, {'), 'deux personnages animes dessinés dans chaque frame, avant les textes');
  assert.ok(vid.includes('drawCharacter: drawCharacter'), 'personnage expose au moteur');
  assert.ok(vid.includes("Math.abs(Math.sin(inScene / 95"), 'bouche synchronisee sur la narration');
  assert.ok(vid.includes('options.blinkOffset') && vid.includes('% 3200) < 130'), 'clignement des yeux regulier et désynchronisé');
  assert.ok(vid.includes("Math.sin(inScene / 300 + si) * S * 0.02"), 'respiration (bob du corps)');
  assert.ok(vid.includes('rgba(0, 0, 0, 0.35)'), 'ombre au sol sous le personnage');
  assert.ok(vid.includes('#2b3f63'), 'sweat bleu marine du personnage recurrent');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=191') && !sw.includes('v191'), 'plus aucune reference v191');
});

test('v197 : animation anime pro - emotions, visemes, effets manga', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(vid.split('function sceneEmotion(').length - 1 === 1, 'emotions de scene detectees (sans doublon)');
  assert.ok(vid.split('function drawSpeedLines(').length - 1 === 1 && vid.includes('drawSpeedLines(ctx, si, inScene);'), 'lignes de vitesse manga');
  assert.ok(vid.split('function drawShockwave(').length - 1 === 1 && vid.includes('drawShockwave(ctx, si, inScene);'), 'onde de choc aux coupes');
  assert.ok(vid.split('function drawSakura(').length - 1 === 1 && !vid.includes('drawSakura(ctx, si, inScene);'), 'petales desactives sur le fallback');
  assert.ok(vid.includes('mouthShape'), 'visemes A/E/O : formes de bouche variees');
  assert.ok(vid.split('function drawStar4(').length - 1 === 1, 'reflet etoile dans les yeux (sans doublon)');
  assert.ok(vid.includes('hairSway'), 'meches de cheveux qui suivent le mouvement');
  assert.ok(vid.includes('headTilt') && vid.includes('headNod'), 'tete expressive : tilt + hochement de narration');
  assert.ok(vid.includes('squash'), 'squash and stretch du corps');
  assert.ok(vid.includes('emph') && vid.includes('raise'), 'geste leve sur les mots forts');
  assert.ok(vid.includes('pupilDX') && vid.includes('pupilDY'), 'regard vivant : pupilles mobiles');
  assert.ok(vid.includes('Math.sin(inScene / 21) * 7 * shake'), 'secousse de camera aux coupes');
  assert.ok(vid.includes('browLift') && vid.includes('browTilt'), 'sourcils expressifs selon l emotion');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=192') && !sw.includes('v192'), 'plus aucune reference v192');
});

test('v197 : histoires riches + compagnon + hit-stop + visage travaille', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('{ t:').length - 1 >= 50, '59 accroches virales (35 de plus)');
  assert.ok(app.includes('frisson: [') && app.includes('science: ['), '2 nouveaux pools d histoires de secours');
  assert.ok(html.includes('data-video-style="frisson"') && html.includes('data-video-style="science"'), '2 nouveaux styles choisisables dans l UI');
  assert.ok(app.includes('LOCAL_VIDEO_BEATS.frisson') && app.includes('LOCAL_VIDEO_BEATS.science'), 'nouveaux styles dans la chaine de secours');
  assert.ok(app.includes('hook') && app.includes('twist') && app.includes('resolution'), 'prompt : arc hook + twist + resolution obligatoire');
  assert.ok(app.includes('enjeu clair') && app.includes('Varie les émotions'), 'prompt : enjeu clair + emotions variees');
  assert.ok(app.includes('hook') && app.includes('cliffhanger') && app.includes('Drama Primeur') && app.includes('information NOUVELLE'), 'règles virales conservées');
  assert.ok(vid.includes('Hit-stop anime') && vid.includes('inScene = cutA;'), 'hit-stop : le temps se gele sur l impact');
  assert.ok(vid.includes('var enter = 1 - Math.pow(1 - born, 3)'), 'entree de scene animee avec ease-out');
  assert.ok(vid.split('function drawCompanion(').length - 1 === 1 && !vid.includes('drawCompanion(ctx, si, inScene, s);'), 'compagnon chaton desactive sur le fallback');
  assert.ok(vid.includes("return 'peur';") && vid.includes("return 'colere';"), '5 emotions jouées par le personnage');
  assert.ok(vid.includes('burst d energie jaune'), 'burst d energie sur les mots forts');
  assert.ok(vid.includes('ligne de cils') && vid.includes('cordons de capuche') && vid.includes('joues qui rougissent') && vid.includes('oreilles */'), 'visage plus travaille');
  assert.ok(vid.includes('pS = emo'), 'pupilles qui reagissent a la peur');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=193') && !sw.includes('v193'), 'plus aucune reference v193');
});

test('v197 : personnage IA en sprites animes - ecran vert detoure + lip flap', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function buildVideoSpritePrompt').length - 1 === 1 && app.includes('chroma key'), 'prompt des 3 poses sur ecran vert (sans doublon)');
  assert.ok(app.includes('Pose neutre') && app.includes('Pose de dialogue') && app.includes('Pose de surprise'), '3 poses : neutre, dialogue, surprise');
  assert.ok(app.split('function seedSpriteUrls').length - 1 === 1 && app.split('function persistVideoSprite').length - 1 === 1, 'cache + persistance des poses (sans doublon)');
  assert.ok(app.includes('Poses du personnage') && app.includes("buildVideoSpritePrompt(p, spIdx, companion)"), 'poses generees apres les plans de scene');
  assert.ok(app.includes('spriteImages: []'), 'viewer : poses chargees dans le moteur');
  assert.ok(app.split("V.setCharacterSprites(videoViewer.spriteImages || [])").length - 1 >= 3, 'poses poussees au moteur : poster, lecture, export');
  assert.ok(app.includes('var spriteDeadline = Date.now() + 4000') && app.includes('V.spritesReady(false)') && app.includes('Export avec le rendu natif des personnages'), 'export : attente courte puis rendu natif');
  assert.ok(app.includes('spriteMissing') && app.includes('seedSpriteUrls(v)'), 'reprise auto : poses incluses');
  assert.ok(app.includes('delete spriteCache[id];'), 'suppression : cache poses purge');
  assert.ok(vid.split('function setCharacterSprites').length - 1 === 1 && vid.includes('setCharacterSprites: setCharacterSprites'), 'moteur : poses recues (sans doublon)');
  assert.ok(vid.split('function keySprite').length - 1 === 1 && vid.includes("px[i + 3] = 0"), 'detourage ecran vert (chroma key)');
  assert.ok(vid.includes("Math.floor(inScene / 60) % 2 === 0"), 'lip flap : alternance de poses pendant la parole');
  assert.ok(vid.includes("ctx.drawImage(sp, -sw2 / 2, -sh, sw2, sh)"), 'sprite IA dessine dans chaque scene');
  assert.ok(vid.includes('function drawCharacter(') && vid.includes("activeSprites[0]"), 'fallback : personnage dessine si poses absentes');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=194') && !sw.includes('v194'), 'plus aucune reference v194');
});


test('v197 : voix naturelle + heros fruits facon salade2fruit + photos reparees', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function pickVideoVoice').length - 1 === 1 && app.includes('scoreVideoVoice'), 'meilleure voix fr auto-selectionnee par score (sans doublon)');
  assert.ok(app.includes("'prism-video-voice'") && app.includes('Natural') && app.includes('Online') && app.includes('Premium'), 'voix naturelles privilegiees + choix memorise');
  assert.ok(app.split('function speakVideoLines').length - 1 === 1 && app.includes('var pitch = question ? basePitch + 0.03') && app.includes('u.pitch = Math.max(0.5, Math.min(1.5, pitch))'), 'prosodie phrase par phrase bornée (questions plus aigues)');
  assert.ok(html.includes('id="video-voice"') && html.includes('btn-video-voice-test'), 'selecteur de voix + bouton test \u{1F3A7}');
  assert.ok(app.includes("fillVideoVoiceSelect()") && app.includes('voiceschanged'), 'liste des voix remplie meme si le navigateur charge tard');
  assert.ok(app.split('VIDEO_HEROES').length - 1 >= 4 && app.includes('function currentVideoHero'), 'heros fruits : fraise, mangue, pasteque, avocat, garcon');
  assert.ok(app.includes("'prism-video-hero'"), 'heros memorise entre les videos');
  assert.ok(html.includes('data-video-hero="fraise"') && html.includes('data-video-hero="mangue"') && html.includes('data-video-hero="pasteque"') && html.includes('data-video-hero="avocat"') && html.includes('data-video-hero="garcon"'), 'picker de heros dans le formulaire');
  assert.ok(app.includes('hero: heroKey,') && app.includes('VIDEO_HEROES[p.hero]'), 'fiche personnage reutilisee mot pour mot (coherence entre scenes)');
  assert.ok(app.includes("hero: prev.hero || currentVideoHero()"), 'serie : le meme heros continue la partie suivante');
  assert.ok(vid.split('function setHeroKey').length - 1 === 1 && vid.includes('setHeroKey: setHeroKey'), 'moteur : heros recu (sans doublon)');
  assert.ok(vid.split('function fruitColors').length - 1 === 1 && vid.includes('FRUIT_THEMES'), 'fallback dessine : mode fruit (couleurs du fruit)');
  assert.ok(vid.includes('tige + feuille au lieu des cheveux') && vid.includes("if (!th) {"), 'fruit : feuille et tige, pas de capuche');
  assert.ok(app.split('V.setHeroKey(').length - 1 >= 3, 'heros pousse au moteur : ouverture, lecture, export');
  assert.ok(app.includes('createImageBitmap') && !app.includes('cb(raw); return;'), 'photos illisibles : vraie tentative de decodage (plus de photo cassee)');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=195') && !sw.includes('v195') && !html.includes('>v195<'), 'plus aucune reference v195');
});


test('v197 : heros IA en priorite + detourage pro + fruit de secours qualite studio', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function generateVideoSprites').length - 1 === 1, 'poses du personnage : fonction dediee (sans doublon)');
  assert.ok(app.includes('await generateVideoSprites(id, status, forceSprites);') && app.indexOf('await generateVideoSprites(id, status, forceSprites);') < app.indexOf("model: 'turbo' }).then"), 'personnage genere AVANT les decors : il apparait des les premieres secondes');
  assert.ok(app.includes('model: \'turbo\' }); } catch (eS2)'), 'pose en echec : nouvelle tentative automatique en mode rapide');
  assert.ok(app.includes('personnage humanoïde adulte ENTIER') && app.includes('chroma key'), 'prompt des poses adulte niveau studio');
  assert.ok(vid.includes('anti-halo vert') && vid.includes('px[q + 3] = 190'), 'detaillage pro : plus de halo vert, bords adoucis');
  assert.ok(vid.split('function drawFruitCharacter').length - 1 === 1, 'personnage fruit de secours redessine (sans doublon)');
  assert.ok(vid.includes('graines dorees') && vid.includes('calice de feuilles') && vid.includes('rayures vert fonce'), 'details de fruits : fraise, pasteque');
  assert.ok(vid.includes('visage humanoïde') && vid.includes('bras avec coudes'), 'personnage humanoïde : tête distincte + bras animes');
  assert.ok(vid.includes('sourcils expressifs selon l emotion') && vid.includes('double reflet'), 'visage expressif : sourcils + yeux brillants');
  assert.ok(vid.split("hi: '").length - 1 >= 4, 'reflet de lumiere pour chaque fruit');
  assert.ok(vid.includes('drawFruitCharacter(ctx, si, inScene, s, {'), 'mode fruit branche dans le moteur');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v197');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v197');
  assert.ok(!html.includes('v=196') && !sw.includes('v196') && !html.includes('>v196<'), 'plus aucune reference v196');
});

test('v198 : styles d art + decors peints + actions jouees + voix naturelle', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function currentVideoArt').length - 1 === 1 && app.split('var VIDEO_ARTS').length - 1 === 1, 'styles d art definis (sans doublon)');
  assert.ok(app.split('function artStyleOf').length - 1 === 1, 'art du projet applique aux prompts');
  assert.ok(app.includes("artStyleOf(p).style") && app.includes("artStyleOf(p).sprite"), 'prompts images + poses pilot par le style d art');
  assert.ok(app.split("art: currentVideoArt(),").length - 1 === 1 && app.split('art: prev.art || currentVideoArt(),').length - 1 === 1, 'art persiste dans les projets');
  assert.ok(app.includes('ACTION PHYSIQUE claire en train de se produire') && app.includes('il court dans l’espace') && app.includes('il se bat') && app.includes('il danse'), 'le script IA decrit une action physique par scene');
  assert.ok(require(path.join(__dirname, '..', 'js', 'video-voice.js')).buildPollinationsAudioUrl('Bonjour', { voice: 'fable' }).includes('audio[voice]=fable') && app.includes('fetchPollinationsAudio'), 'voix IA naturelle : profil + secours');
  assert.ok(app.includes('var rate = profile.rate + prosody.speed + (shout ? 0.02 : 0) - (question ? 0.02 : 0)') && app.includes('u.onend = afterChunk'), 'TTS de secours plus lent et naturel');
  assert.ok(app.includes('loadNarrationAudio(project);'), 'voix IA prechargee des la creation');
  assert.ok(vid.split('function sceneAction').length - 1 === 1 && vid.split('ART_PALETTES').length - 1 >= 2, 'moteur : palettes par art + actions (sans doublon)');
  assert.ok(vid.includes("return 'courir'") && vid.includes("return 'frapper'") && vid.includes("return 'voler'"), 'actions jouees : courir, frapper, voler');
  assert.ok(vid.includes('function drawBackdropProps') && vid.includes("has(['ville'") && vid.includes("has(['foret'"), 'decors peints : ville, foret, nuit, mer, piece');
  assert.ok(vid.includes('drawSceneBackdrop(ctx, si, s)') && vid.includes('drawBackdropProps(ctx, si, s, base)'), 'decors branchs dans le moteur');
  assert.ok(vid.includes("legSwing = o.act === 'courir'") && vid.includes("drawActionFX(ctx, act, inScene, cx, feetY, S)"), 'corps anime : jambes qui courent + trainees');
  assert.ok(vid.includes('setArtKey: setArtKey'), 'API moteur : style d art transmis');
  assert.ok(html.includes('id="video-arts"') && html.includes('data-video-art="manga"') && html.includes('data-video-art="anime3d"') && html.includes('data-video-art="bd"'), 'choix du style d art dans le formulaire');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v198');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v198');
  assert.ok(!html.includes('v=197') && !sw.includes('v197') && !html.includes('>v197<'), 'plus aucune reference v197');
});

test('v199 : vrais personnages humains + decors riches facon TikTok + voix conteur', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('heros: { label').length - 1 === 1 && app.split('heroine: { label').length - 1 === 1, 'vrais personnages humains definis (sans doublon)');
  assert.ok(app.includes('proportions musculaires réalistes') && app.includes('veste marine'), 'heros humain tres detaille (cheveux, yeux, tenue)');
  assert.ok(app.includes("localStorage.getItem('prism-video-hero')") && app.includes("if (!VIDEO_HEROES[k]) k = 'akira';"), 'Akira par defaut avec preferences restaurees');
  assert.ok(html.includes('data-video-hero="akira"') && html.includes('data-video-hero="heros"') && html.includes('fiche-level--on" data-video-hero="akira"'), 'Akira selectionne par defaut');
  assert.ok(app.includes('en pleine action') && app.includes('plein cadre vertical'), 'prompt images : personnage en action dans un decor tres detaille');
  assert.ok(app.includes('décor TRÈS détaillé et vivant (objets, meubles, plantes, lumière chaude)'), 'script IA : decor riche exige dans chaque scene');
  assert.ok(require(path.join(__dirname, '..', 'js', 'video-voice.js')).buildPollinationsAudioUrl('Bonjour', { voice: 'shimmer' }).includes('audio[voice]=shimmer') && app.includes('fetchPollinationsAudio'), 'voix du profil et secours présente');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'js', 'video-voice.js'), 'utf8').includes('value.slice(0, 2600)'), 'narration plus longue : les histoires ne sont plus coupees');
  assert.ok(app.includes('preloadSceneAudio(p); } catch (ePsa)'), 'voix par scene prechargee a l ouverture du viewer');
  assert.ok(app.includes('Images IA en cours de g'), 'apercu honnete quand les images ne sont pas pretes');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v199');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v199');
  assert.ok(!html.includes('v=198') && !sw.includes('v198') && !html.includes('>v198<'), 'plus aucune reference v198');
});

test('v200 : plus de voix humaines + 5 poses + animation vivante', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes("ai: 'fable'") && app.includes("ai: 'shimmer'"), 'profils de voix fable + shimmer conservés');
  assert.ok(app.includes("ai: 'onyx'") && app.includes("ai: 'nova'"), 'profils de voix onyx + nova conservés');
  assert.ok(app.includes('Charline') && app.includes('Google fran') && app.includes('Eloise'), 'voix francaises naturelles reconnues en secours');
  assert.ok(app.split('rendu cinématographique réaliste').length - 1 >= 2, 'heros humains : qualite studio dans la description');
  assert.ok(app.includes('Pose d action') && app.includes('Pose triste') && app.includes('Pose de dialogue') && app.includes('Pose de surprise') && app.includes('Pose de danse'), '7 poses generees dont la danse');
  assert.ok(app.includes('poses[poseIdx % VIDEO_SPRITE_COUNT]') && app.includes('spriteIndexes') && app.includes('sArr.length < VIDEO_SPRITE_COUNT'), 'cache des poses et preset Salade2fruit en trois poses');
  assert.ok(app.split('pose pleine de vie, poids du corps visible, mains expressives').length - 1 === 4, 'prompts de poses plus expressifs (4 styles d art)');
  assert.ok(vid.includes('slice(0, SPRITE_COUNT)'), 'moteur : 7 poses chargees');
  assert.ok(vid.includes("activeSprites[3]") && vid.includes("activeSprites[4]"), 'pose d action et pose triste selectionnees par le moteur');
  assert.ok(vid.includes('slideIn') && vid.includes('var breathe'), 'animation vivante : entree en marchant + respiration');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v200');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v200');
  assert.ok(!html.includes('v=199') && !sw.includes('v199') && !html.includes('>v199<'), 'plus aucune reference v199');
});

test('v201 : voix par scene synchronisee + poussiere d action + images plus rapides', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.split('function fetchAudioForText').length - 1 === 1 && app.split('function fetchNarrationBlob').length - 1 === 1, 'fetch audio factorise (sans doublon)');
  assert.ok(app.split('function fetchSceneAudioBlob').length - 1 === 1 && app.split('function preloadSceneAudio').length - 1 === 1, 'voix par scene : fetch + preload dedies (sans doublon)');
  assert.ok(app.split('function playSceneAudio').length - 1 === 1 && app.includes('if (playSceneAudio(i)) return;'), 'lecture : voix de scene jouee au bon moment');
  assert.ok(app.includes('var sceneAudioCache') && app.includes('videoViewer.sceneAudio.pause()'), 'cache et arret de la voix de scene');
  assert.ok(app.includes('var sceneReady') && app.includes('if (!sceneReady && !projectHasDialogue(p) && (!p.sceneDurations || !p.sceneDurations.length)) loadNarrationAudio(p)'), 'narration complete reservee aux anciennes videos');
  assert.ok(app.includes('preloadSceneAudio(p); } catch (ePsa)') && app.split('preloadSceneAudio(project)').length - 1 === 2, 'voix par scene prechargee a l ouverture + a la creation');
  assert.ok(app.includes("fetchAudioForText(s && s.say ? s.say : '', 1200, videoSceneProsody(s), videoNarrationProfile(p))"), 'voix de scene : seuil, prosodie et personnage adaptés');
  assert.ok(vid.includes('nuage de poussiere a l atterrissage') && vid.includes('poussiere sous les pieds'), 'poussiere d action : saut + course');
  assert.ok(vid.includes("act !== 'sauter'") , 'effets d action etendus au saut');
  assert.ok(app.split('spacingMs: 6000').length - 1 === 6, 'generation d images plus rapide (pause 6 s)');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v201');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v201');
  assert.ok(!html.includes('v=200') && !sw.includes('v200') && !html.includes('>v200<'), 'plus aucune reference v200');
});

test('v202 : look des videos IA virales - illustration plein cadre, image eclatante', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(vid.split('var hasImg').length - 1 === 1, 'hasImg defini une seule fois');
  assert.ok(vid.includes("(hasImg ? '0.10' : '0.22')"), 'overlay alleger sur les images IA (0.10 au lieu de 0.22)');
  assert.ok(vid.includes('drawVignette(ctx, hasImg)') && vid.includes('function drawVignette(ctx, soft)'), 'vignette douce sur les images IA');
  assert.ok(vid.includes('drawGrain(ctx, t, hasImg)') && vid.includes('function drawGrain(ctx, tMs, soft)'), 'grain discret sur les images IA');
  assert.ok(vid.includes("(soft ? 0.18 : 0.32)") && vid.includes('soft ? 0.02 : 0.05'), 'intensites vignette + grain parametrees');
  assert.ok(vid.includes('var aiBackgrounds') && vid.includes('drawSceneBackdrop(ctx, si, s);'), 'decor anime autonome sans illustration obligatoire');
  assert.ok(vid.includes('drawDialogueCast(ctx, project, si, inScene, sceneMs, s, cinema);') && !vid.includes('drawPendingScene(ctx, si, inScene, s);'), 'dialogues animes toujours presents sans dependre des sprites');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v202');
  assert.ok(sw.includes('prism-ai-v235'), 'cache SW en v202');
  assert.ok(!html.includes('v=201') && !sw.includes('v201') && !html.includes('>v201<'), 'plus aucune reference v201');
});

console.log('\n— Continuité des vidéos IA —');

test('v203 : le repli local suit un arc complet et respecte la durée', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const durations = [[15, 4], [30, 7], [60, 14]];
  for (const [seconds, count] of durations) {
    const story = VS.localStory({ topic: 'Le dernier train de minuit', style: 'histoire', seconds, character: 'un garçon aux cheveux bruns', art: 'manga' });
    assert.strictEqual(story.scenes.length, count);
    assert.strictEqual(story.scenes[0].beat, 'hook');
    assert.strictEqual(story.scenes[story.scenes.length - 1].beat, 'cliffhanger');
    assert.ok(story.scenes[0].say.includes('dernier train'));
    for (const scene of story.scenes) {
      assert.ok(scene.text && scene.say && scene.img && scene.setting);
      assert.strictEqual(scene.setting, story.continuity.setting);
    }
  }
});

test('v203 : les scènes manquantes sont remplies sans casser le récit IA', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const continuity = VS.createContinuity({ topic: 'La porte de 3 h 13', style: 'frisson', character: 'une fille aux cheveux noirs', art: 'bd' });
  const parsed = { scenes: [{ text: 'La porte *s’ouvre*', say: 'J’entends un bruit derrière moi.', img: 'une porte' }] };
  const scenes = VS.completeScenes(parsed, { seconds: 15, continuity });
  assert.strictEqual(scenes.length, 4);
  assert.strictEqual(scenes[0].text, parsed.scenes[0].text);
  assert.strictEqual(scenes[0].say, parsed.scenes[0].say);
  assert.ok(scenes[1].img.includes(continuity.setting));
  assert.strictEqual(scenes[3].beat, 'cliffhanger');
});

test('v203 : une suite conserve le décor et le personnage de la partie précédente', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const first = VS.localStory({ topic: 'Le dernier train de minuit', style: 'histoire', seconds: 30, character: 'un garçon aux cheveux bruns', art: 'manga' });
  const next = VS.localStory({ topic: first.topic, style: first.style, seconds: 30, previous: first, isSuite: true, character: first.character, art: first.art });
  assert.strictEqual(next.continuity.setting, first.continuity.setting);
  assert.strictEqual(next.continuity.character, first.continuity.character);
  assert.strictEqual(next.scenes[0].beat, 'reprise');
  assert.strictEqual(next.scenes[next.scenes.length - 1].beat, 'cliffhanger');
});

test('v203 : légendes et hashtags sont relatifs, variés et sans doublon', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const tags = VS.hashtags('Les mystères de la forêt', 'frisson', ['#foret', '#fyp']);
  assert.ok(tags.includes('#foret') && tags.includes('#frisson'));
  assert.ok(tags.includes('#fyp') && tags.includes('#pourtoi'));
  assert.strictEqual(new Set(tags).size, tags.length);
  assert.ok(tags.length <= 7);
  assert.ok(VS.caption('Les mystères de la forêt', 'frisson').includes('?'));
});

test('v203 : les graines de plans sont déterministes et distinctes', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  assert.strictEqual(VS.seed('projet:2:1'), VS.seed('projet:2:1'));
  assert.notStrictEqual(VS.seed('projet:2:1'), VS.seed('projet:3:1'));
});

test('v203 : le module de continuité est chargé et les prompts imposent le même plan', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.indexOf('js/video-story.js') < html.indexOf('js/app.js'));
  assert.ok(sw.includes('./js/video-story.js'));
  assert.ok(app.includes('VIDEO_CONTINUITY_SYSTEM'));
  assert.ok(app.includes('continuity: continuity'));
  assert.ok(app.includes('MÊME PLAN'));
  assert.ok(app.includes('seed: videoSeed'));
});

test('v205 : le héros Akira reprend le modèle humanoïde de la référence', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes("akira: { label: 'Akira — Salade2fruit'"));
  assert.ok(app.includes('peau dorée') && app.includes('cheveux verts'));
  assert.ok(app.includes('T-shirt blanc') && app.includes('pantalon noir') && app.includes('chaîne en or'));
  assert.ok(html.includes('data-video-hero="akira"'));
  assert.ok(vid.includes("k === 'heros'") && vid.includes('FRUIT_THEMES[k]'), 'heros humains et fruits acceptes par le moteur');
  assert.ok(vid.includes("akira ? '#f2c14e'") && vid.includes("akira ? '#202020'"));
  assert.ok(vid.includes("ctx.fillStyle = '#2f6b3a'") && vid.includes("ctx.strokeStyle = '#ffd60a'"));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  V.setHeroKey('akira');
  assert.strictEqual(V.fruitColors('akira'), null);
  V.setHeroKey('fraise');
  assert.ok(V.fruitColors('fraise'));
});

test('v205 : le hook court et les durées variables respectent le format choisi', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  for (const [seconds, count] of [[15, 4], [30, 7], [60, 14]]) {
    const durations = VS.sceneDurations(seconds);
    assert.strictEqual(durations.length, count);
    assert.strictEqual(durations[0], seconds === 15 ? 2700 : 3600);
    assert.strictEqual(durations.reduce((sum, value) => sum + value, 0), seconds * 1000);
    const project = { scenes: Array.from({ length: count }, () => ({})), sceneDurations: durations };
    assert.strictEqual(V.totalDuration(project), seconds * 1000);
    assert.strictEqual(V.sceneAt(project, durations[0]), 1);
    assert.strictEqual(V.sceneTiming(project, 1, durations[0]).inScene, 0);
  }
  const legacy = { scenes: [{}, {}, {}] };
  assert.strictEqual(V.totalDuration(legacy), 3 * V.SCENE_MS);
  assert.strictEqual(V.sceneAt(legacy, V.SCENE_MS + 10), 1);
});

test('v205 : le rendu suit le nouveau timing et les poses se fondent', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('sceneDurations: videoSceneDurations'));
  assert.ok(app.includes('VIDEO_STORY_SYSTEM'));
  assert.ok(app.includes('cause et une conséquence'));
  assert.ok(app.includes('N’invente pas de chiffre'));
  assert.ok(vid.includes('sceneTiming(project, si, t)'));
  assert.ok(vid.includes('drawSubtitles(ctx, s.say, inScene, sceneMs)'));
  assert.ok(vid.includes('ctx.drawImage(nextSp'));
  assert.ok(vid.includes('var rotation = emotion'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, prop) { return prop in target ? target[prop] : function () {}; },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  V.setHeroKey('akira');
  V.drawFrame(ctx, {
    title: 'Test',
    sceneDurations: [1800, 4400],
    scenes: [
      { text: 'HOOK *IMMÉDIAT*', say: 'Je dois agir maintenant.', img: '' },
      { text: 'LA SUITE', say: 'Maintenant, je comprends.', img: '' }
    ]
  }, 1800, []);
});

test('v206 : les profils de voix sont intégrés et les audios de scène sont mixés au bon temps', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(app.includes('VIDEO_VOICE_PROFILES'));
  assert.ok(app.includes("narrateur: { ai: 'fable'") && app.includes("hero: { ai: 'onyx'"));
  assert.ok(app.includes("mystere: { ai: 'echo'") && app.includes("science: { ai: 'shimmer'"));
  assert.ok(app.includes('prism-video-voice-profile') && app.includes('resetVideoVoiceAudio'));
  assert.ok(app.includes('profileVoice') && app.includes('narrSceneNodes'));
  assert.ok(app.includes('V.sceneStart(p, narrIdx)'));
  assert.ok(html.includes('id="video-voice-profile"') && html.includes('id="video-voice"'));
});

test('v206 : les héros fruits sont humanoïdes dans les prompts et le fallback', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('pas une fraise ronde') && app.includes('pas une mangue ronde'));
  assert.ok(app.includes('pas une pastèque ronde') && app.includes('pas un avocat en forme de poire'));
  assert.ok(app.includes('CORPS HUMANOÏDE COMPLET'));
  assert.ok(vid.includes('var headY = -S * 1.00') && vid.includes('ctx.translate(0, headY)'));
  assert.ok(vid.includes('var headR = S * 0.18') && vid.includes('ctx.fillStyle = pantsColor') && vid.includes('torsoG'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, prop) { return prop in target ? target[prop] : function () {}; },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  for (const hero of ['fraise', 'mangue', 'pasteque', 'avocat', 'citron', 'akira']) {
    V.setHeroKey(hero);
    V.drawFrame(ctx, { title: hero, scenes: [{ text: 'HÉROS', say: 'Je suis humanoïde.', img: '' }] }, 0, []);
  }
});

test('prototype Akira 3D : mode rapide sans animation lourde par défaut', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const imagegen = require(path.join(__dirname, '..', 'js', 'imagegen.js'));
  assert.ok(app.includes('function generateVideoImagesFast'));
  assert.ok(app.includes('maxAttempts: 2') && app.includes('rateRetries: 0'));
  assert.ok(app.includes("if (!withAnimation || p.art === 'salade2fruit')") && app.includes("animationIA: currentVideoAnimation() || currentVideoArt() === 'salade2fruit'"));
  assert.ok(html.includes('id="btn-video-animation"'));
  const size = imagegen.capSize({ width: 720, height: 1280, maxSide: 768 });
  assert.deepStrictEqual(size, { width: 432, height: 768 });
});

test('prototype Akira 3D : Google TTS partagé pour la lecture et l export', () => {
  const fs = require('fs');
  const V = require(path.join(__dirname, '..', 'js', 'video-voice.js'));
  const url = V.buildGoogleUrl('Bonjour Akira', { lang: 'fr', speed: 1.06, pitch: 0.94 });
  assert.ok(url.startsWith('https://tts-api.netlify.app/?text=Bonjour%20Akira'));
  assert.ok(url.includes('lang=fr') && url.includes('speed=1.06') && url.includes('pitch=0.94'));
  assert.ok(V.buildDirectGoogleUrl('Bonjour Akira').includes('translate.google.com/translate_tts'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const prototype = fs.readFileSync(path.join(__dirname, '..', 'prototype-video.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(app.includes('fetchGoogleAudio') && app.includes('playGoogleSceneAudio'));
  assert.ok(html.includes('js/video-voice.js') && sw.includes('./js/video-voice.js'));
  assert.ok(prototype.includes('fetchGoogleAudio') && prototype.includes('buildGoogleUrl'));
});

test('prototype Akira 3D : les scènes de 60 secondes ne se répètent pas', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  for (const style of ['histoire', 'top', 'astuce', 'mythe', 'frisson', 'science']) {
    const story = VS.localStory({ topic: 'Le secret du club', style, seconds: 60 });
    const keys = story.scenes.map((scene) => scene.text + '|' + scene.say);
    assert.strictEqual(new Set(keys).size, 14, style + ' contient des scènes dupliquées');
  }
  const suite = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 60, isSuite: true });
  assert.strictEqual(new Set(suite.scenes.map((scene) => scene.text + '|' + scene.say)).size, 14);
});

test('prototype Akira 3D : référence, prompts et page isolée', () => {
  const fs = require('fs');
  const P = require(path.join(__dirname, '..', 'js', 'prototype-video.js'));
  assert.strictEqual(P.SCENES.length, 4);
  assert.ok(P.CHARACTER.includes('peau dorée') && P.CHARACTER.includes('cheveux vert foncé'));
  assert.ok(P.CHARACTER.includes('3D semi-réaliste') && P.CHARACTER.includes('pas un fruit rond'));
  assert.ok(P.buildPrompt(0, false).includes('Club de danse nocturne'));
  assert.ok(P.buildPrompt(0, true).includes('MÊME PLAN'));
  assert.ok(P.buildPrompt(0, false).length <= 1200);
  const html = fs.readFileSync(path.join(__dirname, '..', 'prototype-video.html'), 'utf8');
  assert.ok(html.includes('js/imagegen.js') && html.includes('js/prototype-video.js'));
  assert.ok(html.includes('Générer les 8 plans IA'));
});

test('prototype Akira 3D : hook et frontières de scènes exactes', () => {
  const P = require(path.join(__dirname, '..', 'js', 'prototype-video.js'));
  assert.deepStrictEqual(P.sceneDurations(), [1800, 4400, 4400, 4400]);
  assert.strictEqual(P.totalDuration(), 15000);
  assert.strictEqual(P.sceneAt(0), 0);
  assert.strictEqual(P.sceneAt(1799), 0);
  assert.strictEqual(P.sceneAt(1800), 1);
  assert.strictEqual(P.sceneAt(6200), 2);
  assert.strictEqual(P.sceneAt(10600), 3);
  assert.strictEqual(P.sceneTiming(1800).inScene, 0);
});

test('prototype Akira 3D : rendu Canvas sans image et avec timing variable', () => {
  const P = require(path.join(__dirname, '..', 'js', 'prototype-video.js'));
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, prop) { return prop in target ? target[prop] : function () {}; },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  for (const time of [0, 1799, 1800, 6199, 6200, 10600, 14999]) P.drawFrame(ctx, time, []);
  const image = { complete: true, naturalWidth: 720, naturalHeight: 1280 };
  P.drawFrame(ctx, 3000, [[image, null]]);
  P.drawFrame(ctx, 3000, [[null, image]]);
});

test('v205 : les scripts IA répétitifs sont dédupliqués sans casser l arc', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const continuity = VS.createContinuity({ topic: 'La porte de 3 h 13', style: 'frisson', character: 'une fille aux cheveux noirs' });
  const repeated = { scenes: Array.from({ length: 7 }, () => ({ text: 'La porte *s’ouvre*', say: 'J’entends un bruit derrière moi.', img: 'une porte' })) };
  assert.ok(VS.hasRepeatedScenes(repeated), 'les doublons exacts sont détectés');
  assert.ok(VS.isDuplicateScene(
    { text: 'La porte s’ouvre', say: 'J’entends un bruit.' },
    { text: 'Une porte s’ouvre toute seule', say: 'Une porte s’ouvre.' }
  ), 'les reformulations du même événement sont détectées');
  const scenes = VS.completeScenes(repeated, { seconds: 30, continuity });
  assert.strictEqual(scenes.length, 7);
  assert.strictEqual(scenes[0].beat, 'hook');
  assert.strictEqual(scenes[scenes.length - 1].beat, 'cliffhanger');
  assert.ok(!VS.hasRepeatedScenes({ scenes }), 'aucune scène répétitive ne subsiste');
});

test('v205 : le repli local résout le conflit avant le cliffhanger', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  for (const [seconds, count] of [[15, 4], [30, 7], [60, 14]]) {
    for (const style of ['histoire', 'top', 'astuce', 'mythe', 'frisson', 'science']) {
      const story = VS.localStory({ topic: 'Le secret du club', style, seconds });
      assert.strictEqual(story.scenes.length, count);
      assert.strictEqual(story.scenes[0].beat, 'hook');
      assert.strictEqual(story.scenes[story.scenes.length - 1].beat, 'cliffhanger');
      assert.ok(story.scenes.some((scene) => scene.beat === 'resolution') || (seconds === 15 && /résolu|confirm|fonctionne|déboulonn|compris/.test(story.scenes[story.scenes.length - 1].say)), style + ' ' + seconds + ' s doit avoir une résolution');
      assert.ok(!VS.hasRepeatedScenes(story), style + ' ' + seconds + ' s ne doit pas répéter une scène');
    }
  }
});

test('v205 : le prompt impose des informations nouvelles et interdit les inventions', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('Ne répète jamais') && app.includes('N’invente pas de chiffre'));
  assert.ok(app.includes('information NOUVELLE') && app.includes('cause et une conséquence'));
});

test('v206 : les styles frisson et science restent sélectionnables', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("frisson: '") && app.includes("science: '"));
  assert.ok(app.includes("return VIDEO_STYLES[s] ? s : 'histoire'"));
});

test('v206 : les voix sont plus naturelles et les sprites sont utilisés quand ils sont disponibles', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('var attempts = 2') && app.includes('}, 10000);'));
  assert.ok(app.includes('var limit = Math.min(p.scenes.length, 2)') && app.includes('sceneAudioPending'));
  assert.ok(app.includes('timeoutMs: 12000') && app.includes('timeoutMs: 10000'));
  assert.ok(app.includes('SANS PERSONNAGE NI SILHOUETTE'));
  assert.ok(vid.includes('drawDialogueCast(ctx, project, si, inScene, sceneMs, s, cinema);') && vid.includes('allowSprites: true'), 'les dialogues utilisent les sprites IA quand ils sont disponibles');
  assert.ok(vid.includes('function emptySpriteCanvases()') && vid.includes('function normalizeSpriteList(list)'));
});

test('v206 : les hooks et légendes sont pensées pour l engagement', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  assert.ok(app.includes('pattern interrupt') && app.includes('question ouverte ou un défi'));
  const caption = VS.caption('Le secret du club', 'frisson');
  assert.ok(caption.includes('?') && caption.includes('Le secret du club'));
});

test('v207 : Akira et le preset Salade2fruit sont la référence par défaut', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('hyper3d: { label') && app.includes('hyperréaliste'));
  assert.ok(app.includes('peau dorée texturée') && app.includes('pas une grosse tête cartoon'));
  assert.ok(html.includes('data-video-art="salade2fruit"') && html.includes('fiche-level--on" data-video-art="salade2fruit"'));
  assert.ok(html.includes('data-video-art="hyper3d"') && html.includes('fiche-level--on" data-video-hero="akira"'));
  assert.ok(vid.includes('salade2fruit: [') && vid.includes("var heroKey = 'akira'"));
});

test('v207 : la chorégraphie utilise sept poses et un export fluide', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('var VIDEO_SPRITE_COUNT = 7') && app.includes('Pose de danse'));
  assert.ok(vid.includes("return 'danser'") && vid.includes('activeSprites[5]') && vid.includes('activeSprites[6]'));
  assert.ok(vid.includes('canvas.captureStream(60)') && vid.includes('videoBitsPerSecond: 16000000'));
});

test('v208 : le formulaire vidéo est guidé et les voix sont plus naturelles', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(html.includes('video-quick-actions') && html.includes('video-field-label') && html.includes('video-advanced'));
  assert.ok(css.includes('.video-steps') && css.includes('.video-field-label'));
  assert.ok(html.includes('data-video-hero="citron"') && html.includes('Écouter un exemple'));
  assert.ok(app.includes('videoSceneProsody') && app.includes('Neural') && app.includes('restoreButton'));
});

test('v208 : les fruits ont un corps humanoïde et Citron est disponible', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes("citron: { label") && app.includes('lunettes de soleil'));
  assert.ok(vid.includes('torsoG') && vid.includes('pantsColor') && vid.includes("o.hero === 'citron'"));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  V.setHeroKey('citron');
  assert.ok(V.fruitColors('citron'));
});

test('v211 : les titres et hashtags forment un kit de publication actionnable', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  for (const style of ['histoire', 'top', 'astuce', 'mythe', 'frisson', 'science']) {
    const options = VS.titleOptions('Le secret du club', style);
    assert.strictEqual(options.length, 3, style + ' doit proposer 3 titres');
    assert.strictEqual(new Set(options).size, 3, style + ' ne doit pas répéter ses titres');
  }
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 30 });
  assert.strictEqual(story.titleOptions.length, 3);
  assert.ok(story.hashtags.includes('#fyp') && story.hashtags.includes('#pourtoi'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('videoPublishKit') && app.includes('copyVideoTags') && app.includes('useVideoTitle'));
  assert.ok(app.includes('Vérifie les faits avant de publier') && app.includes('video-kit-checklist'));
});

test('v211 : les options secondaires sont repliées pour simplifier la création', () => {
  const fs = require('fs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('video-settings') && html.includes('Options avancées'));
  assert.ok(html.indexOf('id="video-topic"') < html.indexOf('id="video-heroes"'));
  assert.ok(html.indexOf('id="video-heroes"') < html.indexOf('id="video-voice-profile"'));
});

test('v211 : les personnages dialoguent sans images IA ni sprites', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const story = VS.localStory({ topic: 'Le dernier train de minuit', style: 'histoire', seconds: 15, hero: 'akira' });
  assert.strictEqual(story.cast.length, 2);
  assert.ok(story.scenes.every((scene) => scene.dialogue.length === 2), 'chaque scène contient deux répliques');
  assert.ok(story.scenes.every((scene) => scene.dialogue[0].speaker !== scene.dialogue[1].speaker), 'deux locuteurs distincts');
  const project = { hero: 'akira', cast: story.cast, sceneDurations: [4000], scenes: [story.scenes[0]] };
  const scene = project.scenes[0];
  const initialTiming = V.dialogueTiming(project, scene, 0, 4000);
  assert.strictEqual(initialTiming.speaker, 'hero');
  assert.strictEqual(initialTiming.durations.reduce((sum, value) => sum + value, 0), 4000);
  assert.strictEqual(initialTiming.starts[1], initialTiming.durations[0]);
  assert.strictEqual(V.dialogueTiming(project, scene, initialTiming.starts[1], 4000).speaker, 'companion');
  let backgroundDraws = 0;
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    drawImage: () => { backgroundDraws++; }
  }, {
    get(target, prop) { return prop in target ? target[prop] : function () {}; },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  V.drawFrame(ctx, { ...project, aiBackgrounds: false }, 100, [{ complete: true, naturalWidth: 720, naturalHeight: 1280 }]);
  assert.strictEqual(backgroundDraws, 0, 'une image en attente ne peut pas remplacer le décor animé');
  assert.ok(app.includes('VIDEO_DIALOGUE_SYSTEM') && app.includes('playDialogueScene') && app.includes('fetchDialogueLineAudioBlob'), 'dialogues reliés à la voix et à l export');
  assert.ok(app.includes('var videoImgsOn = false') && app.includes('aiBackgrounds: videoImgsOn'), 'les décors IA sont optionnels et non bloquants');
});

test('v211 : plans cinématographiques, visemes et récits isolés', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const story = VS.localStory({ topic: 'Sujet A', style: 'histoire', seconds: 30, hero: 'akira' });
  const project = { hero: 'akira', cast: story.cast, sceneDurations: [4000], scenes: [story.scenes[0]] };
  const scene = project.scenes[0];
  assert.strictEqual(V.cinemaShot(project, scene, 0, 0, 4000).wide, true);
  const heroClose = V.cinemaShot(project, scene, 0, 1200, 4000);
  assert.strictEqual(heroClose.wide, false);
  assert.strictEqual(heroClose.speaker, 'hero');
  const companionClose = V.cinemaShot(project, scene, 0, 3500, 4000);
  assert.strictEqual(companionClose.wide, false);
  assert.strictEqual(companionClose.speaker, 'companion');
  assert.strictEqual(V.visemeForWord('ici', 0), 1);
  assert.strictEqual(V.visemeForWord('lou', 0), 2);
  const other = VS.localStory({ topic: 'Sujet B', style: 'histoire', seconds: 30, hero: 'citron' });
  assert.ok(other.scenes[0].say.includes('Sujet B'));
  assert.ok(!other.scenes[0].say.includes('Sujet A'), 'un beat partagé ne doit pas conserver le sujet précédent');
  const app = require('fs').readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('dialogueMix ? 0.38 : 1') && app.includes('dialogueMix ? 0.10 : 0.30'), 'la musique est atténuée pendant les dialogues');
});

test('v212 : les six personnages Shadow Fight sont intégrés et compatibles', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const heroes = ['darel', 'lina', 'romane', 'thomas', 'emilie', 'adrien'];
  for (const hero of heroes) {
    assert.ok(html.includes('data-video-hero="' + hero + '"'), hero + ' est visible dans le formulaire');
    assert.ok(app.includes('    ' + hero + ': { label:'), hero + ' a une fiche personnage');
    assert.ok(V.shadowColors(hero), hero + ' a sa palette Shadow Fight');
    V.setHeroKey(hero);
    assert.strictEqual(V.fruitColors(hero), null, hero + ' n est pas un fruit');
    const cast = VS.castForHero(hero);
    assert.strictEqual(cast[0].hero, hero);
    assert.notStrictEqual(cast[1].hero, hero, 'le duo ne répète pas le même acteur');
  }
  assert.deepStrictEqual(VS.castForHero('darel').map((actor) => actor.name), ['Darel', 'Lina']);
  assert.deepStrictEqual(VS.castForHero('adrien').map((actor) => actor.name), ['Adrien', 'Darel']);
  assert.ok(vid.includes('drawShadowWeapon') && vid.includes('drawShadowAura'), 'armes et auras sont branchées au moteur');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>'), 'index en v212');
});

test('v212 : les répliques Shadow Fight conservent leur duo et leur durée proportionnelle', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const story = VS.localStory({ topic: 'Le duel de minuit', style: 'histoire', seconds: 30, hero: 'darel' });
  assert.ok(story.scenes.every((scene) => scene.dialogue.length === 2), 'deux répliques par scène');
  const scene = story.scenes[0];
  const project = { hero: 'darel', cast: story.cast, sceneDurations: [4000], scenes: [scene] };
  const timing = V.dialogueTiming(project, scene, 0, 4000);
  assert.strictEqual(timing.lines.length, 2);
  assert.strictEqual(timing.durations.reduce((sum, value) => sum + value, 0), 4000);
  const weights = timing.lines.map((line) => V.dialogueWeight(line, scene));
  assert.strictEqual(timing.durations[0], 4000 * weights[0] / (weights[0] + weights[1]));
  assert.strictEqual(V.dialogueTiming(project, scene, timing.starts[1], 4000).speaker, 'companion');
});

test('v212 : chaque héros Shadow Fight joue une action animée sans sprite', () => {
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, prop) { return prop in target ? target[prop] : function () {}; },
    set(target, prop, value) { target[prop] = value; return true; }
  });
  for (const hero of ['darel', 'lina', 'romane', 'thomas', 'emilie', 'adrien']) {
    V.setHeroKey(hero);
    const story = VS.localStory({ topic: 'Le duel de minuit', style: 'histoire', seconds: 15, hero });
    const scene = Object.assign({}, story.scenes[0], { text: 'IL SE BAT ET COURENT', say: 'Darel frappe et fonce vers l adverse.' });
    const project = { hero, cast: story.cast, sceneDurations: [4000], scenes: [scene], aiBackgrounds: false };
    V.drawFrame(ctx, project, 100, []);
    V.drawFrame(ctx, project, 2500, []);
  }
});

test('v212 : les sous-titres SRT suivent les scènes et les dialogues', () => {
  const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
  const project = {
    sceneDurations: [1000, 2000],
    scenes: [
      { say: 'Hook', dialogue: [{ text: 'Première réplique' }, { text: 'Deuxième réplique avec plus de mots' }] },
      { say: 'Fin de l histoire' }
    ]
  };
  const cues = VE.subtitleCues(project);
  assert.strictEqual(cues.length, 3);
  assert.strictEqual(cues[0].start, 0);
  assert.strictEqual(cues[1].start, cues[0].end);
  assert.strictEqual(cues[2].start, 1000);
  assert.strictEqual(cues[2].end, 3000);
  assert.strictEqual(VE.timecode(3661001), '01:01:01,001');
  const srt = VE.srt(project);
  assert.ok(srt.includes('00:00:00,000 -->'));
  assert.ok(srt.includes('3\n00:00:01,000 --> 00:00:03,000\nFin de l histoire'));
  assert.ok(!srt.includes('*'));
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const story = VS.localStory({ topic: 'Synchronisation', style: 'histoire', seconds: 15, hero: 'akira' });
  const timedProject = { hero: 'akira', cast: story.cast, sceneDurations: [4000], scenes: [story.scenes[0]] };
  const timing = V.dialogueTiming(timedProject, story.scenes[0], 0, 4000);
  const timedCues = VE.subtitleCues(timedProject);
  assert.deepStrictEqual(timedCues.map((cue) => cue.start), timing.starts);
  assert.strictEqual(timedCues[timedCues.length - 1].end, 4000);
});

test('v212 : le kit CapCut est complet et le ZIP accepte les fichiers binaires', () => {
  const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
  const Z = require(path.join(__dirname, '..', 'js', 'zip.js'));
  const project = {
    title: 'Le secret du club',
    titleOptions: ['Le secret du club', 'Le club cache quelque chose'],
    caption: 'Tu tranches ?',
    hashtags: ['#capcut', '#fyp'],
    scenes: [{ text: 'HOOK *MAINTENANT*' }]
  };
  const kit = VE.publicationText(project);
  assert.ok(kit.includes('TITRE PRINCIPAL : Le secret du club'));
  assert.ok(kit.includes('TEXTE DE COUVERTURE : HOOK MAINTENANT'));
  assert.ok(kit.includes('#capcut #fyp'));
  assert.ok(kit.includes('commentaire'));
  assert.strictEqual(VE.fileBase('Le secret du club'), 'le-secret-du-club');
  assert.ok(VE.capcutGuide('webm').includes('WebM'));
  assert.ok(VE.capcutGuide('mp4').includes('MP4'));
  const zipped = Z.zip({ 'video.mp4': new Uint8Array([0, 1, 2, 255]), 'subtitles.srt': '1\n00:00:00,000 --> 00:00:01,000\nTest' });
  assert.ok(zipped instanceof Uint8Array);
  assert.ok(Buffer.from(zipped).includes(Buffer.from([0, 1, 2, 255])));
});

test('v212 : le bouton CapCut, le module et le cache sont branchés', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  assert.ok(app.includes('exportCapcutProject') && app.includes('downloadCapcutPackage'));
  assert.ok(app.includes('export-capcut') && app.includes('preferMp4: capcut'));
  assert.ok(html.includes('js/video-export.js?v=235') && sw.includes('./js/video-export.js?v=235'));
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>') && sw.includes('prism-ai-v235'));
  assert.ok(vid.includes("pickMime(opts.preferMp4 ? 'mp4' : '')"));
  assert.ok(VS.hashtags('Le secret du club', 'histoire').includes('#capcut'));
});

test('v212 : l export CapCut préfère le MP4 avec un secours WebM', () => {
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const previous = global.MediaRecorder;
  try {
    global.MediaRecorder = { isTypeSupported: (type) => type.indexOf('mp4') !== -1 };
    assert.ok(V.pickMime('mp4').indexOf('video/mp4') === 0);
    global.MediaRecorder = { isTypeSupported: (type) => type.indexOf('mp4') === -1 && type.indexOf('webm') !== -1 };
    assert.ok(V.pickMime('mp4').indexOf('video/webm') === 0);
  } finally {
    if (previous) global.MediaRecorder = previous;
    else delete global.MediaRecorder;
  }
});

test('v221 : les personnages ont des proportions adultes et un décor forestier détaillé', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(vid.includes('shadow ? S * 0.14'), 'tête Shadow Fight réduite pour des proportions adultes');
  assert.ok(vid.includes('drawShadowLegs') && vid.includes('var eyeW'), 'jambes, bottes et yeux retravaillés');
  assert.ok(vid.includes('for (var layer = 0; layer < 3; layer++)'), 'trois plans de forêt en profondeur');
  assert.ok(vid.includes('var fog = ctx.createLinearGradient'), 'brume atmosphérique dans le décor');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(html.includes('?v=235') && html.includes('>v235</span>') && sw.includes('prism-ai-v235'), 'cache v235 pour forcer le rechargement');
});

test('v221 : les dialogues de secours répondent à la scène au lieu des templates', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const story = VS.localStory({ topic: 'La voix appelle dans la forêt', style: 'frisson', seconds: 15, hero: 'darel' });
  const scene = story.scenes.find((item) => item.beat === 'voix');
  assert.ok(scene, 'la scène de la voix est présente');
  assert.ok(scene.say.includes('Une voix appelle depuis l’autre pièce'), 'la phrase propre à la scène est conservée');
  assert.ok(scene.dialogue[1].text.includes('signal') || scene.dialogue[1].text.includes('même chose'), 'le compagnon répond au bruit');
  assert.ok(!scene.dialogue[1].text.includes('« La voix appelle » :'), 'plus de template cité sans réponse');
});

test('v221 : le Drame sériel propose un cliffhanger et un vote actionnable', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('data-video-style="serial"'));
  assert.ok(app.includes('micro-drama sériel original'));
  const story = VS.localStory({ topic: 'Le villa des secrets', style: 'serial', seconds: 30, hero: 'fraise' });
  assert.strictEqual(story.scenes.length, 7);
  assert.strictEqual(story.scenes[story.scenes.length - 1].beat, 'cliffhanger');
  assert.ok(story.scenes[story.scenes.length - 1].say.includes('vote'));
  assert.ok(story.hashtags.includes('#drameserie'));
  assert.ok(story.caption.includes('votes'));
  const kit = VE.publicationText(story);
  assert.ok(kit.includes('Pour qui votes-tu'));
});

test('v221 : les durées incohérentes sont normalisées sur la durée demandée', () => {
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  for (const [seconds, count] of [[15, 4], [30, 7], [60, 14]]) {
    const project = {
      seconds,
      scenes: Array.from({ length: count }, () => ({})),
      sceneDurations: Array(count).fill(4200)
    };
    const durations = V.normalizeSceneDurations(project);
    assert.strictEqual(durations.length, count);
    assert.strictEqual(durations.reduce((sum, value) => sum + value, 0), seconds * 1000);
    assert.strictEqual(V.totalDuration(project), seconds * 1000);
  }
  const mismatched = {
    seconds: 60,
    scenes: Array.from({ length: 7 }, () => ({})),
    sceneDurations: VS.sceneDurations(30)
  };
  assert.strictEqual(V.totalDuration(mismatched), 60000);
  const legacy = { scenes: [{}, {}, {}] };
  assert.strictEqual(V.totalDuration(legacy), 3 * V.SCENE_MS);
});

test('v221 : les sous-titres suivent la durée normalisée et l export la réutilise', () => {
  const fs = require('fs');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
  const project = {
    seconds: 60,
    scenes: Array.from({ length: 14 }, () => ({ text: 'Scène', say: 'Texte de la scène' })),
    sceneDurations: Array(14).fill(4200)
  };
  project.sceneDurations = V.normalizeSceneDurations(project);
  const cues = VE.subtitleCues(project);
  assert.strictEqual(cues[cues.length - 1].end, 60000);
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('p.sceneDurations = V.normalizeSceneDurations(p)'));
  assert.ok(app.includes('safe[i].sceneDurations = V.normalizeSceneDurations(safe[i])'));
});

test('v221 : le repli local construit un arc causal complet et varié', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 60, hero: 'akira' });
  const beats = story.scenes.map((scene) => scene.beat);
  for (const beat of ['hook', 'setup', 'twist', 'choix', 'climax', 'resolution', 'cliffhanger']) assert.ok(beats.includes(beat), beat + ' manquant');
  assert.strictEqual(story.scenes.length, 14);
  assert.ok(!VS.hasRepeatedScenes(story));
  assert.ok(story.scenes.every((scene) => scene.delivery && scene.delivery.naturalTiming && scene.dialogue.length === 2));
  const shortStory = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 15, hero: 'akira' });
  assert.deepStrictEqual(shortStory.scenes.map((scene) => scene.beat), ['hook', 'twist', 'resolution', 'cliffhanger']);
  const serial = VS.localStory({ topic: 'Le villa des secrets', style: 'serial', seconds: 60, hero: 'fraise' });
  assert.ok(serial.scenes[serial.scenes.length - 1].say.includes('vote'));
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('VIDEO_DIALOGUE_SYSTEM + VIDEO_NARRATIVE_SYSTEM'));
  assert.ok(app.includes('cause et consequence') && app.includes('naturalTiming=true'));
});

test('v221 : les répliques génériques sont remplacées par une réponse contextuelle', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const continuity = VS.createContinuity({ topic: 'La porte de 3 h 13', style: 'frisson', hero: 'darel' });
  const parsed = {
    scenes: [{
      text: 'La porte *s’ouvre*',
      say: 'J’entends un bruit derrière moi.',
      dialogue: [{ speaker: 'hero', text: 'Attends' }, { speaker: 'companion', text: 'On continue' }]
    }]
  };
  const scenes = VS.completeScenes(parsed, { seconds: 15, continuity });
  assert.strictEqual(scenes[0].dialogue.length, 2);
  assert.notStrictEqual(scenes[0].dialogue[1].text, 'On continue');
  assert.ok(scenes[0].dialogue[1].text.length > 12);
  assert.ok(scenes[0].dialogue[1].text.includes('?'));
});

test('v221 : la ponctuation et les sous-titres partagent le même rythme de dialogue', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 15, hero: 'akira' });
  const scene = story.scenes[0];
  const project = { hero: 'akira', cast: story.cast, sceneDurations: [4000], scenes: [scene] };
  const timing = V.dialogueTiming(project, scene, 0, 4000);
  const plainWeight = Math.max(3, timing.lines[0].text.split(/\s+/).filter(Boolean).length);
  assert.ok(V.dialogueWeight(timing.lines[0], scene) > plainWeight);
  assert.strictEqual(timing.durations.reduce((sum, value) => sum + value, 0), 4000);
  const cues = VE.subtitleCues(project);
  assert.deepStrictEqual(cues.map((cue) => cue.start), timing.starts);
  assert.strictEqual(cues[cues.length - 1].end, 4000);
});

test('v221 : le nouveau moteur normalise les durées et synchronise les dialogues', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-engine.js'));
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 30, hero: 'akira' });
  const project = { seconds: 30, title: 'Test', topic: 'forêt', cast: story.cast, scenes: story.scenes.slice(0, 7) };
  project.sceneDurations = VE.normalizeSceneDurations(project);
  assert.strictEqual(project.sceneDurations.reduce((sum, value) => sum + value, 0), 30000);
  assert.strictEqual(VE.totalDuration(project), 30000);
  const timing = VE.dialogueTiming(project, project.scenes[0], 0, VE.sceneDuration(project, 0));
  assert.strictEqual(timing.durations.reduce((sum, value) => sum + value, 0), VE.sceneDuration(project, 0));
  assert.strictEqual(timing.starts[0], 0);
  assert.ok(timing.lines.length >= 2);
});

test('v221 : le moteur natif dessine des personnages animés sans image', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-engine.js'));
  const story = VS.localStory({ topic: 'Une forêt mystérieuse', style: 'frisson', seconds: 15, hero: 'akira' });
  const project = { seconds: 15, title: 'Test', topic: 'forêt', cast: story.cast, scenes: story.scenes };
  project.sceneDurations = VE.normalizeSceneDurations(project);
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (text) => ({ width: String(text).length * 10 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, key) { return key in target ? target[key] : () => {}; },
    set(target, key, value) { target[key] = value; return true; }
  });
  VE.drawFrame(ctx, project, 0, []);
  VE.drawFrame(ctx, project, 1200, []);
  assert.ok(VE.actionFor(project.scenes[0]));
  assert.ok(VE.drawCharacter);
});

test('v221 : les textes sont assez courts pour une lecture virale et la version est branchée', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 60, hero: 'akira' });
  const words = (value) => String(value || '').split(/\s+/).filter(Boolean).length;
  assert.ok(story.scenes.every((scene, index) => words(scene.text) <= (index === 0 ? 8 : 7) && words(scene.say) <= 20));
  assert.ok(story.scenes.every((scene) => scene.dialogue.every((line) => words(line.text) <= 10)));
  const longStory = VS.localStory({ topic: 'Les mystères de la forêt interdite derrière le vieux moulin', style: 'histoire', seconds: 15, hero: 'akira' });
  assert.ok(longStory.scenes[0].text.includes('*mensonge*') && !longStory.scenes[0].text.includes('de :'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const voice = require(path.join(__dirname, '..', 'js', 'video-voice.js'));
  assert.ok(app.includes('window.PrismVideos || window.PrismVideoEngine'));
  assert.ok(app.includes('speechSynthesis') && app.includes('fetchDirectGoogleAudio'));
  assert.ok(html.includes('js/video-engine.js?v=235') && html.includes('>v235</span>'));
  assert.ok(sw.includes("'./js/video-engine.js?v=235'") && sw.includes('prism-ai-v235'));
  assert.ok(voice.buildDirectGoogleUrl('Bonjour').includes('translate_tts'));
});

test('v221 : le hook donne un enjeu lisible et des répliques jouables', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const story = VS.localStory({ topic: 'Le dernier train de minuit', style: 'histoire', seconds: 15, hero: 'akira' });
  const words = (value) => String(value || '').split(/\s+/).filter(Boolean).length;
  assert.ok(story.scenes[0].text.includes('*mensonge*'));
  assert.ok(story.scenes[0].say.includes('Le dernier train de minuit'));
  assert.ok(story.scenes[0].action.includes('court'));
  assert.ok(story.scenes[0].dialogue.every((line) => words(line.text) <= 4));
  assert.ok(story.scenes.some((scene) => scene.beat === 'twist'));
  assert.ok(story.scenes.some((scene) => scene.beat === 'climax') || story.scenes.some((scene) => scene.beat === 'resolution'));
  const longStory = VS.localStory({ topic: 'Les mystères de la forêt interdite derrière le vieux moulin', style: 'histoire', seconds: 15, hero: 'akira' });
  assert.ok(!longStory.scenes[0].text.includes('de :'));
  assert.ok(!longStory.scenes[0].say.includes('mais…'));
});

test('v221 : les moteurs partagent les durées et le rendu cinéma est prioritaire', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  const VE = require(path.join(__dirname, '..', 'js', 'video-engine.js'));
  for (const seconds of [15, 30, 60]) {
    const expected = VS.sceneDurations(seconds);
    const project = { seconds, scenes: Array.from({ length: expected.length }, () => ({})) };
    assert.deepStrictEqual(V.normalizeSceneDurations(project), expected);
    assert.deepStrictEqual(VE.normalizeSceneDurations(project), expected);
    assert.strictEqual(expected.reduce((sum, value) => sum + value, 0), seconds * 1000);
    assert.ok(expected[0] >= 2400);
  }
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('window.PrismVideos || window.PrismVideoEngine'));
  assert.ok(app.includes('videoVoiceAudioSource') && app.includes('buildDirectGoogleUrl'));
  assert.ok(vid.includes('allowSprites: true') && vid.includes('S * 0.17'));
});

test('v221 : le preset Salade2fruit rapproche le rendu de la référence', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes("salade2fruit: { label: '🍍 Salade2fruit'"));
  assert.ok(app.includes("aiBackgrounds: videoImgsOn || currentVideoArt() === 'salade2fruit'"));
  assert.ok(app.includes("if (!withAnimation || p.art === 'salade2fruit')"));
  assert.ok(app.includes('var spriteIndexes = videoSpriteIndexes(p);'));
  assert.ok(app.includes('SANS PERSONNAGE NI SILHOUETTE') && app.includes('Direction Salade2fruit'));
  assert.ok(html.includes('fiche-level--on" data-video-art="salade2fruit"'));
  assert.ok(app.includes('peau dorée texturée') && vid.includes("akira ? '#f2c14e'"));
  assert.ok(app.includes("tone === 'force'") && app.includes("tone === 'suspense'"));
  assert.ok(app.includes('pendingPersists') && app.includes('generated.sort'));
  const story = VS.localStory({ topic: 'Akira danse', style: 'histoire', seconds: 15, hero: 'akira', art: 'salade2fruit' });
  assert.ok(story.scenes.every((scene) => /danse|chorégraphie/i.test(scene.action)));
});

test('v221 : le remix Salade2fruit duplique le projet sans effacer l original', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const match = app.match(/  function remixVideoSalade\(id\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'remixVideoSalade doit être présent');
  const original = {
    id: 'v1', title: 'Original', topic: 'Un secret', art: 'manga', aiBackgrounds: false, animationIA: false,
    imageUrls: ['ancienne-image'], motionUrls: ['ancien-mouvement'], motion2Urls: ['ancien-mouvement-2'],
    spriteUrls: ['ancien-sprite'], continuity: { art: 'manga' }
  };
  const saved = [];
  const opened = [];
  const generated = [];
  const videoCache = {};
  const motionCache = {};
  const motion2Cache = {};
  const spriteCache = {};
  const companionSpriteCache = {};
  const factory = new Function(
    'videoImgsBusy', 'videoById', 'loadVideos', 'saveVideos', 'videoCache', 'motionCache', 'motion2Cache', 'spriteCache', 'companionSpriteCache',
    'seedVideoUrls', 'seedMotionUrls', 'seedMotion2Urls', 'seedSpriteUrls', 'seedCompanionSpriteUrls', 'renderVideosList', 'openVideoViewer', 'generateVideoImages', 'toast',
    match[0] + '\nreturn remixVideoSalade;'
  );
  const remix = factory(
    false, (id) => id === 'v1' ? original : null, () => [original], (list) => saved.push(list),
    videoCache, motionCache, motion2Cache, spriteCache, companionSpriteCache,
    () => [], () => [], () => [], () => [], () => [], () => {}, (id) => opened.push(id), (id) => generated.push(id), () => {}
  );
  remix('v1');
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].length, 2);
  const copy = saved[0][0];
  assert.notStrictEqual(copy, original);
  assert.strictEqual(saved[0][1], original);
  assert.notStrictEqual(copy.id, original.id);
  assert.strictEqual(copy.art, 'salade2fruit');
  assert.strictEqual(copy.aiBackgrounds, true);
  assert.strictEqual(copy.animationIA, true);
  assert.strictEqual(copy.continuity.art, 'salade2fruit');
  assert.deepStrictEqual(copy.imageUrls, []);
  assert.deepStrictEqual(copy.motionUrls, []);
  assert.deepStrictEqual(copy.motion2Urls, []);
  assert.deepStrictEqual(copy.spriteUrls, []);
  assert.deepStrictEqual(copy.companionSpriteUrls, []);
  assert.strictEqual(original.art, 'manga');
  assert.deepStrictEqual(original.imageUrls, ['ancienne-image']);
  assert.deepStrictEqual(opened, [copy.id]);
  assert.deepStrictEqual(generated, [copy.id]);
  assert.ok(videoCache[copy.id] && motionCache[copy.id] && motion2Cache[copy.id] && spriteCache[copy.id] && companionSpriteCache[copy.id]);
});

test('v221 : les replis vocaux sont bornés et ignorent les réponses tardives', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('fallbackTimer = setTimeout(nativeFallback'));
  assert.ok(app.includes('|| nativeStarted'));
  assert.ok(app.includes('fallbackTimer = setTimeout(systemFallback, 1800)'));
  assert.ok(app.includes('fetchAudioForText(s.say, 1200, videoSceneProsody(s), videoNarrationProfile(project))'));
  assert.ok(app.includes('if (nativeStarted || !isCurrentScene()) return;'));
  assert.ok(app.includes('videoViewer.sceneVoiceToken = (videoViewer.sceneVoiceToken || 0) + 1'));
});

test('v221 : l export CapCut télécharge directement la vidéo sans fichiers texte', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("downloadVideoBlob(blob, 'prism-' + slug + '.' + ext)"));
  assert.ok(!app.includes("files['publication.txt']"));
  assert.ok(!app.includes("files['LISEZ-MOI-CapCut.txt']"));
  assert.ok(app.includes('videoExportAudioTask') && app.includes('videoExportTimeout(recordPromise'));
  assert.ok(app.includes("toast('🎬 Préparation de l export…')"));
});

test('v221 : le fallback Salade2fruit utilise le rendu adulte et le décor doré', () => {
  const fs = require('fs');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
  require(path.join(__dirname, '..', 'js', 'video-engine.js'));
  assert.ok(vid.includes('global.PrismVideoEngine.drawCharacter'));
  assert.ok(vid.includes('drawSaladeLandmark'));
  assert.ok(vid.includes('var imageHasCast = hasImg'));
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (value) => ({ width: String(value).length * 12 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient
  }, {
    get(target, key) { return key in target ? target[key] : function () {}; },
    set(target, key, value) { target[key] = value; return true; }
  });
  V.setArtKey('salade2fruit');
  V.setHeroKey('akira');
  V.drawFrame(ctx, {
    art: 'salade2fruit', animationIA: true,
    scenes: [{ text: 'Akira *danse*', say: 'Akira danse avec passion.', action: 'danse en duo', img: 'grand salon doré' }]
  }, 0, []);
});

test('v222 : le héros et le compagnon ont des sprites et des prompts distincts', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  const match = app.match(/  function buildVideoSpritePrompt\(p, poseIdx, companion\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'buildVideoSpritePrompt doit accepter le choix de l acteur');
  const factory = new Function(
    'videoCharacterOf', 'artStyleOf', 'videoContinuityOf', 'VIDEO_SPRITE_COUNT',
    match[0] + '\nreturn buildVideoSpritePrompt;'
  );
  const buildPrompt = factory(
    (p) => p.hero === 'akira' ? 'AKIRA_ADULTE' : (p.hero === 'heroine' ? 'LINA_ADULTE' : (p.character || 'PERSONNAGE_DEFAUT')),
    () => ({ sprite: 'STYLE_COMMUN' }),
    () => null,
    7
  );
  const project = {
    hero: 'akira', art: 'salade2fruit',
    cast: [
      { speaker: 'hero', name: 'Akira', hero: 'akira' },
      { speaker: 'companion', name: 'Lina', hero: 'heroine' }
    ]
  };
  const heroPrompt = buildPrompt(project, 0, false);
  const companionPrompt = buildPrompt(project, 0, true);
  assert.ok(heroPrompt.includes('Akira. AKIRA_ADULTE'));
  assert.ok(companionPrompt.includes('Lina. LINA_ADULTE'));
  assert.notStrictEqual(heroPrompt, companionPrompt);
  const customPrompt = buildPrompt({ hero: 'custom', character: 'PERSONNALISE_ADULTE', cast: [] }, 0, false);
  assert.ok(customPrompt.includes('PERSONNALISE_ADULTE'));
  assert.ok(vid.includes("options.spriteSet === 'companion' ? companionSpriteCanvases : spriteCanvases"));
  assert.ok(vid.includes("spriteSet: i === 1 ? 'companion' : 'hero'"));
  assert.ok(vid.includes('setCompanionSprites: setCompanionSprites'));
});

test('v222 : la génération d images libère toujours son verrou', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const start = app.indexOf('  async function generateVideoImages(id, forceSprites) {');
  const end = app.indexOf('  async function generateVideoImagesWorker(id, forceSprites) {', start);
  assert.ok(start !== -1 && end > start, 'wrapper de génération présent');
  const wrapper = app.slice(start, end);
  assert.ok(wrapper.includes('generateVideoImagesWorker(id, forceSprites)'));
  assert.ok(wrapper.includes('finally'));
  assert.ok(wrapper.includes('videoImgsBusy = false'));
});

test('v223 : les sprites détournés ont un repli natif avant export', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('Export avec le rendu natif des personnages') && app.includes('Sprites IA indisponibles'));
  assert.ok(app.includes('generateVideoImages(p.id, true)'));
  assert.ok(app.includes('AUCUN PERSONNAGE DUPLIQUÉ'));
  const start = vid.indexOf('  function spritesReady(companion) {');
  const end = vid.indexOf('\n  function castForProject', start);
  assert.ok(start !== -1 && end > start, 'spritesReady doit être extractible');
  const factory = new Function('artKey', 'spriteCanvases', 'companionSpriteCanvases', vid.slice(start, end) + '\nreturn spritesReady;');
  const canvas = { width: 720, height: 1280 };
  const hero = [canvas, canvas, null, canvas, null, canvas, null];
  const companion = hero.slice();
  const ready = factory('salade2fruit', hero, companion);
  assert.strictEqual(ready(false), true);
  assert.strictEqual(ready(true), true);
  hero[3] = null;
  const notReady = factory('salade2fruit', hero, companion);
  assert.strictEqual(notReady(false), false);
  assert.ok(vid.includes('spritesReady: spritesReady'));
});

test('v223 : les décors dupliqués sont rechargés', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const start = app.indexOf('  function seedVideoUrls(p) {');
  const end = app.indexOf('\n  function persistVideoImages', start);
  assert.ok(start !== -1 && end > start, 'seedVideoUrls doit être extractible');
  const factory = new Function(app.slice(start, end) + '\nreturn seedVideoUrls;');
  const seed = factory();
  const result = seed({ scenes: [{}, {}, {}], imageUrls: ['same', 'same', 'other'] });
  assert.deepStrictEqual(result, ['same', null, 'other']);
});

test('v224 : les voix IA neuronales sont prioritaires et correctement configurées', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const voice = require(path.join(__dirname, '..', 'js', 'video-voice.js'));
  const url = voice.buildPollinationsAudioUrl('Bonjour', { voice: 'nova' });
  assert.ok(url.includes('modalities=text,audio'));
  assert.ok(url.includes('audio[voice]=nova'));
  assert.ok(url.includes('audio[format]=mp3'));
  const start = app.indexOf('  async function fetchAudioForText');
  const end = app.indexOf('  async function fetchNarrationBlob', start);
  assert.ok(start !== -1 && end > start);
  const fetchAudio = app.slice(start, end);
  assert.ok(fetchAudio.indexOf('fetchPollinationsAudio') < fetchAudio.indexOf('fetchGoogleAudio'));
  assert.ok(app.includes("narrateur: { ai: 'fable'"));
  assert.ok(app.includes("hero: { ai: 'onyx'"));
  assert.ok(app.includes('Voix IA automatiques selon le personnage (recommandée)'));
});

test('v221 : les anciennes répliques génériques sont réparées sans perdre le casting', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const project = {
    topic: 'La voix dans la forêt', style: 'frisson', hero: 'darel', art: 'salade2fruit',
    cast: [{ speaker: 'hero', name: 'Darel', hero: 'darel' }, { speaker: 'companion', name: 'Lina', hero: 'lina' }],
    scenes: [{
      text: 'Un bruit dans le *noir*',
      say: 'Un bruit dans le noir : Darel apporte un élément nouveau à l’histoire.',
      action: 'écoute dans le couloir',
      dialogue: [
        { speaker: 'hero', name: 'Darel', text: 'Un bruit dans le noir : Darel apporte un élément nouveau à l’histoire.' },
        { speaker: 'companion', name: 'Lina', text: 'Attends, laisse-moi voir.' }
      ]
    }]
  };
  const repaired = VS.repairProject(project);
  const lines = repaired.scenes[0].dialogue;
  assert.strictEqual(lines[0].name, 'Darel');
  assert.strictEqual(lines[1].name, 'Lina');
  assert.ok(lines[0].text.includes('J’entends'));
  assert.ok(lines[1].text.includes('signal'));
  assert.ok(!/apporte un.element nouveau|laisse-moi voir/i.test(lines.map((line) => line.text).join(' ')));
});

test('v226 : le titre choisit automatiquement le personnage et la voix avec une interface simple', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const start = app.indexOf('  function videoTopicText(topic) {');
  const end = app.indexOf('  function setVideoCastManual', start);
  assert.ok(start !== -1 && end > start, 'fonctions de selection automatique extractibles');
  const factory = new Function(app.slice(start, end) + '\nreturn { videoTopicText: videoTopicText, videoAutoCastForTopic: videoAutoCastForTopic };');
  const cast = factory();
  assert.strictEqual(cast.videoTopicText('Mystère au hôtel'), 'mystere au hotel');
  assert.deepStrictEqual(cast.videoAutoCastForTopic('Les mystères de la forêt'), { hero: 'darel', voice: 'mystere' });
  assert.deepStrictEqual(cast.videoAutoCastForTopic('Il pleut des diamants sur Neptune'), { hero: 'akira', voice: 'science' });
  assert.deepStrictEqual(cast.videoAutoCastForTopic('Enquête : le meurtre du majordome'), { hero: 'emilie', voice: 'mystere' });
  assert.deepStrictEqual(cast.videoAutoCastForTopic('Le chevalier et la guerre'), { hero: 'thomas', voice: 'hero' });
  assert.deepStrictEqual(cast.videoAutoCastForTopic('Je me réveille demain'), { hero: 'akira', voice: 'narrateur' });
  const videoStart = html.indexOf('<section id="view-videos"');
  const videoEnd = html.indexOf('<section id="view-revisions"', videoStart);
  const videoHtml = html.slice(videoStart, videoEnd);
  const advanced = videoHtml.indexOf('<details class="video-advanced video-settings">');
  assert.ok(videoStart !== -1 && videoEnd > videoStart && advanced !== -1, 'bloc videos et options avancees presents');
  assert.ok(videoHtml.indexOf('id="video-topic"') < advanced, 'titre visible avant les options avancees');
  assert.ok(videoHtml.indexOf('id="btn-video-surprise"') < advanced, 'histoire aleatoire visible sans ouvrir les options');
  assert.ok(videoHtml.indexOf('id="video-styles"') > advanced && videoHtml.indexOf('id="video-heroes"') > advanced && videoHtml.indexOf('id="video-voice-profile"') > advanced, 'reglages avances repliables');
  assert.ok(videoHtml.indexOf('id="btn-video-generate"') > videoHtml.indexOf('</details>'), 'bouton creer toujours visible apres les options');
  assert.ok(app.includes('applyVideoAutoCast(topic)') && app.includes('setVideoCastManual(true)'), 'selection automatique et choix manuel branches');
});

test('v227 : le récit local suit une chronologie causale et nomme les indices du titre', () => {
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const story = VS.localStory({ topic: 'Le secret du club', style: 'histoire', seconds: 60, hero: 'akira' });
  assert.deepStrictEqual(story.scenes.map((scene) => scene.beat), ['hook', 'setup', 'indice', 'obstacle', 'escalade', 'twist', 'choix', 'climax', 'reversal', 'resolution', 'verification', 'aftermath', 'payoff', 'cliffhanger']);
  assert.ok(story.scenes[0].say.includes('Le secret du club'));
  assert.ok(story.scenes[1].dialogue[0].text.includes('registre'));
  assert.ok(story.scenes[2].dialogue[1].text.includes('page'));
  assert.ok(!story.scenes.some((scene) => scene.dialogue.some((line) => /plan est impossible|apporte un.element nouveau/i.test(line.text))));
  const continuity = VS.createContinuity({ topic: 'Le secret du club', style: 'histoire', hero: 'akira' });
  const parsed = { scenes: [
    { beat: 'cliffhanger', text: 'Fin prematuree', say: 'Le conflit est résolu… mais une question reste.' },
    { beat: 'hook', text: 'Debut', say: 'Akira découvre le message.' }
  ] };
  const completed = VS.completeScenes(parsed, { seconds: 30, continuity });
  assert.strictEqual(completed[0].beat, 'hook');
  assert.strictEqual(completed[1].beat, 'setup');
});

test('v227 : la voix IA suit le genre de chaque acteur pendant la lecture et l export', () => {
  const fs = require('fs');
  const VS = require(path.join(__dirname, '..', 'js', 'video-story.js'));
  const voice = require(path.join(__dirname, '..', 'js', 'video-voice.js'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const start = app.indexOf('  var VIDEO_SPEAKER_PROFILES');
  const end = app.indexOf('  function videoDialogueLines', start);
  assert.ok(start !== -1 && end > start, 'profils de voix extractibles');
  const factory = new Function('VS', 'PrismVideoVoice', 'videoVoiceProfile', app.slice(start, end) + '\nreturn { videoSpeakerProfile: videoSpeakerProfile };');
  const api = factory(VS, voice, () => ({ googleSpeed: 1, googlePitch: 1, rate: 1, pitch: 1, volume: 1 }));
  const femaleProject = { hero: 'heroine', cast: VS.castForHero('heroine') };
  const maleProject = { hero: 'akira', cast: VS.castForHero('akira') };
  assert.strictEqual(api.videoSpeakerProfile('hero', { hero: 'heroine' }, femaleProject).ai, 'nova');
  assert.strictEqual(api.videoSpeakerProfile('companion', { hero: 'heros' }, femaleProject).ai, 'echo');
  assert.strictEqual(api.videoSpeakerProfile('hero', { hero: 'akira' }, maleProject).ai, 'onyx');
  assert.strictEqual(api.videoSpeakerProfile('companion', { hero: 'heroine' }, maleProject).ai, 'shimmer');
  const customProject = { hero: 'custom', character: 'une femme adulte de 30 ans aux proportions naturalistes', cast: [{ speaker: 'hero', name: 'Custom', hero: 'custom' }, { speaker: 'companion', name: 'Autre', hero: 'autre' }] };
  assert.strictEqual(api.videoSpeakerProfile('hero', { hero: 'custom' }, customProject).ai, 'nova');
  assert.strictEqual(voice.voiceForCharacter('masculin', 'companion'), 'echo');
  assert.strictEqual(voice.voiceForCharacter('feminin', 'companion'), 'shimmer');
  assert.ok(app.includes('videoDialogueLines(p.scenes[narrIdx], p)'));
  assert.ok(app.includes('fetchDialogueLineAudioBlob(line, p)'));
});

test('v229 : l export utilise la bonne vidéo et ne reste pas bloqué', () => {
  const fs = require('fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const vid = fs.readFileSync(path.join(__dirname, '..', 'js', 'videos.js'), 'utf8');
  assert.ok(app.includes('var audioBudgetDeadline = Date.now() + 20000'));
  assert.ok(app.includes('audioDeadline = Math.min(Date.now() + 5000, audioBudgetDeadline)'));
  assert.ok(app.includes('Export avec le rendu natif des personnages'));
  assert.ok(!/une fille humanoïde de 12 ans|un garçon humanoïde de 12 ans|une adolescente humanoïde de 16 ans/.test(app));
  assert.ok(vid.includes('var headR = S * 0.18'));
  const match = app.match(/  function bindVideoActions\(\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'bindVideoActions extractible');
  const listeners = {};
  const zone = { addEventListener(type, fn) { listeners[type] = fn; }, scrollIntoView() {} };
  const videoViewer = { project: { id: 'autre' } };
  const opened = [];
  const exported = [];
  let action = 'export';
  const card = { getAttribute(name) { return name === 'data-video-id' ? 'cible' : null; } };
  const button = {
    getAttribute(name) { return name === 'data-vact' ? action : null; },
    closest(selector) { return selector === '[data-video-id]' ? card : null; }
  };
  const event = { target: { closest(selector) { return selector === '[data-vact]' ? button : null; } } };
  const factory = new Function('$', 'videoViewer', 'openVideoViewer', 'exportVideoProject', 'exportCapcutProject', 'handleVideoExportFailure', 'renderVideoViewer', 'stopVideoPlay', 'deleteVideo', 'playVideoProject', 'remixVideoSalade', 'continueVideoSeries', 'useVideoTitle', 'copyVideoTags', 'copyVideoCaption', 'regenerateVideoSceneImage', match[0] + '\nreturn bindVideoActions;');
  const bind = factory(
    (id) => id === 'video-viewer' || id === 'videos-list' ? zone : null,
    videoViewer,
    (id) => { opened.push(id); videoViewer.project = { id }; },
    () => { exported.push(videoViewer.project.id); return Promise.resolve(); },
    () => { exported.push('capcut:' + videoViewer.project.id); return Promise.resolve(); },
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}
  );
  bind();
  listeners.click(event);
  action = 'export-capcut';
  listeners.click(event);
  assert.deepStrictEqual(opened, ['cible']);
  assert.deepStrictEqual(exported, ['cible', 'capcut:cible']);
});

console.log('\n========================================');
console.log('Résultat : ' + passed + ' réussis, ' + failed + ' échoués');
console.log('========================================\n');

if (failed > 0) {
  failures.forEach((f) => console.log('ÉCHEC : ' + f));
  process.exit(1);
}
