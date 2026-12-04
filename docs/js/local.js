/*
 * Prism AI — moteur IA local (transformers.js / ONNX Runtime Web).
 * Tourne dans l'appareil sur WASM (universel) ou WebGPU (rapide) :
 * sans compte, sans clé, sans serveur. Modèle téléchargé une seule fois.
 */
(function (global) {
  'use strict';

  var CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';
  var MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
  var MAX_NEW_TOKENS = 256;
  var PIPELINE_TIMEOUT_MS = 180000;

  var libPromise = null;
  var generatorPromise = null;
  var forceWasm = false;

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function isSupported() {
    return typeof WebAssembly !== 'undefined';
  }

  function getLib() {
    if (!libPromise) {
      libPromise = import(CDN)
        .then(function (mod) {
          if (!mod || typeof mod.pipeline !== 'function') {
            throw prismError('local_download');
          }
          return mod;
        })
        .catch(function (err) {
          libPromise = null;
          if (err && err.prismaError) throw err;
          throw prismError('local_download', { detail: String((err && err.message) || err) });
        });
    }
    return libPromise;
  }

  function getGenerator(onProgress) {
    if (generatorPromise) return generatorPromise;
    generatorPromise = getLib()
      .then(function (mod) {
        var hasGpu = !forceWasm && typeof navigator !== 'undefined' && !!navigator.gpu;
        var device = hasGpu ? 'webgpu' : 'wasm';
        var dtype = hasGpu ? 'q4f16' : 'q4';
        var seen = 0;
        var pipelinePromise = mod
          .pipeline('text-generation', MODEL_ID, {
            dtype: dtype,
            device: device,
            progress_callback: function (report) {
              if (!onProgress) return;
              if (report && typeof report.progress === 'number') {
                seen = Math.max(seen, Math.min(1, report.progress / 100));
                onProgress(seen, String(report.file || ''));
              } else if (report && report.status === 'ready') {
                onProgress(1, 'ready');
              }
            },
          })
          .then(function (generator) {
            generator._prismDevice = device;
            return generator;
          });

        var watchdog = new Promise(function (_, reject) {
          setTimeout(function () {
            reject(prismError('local_timeout'));
          }, PIPELINE_TIMEOUT_MS);
        });

        return Promise.race([pipelinePromise, watchdog]).catch(function (err) {
          generatorPromise = null;
          if (err && err.prismaError && err.prismaError.type === 'local_timeout') throw err;
          if (device === 'webgpu') {
            forceWasm = true;
            return getGenerator(onProgress);
          }
          if (err && err.prismaError) throw err;
          throw prismError('local_download', { detail: String((err && err.message) || err) });
        });
      })
      .catch(function (err) {
        generatorPromise = null;
        throw err;
      });
    return generatorPromise;
  }

  async function streamLocal(params) {
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;
    var onProgress = params.onProgress;
    var onReady = params.onReady;

    var mod = await getLib();
    var generator = await getGenerator(onProgress);
    if (onReady) onReady(generator._prismDevice || 'wasm');

    var stopper = new mod.InterruptableStoppingCriteria();
    if (signal) {
      signal.addEventListener('abort', function () {
        try { stopper.interrupt(); } catch (e) { /* ignore */ }
      });
    }

    var received = false;
    var streamer = new mod.TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: function (text) {
        if (text) {
          received = true;
          onDelta(text);
        }
      },
    });

    var output;
    try {
      output = await generator(messages, {
        max_new_tokens: MAX_NEW_TOKENS,
        do_sample: true,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        streamer: streamer,
        stopping_criteria: stopper,
      });
    } catch (err) {
      if (signal && signal.aborted) throw prismError('cancelled');
      throw prismError('local_runtime', { detail: String((err && err.message) || err) });
    }
    if (signal && signal.aborted) throw prismError('cancelled');

    if (!received) {
      var full = extractGeneratedText(output);
      if (full) {
        onDelta(full);
      } else {
        throw prismError('local_runtime', { detail: 'reponse vide' });
      }
    }
  }

  function extractGeneratedText(output) {
    try {
      var entry = Array.isArray(output) ? output[0] : output;
      if (!entry) return '';
      var gen = entry.generated_text;
      if (typeof gen === 'string') return gen.trim();
      if (Array.isArray(gen)) {
        for (var i = gen.length - 1; i >= 0; i--) {
          if (gen[i] && gen[i].role === 'assistant' && gen[i].content) {
            return String(gen[i].content).trim();
          }
        }
        return '';
      }
      if (gen && gen.content) return String(gen.content).trim();
    } catch (e) { /* ignore */ }
    return '';
  }

  function abort() {
    if (!generatorPromise) return;
    generatorPromise
      .then(function (generator) {
        try { if (typeof generator.interrupt === 'function') generator.interrupt(); } catch (e) { /* ignore */ }
      })
      .catch(function () { /* ignore */ });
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
