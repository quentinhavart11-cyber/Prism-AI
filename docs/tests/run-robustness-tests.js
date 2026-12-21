'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const JS = name => path.join(ROOT, 'js', name);
const load = name => require(JS(name));

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (error) {
    failed++;
    failures.push(name + ' → ' + error.message);
    console.log('  ✗ ' + name + '\n    ' + error.message);
  }
}

async function withStore(storage, fn) {
  const file = require.resolve(JS('store.js'));
  const hadStorage = Object.prototype.hasOwnProperty.call(global, 'localStorage');
  const previous = global.localStorage;
  delete require.cache[file];
  global.localStorage = storage;
  const Store = require(file);
  try {
    return await fn(Store);
  } finally {
    delete require.cache[file];
    if (hadStorage) global.localStorage = previous;
    else delete global.localStorage;
  }
}

function brokenStorage(initial) {
  let value = initial || null;
  return {
    getItem() { return value; },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { value = null; }
  };
}

function mediaContext() {
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: value => ({ width: String(value).length * 10 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    getImageData: () => ({ data: new Uint8ClampedArray(4) })
  }, {
    get(target, key) { return key in target ? target[key] : function () {}; },
    set(target, key, value) { target[key] = value; return true; }
  });
  let stopped = false;
  const stream = {
    addTrack() {},
    getTracks() { return [{ stop() { stopped = true; } }]; }
  };
  return {
    canvas: { getContext: () => ctx, captureStream: () => stream },
    wasStopped: () => stopped
  };
}

async function withRecorder(Recorder, fn) {
  const previousRecorder = global.MediaRecorder;
  const previousRaf = global.requestAnimationFrame;
  global.MediaRecorder = Recorder;
  global.requestAnimationFrame = () => {};
  try {
    return await fn();
  } finally {
    if (previousRecorder) global.MediaRecorder = previousRecorder;
    else delete global.MediaRecorder;
    if (previousRaf) global.requestAnimationFrame = previousRaf;
    else delete global.requestAnimationFrame;
  }
}

class FakeRecorder {
  static isTypeSupported() { return false; }
  constructor() { this.mimeType = 'video/webm'; }
  start() {}
  stop() { if (this.onstop) this.onstop(); }
}

class FailingRecorder extends FakeRecorder {
  start() { throw new Error('start failed'); }
}

function videoProject() {
  return {
    seconds: 0.001,
    scenes: [{ text: 'Test', say: 'Test' }],
    sceneDurations: [1]
  };
}

async function run() {
  console.log('\n— Parseur Markdown robuste —');

  await test('les langages avec symboles sont conservés', () => {
    const Parser = load('parser.js');
    for (const language of ['c++', 'objective-c', 'c#']) {
      const segments = Parser.parseMessage('```' + language + '\nint main() {}\n```');
      assert.strictEqual(segments[0].language, language);
      assert.strictEqual(segments[0].code, 'int main() {}');
    }
  });

  await test('les blocs CRLF sans langage sont nettoyés', () => {
    const Parser = load('parser.js');
    const segments = Parser.parseMessage('```\r\nplain text\r\n```');
    assert.strictEqual(segments[0].language, 'text');
    assert.strictEqual(segments[0].code, 'plain text');
  });

  console.log('\n— Persistance et replis —');

  await test('les écritures refusées conservent les données en mémoire', async () => {
    await withStore(brokenStorage(), async Store => {
      const conversation = Store.createConversation(Store.loadSettings());
      assert.strictEqual(Store.loadConversations().length, 1);
      const messages = [{ role: 'user', content: 'message conservé' }];
      assert.strictEqual(Store.saveMessages(conversation.id, messages), true);
      assert.deepStrictEqual(Store.loadMessages(conversation.id), messages);
    });
  });

  await test('le repli mémoire remplace une ancienne valeur locale', async () => {
    const storage = brokenStorage(JSON.stringify([{ id: 'old', title: 'Ancienne' }]));
    await withStore(storage, async Store => {
      const next = [{ id: 'new', title: 'Nouvelle' }];
      assert.strictEqual(Store.saveConversations(next), true);
      assert.deepStrictEqual(Store.loadConversations(), next);
    });
  });

  await test('une température invalide utilise la valeur par défaut', async () => {
    await withStore(brokenStorage(), async Store => {
      Store.saveSettings({ temperature: 'invalide' });
      assert.strictEqual(Store.loadSettings().temperature, 0.7);
      Store.saveSettings({ temperature: -4 });
      assert.strictEqual(Store.loadSettings().temperature, 0);
      Store.saveSettings({ temperature: 4 });
      assert.strictEqual(Store.loadSettings().temperature, 1);
    });
  });

  console.log('\n— Durées et sous-titres vidéo —');

  await test('les durées acceptent les chaînes et restent positives avec des valeurs invalides', () => {
    const Story = load('video-story.js');
    assert.deepStrictEqual(Story.sceneDurations('15'), Story.sceneDurations(15));
    for (const seconds of [-1, 0, 1, NaN]) {
      const durations = Story.sceneDurations(seconds);
      assert.ok(durations.every(value => Number.isFinite(value) && value >= 0));
      const expected = Number(seconds) > 0 ? Math.round(Number(seconds) * 1000) : 30000;
      assert.strictEqual(durations.reduce((sum, value) => sum + value, 0), expected);
    }
  });

  await test('les deux moteurs normalisent les durées courtes et malformées', () => {
    for (const name of ['videos.js', 'video-engine.js']) {
      const Engine = load(name);
      const shortProject = { seconds: 2, scenes: [{}, {}] };
      const shortDurations = Engine.normalizeSceneDurations(shortProject);
      assert.strictEqual(shortDurations.reduce((sum, value) => sum + value, 0), 2000);
      assert.strictEqual(Engine.totalDuration(shortProject), 2000);
      assert.ok(shortDurations.every(value => value >= 0));
      assert.deepStrictEqual(Engine.normalizeSceneDurations({ scenes: [{}], sceneDurations: [-5] }), [4200]);
    }
  });

  await test('les sous-titres respectent la durée demandée', () => {
    const Export = load('video-export.js');
    const project = {
      seconds: 15,
      scenes: Array.from({ length: 4 }, (_, index) => ({
        say: 'Scène ' + index,
        dialogue: [{ text: 'Première réplique' }, { text: 'Deuxième réplique' }]
      }))
    };
    const cues = Export.subtitleCues(project);
    assert.strictEqual(cues[cues.length - 1].end, 15000);
    assert.strictEqual(Export.normalizeSceneDurations(project).reduce((sum, value) => sum + value, 0), 15000);
    for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].start);
    assert.ok(cues.every(cue => cue.end >= cue.start));
  });

  console.log('\n— Exports et fichiers —');

  await test('un exposé malformé est normalisé sans exception', () => {
    const Slides = load('slides.js');
    const deck = { title: 'Test', slides: [{ title: 'Diapositive', bullets: null, notes: 42 }] };
    assert.strictEqual(Slides.isValidDeck(deck), false);
    assert.ok(Slides.buildHtmlDeck(deck).includes('Diapositive'));
    assert.ok(Slides.deckToMarkdown(deck).includes('42'));
    assert.ok(Slides.buildPptx(deck) instanceof Uint8Array);
    assert.strictEqual(Slides.buildHtmlDeck(null), '');
    assert.throws(() => Slides.buildPptx(null), /exposé vide/);
  });

  await test('ZIP refuse les entrées qui ne sont pas un objet de fichiers', () => {
    const Zip = load('zip.js');
    assert.throws(() => Zip.zip('pas-un-objet'), /aucun fichier valide/);
    assert.throws(() => Zip.zip(null), /aucun fichier valide/);
    assert.ok(Zip.zip({ 'donnée.txt': 'café', 'binaire.bin': new Uint8Array([0, 255]) }) instanceof Uint8Array);
  });

  await test('les dimensions d image invalides utilisent des valeurs sûres', () => {
    const ImageGen = load('imagegen.js');
    assert.deepStrictEqual(ImageGen.capSize({ width: 720, height: 1280, maxSide: -2 }), { width: 432, height: 768 });
    assert.deepStrictEqual(ImageGen.capSize({ width: -1, height: 100 }), { width: 768, height: 256 });
  });

  console.log('\n— Médias et isolation —');

  await test('les deux recorders libèrent leurs tracks à la fin', async () => {
    for (const name of ['videos.js', 'video-engine.js']) {
      const Engine = load(name);
      const media = mediaContext();
      await withRecorder(FakeRecorder, async () => {
        const result = await Engine.record(media.canvas, videoProject(), [], {});
        assert.ok(result instanceof Blob);
      });
      assert.strictEqual(media.wasStopped(), true, name + ' doit arrêter les tracks');
    }
  });

  await test('les deux recorders libèrent leurs tracks si le démarrage échoue', async () => {
    for (const name of ['videos.js', 'video-engine.js']) {
      const Engine = load(name);
      const media = mediaContext();
      await withRecorder(FailingRecorder, async () => {
        await assert.rejects(Engine.record(media.canvas, videoProject(), [], {}), /start failed/);
      });
      assert.strictEqual(media.wasStopped(), true, name + ' doit arrêter les tracks après erreur');
    }
  });

  await test('le mode agent Node ne peut pas accéder à process via les constructeurs', async () => {
    const Runner = load('runner.js');
    const escaped = await Runner.runJavaScript('var result = this.constructor.constructor("return process")().version;', 100);
    assert.strictEqual(escaped.ok, false);
    const escapedConsole = await Runner.runJavaScript('var result = console.log.constructor("return process")().version;', 100);
    assert.strictEqual(escapedConsole.ok, false);
    const normal = await Runner.runJavaScript('console.log("ok", 42); var result = 2 + 3;', 100);
    assert.strictEqual(normal.ok, true);
    assert.strictEqual(normal.result, 5);
    assert.deepStrictEqual(normal.logs, ['ok 42']);
  });

  await test('le client Mistral rejette proprement des paramètres absents', async () => {
    const Mistral = load('mistral.js');
    await assert.rejects(Mistral.streamChat(null), error => error.prismaError && error.prismaError.type === 'missing_key');
  });

  console.log('\n— Robustesse des projets et des appels —');

  await test('les casts incomplets et les scènes malformées sont normalisés', () => {
    const Story = load('video-story.js');
    const fallback = Story.castForHero('darel');
    for (const cast of [null, [null, null], [{ name: 'Custom', key: 'custom' }]]) {
      const normalized = Story.normalizeCast(cast, fallback);
      assert.ok(normalized[0] && normalized[1]);
      assert.ok(normalized[0].hero && normalized[1].hero);
      const project = {
        hero: 'darel', cast,
        scenes: [{ say: 'Je vérifie le signal.', dialogue: [
          { speaker: 'hero', name: 'Darel', text: 'Je vérifie le signal.' },
          { speaker: 'companion', name: 'Lina', text: 'Où est le signal ?' }
        ] }]
      };
      Story.repairProject(project);
      assert.ok(project.cast[0] && project.cast[1]);
      assert.strictEqual(project.scenes[0].dialogue[0].hero, project.cast[0].hero);
      for (const name of ['videos.js', 'video-engine.js']) {
        const Engine = load(name);
        const renderCast = Engine.castForProject(project, project.scenes[0]);
        assert.ok(renderCast[0] && renderCast[1], name + ' doit fournir deux acteurs');
        assert.deepStrictEqual(Engine.normalizeSceneDurations({ scenes: 'invalide' }), []);
      }
    }
    const malformed = { hero: 'akira', cast: [null, null], scenes: [null, 'invalide', []] };
    assert.doesNotThrow(() => Story.repairProject(malformed));
    assert.ok(malformed.scenes.every(scene => scene && typeof scene === 'object' && !Array.isArray(scene)));
  });

  await test('les paramètres IA invalides sont refusés avant tout fetch', async () => {
    const Free = load('free.js');
    const previousFetch = global.fetch;
    let calls = 0;
    global.fetch = () => { calls++; return Promise.reject(new Error('network unexpected')); };
    try {
      await assert.rejects(Free.streamFree(null), error => error.prismaError && error.prismaError.type === 'invalid_params');
      await assert.rejects(Free.streamFree({ messages: [null], models: 'invalide' }), error => error.prismaError && error.prismaError.type === 'invalid_params');
      await assert.rejects(Free.streamFree({ messages: [{ role: 'user' }] }), error => error.prismaError && error.prismaError.type === 'invalid_params');
      assert.strictEqual(calls, 0);
      assert.deepStrictEqual(Free.resolveModels('invalide'), Free.MODEL_CHAIN);
    } finally {
      if (previousFetch) global.fetch = previousFetch;
      else delete global.fetch;
    }
  });

  await test('la lecture locale ignore les enregistrements corrompus', () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  function readStoredRecords(key) {');
    const end = app.indexOf('\n  function loadFiches()', start);
    assert.ok(start !== -1 && end > start);
    const factory = new Function('localStorage', app.slice(start, end) + '\nreturn readStoredRecords;');
    const read = factory({ getItem() { return JSON.stringify([null, {}, [], 'invalide', { id: 'valide' }]); } });
    assert.deepStrictEqual(read('test'), [{ id: 'valide' }]);
    assert.ok(app.includes('return readStoredRecords(FICHES_KEY);'));
    assert.ok(app.includes('return readStoredRecords(EXPOSE_KEY);'));
    assert.ok(app.includes('readStoredRecords(CREATIONS_KEY)'));
    assert.ok(app.includes('readStoredRecords(VIDEOS_KEY)'));
  });

  console.log('\n— Intégrité du shell PWA —');

  await test('les scripts, identifiants et assets du service worker sont cohérents', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
    assert.strictEqual(new Set(ids).size, ids.length, 'identifiants HTML dupliqués');
    const version = (html.match(/id="topbar-ver"[^>]*>v(\d+)</) || [])[1];
    assert.ok(version, 'version visible absente');
    assert.ok(sw.includes('prism-ai-v' + version), 'cache et badge de version différents');
    for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      const source = match[1];
      assert.ok(source.includes('?v=' + version), 'script non versionné : ' + source);
      assert.ok(fs.existsSync(path.join(ROOT, source.split('?')[0])), 'script absent : ' + source);
    }
    for (const match of sw.matchAll(/'\.\/([^']+)'/g)) {
      const asset = match[1].split('?')[0];
      if (asset) assert.ok(fs.existsSync(path.join(ROOT, asset)), 'asset du cache absent : ' + asset);
    }
  });
}

run().then(() => {
  console.log('\n========================================');
  console.log('Résultat : ' + passed + ' réussis, ' + failed + ' échoués');
  console.log('========================================');
  if (failures.length) console.log('ÉCHEC : ' + failures.join('\nÉCHEC : '));
  if (failed) process.exitCode = 1;
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
