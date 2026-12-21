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

class FailingConstructorRecorder extends FakeRecorder {
  constructor() { throw new Error('constructor failed'); }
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

  await test('les crédits refusent les montants invalides sans modifier le solde', async () => {
    await withStore(brokenStorage(), async Store => {
      Store.addCredits(10);
      const before = Store.getCredits();
      assert.strictEqual(before, 10);
      assert.strictEqual(Store.spendCredits(-5), false);
      assert.strictEqual(Store.spendCredits(NaN), false);
      assert.strictEqual(Store.spendCredits(Infinity), false);
      assert.strictEqual(Store.spendCredits(0), false);
      assert.strictEqual(Store.getCredits(), before);
      assert.strictEqual(Store.addCredits(Infinity), before);
      assert.strictEqual(Store.addCredits('invalide'), before);
      assert.strictEqual(Store.getCredits(), before);
      assert.strictEqual(Store.spendCredits(4), true);
      assert.strictEqual(Store.getCredits(), before - 4);
    });
  });

  await test('les données locales corrompues sont ignorées sans casser les conversations', async () => {
    const values = {
      prism_conversations: JSON.stringify([null, {}, { id: 'ok' }, [], 'invalide']),
      prism_messages_ok: JSON.stringify([null, { role: 'user', content: 'Bonjour' }, 'invalide']),
      prism_feedback: JSON.stringify([null, { rating: 'down', text: 'À améliorer' }])
    };
    const storage = {
      getItem(key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null; },
      setItem(key, value) { values[key] = String(value); },
      removeItem(key) { delete values[key]; }
    };
    await withStore(storage, async Store => {
      assert.deepStrictEqual(Store.loadConversations(), [{ id: 'ok' }]);
      assert.deepStrictEqual(Store.loadMessages('ok'), [{ role: 'user', content: 'Bonjour' }]);
      assert.strictEqual(Store.getConversation('ok').id, 'ok');
      assert.strictEqual(Store.getConversation('absent'), null);
      assert.deepStrictEqual(Store.loadFeedback(), [{ rating: 'down', text: 'À améliorer' }]);
      assert.doesNotThrow(() => Store.getStats());
      assert.doesNotThrow(() => Store.exportAll());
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

  await test('les timecodes infinis et les URL vocales vides sont neutralisés', () => {
    const Export = load('video-export.js');
    const Voice = load('video-voice.js');
    assert.strictEqual(Export.timecode(Infinity), '00:00:00,000');
    assert.strictEqual(Export.timecode(-Infinity), '00:00:00,000');
    assert.strictEqual(Export.timecode(NaN), '00:00:00,000');
    for (const name of ['buildGoogleUrl', 'buildDirectGoogleUrl', 'buildPollinationsAudioUrl']) {
      assert.strictEqual(Voice[name](''), '');
      assert.strictEqual(Voice[name]('   '), '');
    }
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

  await test('les deux recorders libèrent leurs tracks si le constructeur échoue', async () => {
    for (const name of ['videos.js', 'video-engine.js']) {
      const Engine = load(name);
      const media = mediaContext();
      await withRecorder(FailingConstructorRecorder, async () => {
        await assert.rejects(Engine.record(media.canvas, videoProject(), [], {}), /constructor failed/);
      });
      assert.strictEqual(media.wasStopped(), true, name + ' doit arrêter les tracks après erreur de construction');
    }
  });

  await test('les boucles d animation terminent proprement même si le canvas échoue', () => {
    const previousRaf = global.requestAnimationFrame;
    global.requestAnimationFrame = fn => { fn(0); return 1; };
    try {
      for (const name of ['videos.js', 'video-engine.js']) {
        const Engine = load(name);
        let done = 0;
        const stop = Engine.play(
          { getContext: () => null },
          { seconds: 1, scenes: [{}], sceneDurations: [1000] },
          [],
          { onDone: () => { done++; } }
        );
        assert.strictEqual(done, 1, name + ' doit appeler onDone');
        stop();
      }
    } finally {
      if (previousRaf) global.requestAnimationFrame = previousRaf;
      else delete global.requestAnimationFrame;
    }
  });

  await test('le surlignage des sous-titres suit les mots après la première page', () => {
    const Engine = load('video-engine.js');
    const gradient = { addColorStop() {} };
    let fillStyle = '#000';
    const calls = [];
    const ctx = new Proxy({
      measureText: value => ({ width: String(value).length * 10 }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      fillText(text) {
        if (text === 'onze' || text === 'douze') calls.push({ text, style: fillStyle });
      }
    }, {
      get(target, key) {
        if (key === 'fillStyle') return fillStyle;
        return key in target ? target[key] : function () {};
      },
      set(target, key, value) {
        if (key === 'fillStyle') fillStyle = value;
        target[key] = value;
        return true;
      }
    });
    Engine.drawFrame(ctx, {
      title: 'Test', seconds: 5, sceneDurations: [5000],
      scenes: [{ text: '', say: 'un deux trois quatre cinq six sept huit neuf dix onze douze' }]
    }, 4000, []);
    assert.deepStrictEqual(calls, [
      { text: 'onze', style: '#ffd60a' },
      { text: 'douze', style: '#ffffff' }
    ]);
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

  await test('une scène dupliquée ne change pas l’étape narrative', () => {
    const Story = load('video-story.js');
    const continuity = Story.createContinuity({ topic: 'Le secret du club', style: 'histoire', hero: 'akira' });
    const fallback = Story.fallbackScenes({ continuity, seconds: 30 });
    const parsed = { scenes: [{ beat: 'hook', text: fallback[1].text, say: fallback[1].say, img: 'image' }] };
    const scenes = Story.completeScenes(parsed, { seconds: 30, continuity });
    assert.deepStrictEqual(scenes.map(scene => scene.beat), fallback.map(scene => scene.beat));
    assert.strictEqual(scenes[1].beat, 'setup');
    assert.strictEqual(scenes[scenes.length - 1].beat, 'cliffhanger');
    assert.ok(!Story.hasRepeatedScenes({ scenes }));
  });

  await test('les résolutions restent grammaticales avec tous les types d’indices', () => {
    const Story = load('video-story.js');
    for (const topic of ['Le secret du club', 'La porte de 3 h 13', 'Recette de salade de fruits']) {
      const story = Story.localStory({ topic, style: 'histoire', seconds: 30 });
      assert.ok(!story.scenes.some(scene => /\btranch\b/.test(scene.text)), topic);
      const resolution = story.scenes.find(scene => scene.beat === 'resolution');
      assert.ok(resolution && /pour résoudre|prouve la vérité|soutiennent/.test(resolution.say), topic + ' : ' + (resolution && resolution.say));
    }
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

  await test('un modèle fourni évite la découverte réseau inutile', async () => {
    const Free = load('free.js');
    const previousFetch = global.fetch;
    const urls = [];
    global.fetch = url => {
      urls.push(String(url));
      return Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, text: () => Promise.resolve('') });
    };
    try {
      await assert.rejects(Free.streamFree({ messages: [{ role: 'user', content: 'Bonjour' }], models: ['custom-model'] }));
      assert.ok(urls.length > 0);
      assert.ok(!urls.some(url => url.endsWith('/models')));
      assert.ok(urls[0].includes('/openai'));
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

  await test('les titres orientent un récit cohérent sans trahison artificielle', () => {
    const Story = load('video-story.js');
    const recipe = Story.localStory({ topic: 'Recette de salade de fruits', style: 'histoire', seconds: 30 });
    assert.strictEqual(recipe.narrativeStyle, 'astuce');
    assert.ok(recipe.scenes.some(scene => /recette|ingrédient/i.test(scene.say + ' ' + scene.text)));
    assert.ok(!recipe.scenes.some(scene => /trahison|menti|manipul/i.test(scene.say + ' ' + scene.text)));
    const science = Story.localStory({ topic: 'Il pleut des diamants sur Neptune', style: 'histoire', seconds: 30 });
    assert.strictEqual(science.narrativeStyle, 'science');
    assert.ok(science.scenes.some(scene => /mesure|résultat|preuve/i.test(scene.say + ' ' + scene.text)));
    assert.ok(!science.scenes.some(scene => /trahison|cachait|manipul/i.test(scene.say + ' ' + scene.text)));
    const love = Story.localStory({ topic: 'Histoire de love island', style: 'histoire', seconds: 30 });
    assert.strictEqual(love.narrativeStyle, 'serial');
    assert.ok(/vote/i.test(love.scenes[love.scenes.length - 1].say));
    const publication = load('video-export.js').publicationText(love);
    assert.ok(/votes?/i.test(publication));
  });

  await test('les suites locales conservent le sujet, le style et la continuité', () => {
    const Story = load('video-story.js');
    const first = Story.localStory({ topic: 'Le dernier train de minuit', style: 'frisson', seconds: 15 });
    const next = Story.localStory({ previous: first, isSuite: true, seconds: 30 });
    assert.strictEqual(next.topic, first.topic);
    assert.strictEqual(next.style, first.style);
    assert.strictEqual(next.narrativeStyle, first.narrativeStyle);
    assert.strictEqual(next.seconds, 30);
    assert.strictEqual(next.setting, first.setting);
    assert.strictEqual(next.character, first.character);
    assert.strictEqual(next.scenes[0].beat, 'reprise');
    assert.strictEqual(next.scenes[next.scenes.length - 1].beat, 'cliffhanger');
  });

  await test('une exception de génération libère toujours le verrou vidéo', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  async function generateVideoProject() {');
    const end = app.indexOf('\n  /* Vocabulaire de plans', start);
    assert.ok(start !== -1 && end > start);
    let cleared = 0;
    const messages = [];
    const button = { disabled: false };
    const status = { classList: { add() {}, remove() {} }, textContent: '' };
    const topic = { value: 'Test' };
    const factory = new Function(
      '$', 'videoBusy', 'videoWakeSync', 'currentVideoStyle', 'currentVideoSeconds',
      'applyVideoAutoCast', 'saveVideoJob', 'clearVideoJob', 'toast',
      app.slice(start, end) + '\nreturn { generate: generateVideoProject, busy: function () { return videoBusy; } };'
    );
    const api = factory(
      id => id === 'video-topic' ? topic : (id === 'btn-video-generate' ? button : status),
      false, () => {}, () => 'histoire', () => 30,
      () => { throw new Error('form failure'); }, () => {}, () => { cleared++; }, message => messages.push(message)
    );
    await api.generate();
    assert.strictEqual(api.busy(), false);
    assert.strictEqual(button.disabled, false);
    assert.strictEqual(cleared, 1);
    assert.ok(messages.some(message => /interrompue/i.test(message)));
  });

  await test('une exception de continuation libère toujours le verrou vidéo', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  async function continueVideoSeries(prevId) {');
    const end = app.indexOf('\n  function remixVideoSalade', start);
    assert.ok(start !== -1 && end > start);
    let cleared = 0;
    const messages = [];
    const button = { disabled: false };
    const status = { classList: { add() {}, remove() {} }, textContent: '' };
    const previous = { id: 'p', topic: 'Sujet', style: 'histoire', title: 'Sujet', seconds: 30, scenes: [{ text: 'A', say: 'B' }] };
    const factory = new Function(
      '$', 'videoBusy', 'videoById', 'videoWakeSync', 'saveVideoJob', 'clearVideoJob',
      'askVideoStory', 'videoTargetScenes', 'toast',
      app.slice(start, end) + '\nreturn { generate: continueVideoSeries, busy: function () { return videoBusy; } };'
    );
    const api = factory(
      id => id === 'btn-video-generate' ? button : status,
      false, () => previous, () => {}, () => {}, () => { cleared++; },
      () => { throw new Error('series failure'); }, () => 7, message => messages.push(message)
    );
    await api.generate('p');
    assert.strictEqual(api.busy(), false);
    assert.strictEqual(button.disabled, false);
    assert.strictEqual(cleared, 1);
    assert.ok(messages.some(message => /interrompue/i.test(message)));
  });

  await test('les prompts vidéo restent valides avec des projets et des poses incomplets', () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const imageStart = app.indexOf('  function buildVideoImagePrompt');
    const imageEnd = app.indexOf('\n  function buildVideoSpritePrompt', imageStart);
    const spriteStart = app.indexOf('  function buildVideoSpritePrompt');
    const spriteEnd = app.indexOf('\n  /* Poses du personnage', spriteStart);
    assert.ok(imageStart !== -1 && imageEnd > imageStart && spriteStart !== -1 && spriteEnd > spriteStart);
    const character = () => 'Personnage';
    const art = () => ({ style: 'STYLE', sprite: 'SPRITE' });
    const image = new Function(
      'videoCharacterOf', 'artStyleOf', 'videoContinuityOf', 'currentVideoAnimation', 'VIDEO_SHOTS', 'VIDEO_POSES',
      app.slice(imageStart, imageEnd) + '\nreturn buildVideoImagePrompt;'
    )(character, art, () => null, () => false, ['plan'], ['pose']);
    const sprite = new Function(
      'videoCharacterOf', 'videoContinuityOf', 'artStyleOf', 'VIDEO_SPRITE_COUNT',
      app.slice(spriteStart, spriteEnd) + '\nreturn buildVideoSpritePrompt;'
    )(character, () => null, art, 7);
    for (const project of [null, {}, { scenes: 'invalide' }, { cast: [null, null], scenes: [null] }]) {
      for (const index of [undefined, -1, NaN, 0, 2]) {
        const prompt = image(project, index, 1);
        assert.ok(prompt && !/undefined|NaN/.test(prompt));
      }
      for (const pose of [undefined, -1, NaN, 0, 7]) {
        const prompt = sprite(project, pose, false);
        assert.ok(prompt && !/undefined|NaN/.test(prompt));
      }
    }
  });

  await test('une réponse vidéo partielle exploitable évite une nouvelle tentative', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  async function askVideoStory');
    const end = app.indexOf('\n  var VIDEO_JOB_KEY', start);
    assert.ok(start !== -1 && end > start);
    const valid = { title: 'Partiel', scenes: Array.from({ length: 3 }, () => ({ text: 'Texte', say: 'Parole' })) };
    let calls = 0;
    let fallbacks = 0;
    const factory = new Function(
      'navigator', 'F', 'parseVideoJson', 'countVideoScenes', 'videoExportTimeout',
      'VIDEO_SYSTEM', 'VIDEO_CONTINUITY_SYSTEM', 'VIDEO_STORY_SYSTEM', 'VIDEO_DIALOGUE_SYSTEM', 'VIDEO_NARRATIVE_SYSTEM',
      'setTimeout', 'clearTimeout', 'AbortController',
      app.slice(start, end) + '\nreturn askVideoStory;'
    );
    const ask = factory(
      { onLine: true },
      { streamFree({ onDelta }) { calls++; onDelta(JSON.stringify(valid)); return Promise.reject(new Error('timeout')); } },
      raw => { try { return JSON.parse(raw); } catch { return null; } },
      parsed => parsed && Array.isArray(parsed.scenes) ? parsed.scenes.length : 0,
      require(JS('video-export.js')).withTimeout,
      '', '', '', '', '', setTimeout, clearTimeout, AbortController
    );
    const result = await ask('Sujet', null, () => { fallbacks++; return valid; });
    assert.strictEqual(result.title, 'Partiel');
    assert.strictEqual(calls, 1);
    assert.strictEqual(fallbacks, 0);
  });

  await test('les secours vocaux respectent un budget et conservent un repli utile', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  async function fetchAudioForText');
    const end = app.indexOf('\n  async function fetchNarrationBlob', start);
    assert.ok(start !== -1 && end > start);
    const calls = [];
    const voice = {
      fetchPollinationsAudio() { calls.push('pollinations'); return new Promise(() => {}); },
      fetchDirectGoogleAudio() { calls.push('direct'); return new Promise(() => {}); },
      fetchGoogleAudio() { calls.push('google'); return Promise.resolve({ size: 2000 }); }
    };
    const factory = new Function(
      'PrismVideoVoice', 'videoVoiceProfile', 'videoExportTimeout', 'fetch',
      app.slice(start, end) + '\nreturn fetchAudioForText;'
    );
    const fetchAudio = factory(
      voice,
      () => ({ ai: 'nova', googleSpeed: 1, googlePitch: 1 }),
      require(JS('video-export.js')).withTimeout,
      () => {}
    );
    const started = Date.now();
    const blob = await fetchAudio('Bonjour', 1200, {}, { ai: 'nova' }, 90);
    assert.strictEqual(blob.size, 2000);
    assert.deepStrictEqual(calls, ['pollinations', 'direct', 'google']);
    assert.ok(Date.now() - started < 500);
  });

  await test('une source vocale absente retourne un repli au lieu de throw', () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  function videoVoiceAudioSource');
    const end = app.indexOf('\n  function speakVideoSceneFallback', start);
    assert.ok(start !== -1 && end > start);
    const factory = new Function('PrismVideoVoice', app.slice(start, end) + '\nreturn videoVoiceAudioSource;');
    const source = factory(null);
    assert.strictEqual(source(null, 'Bonjour', {}, {}), null);
    assert.strictEqual(source({}, 'Bonjour', {}, {}), null);
    const api = factory({ buildPollinationsAudioUrl: text => 'audio:' + text });
    assert.strictEqual(api(null, 'Bonjour', {}, {}).url, 'audio:Bonjour');
    assert.strictEqual(api(null, '', {}, {}), null);
  });

  await test('un échec de préchargement vocal est absorbé sans rejet non capturé', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const start = app.indexOf('  async function loadNarrationAudio');
    const end = app.indexOf('\n  async function fetchAudioForText', start);
    assert.ok(start !== -1 && end > start);
    const factory = new Function('narrCache', 'fetchNarrationBlob', 'URL', 'Date', app.slice(start, end) + '\nreturn loadNarrationAudio;');
    const load = factory({}, () => Promise.reject(new Error('voice unavailable')), { createObjectURL: () => 'blob:test' }, Date);
    assert.strictEqual(await load({ id: 'video' }), '');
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
