/*
 * Prism AI — moteur IA gratuit en ligne (sans clé, sans inscription, sans installation).
 * Utilise une API ouverte compatible OpenAI, en streaming SSE quand c'est possible
 * (premiers mots visibles en quelques secondes), avec repli automatique sans streaming.
 */
(function (global) {
  'use strict';

  var ENDPOINT = 'https://text.pollinations.ai/openai';
  var MODEL = 'openai';
  var REQUEST_TIMEOUT_MS = 90000;
  var OVERALL_TIMEOUT_MS = 170000;
  var FIRST_BYTE_TIMEOUT_MS = 100000;
  var STALL_TIMEOUT_MS = 60000;
  var TYPING_DELAY_MS = 12;

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function isSupported() {
    return typeof fetch === 'function';
  }

  function buildRequestBody(messages, temperature, stream) {
    return {
      model: MODEL,
      messages: messages,
      temperature: typeof temperature === 'number' ? temperature : 0.7,
      stream: !!stream,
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

  function extractDeltaContent(obj) {
    try {
      var choice = obj && obj.choices && obj.choices[0];
      if (!choice) return '';
      var delta = choice.delta || choice.message || {};
      var content = delta.content;
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        var parts = [];
        for (var i = 0; i < content.length; i++) {
          if (typeof content[i] === 'string') parts.push(content[i]);
          else if (content[i] && typeof content[i].text === 'string') parts.push(content[i].text);
        }
        return parts.join('');
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  function parseSseLine(line) {
    if (!line) return null;
    line = String(line).trim();
    if (!line || line.charAt(0) === ':') return null;
    if (line.indexOf('data:') !== 0) return null;
    var payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return null;
    try { return JSON.parse(payload); } catch (e) { return null; }
  }

  function mapErrorEvent(obj) {
    var errObj = obj && obj.error ? obj.error : null;
    var msg = typeof errObj === 'string' ? errObj : (errObj && errObj.message) || '';
    if (/rate|limit|quota/i.test(msg)) throw prismError('free_rate', { status: 429 });
    throw prismError('free_server', { status: 0, detail: String(msg).slice(0, 200) });
  }

  function mapHttpStatus(response) {
    var retryAfter = 0;
    try { retryAfter = Number(response.headers.get('retry-after')) || 0; } catch (e) { /* ignore */ }
    if (response.status === 402 || response.status === 429) {
      throw prismError('free_rate', { status: response.status, retryAfterSeconds: retryAfter });
    }
    throw prismError('free_server', { status: response.status });
  }

  async function requestChatStream(messages, temperature, externalSignal, onDelta) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var overall = false;
    var watchFired = false;
    var received = false;

    var overallTimer = setTimeout(function () {
      overall = true;
      if (controller) controller.abort();
    }, OVERALL_TIMEOUT_MS);
    var watchTimer = null;
    function armWatch(first) {
      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = setTimeout(function () {
        watchFired = true;
        if (controller) controller.abort();
      }, first ? FIRST_BYTE_TIMEOUT_MS : STALL_TIMEOUT_MS);
    }
    armWatch(true);
    var cleanup = function () {
      clearTimeout(overallTimer);
      if (watchTimer) clearTimeout(watchTimer);
    };
    if (externalSignal && externalSignal.addEventListener && !externalSignal.aborted) {
      externalSignal.addEventListener('abort', function () { if (controller) controller.abort(); });
    }

    var response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody(messages, temperature, true)),
        signal: controller ? controller.signal : undefined,
      });
    } catch (err) {
      cleanup();
      if (externalSignal && externalSignal.aborted) throw prismError('cancelled');
      if (overall || watchFired) throw prismError('free_server', { status: 0, detail: overall ? 'timeout' : 'stall' });
      throw prismError('network', { detail: String((err && err.message) || err) });
    }
    if (!response.ok) {
      cleanup();
      mapHttpStatus(response);
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
      cleanup();
      return false;
    }

    var reader = response.body.getReader();
    var decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;
    var buffer = '';

    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        var text = decoder ? decoder.decode(step.value, { stream: true }) : String(step.value);
        buffer += text;
        var lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (var i = 0; i < lines.length; i++) {
          var obj = parseSseLine(lines[i]);
          if (!obj) continue;
          if (obj.error) { cleanup(); mapErrorEvent(obj); }
          var chunk = extractDeltaContent(obj);
          if (chunk) {
            if (!received) { received = true; armWatch(false); }
            onDelta(chunk);
          }
        }
      }
      var tail = parseSseLine(buffer);
      if (tail) {
        if (tail.error) mapErrorEvent(tail);
        var tailChunk = extractDeltaContent(tail);
        if (tailChunk) { received = true; onDelta(tailChunk); }
      }
    } catch (err) {
      cleanup();
      if (externalSignal && externalSignal.aborted) throw prismError('cancelled');
      if (received) return true;
      if (overall || watchFired) throw prismError('free_server', { status: 0, detail: overall ? 'timeout' : 'stall' });
      if (err && err.prismaError) throw err;
      throw prismError('free_server', { status: 0, detail: 'stream' });
    }
    cleanup();
    return received;
  }

  async function requestChat(messages, temperature, externalSignal) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (controller) controller.abort();
    }, REQUEST_TIMEOUT_MS);
    if (externalSignal && externalSignal.addEventListener && !externalSignal.aborted) {
      externalSignal.addEventListener('abort', function () { if (controller) controller.abort(); });
    }

    var response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody(messages, temperature, false)),
        signal: controller ? controller.signal : undefined,
      });
    } catch (err) {
      clearTimeout(timer);
      if (externalSignal && externalSignal.aborted) throw prismError('cancelled');
      if (timedOut) throw prismError('free_server', { status: 0, detail: 'timeout' });
      throw prismError('network', { detail: String((err && err.message) || err) });
    }
    clearTimeout(timer);

    if (!response.ok) mapHttpStatus(response);

    var text;
    try { text = await response.text(); } catch (err) { throw prismError('parsing'); }

    var data = null;
    try { data = JSON.parse(text); } catch (e) { /* réponse en texte brut */ }
    if (data && data.error) mapErrorEvent(data);
    if (data) {
      var content = extractContent(data);
      if (!content) throw prismError('parsing');
      return content;
    }
    if (text && text.trim()) return text.trim();
    throw prismError('parsing');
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

  async function streamFree(params) {
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;
    var onReady = params.onReady;

    var emitted = false;
    var announce = function (chunk) {
      if (!chunk) return;
      if (!emitted) {
        emitted = true;
        if (onReady) { onReady('free'); onReady = null; }
      }
      if (onDelta) onDelta(chunk);
    };

    var streamed = false;
    try {
      streamed = await requestChatStream(messages, temperature, signal, announce);
    } catch (err) {
      var type = err && err.prismaError && err.prismaError.type;
      if (type === 'cancelled' || type === 'free_rate') throw err;
      if (type === 'free_server' && err.prismaError.status >= 400) throw err;
      if (emitted) throw err;
      streamed = false;
    }

    if (!streamed && !emitted) {
      var content = await requestChat(messages, temperature, signal);
      if (onReady) { onReady('free'); onReady = null; }
      if (!onDelta) return;
      var chunks = chunkText(content);
      for (var i = 0; i < chunks.length; i++) {
        if (signal && signal.aborted) throw prismError('cancelled');
        announce(chunks[i]);
        if (i < chunks.length - 1) {
          await new Promise(function (resolve) { setTimeout(resolve, TYPING_DELAY_MS); });
        }
      }
    }

    if (!emitted) throw prismError('parsing');
  }

  var api = {
    isSupported: isSupported,
    streamFree: streamFree,
    ENDPOINT: ENDPOINT,
    MODEL: MODEL,
    buildRequestBody: buildRequestBody,
    extractContent: extractContent,
    extractDeltaContent: extractDeltaContent,
    parseSseLine: parseSseLine,
    chunkText: chunkText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismFree = api;
})(typeof window !== 'undefined' ? window : globalThis);
