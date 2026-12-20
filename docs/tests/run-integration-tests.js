/*
 * Prism AI — tests d'intégration (exécution : node docs/tests/run-integration-tests.js)
 * Le client de streaming est branché sur un serveur HTTP local qui simule
 * l'API Mistral : SSE nominal, erreurs HTTP, annulation, lignes illisibles.
 */
'use strict';

const http = require('http');
const assert = require('assert');
const path = require('path');

const M = require(path.join(__dirname, '..', 'js', 'mistral.js'));

let passed = 0;
let failed = 0;
const failures = [];
const originalEndpoint = M.ENDPOINT;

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

function sseBody(chunks) {
  let out = '';
  for (const c of chunks) {
    out += 'data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }) + '\n\n';
  }
  out += 'data: [DONE]\n\n';
  return out;
}

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions' }));
  });
}

async function run() {
  console.log('\n— Client de streaming (serveur simulé) —');

  await test('flux SSE nominal → texte reconstitué', async () => {
    const { server, url } = await startServer((req, res) => {
      assert.strictEqual(req.headers.authorization, 'Bearer sk-test');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(sseBody(['Bonjour', ' le', ' monde']));
    });
    M.ENDPOINT = url;
    const deltas = [];
    await M.streamChat({ apiKey: 'sk-test', model: 'codestral-latest', messages: [{ role: 'user', content: 'salut' }], onDelta: (c) => deltas.push(c) });
    assert.strictEqual(deltas.join(''), 'Bonjour le monde');
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('clé manquante → erreur missing_key', async () => {
    try {
      await M.streamChat({ apiKey: '  ', messages: [], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'missing_key');
    }
  });

  await test('HTTP 401 → erreur auth', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unauthorized' }));
    });
    M.ENDPOINT = url;
    try {
      await M.streamChat({ apiKey: 'sk-bad', messages: [], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'auth');
    }
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('HTTP 402 → erreur payment (compte sans crédits)', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(402, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Payment Required' }));
    });
    M.ENDPOINT = url;
    try {
      await M.streamChat({ apiKey: 'sk-test', messages: [], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'payment');
    }
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('HTTP 429 → erreur rate_limit', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Too Many Requests' }));
    });
    M.ENDPOINT = url;
    try {
      await M.streamChat({ apiKey: 'sk-test', messages: [], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'rate_limit');
    }
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('HTTP 500 → erreur server avec code', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('oops');
    });
    M.ENDPOINT = url;
    try {
      await M.streamChat({ apiKey: 'sk-test', messages: [], onDelta: () => {} });
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'server');
      assert.strictEqual(e.prismaError.status, 500);
    }
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('JSON illisible ignoré sans casser le flux', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: not-json\n\ndata: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
    });
    M.ENDPOINT = url;
    const deltas = [];
    await M.streamChat({ apiKey: 'sk-test', messages: [], onDelta: (c) => deltas.push(c) });
    assert.strictEqual(deltas.join(''), 'ok');
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('arrêt en cours de génération → cancelled, delta partiels conservés', async () => {
    const { server, url } = await startServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'debut' } }] }) + '\n\n');
      const timer = setInterval(() => {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'suite' } }] }) + '\n\n');
      }, 50);
      req.on('close', () => clearInterval(timer));
    });
    M.ENDPOINT = url;
    const controller = new AbortController();
    const deltas = [];
    const run = M.streamChat({ apiKey: 'sk-test', messages: [], signal: controller.signal, onDelta: (c) => deltas.push(c) });
    await new Promise((r) => setTimeout(r, 120));
    controller.abort();
    try {
      await run;
      assert.fail('aurait dû échouer');
    } catch (e) {
      assert.strictEqual(e.prismaError.type, 'cancelled');
      assert.ok(deltas.join('').length > 0);
    }
    M.ENDPOINT = originalEndpoint;
    server.close();
  });

  await test('export vidéo → durée respectée sans frames animation', async () => {
    const V = require(path.join(__dirname, '..', 'js', 'videos.js'));
    const previousRecorder = global.MediaRecorder;
    const previousRaf = global.requestAnimationFrame;
    const gradient = { addColorStop() {} };
    const ctx = new Proxy({
      measureText: (value) => ({ width: String(value).length * 12 }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      getImageData: () => ({ data: new Uint8ClampedArray(4) })
    }, {
      get(target, key) { return key in target ? target[key] : function () {}; },
      set(target, key, value) { target[key] = value; return true; }
    });
    let trackStopped = false;
    const stream = {
      addTrack() {},
      getTracks() { return [{ stop() { trackStopped = true; } }]; }
    };
    const canvas = { getContext: () => ctx, captureStream: () => stream };
    let stopped = false;
    class FakeRecorder {
      static isTypeSupported() { return false; }
      constructor() { this.mimeType = 'video/webm'; }
      start() {}
      stop() { stopped = true; if (this.onstop) this.onstop(); }
    }
    let watchdog = null;
    try {
      global.MediaRecorder = FakeRecorder;
      global.requestAnimationFrame = () => {};
      const project = {
        seconds: 1,
        scenes: [{ text: 'Seule scène', say: 'Texte de la scène' }],
        sceneDurations: [1000]
      };
      const startedAt = Date.now();
      const result = await Promise.race([
        V.record(canvas, project, [], {}),
        new Promise((resolve, reject) => {
          watchdog = setTimeout(() => reject(new Error('export bloqué sans frames')), 3000);
        })
      ]);
      assert.ok(result instanceof Blob);
      assert.ok(stopped);
      assert.ok(trackStopped);
      assert.ok(Date.now() - startedAt >= 1000);
    } finally {
      if (watchdog) clearTimeout(watchdog);
      if (previousRecorder) global.MediaRecorder = previousRecorder;
      else delete global.MediaRecorder;
      if (previousRaf) global.requestAnimationFrame = previousRaf;
      else delete global.requestAnimationFrame;
    }
  });

  await test('timeout d export → rejet borné', async () => {
    const VE = require(path.join(__dirname, '..', 'js', 'video-export.js'));
    const value = await VE.withTimeout(Promise.resolve('video'), 100);
    assert.strictEqual(value, 'video');
    const error = await VE.withTimeout(new Promise(() => {}), 20).then(() => null, (reason) => reason);
    assert.ok(error instanceof Error);
    assert.strictEqual(error.message, 'timeout');
  });

  await test('voix IA Pollinations → paramètres audio officiels et blob valide', async () => {
    const V = require(path.join(__dirname, '..', 'js', 'video-voice.js'));
    const previousFetch = global.fetch;
    let request = null;
    const url = V.buildPollinationsAudioUrl('Bonjour', { voice: 'nova' });
    assert.ok(url.includes('modalities=text,audio'));
    assert.ok(url.includes('audio[voice]=nova'));
    assert.ok(url.includes('audio[format]=mp3'));
    try {
      global.fetch = async (requestUrl, options) => {
        request = { url: requestUrl, options };
        return {
          ok: true,
          headers: { get: () => 'audio/mpeg' },
          blob: async () => new Blob(['audio'], { type: 'audio/mpeg' })
        };
      };
      const blob = await V.fetchPollinationsAudio('Bonjour', {
        voice: 'nova',
        instruction: 'voix française naturelle',
        prosody: { speed: 0.04, pitch: 0.02 },
        minSize: 1,
        timeoutMs: 100
      });
      assert.ok(blob);
      assert.strictEqual(request.options.method, 'POST');
      const body = JSON.parse(request.options.body);
      assert.deepStrictEqual(body.modalities, ['text', 'audio']);
      assert.strictEqual(body.audio.voice, 'nova');
      assert.strictEqual(body.audio.format, 'mp3');
      assert.strictEqual(body.voice, 'nova');
      assert.strictEqual(body.messages[0].role, 'system');
      assert.ok(body.messages[0].content.includes('exactement'));
      assert.ok(body.messages[0].content.includes('voix française naturelle'));
      assert.ok(body.messages[0].content.includes('énergie'));
      assert.strictEqual(body.messages[1].content, 'Bonjour');
    } finally {
      if (previousFetch) global.fetch = previousFetch;
      else delete global.fetch;
    }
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
