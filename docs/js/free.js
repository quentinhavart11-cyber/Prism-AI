/*
 * Prism AI — moteur IA gratuit en ligne (sans clé, sans inscription, sans installation).
 * Utilise une API ouverte compatible OpenAI. Réponses réelles en quelques secondes.
 * C'est le moteur par défaut ; le mode hors-ligne (dans l'appareil) reste optionnel.
 */
(function (global) {
  'use strict';

  var ENDPOINT = 'https://text.pollinations.ai/openai';
  var MODEL = 'openai';
  var REQUEST_TIMEOUT_MS = 90000;
  var TYPING_DELAY_MS = 12;

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function isSupported() {
    return typeof fetch === 'function';
  }

  function buildRequestBody(messages, temperature) {
    return {
      model: MODEL,
      messages: messages,
      temperature: typeof temperature === 'number' ? temperature : 0.7,
      referrer: 'prism-ai',
    };
  }

  function extractContent(data) {
    try {
      var choice = data && data.choices && data.choices[0];
      if (!choice) return '';
      var msg = choice.message || choice.delta || {};
      var content = msg.content;
      if (typeof content === 'string') return content.trim();
      if (Array.isArray(content)) {
        var parts = [];
        for (var i = 0; i < content.length; i++) {
          if (typeof content[i] === 'string') parts.push(content[i]);
          else if (content[i] && typeof content[i].text === 'string') parts.push(content[i].text);
        }
        return parts.join('').trim();
      }
      if (typeof choice.text === 'string') return choice.text.trim();
    } catch (e) { /* ignore */ }
    return '';
  }

  function chunkText(text) {
    var words = String(text).split(/(\s+)/);
    var chunks = [];
    var buf = '';
    for (var i = 0; i < words.length; i++) {
      buf += words[i];
      if (buf.length >= 6) { chunks.push(buf); buf = ''; }
    }
    if (buf) chunks.push(buf);
    return chunks;
  }

  async function requestChat(messages, temperature, externalSignal) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (controller) controller.abort();
    }, REQUEST_TIMEOUT_MS);
    var onExternalAbort = function () { if (controller) controller.abort(); };
    if (externalSignal) {
      if (externalSignal.aborted) {
        if (controller) controller.abort();
      } else if (externalSignal.addEventListener) {
        externalSignal.addEventListener('abort', onExternalAbort);
      }
    }

    var response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody(messages, temperature)),
        signal: controller ? controller.signal : undefined,
      });
    } catch (err) {
      clearTimeout(timer);
      if (externalSignal && externalSignal.aborted) throw prismError('cancelled');
      if (timedOut) throw prismError('free_server', { status: 0, detail: 'timeout' });
      throw prismError('network', { detail: String((err && err.message) || err) });
    }
    clearTimeout(timer);

    if (!response.ok) {
      var retryAfter = 0;
      try {
        retryAfter = Number(response.headers.get('retry-after')) || 0;
      } catch (e) { /* ignore */ }
      if (response.status === 402 || response.status === 429) {
        throw prismError('free_rate', { status: response.status, retryAfterSeconds: retryAfter });
      }
      throw prismError('free_server', { status: response.status });
    }

    var text;
    try {
      text = await response.text();
    } catch (err) {
      throw prismError('parsing');
    }

    var data = null;
    try { data = JSON.parse(text); } catch (e) { /* réponse en texte brut */ }
    if (data && data.error) {
      var msg = typeof data.error === 'string' ? data.error : (data.error.message || '');
      if (/rate|limit/i.test(msg)) throw prismError('free_rate', { status: 429 });
      throw prismError('free_server', { status: 0, detail: String(msg).slice(0, 200) });
    }
    if (data) {
      var content = extractContent(data);
      if (!content) throw prismError('parsing');
      return content;
    }
    if (text && text.trim()) return text.trim();
    throw prismError('parsing');
  }

  async function streamFree(params) {
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;
    var onReady = params.onReady;

    var content = await requestChat(messages, temperature, signal);
    if (onReady) onReady('free');
    if (!onDelta) return;

    var chunks = chunkText(content);
    for (var i = 0; i < chunks.length; i++) {
      if (signal && signal.aborted) throw prismError('cancelled');
      onDelta(chunks[i]);
      if (i < chunks.length - 1) {
        await new Promise(function (resolve) { setTimeout(resolve, TYPING_DELAY_MS); });
      }
    }
  }

  var api = {
    isSupported: isSupported,
    streamFree: streamFree,
    ENDPOINT: ENDPOINT,
    MODEL: MODEL,
    buildRequestBody: buildRequestBody,
    extractContent: extractContent,
    chunkText: chunkText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismFree = api;
})(typeof window !== 'undefined' ? window : globalThis);
