(function (global) {
  'use strict';

  var GOOGLE_ENDPOINT = 'https://tts-api.netlify.app/';
  var DIRECT_GOOGLE_ENDPOINT = 'https://translate.google.com/translate_tts';

  function numberInRange(value, fallback, min, max) {
    var number = Number(value);
    if (!isFinite(number)) number = fallback;
    return Math.max(min, Math.min(max, number));
  }
  function buildGoogleUrl(text, options) {
    options = options || {};
    var value = String(text || '').trim();
    var lang = String(options.lang || 'fr');
    var speed = numberInRange(options.speed, 1.04, 0.5, 2);
    var pitch = numberInRange(options.pitch, 0.96, 0.5, 2);
    return GOOGLE_ENDPOINT + '?text=' + encodeURIComponent(value) + '&lang=' + encodeURIComponent(lang) + '&speed=' + speed + '&pitch=' + pitch;
  }
  function buildDirectGoogleUrl(text, options) {
    options = options || {};
    var value = String(text || '').trim().slice(0, 200);
    var lang = String(options.lang || 'fr');
    return DIRECT_GOOGLE_ENDPOINT + '?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(value);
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
    buildGoogleUrl: buildGoogleUrl,
    buildDirectGoogleUrl: buildDirectGoogleUrl,
    fetchDirectGoogleAudio: fetchDirectGoogleAudio,
    fetchGoogleAudio: fetchGoogleAudio
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoVoice = api;
})(typeof window !== 'undefined' ? window : globalThis);
