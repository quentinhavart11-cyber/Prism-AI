/*
 * Prism AI — client API Mistral (streaming SSE via fetch + ReadableStream).
 * Toutes les erreurs sont normalisées : { type: missing_key|auth|rate_limit|server|network|parsing|cancelled }.
 */
(function (global) {
  'use strict';

  var ENDPOINT = 'https://api.mistral.ai/v1/chat/completions';

  function classifyHttpError(status, bodyText) {
    var message = null;
    try {
      var parsed = JSON.parse(bodyText || '{}');
      if (parsed && typeof parsed.message === 'string') message = parsed.message;
    } catch (e) {
      message = null;
    }
    if (status === 401 || status === 403) return { type: 'auth', message: message };
    if (status === 402) return { type: 'payment', message: message };
    if (status === 429) return { type: 'rate_limit', message: message };
    return { type: 'server', status: status, message: message };
  }

  function classifyException(err) {
    if (err && err.name === 'AbortError') return { type: 'cancelled' };
    return { type: 'network', message: err && err.message ? err.message : null };
  }

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  async function streamChat(params) {
    params = params || {};
    var apiKey = params.apiKey;
    var model = params.model;
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;
    if (!Array.isArray(messages)) messages = [];
    if (typeof onDelta !== 'function') onDelta = function () {};

    if (!apiKey || !String(apiKey).trim()) {
      throw prismError('missing_key');
    }

    var parser = global.PrismParser || (typeof require !== 'undefined' ? require('./parser.js') : null);
    if (!parser) throw prismError('parsing');

    var response;
    try {
      response = await fetch(api.ENDPOINT, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + String(apiKey).trim(),
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
        body: JSON.stringify({
          model: model,
          messages: messages,
          temperature: temperature,
          stream: true,
        }),
        signal: signal,
      });
    } catch (err) {
      err.prismaError = classifyException(err);
      throw err;
    }

    if (!response.ok) {
      var bodyText = '';
      try {
        bodyText = await response.text();
      } catch (e) {
        bodyText = '';
      }
      throw prismError('http', classifyHttpError(response.status, bodyText));
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
      throw prismError('parsing');
    }

    var reader = response.body.getReader();
    var decoder = new TextDecoder('utf-8');
    var buffer = '';
    var lastFinishReason = null;
    var sawDone = false;

    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        buffer += decoder.decode(step.value, { stream: true });
        var lines = buffer.split('\n');
        buffer = lines.pop();
        for (var i = 0; i < lines.length; i++) {
          var parsed = parser.parseSseLine(lines[i]);
          if (parsed.type === 'delta') {
            if (parsed.finishReason) lastFinishReason = parsed.finishReason;
            onDelta(parsed.content || '');
          } else if (parsed.type === 'finish') {
            lastFinishReason = parsed.finishReason;
          } else if (parsed.type === 'done') {
            sawDone = true;
          }
        }
      }
    } catch (err) {
      err.prismaError = classifyException(err);
      throw err;
    }
    return { finishReason: lastFinishReason };
  }

  var FALLBACK_MODEL = 'mistral-small-latest';

  function pickFallbackModel(model) {
    var m = String(model || '').trim();
    if (!m || m === FALLBACK_MODEL) return null;
    return FALLBACK_MODEL;
  }

  function durationLabel(ms) {
    var n = Number(ms);
    if (!isFinite(n) || n < 0) return '';
    if (n < 60000) {
      var s = Math.round(n / 100) / 10;
      return String(s).replace('.', ',') + ' s';
    }
    var mins = Math.floor(n / 60000);
    var secs = Math.round((n - mins * 60000) / 1000);
    if (secs >= 60) { mins += 1; secs -= 60; }
    return mins + ' min ' + (secs < 10 ? '0' : '') + secs;
  }

  var api = {
    ENDPOINT: ENDPOINT,
    FALLBACK_MODEL: FALLBACK_MODEL,
    pickFallbackModel: pickFallbackModel,
    durationLabel: durationLabel,
    streamChat: streamChat,
    classifyHttpError: classifyHttpError,
    classifyException: classifyException,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismMistral = api;
})(typeof window !== 'undefined' ? window : globalThis);
