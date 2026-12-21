/*
 * Prism AI — moteur IA gratuit en ligne (sans clé, sans inscription, sans installation).
 * Chaîne à 3 tentatives sur une API ouverte compatible OpenAI (modèles vérifiés vivants) :
 *   1. streaming SSE (premiers mots en quelques secondes) — tolère la phase de
 *      « raisonnement » silencieux des modèles qui réfléchissent longtemps ;
 *   2. réponse JSON complète ;
 *   3. point d'entrée GET en texte brut (dernier recours).
 */
(function (global) {
  'use strict';

  var HOST = 'https://text.pollinations.ai';
  var MODEL = 'openai';
  var MODEL_CHAIN = ['openai', 'openai-fast', 'openai'];
  var CODE_MODEL_CHAIN = ['openai-large', 'qwen-coder', 'openai'];
  var KNOWLEDGE_MODEL_CHAIN = ['openai-large', 'openai', 'openai-fast'];
  var FAST_MODEL_CHAIN = ['openai-fast', 'openai', 'openai-fast'];
  function chainModel(i) { return MODEL_CHAIN[Math.max(0, Math.min(i, MODEL_CHAIN.length - 1))] || MODEL; }
  var REQUEST_TIMEOUT_MS = 75000;
  var OVERALL_TIMEOUT_MS = 150000;
  var FIRST_BYTE_TIMEOUT_MS = 45000;
  var STALL_TIMEOUT_MS = 45000;
  var GET_TIMEOUT_MS = 60000;
  var TRANSIENT_RETRY_DELAY_MS = 800;
  var TYPING_DELAY_MS = 12;
  var GET_MAX_CHARS = 3000;
  var DISCOVER_TTL_MS = 24 * 60 * 60 * 1000;
  var discoveredModel = '';
  var discovering = null;
  try {
    var cachedModels = global.localStorage ? global.localStorage.getItem('prism-free-models') : '';
    if (cachedModels) {
      var parsedModels = JSON.parse(cachedModels);
      if (parsedModels && parsedModels.model && Date.now() - parsedModels.at < DISCOVER_TTL_MS) discoveredModel = parsedModels.model;
    }
  } catch (eDisc) {}
  function discoverModels() {
    if (discoveredModel) return Promise.resolve(discoveredModel);
    if (discovering) return discovering;
    discovering = fetchWithTimeout(HOST + '/models', { method: 'GET' }, 4000, null)
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (list) {
        var id = '';
        if (Array.isArray(list) && list.length) {
          var first = list[0];
          if (typeof first === 'string') id = first;
          else if (first && typeof first === 'object') id = first.name || first.id || first.model || '';
        }
        if (id) {
          discoveredModel = id;
          try { global.localStorage.setItem('prism-free-models', JSON.stringify({ model: id, at: Date.now() })); } catch (eSave) {}
        }
        discovering = null;
        return id;
      })
      .catch(function () { discovering = null; return ''; });
    return discovering;
  }
  function resolveModels(preferred) {
    if (discoveredModel) return [discoveredModel, discoveredModel, discoveredModel];
    return Array.isArray(preferred) && preferred.length ? preferred : MODEL_CHAIN;
  }

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function isSupported() {
    return typeof fetch === 'function';
  }

  function buildRequestBody(messages, temperature, stream, model) {
    return {
      model: model || MODEL,
      messages: messages,
      temperature: typeof temperature === 'number' ? temperature : 0.7,
      stream: !!stream,
      referrer: 'prism-ai',
    };
  }

  function contentText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      var parts = [];
      for (var i = 0; i < content.length; i++) {
        if (content[i] && content[i].type === 'text' && content[i].text) parts.push(content[i].text);
      }
      return parts.join(' ');
    }
    return '';
  }

  function flattenForGet(messages) {
    var system = '';
    var dialogue = [];
    for (var i = 0; i < messages.length; i++) {
      var m = messages[i];
      var text = contentText(m && m.content);
      if (!text || !text.trim()) continue;
      if (m.role === 'system' && !system) { system = text.trim(); continue; }
      var label = m.role === 'assistant' ? 'Assistant' : 'Utilisateur';
      dialogue.push(label + ' : ' + text.trim());
    }
    var prompt = dialogue.join('\n\n');
    if (prompt.length > GET_MAX_CHARS) prompt = prompt.slice(prompt.length - GET_MAX_CHARS);
    return { system: system, prompt: prompt ? prompt + '\n\nAssistant :' : '' };
  }

  function buildGetUrl(messages, model) {
    var flat = flattenForGet(messages);
    var usedModel = model || MODEL;
    var url = HOST + '/' + encodeURIComponent(flat.prompt) + '?model=' + usedModel + '&referrer=prism-ai';
    if (flat.system) url += '&system=' + encodeURIComponent(flat.system);
    return url;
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

  function hasReasoningActivity(obj) {
    try {
      var choice = obj && obj.choices && obj.choices[0];
      if (!choice) return false;
      var delta = choice.delta || choice.message || {};
      if (typeof delta.reasoning === 'string' && delta.reasoning) return true;
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) return true;
      return false;
    } catch (e) { return false; }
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
    if (/too large|413|422|16,000|16000/i.test(msg)) throw prismError('free_toobig', { status: 413, detail: String(msg).slice(0, 200) });
    throw prismError('free_server', { status: 0, detail: String(msg).slice(0, 200) });
  }

  function mapHttpStatus(response) {
    var retryAfter = 0;
    try { retryAfter = Number(response.headers.get('retry-after')) || 0; } catch (e) { /* ignore */ }
    if (response.status === 402 || response.status === 429) {
      throw prismError('free_rate', { status: response.status, retryAfterSeconds: retryAfter });
    }
    if (response.status === 413 || response.status === 422) {
      throw prismError('free_toobig', { status: response.status });
    }
    throw prismError('free_server', { status: response.status });
  }

  function priority(err) {
    var type = err && err.prismaError && err.prismaError.type;
    if (type === 'free_rate') return 3;
    if (type === 'parsing') return 2;
    if (type === 'free_server') return 1;
    return 0;
  }

  async function requestChatStream(messages, temperature, externalSignal, onDelta, onActivity, model) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var overall = false;
    var watchFired = false;
    var received = false;

    var overallTimer = setTimeout(function () {
      overall = true;
      if (controller) controller.abort();
    }, OVERALL_TIMEOUT_MS);
    var watchTimer = null;
    function armWatch() {
      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = setTimeout(function () {
        watchFired = true;
        if (controller) controller.abort();
      }, received ? STALL_TIMEOUT_MS : FIRST_BYTE_TIMEOUT_MS);
    }
    armWatch();
    var cleanup = function () {
      clearTimeout(overallTimer);
      if (watchTimer) clearTimeout(watchTimer);
    };
    if (externalSignal && externalSignal.addEventListener && !externalSignal.aborted) {
      externalSignal.addEventListener('abort', function () { if (controller) controller.abort(); });
    }

    var response;
    try {
      response = await fetch(HOST + '/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody(messages, temperature, true, model)),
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
            if (!received) received = true;
            armWatch();
            onDelta(chunk);
          } else if (hasReasoningActivity(obj)) {
            armWatch();
            if (onActivity) onActivity();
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

  async function fetchWithTimeout(url, options, timeoutMs, externalSignal) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (controller) controller.abort();
    }, timeoutMs);
    if (externalSignal && externalSignal.addEventListener && !externalSignal.aborted) {
      externalSignal.addEventListener('abort', function () { if (controller) controller.abort(); });
    }
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller ? controller.signal : undefined }));
    } catch (err) {
      if (externalSignal && externalSignal.aborted) throw prismError('cancelled');
      if (timedOut) throw prismError('free_server', { status: 0, detail: 'timeout' });
      throw prismError('network', { detail: String((err && err.message) || err) });
    } finally {
      clearTimeout(timer);
    }
  }

  async function requestChat(messages, temperature, externalSignal, model) {
    var response = await fetchWithTimeout(HOST + '/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildRequestBody(messages, temperature, false, model)),
    }, REQUEST_TIMEOUT_MS, externalSignal);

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

  async function requestChatGet(messages, externalSignal, model) {
    var response = await fetchWithTimeout(buildGetUrl(messages, model), {}, GET_TIMEOUT_MS, externalSignal);
    if (!response.ok) mapHttpStatus(response);
    var text;
    try { text = await response.text(); } catch (err) { throw prismError('parsing'); }
    var trimmed = String(text || '').trim();
    if (!trimmed) throw prismError('parsing');
    try {
      var data = JSON.parse(trimmed);
      if (data && data.error) mapErrorEvent(data);
      var content = extractContent(data);
      if (content) return content;
    } catch (e) {
      if (e && e.prismaError) throw e;
    }
    return trimmed;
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
    params = params || {};
    var messages = params.messages;
    if (!Array.isArray(messages) || !messages.length) throw prismError('invalid_params', { detail: 'messages requis' });
    for (var m = 0; m < messages.length; m++) {
      var message = messages[m];
      if (!message || typeof message !== 'object' || Array.isArray(message) ||
          (typeof message.content !== 'string' && !Array.isArray(message.content))) {
        throw prismError('invalid_params', { detail: 'message invalide à l index ' + m });
      }
    }
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = typeof params.onDelta === 'function' ? params.onDelta : null;
    var onReady = typeof params.onReady === 'function' ? params.onReady : null;
    var onActivity = typeof params.onActivity === 'function' ? params.onActivity : null;
    var hasPreferredModels = false;
    var preferred = (params.models && params.models.length) ? params.models : MODEL_CHAIN;
    if (!Array.isArray(preferred)) preferred = MODEL_CHAIN;
    else {
      preferred = preferred.filter(function (model) {
        return typeof model === 'string' && model.trim();
      });
      hasPreferredModels = preferred.length > 0;
    }
    if (!preferred.length) preferred = MODEL_CHAIN;
    var models = preferred;

    var emitted = false;
    var announce = function (chunk) {
      if (!chunk) return;
      if (!emitted) {
        emitted = true;
        if (onReady) { onReady('free'); onReady = null; }
      }
      if (onDelta) onDelta(chunk);
    };

    var lastError = null;
    var rateLimited = false;
    var remember = function (err) {
      if (err && err.prismaError && err.prismaError.type === 'cancelled') throw err;
      if (err && err.prismaError && err.prismaError.type === 'free_rate') rateLimited = true;
      if (!lastError || priority(err) > priority(lastError)) lastError = err;
    };

    if (!hasPreferredModels) {
      try { await discoverModels(); } catch (eDisc2) {}
    }
    models = resolveModels(preferred);

    var attempt = 0;
    while (true) {
      try {
        var streamed = await requestChatStream(messages, temperature, signal, announce, onActivity, models[0] || chainModel(0));
        if (!streamed && !emitted) remember(prismError('parsing'));
      } catch (err) {
        if (attempt === 0 && !emitted && err && err.prismaError && err.prismaError.type === 'network') {
          attempt += 1;
          await new Promise(function (resolve) { setTimeout(resolve, TRANSIENT_RETRY_DELAY_MS); });
          continue;
        }
        remember(err);
      }
      break;
    }

    if (!emitted && !rateLimited) {
      try {
        var content = await requestChat(messages, temperature, signal, models[1] || chainModel(1));
        if (onReady) { onReady('free'); onReady = null; }
        if (!onDelta) return;
        var chunks = chunkText(content);
        for (var j = 0; j < chunks.length; j++) {
          if (signal && signal.aborted) throw prismError('cancelled');
          announce(chunks[j]);
          if (j < chunks.length - 1) {
            await new Promise(function (resolve) { setTimeout(resolve, TYPING_DELAY_MS); });
          }
        }
      } catch (err) {
        remember(err);
      }
    }

    if (!emitted && !rateLimited) {
      try {
        var text = await requestChatGet(messages, signal, models[2] || chainModel(2));
        if (onReady) { onReady('free'); onReady = null; }
        var getChunks = chunkText(text);
        for (var k = 0; k < getChunks.length; k++) {
          if (signal && signal.aborted) throw prismError('cancelled');
          announce(getChunks[k]);
          if (k < getChunks.length - 1) {
            await new Promise(function (resolve) { setTimeout(resolve, TYPING_DELAY_MS); });
          }
        }
      } catch (err) {
        remember(err);
      }
    }

    if (!emitted) throw lastError || prismError('free_server', { status: 0, detail: 'aucune réponse' });
  }

  var api = {
    isSupported: isSupported,
    streamFree: streamFree,
    discoverModels: discoverModels,
    resolveModels: resolveModels,
    HOST: HOST,
    MODEL: MODEL,
    MODEL_CHAIN: MODEL_CHAIN,
    CODE_MODEL_CHAIN: CODE_MODEL_CHAIN,
    KNOWLEDGE_MODEL_CHAIN: KNOWLEDGE_MODEL_CHAIN,
    FAST_MODEL_CHAIN: FAST_MODEL_CHAIN,
    chainModel: chainModel,
    buildRequestBody: buildRequestBody,
    buildGetUrl: buildGetUrl,
    flattenForGet: flattenForGet,
    extractContent: extractContent,
    extractDeltaContent: extractDeltaContent,
    hasReasoningActivity: hasReasoningActivity,
    parseSseLine: parseSseLine,
    chunkText: chunkText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismFree = api;
})(typeof window !== 'undefined' ? window : globalThis);
