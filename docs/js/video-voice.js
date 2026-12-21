(function (global) {
  'use strict';

  var GOOGLE_ENDPOINT = 'https://tts-api.netlify.app/';
  var DIRECT_GOOGLE_ENDPOINT = 'https://translate.google.com/translate_tts';
  var POLLINATIONS_ENDPOINT = 'https://text.pollinations.ai/';
  var POLLINATIONS_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

  function pollinationsVoice(value) {
    return POLLINATIONS_VOICES.indexOf(value) !== -1 ? value : 'nova';
  }

  function voiceForCharacter(gender, role) {
    var value = String(gender || '').toLowerCase();
    var feminine = value.indexOf('fem') === 0 || value === 'female' || value === 'woman';
    var masculine = value.indexOf('masc') === 0 || value === 'male' || value === 'man';
    if (feminine) return role === 'companion' ? 'shimmer' : 'nova';
    if (masculine) return role === 'companion' ? 'echo' : 'onyx';
    return role === 'companion' ? 'nova' : 'fable';
  }

  function numberInRange(value, fallback, min, max) {
    var number = Number(value);
    if (!isFinite(number)) number = fallback;
    return Math.max(min, Math.min(max, number));
  }
  function buildGoogleUrl(text, options) {
    options = options || {};
    var value = String(text || '').trim();
    if (!value) return '';
    var lang = String(options.lang || 'fr');
    var speed = numberInRange(options.speed, 1.04, 0.5, 2);
    var pitch = numberInRange(options.pitch, 0.96, 0.5, 2);
    return GOOGLE_ENDPOINT + '?text=' + encodeURIComponent(value) + '&lang=' + encodeURIComponent(lang) + '&speed=' + speed + '&pitch=' + pitch;
  }
  function buildDirectGoogleUrl(text, options) {
    options = options || {};
    var value = String(text || '').trim().slice(0, 200);
    if (!value) return '';
    var lang = String(options.lang || 'fr');
    return DIRECT_GOOGLE_ENDPOINT + '?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(value);
  }
  function buildPollinationsAudioUrl(text, options) {
    options = options || {};
    var value = String(text || '').trim().slice(0, 700);
    if (!value) return '';
    var voice = pollinationsVoice(options.voice);
    return POLLINATIONS_ENDPOINT + encodeURIComponent(value) +
      '?model=openai-audio&voice=' + encodeURIComponent(voice) +
      '&modalities=text,audio&audio[voice]=' + encodeURIComponent(voice) + '&audio[format]=mp3';
  }
  async function fetchPollinationsAudio(text, options) {
    options = options || {};
    var value = String(text || '').trim();
    if (!value || typeof fetch !== 'function') return null;
    var voice = pollinationsVoice(options.voice);
    var min = Number(options.minSize) || 1200;
    var instruction = String(options.instruction || 'narration française naturelle et expressive').trim();
    var prosody = options.prosody || {};
    if (Number(prosody.speed) > 0) instruction += ' Accentue l’énergie et le rythme.';
    else if (Number(prosody.speed) < 0) instruction += ' Ralentis légèrement pour installer la tension.';
    if (Number(prosody.pitch) > 0) instruction += ' Donne de l’émotion à la voix.';
    var messages = [
      { role: 'system', content: 'Lis exactement le texte français fourni, sans ajouter ni modifier de mots. ' + instruction },
      { role: 'user', content: value.slice(0, 2600) }
    ];
    var requests = [
      {
        url: POLLINATIONS_ENDPOINT + 'openai',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai-audio',
          modalities: ['text', 'audio'],
          audio: { voice: voice, format: 'mp3' },
          voice: voice,
          messages: messages
        })
      },
      { url: buildPollinationsAudioUrl(value, { voice: voice }), method: 'GET', body: null }
    ];
    for (var i = 0; i < requests.length; i++) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = null;
      if (controller) timer = setTimeout(function () { try { controller.abort(); } catch (eAbort) {} }, options.timeoutMs || 15000);
      try {
        var response = await fetch(requests[i].url, {
          method: requests[i].method,
          headers: requests[i].headers,
          body: requests[i].body,
          signal: controller ? controller.signal : undefined
        });
        if (response.ok) {
          var contentType = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
          if (!contentType || /audio|mpeg|octet-stream/i.test(contentType)) {
            var blob = await response.blob();
            if (blob && blob.size > min && (!blob.type || /audio|mpeg|octet-stream/i.test(blob.type))) {
              if (timer) clearTimeout(timer);
              return blob;
            }
          }
        }
      } catch (error) {}
      if (timer) clearTimeout(timer);
    }
    return null;
  }
  async function fetchDirectGoogleAudio(text, options) {
    options = options || {};
    var value = String(text || '').trim();
    if (!value || value.length > 200 || typeof fetch !== 'function') return null;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (controller) timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, options.timeoutMs || 8000);
    try {
      var response = await fetch(buildDirectGoogleUrl(value, { lang: options.lang || 'fr' }), {
        method: 'GET',
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) return null;
      var contentType = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
      if (contentType && !/audio|mpeg|octet-stream/i.test(contentType)) return null;
      var blob = await response.blob();
      var minSize = Number(options.minSize) || 800;
      return blob && blob.size > minSize && (!blob.type || /audio|mpeg|octet-stream/i.test(blob.type)) ? blob : null;
    } catch (error) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchGoogleAudio(text, options) {
    options = options || {};
    var value = String(text || '').trim();
    if (!value || typeof fetch !== 'function') return null;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, options.timeoutMs || 30000);
    }
    try {
      var response = await fetch(GOOGLE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: value,
          lang: String(options.lang || 'fr'),
          speed: numberInRange(options.speed, 1.04, 0.5, 2),
          pitch: numberInRange(options.pitch, 0.96, 0.5, 2)
        }),
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) return null;
      var contentType = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
      if (contentType && !/audio|mpeg|octet-stream/i.test(contentType)) return null;
      var blob = await response.blob();
      var minSize = Number(options.minSize) || 1200;
      return blob && blob.size > minSize && (!blob.type || /audio|mpeg|octet-stream/i.test(blob.type)) ? blob : null;
    } catch (error) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  var api = {
    GOOGLE_ENDPOINT: GOOGLE_ENDPOINT,
    DIRECT_GOOGLE_ENDPOINT: DIRECT_GOOGLE_ENDPOINT,
    POLLINATIONS_ENDPOINT: POLLINATIONS_ENDPOINT,
    POLLINATIONS_VOICES: POLLINATIONS_VOICES,
    voiceForCharacter: voiceForCharacter,
    buildGoogleUrl: buildGoogleUrl,
    buildDirectGoogleUrl: buildDirectGoogleUrl,
    buildPollinationsAudioUrl: buildPollinationsAudioUrl,
    fetchPollinationsAudio: fetchPollinationsAudio,
    fetchDirectGoogleAudio: fetchDirectGoogleAudio,
    fetchGoogleAudio: fetchGoogleAudio
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoVoice = api;
})(typeof window !== 'undefined' ? window : globalThis);
