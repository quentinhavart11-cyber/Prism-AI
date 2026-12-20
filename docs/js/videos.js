/*
 * Prism AI — moteur de vidéos verticales (TikTok/Shorts) 100 % navigateur.
 * Rendu canvas 9:16 (Ken Burns + gros textes chocs style histoires virales)
 * et export réel via MediaRecorder (captureStream) — aucune dépendance.
 * Point d'entrée : window.PrismVideos
 */
(function (global) {
  'use strict';

  var WIDTH = 720;
  var HEIGHT = 1280;
  var SCENE_MS = 4200;
  var PALETTE = ['#1c2430', '#1f4e79', '#23423a', '#40243a', '#3b3a36', '#5b3a2e'];
  var FONT_STACK = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  function sceneList(project) {
    return (project && project.scenes && project.scenes.length) ? project.scenes : [];
  }

  function totalDuration(project) {
    return sceneList(project).length * SCENE_MS;
  }

  function sceneAt(project, tMs) {
    var n = sceneList(project).length;
    if (!n) return -1;
    var i = Math.floor(tMs / SCENE_MS);
    return Math.max(0, Math.min(n - 1, i));
  }

  function wrapLines(ctx, text, maxWidth, font) {
    ctx.font = font;
    var words = String(text || '').split(/\s+/).filter(Boolean);
    var lines = [];
    var cur = '';
    for (var i = 0; i < words.length; i++) {
      var test = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && cur) {
        lines.push(cur);
        cur = words[i];
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function drawCover(ctx, img, zoom) {
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    var sc = Math.max(WIDTH / iw, HEIGHT / ih) * (zoom || 1);
    var dw = iw * sc;
    var dh = ih * sc;
    ctx.drawImage(img, (WIDTH - dw) / 2, (HEIGHT - dh) / 2, dw, dh);
  }

  function drawProgress(ctx, project, si, prog) {
    var scenes = sceneList(project);
    var pad = 18;
    var gap = 8;
    var n = Math.max(1, scenes.length);
    var segW = (WIDTH - pad * 2 - gap * (n - 1)) / n;
    for (var k = 0; k < n; k++) {
      var w = segW;
      if (k === si) w = segW * Math.max(0.04, prog);
      ctx.fillStyle = k <= si ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.28)';
      ctx.fillRect(pad + k * (segW + gap), 26, w, 8);
    }
  }

  function drawTitle(ctx, project) {
    var title = String((project && project.title) || '').trim();
    if (!title) return;
    var font = '700 26px ' + FONT_STACK;
    ctx.font = font;
    var text = title.length > 42 ? title.slice(0, 41) + '…' : title;
    var w = ctx.measureText(text).width;
    var x = WIDTH / 2 - w / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - 16, 52, w + 32, 44);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, 74);
  }

  function drawFrame(ctx, project, tMs, images) {
    var scenes = sceneList(project);
    ctx.save();
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (!scenes.length) { ctx.restore(); return; }
    var t = Math.max(0, Math.min(tMs, scenes.length * SCENE_MS - 1));
    var si = sceneAt(project, t);
    var s = scenes[si] || {};
    var inScene = t - si * SCENE_MS;
    var prog = Math.min(1, inScene / SCENE_MS);

    ctx.fillStyle = PALETTE[si % PALETTE.length];
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    var img = images && images[si];
    if (img && img.complete && img.naturalWidth > 8) {
      drawCover(ctx, img, 1 + 0.09 * prog);
    }
    ctx.fillStyle = 'rgba(10, 14, 22, 0.38)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    drawProgress(ctx, project, si, prog);
    drawTitle(ctx, project);

    var pop = Math.min(1, inScene / 320);
    var ease = 1 - Math.pow(1 - pop, 3);
    var baseFont = Math.round(WIDTH * 0.095);
    var font = '900 ' + baseFont + 'px ' + FONT_STACK;
    var text = String(s.text || '').toUpperCase();
    var lines = wrapLines(ctx, text, WIDTH - 120, font);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = Math.max(0, Math.min(1, ease));
    var lineH = Math.round(baseFont * 1.18);
    var startY = Math.round(HEIGHT * 0.42 - (lines.length - 1) * lineH / 2);
    ctx.save();
    ctx.translate(WIDTH / 2, startY);
    var scale = 0.92 + 0.08 * ease;
    ctx.scale(scale, scale);
    ctx.translate(-WIDTH / 2, -startY);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.round(baseFont * 0.16);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.fillStyle = '#ffffff';
    for (var li = 0; li < lines.length; li++) {
      var y = startY + li * lineH;
      ctx.strokeText(lines[li], WIDTH / 2, y);
      ctx.fillText(lines[li], WIDTH / 2, y);
    }
    ctx.restore();
    ctx.restore();
  }

  function play(canvas, project, images, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var total = totalDuration(project);
    var start = null;
    var lastScene = -1;
    var stopped = false;
    function frame(now) {
      if (stopped) return;
      if (start === null) start = now;
      var t = now - start;
      if (t >= total) {
        drawFrame(ctx, project, total - 1, images);
        if (opts.onDone) opts.onDone();
        return;
      }
      var si = sceneAt(project, t);
      if (si !== lastScene) {
        lastScene = si;
        if (opts.onScene) opts.onScene(si);
      }
      drawFrame(ctx, project, t, images);
      if (opts.onProgress) opts.onProgress(Math.round((t / total) * 100));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return function stop() { stopped = true; };
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var cands = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < cands.length; i++) {
      try { if (MediaRecorder.isTypeSupported(cands[i])) return cands[i]; } catch (eM) { /* ignore */ }
    }
    return '';
  }

  function record(canvas, project, images, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      if (typeof MediaRecorder === 'undefined') { reject(new Error('no-recorder')); return; }
      var ctx = canvas.getContext('2d');
      drawFrame(ctx, project, 0, images);
      var stream = null;
      try { stream = canvas.captureStream(30); } catch (eCap) { reject(eCap); return; }
      var mime = pickMime();
      var rec = null;
      try {
        rec = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5000000 }) : new MediaRecorder(stream);
      } catch (eRec) {
        try { rec = new MediaRecorder(stream); } catch (e2) { reject(e2); return; }
      }
      var chunks = [];
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var type = (rec.mimeType || mime || 'video/webm').split(';')[0];
        resolve(new Blob(chunks, { type: type }));
      };
      rec.onerror = function () { reject(new Error('record')); };
      rec.start(250);
      play(canvas, project, images, {
        onScene: opts.onScene,
        onProgress: opts.onProgress,
        onDone: function () {
          setTimeout(function () {
            try { rec.stop(); } catch (eStop) {
              resolve(new Blob(chunks, { type: 'video/webm' }));
            }
          }, 350);
        }
      });
    });
  }

  function loadImages(urls) {
    var out = [];
    var list = Array.isArray(urls) ? urls : [];
    for (var i = 0; i < list.length; i++) {
      var u = list[i];
      if (!u) { out.push(null); continue; }
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = u;
      out.push(img);
    }
    return out;
  }

  var api = {
    WIDTH: WIDTH,
    HEIGHT: HEIGHT,
    SCENE_MS: SCENE_MS,
    PALETTE: PALETTE,
    totalDuration: totalDuration,
    sceneAt: sceneAt,
    wrapLines: wrapLines,
    drawFrame: drawFrame,
    play: play,
    record: record,
    pickMime: pickMime,
    loadImages: loadImages
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideos = api;
})(typeof window !== 'undefined' ? window : globalThis);
