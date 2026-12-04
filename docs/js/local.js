/*
 * Prism AI — moteur IA local (WebLLM/WebGPU).
 * L'IA tourne entièrement dans l'appareil : sans compte, sans clé, sans serveur.
 * Le modèle (~350 Mo) est téléchargé une seule fois puis mis en cache par le navigateur.
 */
(function (global) {
  'use strict';

  var CDN = 'https://esm.run/@mlc-ai/web-llm';
  var MODEL_ID = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';

  var enginePromise = null;

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.gpu;
  }

  function ensureEngine(onProgress) {
    if (!enginePromise) {
      if (!isSupported()) {
        return Promise.reject(prismError('unsupported'));
      }
      enginePromise = import(CDN)
        .then(function (mod) {
          if (!mod || typeof mod.CreateMLCEngine !== 'function') {
            throw prismError('local_download');
          }
          return mod.CreateMLCEngine(MODEL_ID, {
            initProgressCallback: function (report) {
              if (onProgress) {
                onProgress(
                  typeof report.progress === 'number' ? report.progress : 0,
                  String(report.text || '')
                );
              }
            },
          });
        })
        .then(function (engine) {
          return engine;
        })
        .catch(function (err) {
          enginePromise = null;
          if (err && err.prismaError) throw err;
          throw prismError('local_download', { detail: String((err && err.message) || err) });
        });
    }
    return enginePromise;
  }

  async function streamLocal(params) {
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;
    var onProgress = params.onProgress;

    var engine;
    try {
      engine = await ensureEngine(onProgress);
    } catch (err) {
      if (err && err.prismaError) throw err;
      throw prismError('local_download');
    }

    var stream;
    try {
      stream = await engine.chat.completions.create({
        messages: messages,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        stream: true,
      });
    } catch (err) {
      throw prismError('local_runtime', { detail: String((err && err.message) || err) });
    }

    try {
      for await (var chunk of stream) {
        if (signal && signal.aborted) {
          try { engine.interruptGenerate(); } catch (e) { /* ignore */ }
          var stopErr = new Error('cancelled');
          stopErr.prismaError = { type: 'cancelled' };
          throw stopErr;
        }
        var delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
        if (delta && typeof delta.content === 'string' && delta.content) {
          onDelta(delta.content);
        }
      }
    } catch (err) {
      if (err && err.prismaError) throw err;
      throw prismError('local_runtime', { detail: String((err && err.message) || err) });
    }
  }

  function abort() {
    if (!enginePromise) return;
    enginePromise
      .then(function (engine) {
        try { engine.interruptGenerate(); } catch (e) { /* ignore */ }
      })
      .catch(function () {});
  }

  var api = {
    isSupported: isSupported,
    streamLocal: streamLocal,
    abort: abort,
    MODEL_ID: MODEL_ID,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismLocal = api;
})(typeof window !== 'undefined' ? window : globalThis);
