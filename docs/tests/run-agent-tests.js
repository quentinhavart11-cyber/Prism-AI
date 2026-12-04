/*
 * Prism AI — tests du mode agent (exécution : node docs/tests/run-agent-tests.js)
 * Couvre : interpréteur JavaScript (runner), extraction d'appel d'outil,
 * formatage des résultats, boucle agent complète (streaming simulé).
 */
'use strict';

const assert = require('assert');
const path = require('path');

const R = require(path.join(__dirname, '..', 'js', 'runner.js'));
const SR = require(path.join(__dirname, '..', 'js', 'search.js'));
const A = require(path.join(__dirname, '..', 'js', 'agent.js'));
const L = require(path.join(__dirname, '..', 'js', 'local.js'));

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log('  ✓ ' + name);
    })
    .catch((e) => {
      failed++;
      failures.push(name + ' → ' + e.message);
      console.log('  ✗ ' + name + '\n    ' + e.message);
    });
}

async function run() {
  console.log('\n— Interpréteur JavaScript (runner) —');

  await test('variable result renvoyée', async () => {
    const out = await R.runJavaScript('var result = 2 + 3;');
    assert.strictEqual(out.ok, true);
    assert.strictEqual(out.result, 5);
  });

  await test('objet result sérialisé', async () => {
    const out = await R.runJavaScript('var result = { somme: 1 + 1, liste: [1, 2, 3] };');
    assert.strictEqual(JSON.stringify(out.result), '{"somme":2,"liste":[1,2,3]}');
  });

  await test('console.log capturé', async () => {
    const out = await R.runJavaScript('console.log("bonjour", 42); var result = "fin";');
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.logs, ['bonjour 42']);
  });

  await test('erreur runtime interceptée (ok:false)', async () => {
    const out = await R.runJavaScript('throw new Error("boom");');
    assert.strictEqual(out.ok, false);
    assert.ok(/boom/.test(out.error));
  });

  await test('boucle infinie → timeout (ok:false)', async () => {
    const out = await R.runJavaScript('while (true) {}', 400);
    assert.strictEqual(out.ok, false);
    assert.ok(/Délai dépassé/.test(out.error));
  });

  await test('code vide refusé', async () => {
    const out = await R.runJavaScript('   ');
    assert.strictEqual(out.ok, false);
  });

  await test('sans result : undefined, sans erreur', async () => {
    const out = await R.runJavaScript('var x = 1;');
    assert.strictEqual(out.ok, true);
    assert.strictEqual(out.result, undefined);
  });

  console.log('\n— Extraction d\'appel d\'outil —');

  await test('bloc run-js extrait', () => {
    const call = A.extractToolCall('Avant.\n```run-js\nvar result = 6 * 7;\n```');
    assert.ok(call);
    assert.strictEqual(call.code, 'var result = 6 * 7;');
    assert.ok(call.full.startsWith('```run-js'));
  });

  await test('dernier bloc retenu en priorité', () => {
    const call = A.extractToolCall(
      '```run-js\nvar result = 1;\n```\nmilieu\n```run-js\nvar result = 2;\n```'
    );
    assert.strictEqual(call.code, 'var result = 2;');
  });

  await test('aucun bloc → null', () => {
    assert.strictEqual(A.extractToolCall('```js\nvar x = 1;\n```'), null);
    assert.strictEqual(A.extractToolCall(''), null);
    assert.strictEqual(A.extractToolCall(null), null);
  });

  console.log('\n— Formatage des résultats —');

  await test('résultat OK formaté', () => {
    const text = A.formatToolResult({ ok: true, result: 42, logs: [] });
    assert.ok(/42/.test(text));
  });

  await test('logs inclus', () => {
    const text = A.formatToolResult({ ok: true, result: undefined, logs: ['a', 'b'] });
    assert.ok(/a\nb/.test(text));
  });

  await test('erreur formatée', () => {
    const text = A.formatToolResult({ ok: false, error: 'boom', logs: [] });
    assert.ok(/Erreur/.test(text));
    assert.ok(/boom/.test(text));
  });

  await test('feedback réinjecté au modèle', () => {
    const text = A.buildToolFeedback({ ok: true, result: 7, logs: [] });
    assert.ok(/Résultat de l'exécution/.test(text));
    assert.ok(/7/.test(text));
    assert.ok(/réponse finale/.test(text));
  });

  console.log('\n— Boucle agent complète (streaming simulé) —');

  await test('un tour d\'outil puis réponse finale', async () => {
    const scripted = [
      'Je calcule.\n```run-js\nvar result = 6 * 7;\n```',
      'Le résultat est 42.',
    ];
    let calls = 0;
    const apiMessages = [
      { role: 'system', content: 'Tu es Prism.' },
      { role: 'user', content: 'Combien font 6 × 7 ?' },
    ];
    const started = [];
    const ended = [];

    const out = await A.runAgentLoop({
      apiMessages: apiMessages,
      maxRounds: 4,
      runJavaScript: async () => ({ ok: true, result: 42, logs: ['calc ok'] }),
      streamFn: async (messages, onDelta) => {
        const text = scripted[calls++];
        for (const chunk of text.match(/[\s\S]{1,5}/g)) onDelta(chunk);
        assert.strictEqual(messages, apiMessages);
      },
      onToolStart: (tool) => started.push(tool),
      onToolEnd: (tool, result) => ended.push({ tool, result }),
    });

    assert.strictEqual(out.text, 'Le résultat est 42.');
    assert.strictEqual(out.rounds, 2);
    assert.strictEqual(out.toolRuns, 1);
    assert.strictEqual(started.length, 1);
    assert.strictEqual(ended.length, 1);
    assert.strictEqual(ended[0].result.ok, true);
    assert.strictEqual(apiMessages.length, 4);
    assert.strictEqual(apiMessages[2].role, 'assistant');
    assert.ok(/run-js/.test(apiMessages[2].content));
    assert.strictEqual(apiMessages[3].role, 'user');
    assert.ok(/42/.test(apiMessages[3].content));
  });

  await test('réponse directe sans outil (1 tour)', async () => {
    const apiMessages = [{ role: 'user', content: 'Bonjour' }];
    const out = await A.runAgentLoop({
      apiMessages: apiMessages,
      maxRounds: 4,
      runJavaScript: async () => { throw new Error('ne doit pas être appelé'); },
      streamFn: async (messages, onDelta) => { onDelta('Bonjour !'); },
    });
    assert.strictEqual(out.text, 'Bonjour !');
    assert.strictEqual(out.rounds, 1);
    assert.strictEqual(out.toolRuns, 0);
    assert.strictEqual(apiMessages.length, 1);
  });

  await test('erreur d\'exécution réinjectée au modèle', async () => {
    const scripted = [
      '```run-js\nvar result = boom();\n```',
      'Corrigé : le résultat est 3.',
    ];
    let calls = 0;
    const apiMessages = [{ role: 'user', content: 'test' }];
    const out = await A.runAgentLoop({
      apiMessages: apiMessages,
      maxRounds: 4,
      runJavaScript: async () => ({ ok: false, error: 'boom is not defined', logs: [] }),
      streamFn: async (messages, onDelta) => {
        const text = scripted[calls++];
        onDelta(text);
      },
    });
    assert.strictEqual(out.toolRuns, 1);
    assert.strictEqual(out.text, 'Corrigé : le résultat est 3.');
    assert.ok(/boom is not defined/.test(apiMessages[2].content));
  });

  await test('plafond de tours respecté (maxRounds)', async () => {
    let calls = 0;
    const apiMessages = [{ role: 'user', content: 'test' }];
    const out = await A.runAgentLoop({
      apiMessages: apiMessages,
      maxRounds: 3,
      runJavaScript: async () => ({ ok: true, result: 1, logs: [] }),
      streamFn: async (messages, onDelta) => {
        calls++;
        onDelta('```run-js\nvar result = 1;\n```');
      },
    });
    assert.strictEqual(out.rounds, 3);
    assert.strictEqual(out.toolRuns, 3);
    assert.strictEqual(calls, 3);
  });

  console.log('\n— Moteur local (sans compte) —');

  await test('module local exposé correctement', () => {
    assert.strictEqual(typeof L.isSupported, 'function');
    assert.strictEqual(typeof L.streamLocal, 'function');
    assert.strictEqual(typeof L.abort, 'function');
    assert.ok(L.MODEL_ID.length > 0);
  });

  await test('sans réseau → erreur local_download (téléchargement du moteur impossible), sans vraie requête', async () => {
    assert.strictEqual(L.isSupported(), true);
    try {
      await L.streamLocal({ messages: [{ role: 'user', content: 'test' }], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'local_download');
    }
  });

  console.log('\n— Auto-information (recherche web) —');

  await test('extraction du bloc search-web', () => {
    const call = A.extractToolCall('Je vérifie.\n```search-web\ncapitale de l\'Australie\n```');
    assert.strictEqual(call.lang, 'search-web');
    assert.strictEqual(call.code, 'capitale de l\'Australie');
    assert.strictEqual(A.extractToolCall('```search-web\ntest\n```').lang, 'search-web');
  });

  await test('le dernier outil gagne quand les deux sont présents', () => {
    const call = A.extractToolCall('```run-js\nvar a = 1;\n```\npuis\n```search-web\nquery\n```');
    assert.strictEqual(call.lang, 'search-web');
  });

  await test('boucle agent avec recherche web réussie', async () => {
    let searches = 0;
    const messages = [];
    const out = await A.runAgentLoop({
      apiMessages: messages,
      runJavaScript: async () => { throw new Error('ne doit pas être appelé'); },
      searchWeb: async () => { searches++; return { ok: true, result: 'Canberra est la capitale de l’Australie.' }; },
      maxRounds: 3,
      streamFn: async function (msgs, onChunk) {
        if (messages.length === 0) {
          onChunk('Je cherche.\n```search-web\ncapitale australie\n```');
        } else {
          onChunk('D’après ma recherche : Canberra.');
        }
      },
    });
    assert.strictEqual(searches, 1);
    assert.strictEqual(out.rounds, 2);
    assert.strictEqual(out.toolRuns, 1);
    assert.strictEqual(out.text, 'D’après ma recherche : Canberra.');
  });

  await test('recherche indisponible → erreur propre réinjectée, pas de crash', async () => {
    const out = await A.runAgentLoop({
      apiMessages: [],
      runJavaScript: async () => ({ ok: true, result: null }),
      searchWeb: null,
      maxRounds: 2,
      streamFn: async function (msgs, onChunk) {
        if (msgs.length === 0) onChunk('```search-web\nq\n```');
        else onChunk('OK.');
      },
    });
    assert.strictEqual(out.toolRuns, 1);
    assert.strictEqual(out.text, 'OK.');
  });

  await test('URLs Wikipedia sans clé, origin=* (CORS)', () => {
    const u = SR.buildSearchUrl('tour eiffel', 'fr');
    assert.ok(u.indexOf('https://fr.wikipedia.org/w/api.php') === 0);
    assert.ok(u.indexOf('origin=*') !== -1);
    assert.ok(u.indexOf('srsearch=tour%20eiffel') !== -1);
  });

  await test('parsing des résultats (titres + extraits)', () => {
    assert.strictEqual(SR.formatSearchResults({ query: { search: [{ title: 'A' }, { title: 'B' }] } }), 'A ; B');
    assert.strictEqual(SR.formatSearchResults({ query: { search: [] } }), 'Aucun résultat.');
    assert.strictEqual(SR.pickExtracts({ query: { pages: { '1': { extract: '  Résumé  ' } } } }), 'Résumé');
    assert.strictEqual(SR.pickExtracts({}), '');
  });

  console.log('\n— Résultat —');
  console.log('  ' + passed + ' réussis, ' + failed + ' échoués');
  if (failed > 0) {
    console.log('\nÉchecs :');
    for (const f of failures) console.log('  - ' + f);
    process.exit(1);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
