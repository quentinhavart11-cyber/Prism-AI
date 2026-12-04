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
    var apiKey = params.apiKey;
    var model = params.model;
    var messages = params.messages;
    var temperature = params.temperature;
    var signal = params.signal;
    var onDelta = params.onDelta;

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

    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        buffer += decoder.decode(step.value, { stream: true });
        var lines = buffer.split('\n');
        buffer = lines.pop();
        for (var i = 0; i < lines.length; i++) {
          var parsed = parser.parseSseLine(lines[i]);
          if (parsed.type === 'delta') onDelta(parsed.content);
          else if (parsed.type === 'done') return;
        }
      }
    } catch (err) {
      err.prismaError = classifyException(err);
      throw err;
    }
  }

  var api = {
    ENDPOINT: ENDPOINT,
    streamChat: streamChat,
    classifyHttpError: classifyHttpError,
    classifyException: classifyException,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismMistral = api;
})(typeof window !== 'undefined' ? window : globalThis);
