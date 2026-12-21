/*
 * Prism AI — génération d'images via le moteur gratuit Pollinations (sans clé, sans compte).
 * Point d'entrée : https://image.pollinations.ai/prompt/{prompt}?width&height&seed&nologo&model=flux
 * Stratégie : préchargement avec garde-fou temps + 3 graines différentes en cas d'échec.
 */
(function (global) {
  'use strict';

  var HOST = 'https://image.pollinations.ai';
  var LOAD_TIMEOUT_MS = 120000;
  var MAX_ATTEMPTS = 2;
  var IMAGE_SPACING_MS = 46000;
  var IMG_CONCURRENCY = 3;
  var activeImgs = 0;
  var imgQueue = [];
  var lastRequestAt = 0;
  var blockedUntil = 0;

  function capSize(opts) {
    var maxSide = Number(opts && opts.maxSide);
    var w = Number(opts && opts.width);
    var h = Number(opts && opts.height);
    if (!isFinite(maxSide) || maxSide <= 0) maxSide = 768;
    if (!isFinite(w) || w <= 0) w = 768;
    if (!isFinite(h) || h <= 0) h = 768;
    var scale = Math.min(1, maxSide / Math.max(w, h));
    return { width: Math.max(256, Math.round(w * scale)), height: Math.max(256, Math.round(h * scale)) };
  }

  function buildUrl(prompt, opts) {
    opts = opts || {};
    var p = encodeURIComponent(String(prompt || 'une image').trim().slice(0, 1200));
    var size = capSize(opts);
    var seed = Number(opts.seed);
    if (!seed || seed < 0) seed = Math.floor(Math.random() * 1000000000);
    var model = opts.model || 'flux';
    return HOST + '/prompt/' + p + '?width=' + size.width + '&height=' + size.height + '&seed=' + seed + '&model=' + encodeURIComponent(model) + '&nologo=true';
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

  async function fetchImageStatus(url, timeoutMs, externalSignal) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (controller) controller.abort();
    }, timeoutMs || 90000);
    if (externalSignal && externalSignal.addEventListener && !externalSignal.aborted) {
      externalSignal.addEventListener('abort', function () { if (controller) controller.abort(); });
    }
    try {
      var res = await fetch(url, { mode: 'cors', signal: controller ? controller.signal : undefined });
      if (res.status === 402 || res.status === 429) {
        var retryHeader = 0;
        try { retryHeader = Number(res.headers && res.headers.get && res.headers.get('retry-after')) || 0; } catch (eH) {}
        if (retryHeader <= 0 || retryHeader > 3600) retryHeader = 45;
        var errRate = new Error('image_rate');
        errRate.imageRate = true;
        errRate.retryAfterSeconds = retryHeader;
        throw errRate;
      }
      if (!res.ok) throw new Error('http-' + res.status);
      var blob = await res.blob();
      if (!blob || !blob.size || !/^image\//.test(blob.type || 'image/')) throw new Error('bad-blob');
      return { url: url, objectUrl: URL.createObjectURL(blob) };
    } catch (err) {
      if (err && err.imageRate) throw err;
      if (externalSignal && externalSignal.aborted) throw new Error('cancelled');
      if (timedOut) throw new Error('timeout');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function delayAbortable(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(new Error('cancelled')); return; }
      var onAbort = function () { clearTimeout(timer); reject(new Error('cancelled')); };
      var timer = setTimeout(function () {
        if (signal && signal.removeEventListener) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      if (signal && signal.addEventListener) signal.addEventListener('abort', onAbort);
    });
  }

  function waitFreeSlot(opts) {
    var spacing = Number(opts && opts.spacingMs) || IMAGE_SPACING_MS;
    var signal = opts && opts.signal;
    var now = Date.now();
    var wait = 0;
    if (blockedUntil > now && (!opts || opts.rateRetries !== 0)) wait = blockedUntil - now;
    else if (lastRequestAt && now - lastRequestAt < spacing) wait = spacing - (now - lastRequestAt);
    if (wait > 0) return delayAbortable(wait, signal);
    return Promise.resolve();
  }

  async function generateImageOnce(prompt, opts) {
    opts = opts || {};
    var maxAttempts = Math.max(1, Number(opts.maxAttempts) || MAX_ATTEMPTS);
    var maxRateWaits = typeof opts.rateRetries === 'number' ? opts.rateRetries : 2;
    await waitFreeSlot(opts);
    lastRequestAt = Date.now();
    var lastErr = null;
    var rateWaits = 0;
    var seed = Number(opts.seed) || Math.floor(Math.random() * 1000000000);
    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) seed = Math.floor(Math.random() * 1000000000);
      var useModel = attempt === 0 ? (opts.model || 'flux') : (attempt === 1 ? 'flux' : 'turbo');
      var url = buildUrl(prompt, Object.assign({}, opts, { seed: seed, model: useModel }));
      try {
        var result = await fetchImageStatus(url, opts.timeoutMs, opts.signal);
        return { url: result.url, objectUrl: result.objectUrl };
      } catch (err) {
        if (err && err.imageRate) {
          blockedUntil = Date.now() + (err.retryAfterSeconds || 45) * 1000;
          if (opts.signal && opts.signal.aborted) throw err;
          if (++rateWaits > maxRateWaits) throw err;
          try { await delayAbortable(Math.min(err.retryAfterSeconds || 45, 90) * 1000, opts.signal); } catch (eWait) { throw err; }
          attempt--;
          continue;
        }
        if (opts.signal && opts.signal.aborted) throw err;
        lastErr = err;
        try {
          await preload(url, Math.min(opts.timeoutMs || 90000, 30000));
          return { url: url, objectUrl: null };
        } catch (err2) {
          lastErr = lastErr || err2;
          if (opts.signal && opts.signal.aborted) throw err2;
        }
      }
    }
    throw lastErr || new Error('image');
  }

  function pumpImgQueue() {
    while (activeImgs < IMG_CONCURRENCY && imgQueue.length > 0) {
      var job = imgQueue.shift();
      activeImgs++;
      job.run().then(job.resolve, job.reject).then(function () {
        activeImgs--;
        pumpImgQueue();
      });
    }
  }

  function generateImage(prompt, opts) {
    return new Promise(function (resolve, reject) {
      imgQueue.push({ run: function () { return generateImageOnce(prompt, opts); }, resolve: resolve, reject: reject });
      pumpImgQueue();
    });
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
    capSize: capSize,
    preload: preload,
    generateImage: generateImage,
    toObjectUrl: toObjectUrl,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismImage = api;
})(typeof window !== 'undefined' ? window : globalThis);
