/*
 * Prism AI — génération d'images via le moteur gratuit Pollinations (sans clé, sans compte).
 * Point d'entrée : https://image.pollinations.ai/prompt/{prompt}?width&height&seed&nologo&model=flux
 * Stratégie : préchargement avec garde-fou temps + 3 graines différentes en cas d'échec.
 */
(function (global) {
  'use strict';

  var HOST = 'https://image.pollinations.ai';
  var LOAD_TIMEOUT_MS = 90000;
  var MAX_ATTEMPTS = 3;

  function buildUrl(prompt, opts) {
    opts = opts || {};
    var p = encodeURIComponent(String(prompt || 'une image').trim().slice(0, 1200));
    var width = Math.min(2048, Math.max(256, Number(opts.width) || 1024));
    var height = Math.min(2048, Math.max(256, Number(opts.height) || 1024));
    var seed = Number(opts.seed);
    if (!seed || seed < 0) seed = Math.floor(Math.random() * 1000000000);
    var model = opts.model || 'flux';
    return HOST + '/prompt/' + p + '?width=' + width + '&height=' + height +
      '&seed=' + seed + '&nologo=true&model=' + encodeURIComponent(model);
  }

  function preload(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (typeof Image !== 'function') { reject(new Error('no-image-api')); return; }
      var img = new Image();
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        img.onload = null;
        img.onerror = null;
        img.src = '';
        reject(new Error('timeout'));
      }, timeoutMs || LOAD_TIMEOUT_MS);
      img.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!img.naturalWidth || img.naturalWidth < 8) { reject(new Error('empty')); return; }
        resolve(url);
      };
      img.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('load'));
      };
      img.src = url;
    });
  }

  async function generateImage(prompt, opts) {
    opts = opts || {};
    var lastErr = null;
    var seed = Number(opts.seed) || Math.floor(Math.random() * 1000000000);
    for (var attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (attempt > 0) seed = Math.floor(Math.random() * 1000000000);
      var url = buildUrl(prompt, Object.assign({}, opts, { seed: seed }));
      try {
        await preload(url, opts.timeoutMs);
        return url;
      } catch (err) {
        lastErr = err;
        if (opts.signal && opts.signal.aborted) throw err;
      }
    }
    throw lastErr || new Error('image');
  }

  async function toObjectUrl(url) {
    try {
      var res = await fetch(url, { mode: 'cors' });
      if (!res.ok) return null;
      var blob = await res.blob();
      if (!blob || !blob.size) return null;
      return URL.createObjectURL(blob);
    } catch (e) { return null; }
  }

  var api = {
    HOST: HOST,
    buildUrl: buildUrl,
    preload: preload,
    generateImage: generateImage,
    toObjectUrl: toObjectUrl,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismImage = api;
})(typeof window !== 'undefined' ? window : globalThis);
