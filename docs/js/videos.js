/*
 * Prism AI — moteur de vidéos verticales (TikTok/Shorts) 100 % navigateur.
 * Rendu canvas 9:16 façon histoires virales : image en Ken Burns, GROS textes
 * chocs avec mots-clés jaunes, sous-titres karaoké mot à mot, fondu de scène,
 * vignette cinéma. Export réel via MediaRecorder (captureStream) — 0 dépendance.
 * Point d'entrée : window.PrismVideos
 */
(function (global) {
  'use strict';

  var WIDTH = 720;
  var HEIGHT = 1280;
  var SCENE_MS = 4200;
  var FADE_MS = 240;
  var TRANS_MS = 380;
  /* Mouvements de camera façon Kling / Veo / Runway : un plan different par scene. */
  var CAM_MOVES = [
    { from: 1.0, to: 1.12, dx: 0, dy: 0 },
    { from: 1.12, to: 1.12, dx: -26, dy: 0 },
    { from: 1.12, to: 1.0, dx: 0, dy: 0 },
    { from: 1.12, to: 1.12, dx: 26, dy: 0 },
    { from: 1.12, to: 1.12, dx: 0, dy: -26 },
    { from: 1.08, to: 1.16, dx: -18, dy: -18 }
  ];
  var HL_COLOR = '#ffd60a';
  var PALETTE = ['#1c2430', '#1f4e79', '#23423a', '#40243a', '#3b3a36', '#5b3a2e'];
  /* Palettes par style d art : le fond change avec le style choisi. */
  var ART_PALETTES = {
    salade2fruit: ['#2b1d2a', '#6b3c35', '#d58a5a', '#f2c38b', '#252c3a', '#4b3826'],
    hyper3d: ['#17202b', '#3b2d22', '#123b36', '#4a2530', '#252c3a', '#4b3826'],
    manga: ['#0f1e33', '#173f6b', '#123a2c', '#3a1e33', '#2e2b33', '#4d3024'],
    anime3d: PALETTE,
    bd: ['#efe8d8', '#dfe6ee', '#e7dfca', '#f0e0e6', '#e9e6dd', '#efe3d3']
  };
  var artKey = 'salade2fruit';
  function setArtKey(k) { artKey = ART_PALETTES[k] ? k : 'salade2fruit'; }
  var FONT_STACK = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  function sceneList(project) {
    return project && Array.isArray(project.scenes) && project.scenes.length ? project.scenes : [];
  }

  function requestedDuration(project) {
    var seconds = Number(project && project.seconds);
    return isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
  }

  function distributeDuration(total, count) {
    total = Math.max(0, Math.round(Number(total) || 0));
    count = Math.max(0, Math.floor(Number(count) || 0));
    if (!count) return [];
    if (count === 1) return [total];
    if (total < count * 2400) {
      var shortBase = Math.floor(total / count);
      var shortRemainder = total % count;
      var shortDurations = [];
      for (var s = 0; s < count; s++) shortDurations.push(shortBase + (s < shortRemainder ? 1 : 0));
      return shortDurations;
    }
    var hook = Math.max(2400, Math.min(3600, Math.round(total * 0.18)));
    var remaining = total - hook;
    var base = Math.floor(remaining / (count - 1));
    var durations = [hook];
    for (var i = 1; i < count; i++) durations.push(i === count - 1 ? remaining - base * (count - 2) : base);
    return durations;
  }

  function normalizeSceneDurations(project) {
    var scenes = sceneList(project);
    var source = project && (project.sceneDurations || project.durations);
    var sourceMatches = Array.isArray(source) && source.length === scenes.length;
    var requested = requestedDuration(project);
    var durations = [];
    var sum = 0;
    var valid = sourceMatches;
    for (var i = 0; i < scenes.length; i++) {
      var value = sourceMatches ? Number(source[i]) : 0;
      if (!isFinite(value) || value < 1000) valid = false;
      durations.push(isFinite(value) && value > 0 ? Math.round(value) : 0);
      sum += isFinite(value) && value > 0 ? Math.round(value) : 0;
    }
    if (requested && (!valid || sum !== requested)) return distributeDuration(requested, scenes.length);
    return durations.map(function (value) { return value >= 1000 ? value : SCENE_MS; });
  }

  function sceneDuration(project, index) {
    var durations = normalizeSceneDurations(project);
    var value = Number(durations[index]);
    var requested = requestedDuration(project);
    return isFinite(value) && (value >= 1000 || (requested && value >= 0)) ? value : SCENE_MS;
  }

  function sceneStart(project, index) {
    var total = 0;
    var scenes = sceneList(project);
    for (var i = 0; i < index && i < scenes.length; i++) total += sceneDuration(project, i);
    return total;
  }

  function sceneTiming(project, index, tMs) {
    var start = sceneStart(project, index);
    var duration = sceneDuration(project, index);
    var inScene = Math.max(0, Math.min(duration, (Number(tMs) || 0) - start));
    return { start: start, duration: duration, inScene: inScene, progress: duration ? inScene / duration : 0 };
  }

  function totalDuration(project) {
    var scenes = sceneList(project);
    var total = 0;
    for (var i = 0; i < scenes.length; i++) total += sceneDuration(project, i);
    return total;
  }

  function sceneAt(project, tMs) {
    var n = sceneList(project).length;
    if (!n) return -1;
    var cursor = 0;
    for (var i = 0; i < n; i++) {
      var duration = sceneDuration(project, i);
      if (tMs < cursor + duration || i === n - 1) return i;
      cursor += duration;
    }
    return n - 1;
  }

  /* Découpe un texte en mots, les segments *entre étoiles* étant marqués "surlignés". */
  function markedWords(text) {
    var out = [];
    var parts = String(text || '').split(/(\*[^*]+\*)/g);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) continue;
      if (p.charAt(0) === '*' && p.charAt(p.length - 1) === '*' && p.length > 2) {
        var inner = p.slice(1, -1).split(/\s+/).filter(Boolean);
        for (var j = 0; j < inner.length; j++) out.push({ w: inner[j], hl: true });
      } else {
        var plain = p.split(/\s+/).filter(Boolean);
        for (var k = 0; k < plain.length; k++) out.push({ w: plain[k], hl: false });
      }
    }
    return out;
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

  function easeInOut(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  function easeOutBack(x) {
    var c1 = 1.70158;
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  function camMove(si) {
    return CAM_MOVES[((si % CAM_MOVES.length) + CAM_MOVES.length) % CAM_MOVES.length];
  }
  function drawCoverMove(ctx, img, move, prog, extraZoom) {
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    var e = easeInOut(Math.max(0, Math.min(1, prog)));
    var zoom = move ? (move.from + (move.to - move.from) * e) : 1;
    var sc = Math.max(WIDTH / iw, HEIGHT / ih) * Math.max(1, zoom) * (extraZoom || 1);
    var dw = iw * sc;
    var dh = ih * sc;
    var ox = (WIDTH - dw) / 2 + (move ? move.dx * e : 0);
    var oy = (HEIGHT - dh) / 2 + (move ? move.dy * e : 0);
    ctx.drawImage(img, ox, oy, dw, dh);
  }

  /* Decor de secours cinematique : jamais un simple rectangle sombre.
     Halo + rayons de lumiere + silhouette de personnage cartoon 3D. */
  function normT(s) {
    try { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (eN) { return String(s).toLowerCase(); }
  }
  /* Decor peint selon l histoire : ville, foret, nuit etoilee, montagne, mer, piece. */
  function sceneTags(s) {
    return normT(((s && s.text) || '') + ' ' + ((s && s.say) || '') + ' ' + ((s && s.img) || ''));
  }
  function drawBackdropProps(ctx, si, s, base) {
    var t = sceneTags(s);
    var motion = s && s._inScene ? s._inScene : 0;
    var has = function (arr) { for (var i = 0; i < arr.length; i++) { if (t.indexOf(arr[i]) !== -1) return true; } return false; };
    var y0 = HEIGHT * 0.66;
    var dark = 'rgba(8, 12, 20, 0.5)';
    var mid = 'rgba(10, 16, 26, 0.34)';
    if (has(['ville', 'rue', 'gratte', 'immeuble', 'batiment', 'tour', 'city'])) {
      for (var b = 0; b < 7; b++) {
        var bw = WIDTH * (0.10 + ((b * 37 + si * 13) % 9) / 90);
        var bh = HEIGHT * (0.10 + ((b * 53 + si * 29) % 13) / 95);
        var bx = (b - 3) * WIDTH * 0.15 + WIDTH * 0.06 + Math.sin(motion / 900 + b) * 4;
        ctx.fillStyle = b % 2 ? dark : mid;
        ctx.fillRect(bx, y0 - bh, bw, HEIGHT - y0 + bh);
        ctx.fillStyle = 'rgba(255, 214, 10, 0.25)';
        for (var w = 0; w < 5; w++) ctx.fillRect(bx + bw * 0.2 + (w % 2) * bw * 0.4, y0 - bh + 18 + w * 26, bw * 0.16, 10);
      }
    } else if (has(['foret', 'arbre', 'jungle', 'bois', 'montagne', 'campagne'])) {
      for (var layer = 0; layer < 3; layer++) {
        var count = 6 + layer * 2;
        ctx.globalAlpha = 0.34 + layer * 0.22;
        for (var tr = 0; tr < count; tr++) {
          var tx = (tr - (count - 1) / 2) * WIDTH * (0.19 - layer * 0.018) + WIDTH * 0.5 + ((tr * 31 + si * 17) % 24) + Math.sin(motion / 700 + tr) * 5;
          var thh = HEIGHT * (0.20 + layer * 0.07 + ((tr * 41 + si * 23) % 5) / 35);
          var baseY = y0 + layer * 28;
          var trunkW = WIDTH * (0.018 + layer * 0.008);
          ctx.fillStyle = layer === 0 ? '#102b25' : (layer === 1 ? '#0b211c' : '#071712');
          ctx.fillRect(tx - trunkW / 2, baseY - thh, trunkW, thh + 45);
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = trunkW * 0.48;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tx, baseY - thh * 0.68);
          ctx.lineTo(tx - trunkW * 2.8, baseY - thh * 0.88);
          ctx.moveTo(tx, baseY - thh * 0.52);
          ctx.lineTo(tx + trunkW * 3.1, baseY - thh * 0.76);
          ctx.stroke();
          ctx.fillStyle = layer === 0 ? '#173b2c' : (layer === 1 ? '#12352a' : '#0b291f');
          for (var leaf = 0; leaf < 5; leaf++) {
            var leafR = WIDTH * (0.035 + layer * 0.008);
            ell(ctx, tx + (leaf - 2) * trunkW * 2.1, baseY - thh + (leaf % 2) * leafR * 0.45, leafR, leafR * 0.65);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
      var fog = ctx.createLinearGradient(0, HEIGHT * 0.30, 0, y0 + 80);
      fog.addColorStop(0, 'rgba(180, 215, 195, 0)');
      fog.addColorStop(0.65, 'rgba(180, 215, 195, 0.10)');
      fog.addColorStop(1, 'rgba(180, 215, 195, 0)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, HEIGHT * 0.30, WIDTH, y0 - HEIGHT * 0.30 + 80);
      ctx.fillStyle = 'rgba(5, 15, 12, 0.48)';
      ctx.beginPath();
      ctx.moveTo(WIDTH * 0.43, y0);
      ctx.lineTo(WIDTH * 0.57, y0);
      ctx.lineTo(WIDTH * 0.72, HEIGHT);
      ctx.lineTo(WIDTH * 0.28, HEIGHT);
      ctx.closePath();
      ctx.fill();
    } else if (has(['nuit', 'etoile', 'lune', 'ciel', 'espace', 'reve', 'galaxie'])) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      for (var st = 0; st < 26; st++) {
        var sx = (st * 97 + si * 61 + motion * 0.012 * (1 + st % 3)) % WIDTH;
        var sy = (st * 173 + si * 43 + motion * 0.006) % (HEIGHT * 0.55);
        ctx.fillRect(sx, sy, 2.5, 2.5);
      }
      ctx.fillStyle = 'rgba(255, 244, 214, 0.85)';
      ctx.beginPath();
      ctx.arc(WIDTH * 0.78, HEIGHT * 0.14, WIDTH * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.arc(WIDTH * 0.75, HEIGHT * 0.12, WIDTH * 0.05, 0, Math.PI * 2);
      ctx.fill();
    } else if (has(['mer', 'ocean', 'eau', 'plage', 'ile', 'lac', 'fleuve'])) {
      ctx.fillStyle = mid;
      for (var wv = 0; wv < 5; wv++) {
        ctx.beginPath();
        ctx.moveTo(0, y0 + wv * 34);
        for (var px = 0; px <= WIDTH; px += 36) ctx.lineTo(px, y0 + wv * 34 + Math.sin(px / 60 + wv + si + motion / 500) * 8);
        ctx.lineTo(WIDTH, HEIGHT);
        ctx.lineTo(0, HEIGHT);
        ctx.closePath();
        ctx.fill();
      }
    } else if (has(['maison', 'chambre', 'salon', 'ecole', 'classe', 'interieur', 'piece', 'couloir'])) {
      ctx.fillStyle = mid;
      ctx.fillRect(0, y0, WIDTH, HEIGHT - y0);
      ctx.fillStyle = 'rgba(255, 236, 170, ' + (0.28 + Math.sin(motion / 300) * 0.03).toFixed(3) + ')';
      ctx.fillRect(WIDTH * 0.62, HEIGHT * 0.18, WIDTH * 0.26, HEIGHT * 0.2);
      ctx.strokeStyle = 'rgba(8, 12, 20, 0.6)';
      ctx.lineWidth = 8;
      ctx.strokeRect(WIDTH * 0.62, HEIGHT * 0.18, WIDTH * 0.26, HEIGHT * 0.2);
    } else {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.moveTo(0, y0 + 30);
      ctx.quadraticCurveTo(WIDTH * 0.3, y0 - HEIGHT * 0.06, WIDTH * 0.55, y0 + 10);
      ctx.quadraticCurveTo(WIDTH * 0.78, y0 + 40, WIDTH, y0 - 10);
      ctx.lineTo(WIDTH, HEIGHT);
      ctx.lineTo(0, HEIGHT);
      ctx.closePath();
      ctx.fill();
    }
  }
  function drawSaladeLandmark(ctx, si) {
    var glow = ctx.createRadialGradient(WIDTH * 0.78, HEIGHT * 0.18, 8, WIDTH * 0.78, HEIGHT * 0.18, WIDTH * 0.55);
    glow.addColorStop(0, 'rgba(255, 241, 176, 0.72)');
    glow.addColorStop(0.35, 'rgba(255, 183, 92, 0.24)');
    glow.addColorStop(1, 'rgba(255, 153, 74, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT * 0.72);
    for (var side = 0; side < 2; side++) {
      var wx = side ? WIDTH * 0.84 : WIDTH * 0.055;
      ctx.fillStyle = 'rgba(255, 224, 157, 0.16)';
      ctx.fillRect(wx, HEIGHT * 0.15, WIDTH * 0.105, HEIGHT * 0.37);
      ctx.strokeStyle = 'rgba(255, 218, 143, 0.42)';
      ctx.lineWidth = 6;
      ctx.strokeRect(wx, HEIGHT * 0.15, WIDTH * 0.105, HEIGHT * 0.37);
      ctx.lineWidth = 3;
      for (var m = 1; m < 4; m++) {
        ctx.beginPath();
        ctx.moveTo(wx + WIDTH * 0.105 * m / 4, HEIGHT * 0.15);
        ctx.lineTo(wx + WIDTH * 0.105 * m / 4, HEIGHT * 0.52);
        ctx.stroke();
      }
    }
    var tx = WIDTH * 0.77;
    var ty = HEIGHT * 0.68;
    var th = HEIGHT * 0.35;
    var tw = th * 0.30;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.strokeStyle = 'rgba(70, 30, 38, 0.72)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -th);
    ctx.lineTo(-tw * 0.08, -th * 0.72);
    ctx.lineTo(-tw * 0.28, -th * 0.34);
    ctx.lineTo(-tw * 0.52, 0);
    ctx.moveTo(0, -th);
    ctx.lineTo(tw * 0.08, -th * 0.72);
    ctx.lineTo(tw * 0.28, -th * 0.34);
    ctx.lineTo(tw * 0.52, 0);
    ctx.moveTo(-tw * 0.20, -th * 0.62);
    ctx.lineTo(tw * 0.20, -th * 0.62);
    ctx.moveTo(-tw * 0.34, -th * 0.32);
    ctx.lineTo(tw * 0.34, -th * 0.32);
    ctx.moveTo(-tw * 0.45, -th * 0.08);
    ctx.lineTo(tw * 0.45, -th * 0.08);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -th * 0.08, tw * 0.22, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
    var floorGlow = ctx.createLinearGradient(0, HEIGHT * 0.62, 0, HEIGHT);
    floorGlow.addColorStop(0, 'rgba(255, 205, 115, 0)');
    floorGlow.addColorStop(1, 'rgba(255, 183, 82, 0.24)');
    ctx.fillStyle = floorGlow;
    ctx.fillRect(0, HEIGHT * 0.62, WIDTH, HEIGHT * 0.38);
  }

  function drawSceneBackdrop(ctx, si, s) {
    var artPal = ART_PALETTES[artKey] || PALETTE;
    var base = artPal[((si % artPal.length) + artPal.length) % artPal.length];
    var g = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    g.addColorStop(0, base);
    g.addColorStop(1, '#0d1219');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    var halo = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.36, 40, WIDTH * 0.5, HEIGHT * 0.36, WIDTH * 0.95);
    halo.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.translate(WIDTH * 0.5, HEIGHT * 0.34);
    ctx.rotate((si % 3) * 0.26);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (var k = -3; k <= 3; k++) {
      ctx.save();
      ctx.rotate(k * 0.16);
      ctx.fillRect(-30, -HEIGHT, 60, HEIGHT * 2);
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.20)';
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(WIDTH * 0.5, HEIGHT * 0.79, WIDTH * 0.42, HEIGHT * 0.055, 0, 0, Math.PI * 2);
    else ctx.arc(WIDTH * 0.5, HEIGHT * 0.79, WIDTH * 0.42, 0, Math.PI * 2);
    ctx.fill();
    drawBackdropProps(ctx, si, s, base);
    if (artKey === 'salade2fruit') {
      var gold = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      gold.addColorStop(0, 'rgba(60, 20, 45, 0.20)');
      gold.addColorStop(0.55, 'rgba(190, 90, 55, 0.16)');
      gold.addColorStop(1, 'rgba(255, 190, 90, 0.24)');
      ctx.fillStyle = gold;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawSaladeLandmark(ctx, si);
    }
  }

  /* Etalonnage cinema : ombres froides en haut, tons chauds en bas. */
  function drawGrade(ctx) {
    var g = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    g.addColorStop(0, 'rgba(24, 46, 82, 0.10)');
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    g.addColorStop(1, 'rgba(96, 48, 16, 0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  /* Grain de film leger, anime image par image. */
  var grainCanvas = null;
  function getGrain() {
    if (grainCanvas || typeof document === 'undefined') return grainCanvas;
    try {
      var c = document.createElement('canvas');
      c.width = 160;
      c.height = 160;
      var g = c.getContext('2d');
      var im = g.createImageData(160, 160);
      for (var i = 0; i < im.data.length; i += 4) {
        var v = 120 + Math.floor(Math.random() * 135);
        im.data[i] = v;
        im.data[i + 1] = v;
        im.data[i + 2] = v;
        im.data[i + 3] = 26;
      }
      g.putImageData(im, 0, 0);
      grainCanvas = c;
    } catch (eGrain) { grainCanvas = null; }
    return grainCanvas;
  }
  function drawGrain(ctx, tMs, soft) {
    var c = getGrain();
    if (!c) return;
    ctx.save();
    ctx.globalAlpha = soft ? 0.02 : 0.05;
    var ox = (Math.floor(tMs / 66) * 53) % 160;
    var oy = (Math.floor(tMs / 47) * 31) % 160;
    for (var x = -ox; x < WIDTH; x += 160) {
      for (var y = -oy; y < HEIGHT; y += 160) ctx.drawImage(c, x, y);
    }
    ctx.restore();
  }

  /* Poussieres lumineuses flottantes, deterministes par scene. */
  function drawParticles(ctx, si, inScene) {
    var seed = si * 97 + 13;
    ctx.save();
    ctx.fillStyle = '#ffe9b3';
    for (var i = 0; i < 10; i++) {
      var r1 = Math.abs(Math.sin(seed + i * 12.9898));
      var r2 = Math.abs(Math.sin(seed * 1.7 + i * 78.233));
      var x = (r1 * WIDTH + inScene * 0.012 * (0.5 + r2)) % WIDTH;
      var y = (r2 * HEIGHT - inScene * 0.02 * (0.4 + r1)) % HEIGHT;
      if (y < 0) y += HEIGHT;
      if (x < 0) x += WIDTH;
      ctx.globalAlpha = 0.10 + 0.10 * r2;
      ctx.beginPath();
      ctx.arc(x, y, 1.2 + r1 * 2.2, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();
  }

  /* Balayage de lumiere diagonal une fois par scene (reflet cinema). */
  function drawLightSweep(ctx, inScene) {
    if (inScene < 600 || inScene > 1500) return;
    var e = easeInOut((inScene - 600) / 900);
    var x = -WIDTH * 0.4 + e * WIDTH * 1.8;
    ctx.save();
    ctx.globalAlpha = 0.08;
    var g = ctx.createLinearGradient(x, 0, x + WIDTH * 0.35, HEIGHT);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.restore();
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

  function drawVignette(ctx, soft) {
    var g = ctx.createRadialGradient(WIDTH / 2, HEIGHT * 0.45, HEIGHT * 0.22, WIDTH / 2, HEIGHT * 0.5, HEIGHT * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,' + (soft ? 0.18 : 0.32) + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  /* GROS texte central : mots-clés *étoilés* en jaune, apparition "pop". */
  function drawBigText(ctx, text, inScene) {
    var words = markedWords(String(text || '').toUpperCase());
    if (!words.length) return;
    var baseFont = Math.round(WIDTH * 0.105);
    var font = '900 ' + baseFont + 'px ' + FONT_STACK;
    ctx.font = font;
    var spaceW = ctx.measureText(' ').width;
    var maxW = WIDTH - 110;
    var lines = [];
    var cur = [];
    var curW = 0;
    for (var i = 0; i < words.length; i++) {
      var wW = ctx.measureText(words[i].w).width;
      var add = cur.length ? spaceW + wW : wW;
      if (curW + add > maxW && cur.length) {
        lines.push(cur);
        cur = [words[i]];
        curW = wW;
      } else {
        cur.push(words[i]);
        curW += add;
      }
    }
    if (cur.length) lines.push(cur);
    var lineH = Math.round(baseFont * 1.14);
    var startY = Math.round(HEIGHT * 0.36 - (lines.length - 1) * lineH / 2);
    var pop = Math.min(1, inScene / 420);
    var ease = easeOutBack(pop);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, pop * 1.8));
    ctx.translate(WIDTH / 2, startY);
    var scale = 1.22 - 0.22 * Math.max(0, Math.min(1, ease));
    ctx.scale(scale, scale);
    ctx.translate(-WIDTH / 2, -startY);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.round(baseFont * 0.16);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var widths = [];
      var total = 0;
      for (var m = 0; m < line.length; m++) {
        var ww = ctx.measureText(line[m].w).width;
        widths.push(ww);
        total += ww + (m ? spaceW : 0);
      }
      var x = WIDTH / 2 - total / 2;
      var y = startY + li * lineH;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 4;
      for (var wi = 0; wi < line.length; wi++) {
        ctx.strokeText(line[wi].w, x, y);
        ctx.fillStyle = line[wi].hl ? HL_COLOR : '#ffffff';
        ctx.fillText(line[wi].w, x, y);
        x += widths[wi] + spaceW;
      }
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    ctx.restore();
  }

  /* Sous-titres karaoké : la narration apparaît mot à mot, mot actif en jaune. */
  function drawSubtitles(ctx, say, inScene, sceneMs) {
    sceneMs = sceneMs || SCENE_MS;
    var words = String(say || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    var perPage = 6;
    var pages = [];
    for (var i = 0; i < words.length; i += perPage) pages.push(words.slice(i, i + perPage));
    var pageMs = (sceneMs * 0.88) / pages.length;
    var pi = Math.max(0, Math.min(pages.length - 1, Math.floor(inScene / pageMs)));
    var inPage = Math.max(0, inScene - pi * pageMs);
    var page = pages[pi];
    var wordMs = pageMs / page.length;
    var wi = Math.max(0, Math.min(page.length - 1, Math.floor(inPage / wordMs)));

    var baseFont = Math.round(WIDTH * 0.062);
    var font = '800 ' + baseFont + 'px ' + FONT_STACK;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.round(baseFont * 0.22);
    ctx.strokeStyle = 'rgba(0,0,0,0.88)';
    var spaceW = ctx.measureText(' ').width;
    var maxW = WIDTH - 96;
    var lines = [];
    var cur = [];
    var curW = 0;
    for (var w = 0; w < page.length; w++) {
      var wW = ctx.measureText(page[w]).width;
      var add = cur.length ? spaceW + wW : wW;
      if (curW + add > maxW && cur.length) {
        lines.push(cur);
        cur = [w];
        curW = wW;
      } else {
        cur.push(w);
        curW += add;
      }
    }
    if (cur.length) lines.push(cur);
    var lineH = Math.round(baseFont * 1.3);
    var startY = Math.round(HEIGHT * 0.86 - (lines.length - 1) * lineH / 2);
    var globalIdx = pi * perPage;
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var widths = [];
      var total = 0;
      for (var m = 0; m < line.length; m++) {
        var ww2 = ctx.measureText(page[line[m]]).width;
        widths.push(ww2);
        total += ww2 + (m ? spaceW : 0);
      }
      var x = WIDTH / 2 - total / 2;
      var y = startY + li * lineH;
      for (var k = 0; k < line.length; k++) {
        var wordIdx = line[k];
        var active = wordIdx === wi;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.strokeStyle = 'rgba(0,0,0,0.88)';
        ctx.strokeText(page[wordIdx], x, y);
        if (active) { ctx.shadowColor = 'rgba(255, 214, 10, 0.55)'; ctx.shadowBlur = 14; }
        ctx.fillStyle = active ? HL_COLOR : '#ffffff';
        ctx.fillText(page[wordIdx], x, y);
        ctx.shadowBlur = 0;
        x += widths[k] + spaceW;
        globalIdx++;
      }
    }
    ctx.restore();
  }

    /* Personnage anime temps reel : respirant, clignant, bouche synchronisee
     sur la narration. Present dans CHAQUE scene, devant les decors IA. */
  function ell(ctx, x, y, rx, ry) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, rx), 0, Math.PI * 2);
    ctx.restore();
  }

  /* Etoile a 4 branches : reflet qui scintille dans les yeux, signature manga. */
  function drawStar4(ctx, x, y, r, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.3);
    ctx.fillStyle = 'rgba(255, 255, 255, ' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
    ctx.beginPath();
    for (var i = 0; i < 8; i++) {
      var rr = (i % 2 === 0) ? r : r * 0.3;
      var an = (Math.PI / 4) * i - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(an) * rr, Math.sin(an) * rr);
      else ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* Action physique demandee par le texte : le personnage LA joue. */
  function sceneAction(s) {
    var t = normT(((s && s.text) || '') + ' ' + ((s && s.say) || '') + ' ' + ((s && s.img) || ''));
    var RUN = ['court', 'courir', 'cours', 'fuit', 'fuir', 'poursuit', 'chasse', 'vitesse', 'course', 'sprinte'];
    var FLY = ['vole', 'voler', 'envol', 'plane', 'levite'];
    var JUMP = ['saute', 'sauter', 'saut', 'bondit', 'bond', 'grimpe'];
    var HIT = ['frappe', 'frapper', 'coup', 'poing', 'attaque', 'combat', 'casse', 'punch', 'bagarre', 'se bat', 'affronte'];
    var RECUL = ['recule', 'reculons', 'reculer'];
    var EXAMINE = ['examine', 'observe', 'compare', 'decouvre', 'ouvre', 'montre', 'presente', 'choisit', 'verifie', 'regarde', 'ecoute', 'lit'];
    var FALL = ['tombe', 'tomber', 'chute', 'croule', 'effondre'];
    var CRY = ['pleure', 'pleurer', 'larmes', 'chagrin', 'trist'];
    var DANCE = ['danse', 'danser', 'danseur', 'choregraphie', 'musique', 'beat', 'ritme'];
    var i;
    for (i = 0; i < DANCE.length; i++) { if (t.indexOf(DANCE[i]) !== -1) return 'danser'; }
    for (i = 0; i < FLY.length; i++) { if (t.indexOf(FLY[i]) !== -1) return 'voler'; }
    for (i = 0; i < RUN.length; i++) { if (t.indexOf(RUN[i]) !== -1) return 'courir'; }
    for (i = 0; i < JUMP.length; i++) { if (t.indexOf(JUMP[i]) !== -1) return 'sauter'; }
    for (i = 0; i < HIT.length; i++) { if (t.indexOf(HIT[i]) !== -1) return 'frapper'; }
    for (i = 0; i < RECUL.length; i++) { if (t.indexOf(RECUL[i]) !== -1) return 'reculer'; }
    for (i = 0; i < EXAMINE.length; i++) { if (t.indexOf(EXAMINE[i]) !== -1) return 'examiner'; }
    for (i = 0; i < FALL.length; i++) { if (t.indexOf(FALL[i]) !== -1) return 'tomber'; }
    for (i = 0; i < CRY.length; i++) { if (t.indexOf(CRY[i]) !== -1) return 'pleurer'; }
    return '';
  }
  /* Effets d action : trainees de vitesse et arcs de frappe. */
  function drawActionFX(ctx, act, inScene, cx, feetY, S) {
    if (act === 'danser') {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 214, 10, 0.72)';
      ctx.font = '700 ' + Math.round(S * 0.16) + 'px ' + FONT_STACK;
      for (var dn = 0; dn < 4; dn++) {
        var dx = cx + (dn % 2 ? 1 : -1) * S * (0.28 + dn * 0.05);
        var dy = feetY - S * (0.55 + dn * 0.18) + Math.sin(inScene / 180 + dn) * S * 0.06;
        ctx.fillText(dn % 2 ? '♪' : '♫', dx, dy);
      }
      ctx.restore();
      return;
    }
    if (act !== 'courir' && act !== 'frapper' && act !== 'sauter') return;
    ctx.save();
    if (act === 'sauter') {
      /* nuage de poussiere a l atterrissage */
      var ph = Math.abs(Math.sin(inScene / 240));
      if (ph < 0.35) {
        var da = (0.35 - ph) / 0.35;
        ctx.fillStyle = 'rgba(220, 210, 190, ' + (0.5 * da).toFixed(3) + ')';
        for (var dp = -1; dp <= 1; dp += 2) {
          ctx.beginPath();
          ctx.arc(cx + dp * S * 0.3, feetY - S * 0.02, S * (0.05 + 0.09 * (1 - da)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      var n = act === 'courir' ? 6 : 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 4;
      for (var i = 0; i < n; i++) {
        var yy = feetY - S * (0.25 + i * 0.16);
        var len = S * (0.22 + ((i * 37 + Math.floor(inScene / 40)) % 12) / 60);
        var dir = act === 'courir' ? -1 : (i % 2 ? 1 : -1);
        ctx.beginPath();
        ctx.moveTo(cx + dir * S * 0.30, yy);
        ctx.lineTo(cx + dir * (S * 0.30 + len), yy);
        ctx.stroke();
      }
      if (act === 'courir') {
        /* poussiere sous les pieds pendant la course */
        ctx.fillStyle = 'rgba(220, 210, 190, 0.4)';
        for (var du = 0; du < 3; du++) {
          var dph = (inScene / 120 + du) % 2;
          ctx.beginPath();
          ctx.arc(cx - S * (0.2 + dph * 0.25), feetY - S * 0.03, S * (0.04 + 0.03 * (2 - dph) / 2), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (act === 'frapper') {
        var hit = Math.max(0, ((Math.sin(inScene / 160) + 1) / 2 - 0.65) / 0.35);
        if (hit > 0) drawStar4(ctx, cx + S * 0.48, feetY - S * 0.42, S * 0.16, hit);
      }
    }
    ctx.restore();
  }
  /* Emotion de la scene : le personnage JOUE le texte (jeu d acteur). */
function sceneEmotion(s) {
    var txt = String(((s && s.text) || '') + ' ' + ((s && s.say) || '')).toLowerCase();
    var SAD = ['pleure', 'triste', 'drame', 'danger', 'catastrophe', 'perdu', 'larmes', 'tragique', 'adieu'];
    var FEAR = ['peur', 'terrifiant', 'effrayant', 'frisson', 'monstre', 'fuit', 'cache', 'ombre', 'silence'];
    var ANGRY = ['colere', 'rage', 'trahison', 'guerre', 'attaque', 'detruit', 'injuste', 'haine', 'triche'];
    var WOW = ['pourquoi', 'comment', 'soudain', 'choc', 'surprise', '?', 'decouvre', 'secret', 'mystere'];
    var HYPE = ['!', 'record', 'incroyable', 'genial', 'victoire', 'boom', 'gagne', 'puissant', 'legendaire', 'hero'];
    var e, i;
    for (i = 0; i < FEAR.length; i++) { e = FEAR[i]; if (txt.indexOf(e) !== -1) return 'peur'; }
    for (i = 0; i < ANGRY.length; i++) { e = ANGRY[i]; if (txt.indexOf(e) !== -1) return 'colere'; }
    for (i = 0; i < SAD.length; i++) { e = SAD[i]; if (txt.indexOf(e) !== -1) return 'sad'; }
    for (i = 0; i < WOW.length; i++) { e = WOW[i]; if (txt.indexOf(e) !== -1) return 'wow'; }
    for (i = 0; i < HYPE.length; i++) { e = HYPE[i]; if (txt.indexOf(e) !== -1) return 'hype'; }
    return 'calm';
  }

  /* Compagnon mascotte : un chaton chibi qui accompagne le heros.
   Rebondit sur les mots forts, queue qui ondule, oreilles qui tressaillent. */
  function drawCompanion(ctx, si, inScene, s) {
    var S2 = WIDTH * 0.16;
    var born = Math.min(1, Math.max(0, (inScene - 260) / 420));
    var enter = 1 - Math.pow(1 - born, 3);
    if (enter <= 0.02) return;
    var words = String((s && s.say) || '').split(' ').filter(function (w) { return w; });
    var sceneMs = (s && s._sceneMs) || SCENE_MS;
    var wordLen = words.length ? sceneMs / words.length : sceneMs;
    var wIdx = Math.min(words.length - 1, Math.floor(inScene / wordLen));
    var wPos = words.length ? (inScene - wIdx * wordLen) / wordLen : 0;
    var raw = words[wIdx] || '';
    var strong = raw.length >= 7 || (raw === raw.toUpperCase() && raw.length >= 4) || raw.indexOf('!') !== -1;
    var hop = strong && wPos < 0.4 ? Math.sin((wPos / 0.4) * Math.PI) * S2 * 0.22 : 0;
    var cx2 = WIDTH * 0.80 + Math.sin(inScene / 950 + si) * S2 * 0.08;
    var feet2 = HEIGHT * 0.745 - hop + Math.sin(inScene / 240 + si * 2) * S2 * 0.04;
    var head2 = S2 * 0.52;
    var blink2 = ((inScene + 900 + si * 400) % 3600) < 120;
    ctx.globalAlpha = enter;
    /* ombre */
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ell(ctx, cx2, HEIGHT * 0.745 + S2 * 0.10, S2 * 0.5 * (1 - hop / (S2 * 2)), S2 * 0.09);
    ctx.fill();
    ctx.save();
    ctx.translate(cx2, feet2);
    /* queue qui ondule */
    ctx.strokeStyle = '#d9822b';
    ctx.lineWidth = S2 * 0.10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-S2 * 0.34, -S2 * 0.18);
    ctx.quadraticCurveTo(-S2 * 0.72, -S2 * 0.30 + Math.sin(inScene / 320) * S2 * 0.16, -S2 * 0.66 + Math.sin(inScene / 320) * S2 * 0.10, -S2 * 0.78);
    ctx.stroke();
    /* corps + ventre */
    ctx.fillStyle = '#e8973f';
    ell(ctx, 0, -S2 * 0.30, S2 * 0.34, S2 * 0.30); ctx.fill();
    ctx.fillStyle = '#fbe3c2';
    ell(ctx, 0, -S2 * 0.24, S2 * 0.20, S2 * 0.20); ctx.fill();
    /* pattes */
    ctx.fillStyle = '#e8973f';
    ell(ctx, -S2 * 0.16, -S2 * 0.05, S2 * 0.09, S2 * 0.08); ctx.fill();
    ell(ctx, S2 * 0.16, -S2 * 0.05, S2 * 0.09, S2 * 0.08); ctx.fill();
    /* tete chibi */
    var hy2 = -S2 * 0.86 + Math.sin(inScene / 500 + si) * S2 * 0.03;
    ctx.fillStyle = '#e8973f';
    ctx.beginPath();
    ctx.arc(0, hy2, head2, 0, Math.PI * 2);
    ctx.fill();
    /* oreilles avec tressaillement periodique */
    var twitch = ((inScene + si * 1300) % 5200) < 160 ? 0.35 : 0;
    ctx.save();
    ctx.translate(-head2 * 0.62, hy2 - head2 * 0.72);
    ctx.rotate(-0.35 - twitch);
    ctx.beginPath();
    ctx.moveTo(-head2 * 0.22, head2 * 0.18);
    ctx.lineTo(0, -head2 * 0.42);
    ctx.lineTo(head2 * 0.26, head2 * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(head2 * 0.62, hy2 - head2 * 0.72);
    ctx.rotate(0.35 + twitch);
    ctx.beginPath();
    ctx.moveTo(-head2 * 0.26, head2 * 0.14);
    ctx.lineTo(0, -head2 * 0.42);
    ctx.lineTo(head2 * 0.22, head2 * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#f0b0d0';
    ell(ctx, -head2 * 0.62, hy2 - head2 * 0.68, head2 * 0.10, head2 * 0.12); ctx.fill();
    ell(ctx, head2 * 0.62, hy2 - head2 * 0.68, head2 * 0.10, head2 * 0.12); ctx.fill();
    /* yeux + reflets */
    var eyeY2 = hy2 + head2 * 0.06;
    ctx.fillStyle = '#ffffff';
    ell(ctx, -head2 * 0.32, eyeY2, head2 * 0.17, blink2 ? head2 * 0.03 : head2 * 0.20); ctx.fill();
    ell(ctx, head2 * 0.32, eyeY2, head2 * 0.17, blink2 ? head2 * 0.03 : head2 * 0.20); ctx.fill();
    if (!blink2) {
      ctx.fillStyle = '#22303f';
      ell(ctx, -head2 * 0.32, eyeY2, head2 * 0.09, head2 * 0.15); ctx.fill();
      ell(ctx, head2 * 0.32, eyeY2, head2 * 0.09, head2 * 0.15); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ell(ctx, -head2 * 0.28, eyeY2 - head2 * 0.07, head2 * 0.045, head2 * 0.045); ctx.fill();
      ell(ctx, head2 * 0.36, eyeY2 - head2 * 0.07, head2 * 0.045, head2 * 0.045); ctx.fill();
    }
    /* museau + moustaches */
    ctx.fillStyle = '#7c4a22';
    ell(ctx, 0, hy2 + head2 * 0.30, head2 * 0.07, head2 * 0.05); ctx.fill();
    ctx.strokeStyle = 'rgba(60, 40, 20, 0.7)';
    ctx.lineWidth = S2 * 0.018;
    ctx.beginPath();
    ctx.moveTo(-head2 * 0.18, hy2 + head2 * 0.28);
    ctx.lineTo(-head2 * 0.62, hy2 + head2 * 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(head2 * 0.18, hy2 + head2 * 0.28);
    ctx.lineTo(head2 * 0.62, hy2 + head2 * 0.22);
    ctx.stroke();
    /* rayures */
    ctx.strokeStyle = 'rgba(180, 100, 30, 0.8)';
    ctx.lineWidth = S2 * 0.05;
    ctx.beginPath();
    ctx.moveTo(-S2 * 0.08, hy2 - head2 * 0.94);
    ctx.lineTo(-S2 * 0.10, hy2 - head2 * 0.70);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(S2 * 0.08, hy2 - head2 * 0.94);
    ctx.lineTo(S2 * 0.10, hy2 - head2 * 0.70);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* Personnage anime temps reel v2 : jeu d acteur complet - emotions,
   visemes A/E/O, hochement de tete, geste leve sur les mots forts,
   cheveux qui suivent, squash and stretch, etoile dans l oeil. */
  /* Heros fruits facon AI Fruit Story : palette du fruit pour le fallback dessine. */
  var heroKey = 'akira';
  var FRUIT_THEMES = {
    fraise: { a: '#ff6b6b', b: '#d63a40', hi: '#ff9d9d', c1: '#ff7576', c2: '#e0393e', c3: '#b32e33', hand: '#ffdcae', leaf: '#3f9b4f' },
    mangue: { a: '#ffd166', b: '#f09f33', hi: '#ffe29a', c1: '#ffce6b', c2: '#f4a63a', c3: '#c98420', hand: '#ffe6ad', leaf: '#3f9b4f' },
    pasteque: { a: '#7ed957', b: '#45a049', hi: '#b8ef9a', c1: '#8ee06a', c2: '#54b458', c3: '#377e3b', hand: '#d2f2bd', leaf: '#2e7d32' },
    avocat: { a: '#a8d46b', b: '#5f8f33', hi: '#c8e89a', c1: '#9cc95e', c2: '#6b9b3a', c3: '#4c7326', hand: '#eef6cf', leaf: '#33691e' },
    citron: { a: '#ffe066', b: '#e6b800', hi: '#fff3a0', c1: '#fff7d6', c2: '#f4d35e', c3: '#2f6f9f', hand: '#ffe8a3', leaf: '#3f9b4f' }
  };
  var SHADOW_THEMES = {
    darel: { skinA: '#9b6244', skinB: '#70432f', hair: '#17120f', hairHi: '#30231d', eye: '#b58b65', aura: '#ff4768', coat: '#17191d', coatHi: '#292c31', shirt: '#0e1013', pants: '#101113', boot: '#090a0b' },
    lina: { skinA: '#e8c5ae', skinB: '#c49a82', hair: '#17151a', hairHi: '#39343e', eye: '#403a35', aura: '#8effbb', coat: '#17191f', coatHi: '#272a32', shirt: '#101218', pants: '#31506c', boot: '#20242b' },
    romane: { skinA: '#f0d7c6', skinB: '#d0ad98', hair: '#c7ad63', hairHi: '#f3d982', eye: '#7b6658', aura: '#c08cff', coat: '#17191b', coatHi: '#292c31', shirt: '#101214', pants: '#111214', boot: '#08090a' },
    thomas: { skinA: '#f0d7c6', skinB: '#d0ad98', hair: '#3d2f26', hairHi: '#5a463a', eye: '#6d5a4e', aura: '#9d7bff', coat: '#151420', coatHi: '#26233a', shirt: '#0e0d1a', pants: '#121119', boot: '#0a090e' },
    emilie: { skinA: '#f0d7c6', skinB: '#d0ad98', hair: '#241d18', hairHi: '#3a2f26', eye: '#5c4a3d', aura: '#9fb4d8', coat: '#1a1c22', coatHi: '#23262e', shirt: '#14161c', pants: '#17181d', boot: '#0c0d10' },
    adrien: { skinA: '#eed4c4', skinB: '#cda998', hair: '#20181c', hairHi: '#39282e', eye: '#7b4a3a', aura: '#ff8c3a', coat: '#241a33', coatHi: '#31244a', shirt: '#181024', pants: '#1c1428', boot: '#0e0a14' }
  };
  function setHeroKey(k) { heroKey = (k === 'akira' || k === 'heros' || k === 'heroine' || k === 'garcon' || FRUIT_THEMES[k] || SHADOW_THEMES[k]) ? k : 'garcon'; }
  function fruitColors(k) { return FRUIT_THEMES[k] || null; }
  function shadowColors(k) { return SHADOW_THEMES[k] || null; }

  function shadowPoly(ctx, points, fill, stroke, width) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (var i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 2; ctx.stroke(); }
  }

  function shadowLine(ctx, points, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (var i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  }

  function drawShadowAura(ctx, cx, feetY, S, t, theme) {
    ctx.save();
    var aura = ctx.createRadialGradient(cx, feetY - S * 0.55, S * 0.04, cx, feetY - S * 0.55, S * 0.72);
    aura.addColorStop(0, theme.aura + '55');
    aura.addColorStop(1, theme.aura + '00');
    ctx.fillStyle = aura;
    ctx.fillRect(cx - S * 0.75, feetY - S * 1.35, S * 1.5, S * 1.45);
    ctx.fillStyle = theme.aura;
    for (var i = 0; i < 5; i++) {
      var phase = (t / 900 + i * 0.19) % 1;
      ctx.globalAlpha = (1 - phase) * 0.45;
      ell(ctx, cx + Math.sin(t / 500 + i * 2.1) * S * (0.18 + i * 0.025), feetY - S * 0.15 - phase * S * 0.75, S * 0.018, S * 0.018);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawShadowHair(ctx, key, r, sway, theme) {
    ctx.save();
    ctx.fillStyle = theme.hair;
    if (key === 'darel') {
      ell(ctx, 0, -r * 0.62, r * 1.02, r * 0.72); ctx.fill();
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2;
        ell(ctx, Math.cos(a) * r * 0.82, -r * 0.66 + Math.sin(a) * r * 0.48, r * 0.25, r * 0.23); ctx.fill();
      }
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.06;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.48);
      ctx.quadraticCurveTo(0, -r * 0.90, r * 0.72, -r * 0.48);
      ctx.stroke();
    } else if (key === 'lina') {
      ell(ctx, 0, -r * 0.55, r * 0.96, r * 0.58); ctx.fill();
      ell(ctx, r * 0.82, r * 0.05, r * 0.26, r * 0.82); ctx.fill();
      ell(ctx, r * 1.02 + sway * r, r * 0.55, r * 0.20, r * 0.65); ctx.fill();
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.moveTo(r * 0.72, -r * 0.52);
      ctx.quadraticCurveTo(r * 1.20, r * 0.10, r * 0.92 + sway * r, r * 0.92);
      ctx.stroke();
    } else if (key === 'romane') {
      ell(ctx, 0, -r * 0.58, r * 0.98, r * 0.62); ctx.fill();
      ell(ctx, -r * 0.82, r * 0.10, r * 0.22, r * 0.68); ctx.fill();
      ell(ctx, r * 0.82, r * 0.10, r * 0.22, r * 0.68); ctx.fill();
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.08;
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, -r * 0.82); ctx.lineTo(-r * 0.20, -r * 0.48);
      ctx.moveTo(r * 0.20, -r * 0.48); ctx.lineTo(r * 0.62, -r * 0.82);
      ctx.stroke();
    } else if (key === 'thomas') {
      ctx.beginPath();
      ctx.arc(0, -r * 0.12, r * 0.98, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      ell(ctx, 0, -r * 0.58, r * 0.88, r * 0.42); ctx.fill();
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.moveTo(-r * 0.58, -r * 0.72); ctx.lineTo(-r * 0.16, -r * 0.48);
      ctx.moveTo(r * 0.16, -r * 0.48); ctx.lineTo(r * 0.58, -r * 0.72);
      ctx.stroke();
    } else if (key === 'emilie') {
      ell(ctx, -r * 0.78, r * 0.28, r * 0.24, r * 0.88); ctx.fill();
      ell(ctx, r * 0.78, r * 0.28, r * 0.24, r * 0.88); ctx.fill();
      ell(ctx, 0, -r * 0.82, r * 1.18, r * 0.18); ctx.fill();
      shadowPoly(ctx, [-r * 0.72, -r * 0.84, -r * 0.52, -r * 1.34, r * 0.52, -r * 1.34, r * 0.72, -r * 0.84], '#14161e', '#2c2f3a', r * 0.06);
      shadowLine(ctx, [0, -r * 1.32, 0, -r * 0.86], '#2c2f3a', r * 0.06);
    } else if (key === 'adrien') {
      ell(ctx, 0, -r * 0.58, r * 0.98, r * 0.62); ctx.fill();
      for (var j = -2; j <= 2; j++) {
        shadowPoly(ctx, [j * r * 0.30 - r * 0.14, -r * 0.72, j * r * 0.30, -r * (1.22 + (2 - Math.abs(j)) * 0.08), j * r * 0.30 + r * 0.14, -r * 0.72], theme.hair, null, 0);
      }
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.06;
      ctx.beginPath();
      ctx.moveTo(-r * 0.60, -r * 0.82); ctx.quadraticCurveTo(-r * 0.82, -r * 1.10, -r * 0.48, -r * 1.16);
      ctx.moveTo(r * 0.20, -r * 0.90); ctx.quadraticCurveTo(r * 0.40, -r * 1.20, r * 0.68, -r * 1.02);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawShadowLegs(ctx, S, swing, theme) {
    for (var side = -1; side <= 1; side += 2) {
      var x = side * S * 0.10 + (side < 0 ? swing : -swing);
      shadowPoly(ctx, [x - S * 0.055, -S * 0.40, x + S * 0.055, -S * 0.40, x + S * 0.045, -S * 0.07, x - S * 0.045, -S * 0.07], theme.pants, theme.coatHi, S * 0.008);
      shadowPoly(ctx, [x - S * 0.060, -S * 0.08, x + S * 0.060, -S * 0.08, x + S * 0.090, S * 0.015, x - S * 0.070, S * 0.015], theme.boot, theme.coatHi, S * 0.008);
      shadowLine(ctx, [x - S * 0.065, S * 0.012, x + S * 0.085, S * 0.012], theme.coatHi, S * 0.010);
    }
  }

  function drawShadowOutfit(ctx, key, S, theme) {
    shadowPoly(ctx, [-S * 0.14, -S * 0.48, -S * 0.29, -S * 0.20, -S * 0.22, -S * 0.05, -S * 0.08, -S * 0.22], theme.coat, theme.coatHi, S * 0.012);
    shadowPoly(ctx, [S * 0.14, -S * 0.48, S * 0.29, -S * 0.20, S * 0.22, -S * 0.05, S * 0.08, -S * 0.22], theme.coat, theme.coatHi, S * 0.012);
    ell(ctx, -S * 0.17, -S * 0.50, S * 0.075, S * 0.060); ctx.fillStyle = theme.coatHi; ctx.fill();
    ell(ctx, S * 0.17, -S * 0.50, S * 0.075, S * 0.060); ctx.fill();
    shadowLine(ctx, [-S * 0.12, -S * 0.48, -S * 0.06, -S * 0.25, S * 0.12, -S * 0.48, S * 0.06, -S * 0.25], theme.shirt, S * 0.018);
    if (key === 'thomas') {
      ell(ctx, -S * 0.18, -S * 0.51, S * 0.095, S * 0.075); ctx.fillStyle = theme.coatHi; ctx.fill();
      ell(ctx, S * 0.18, -S * 0.51, S * 0.095, S * 0.075); ctx.fill();
      shadowLine(ctx, [-S * 0.26, -S * 0.54, -S * 0.10, -S * 0.47], theme.aura, S * 0.015);
      shadowLine(ctx, [S * 0.26, -S * 0.54, S * 0.10, -S * 0.47], theme.aura, S * 0.015);
    }
    if (key === 'adrien') {
      ctx.strokeStyle = theme.aura;
      ctx.lineWidth = S * 0.014;
      ctx.beginPath(); ctx.arc(0, -S * 0.36, S * 0.055, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawShadowFaceExtras(ctx, key, r, theme) {
    ctx.save();
    if (key === 'lina') {
      ctx.strokeStyle = '#d6b66e';
      ctx.lineWidth = r * 0.07;
      ctx.beginPath(); ctx.arc(-r * 0.96, r * 0.22, r * 0.16, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(r * 0.96, r * 0.22, r * 0.16, 0, Math.PI * 2); ctx.stroke();
    }
    if (key === 'romane' || key === 'emilie' || key === 'adrien') {
      ctx.strokeStyle = key === 'romane' ? '#b8b2a5' : '#dfe4ee';
      ctx.lineWidth = r * 0.055;
      ctx.strokeRect(-r * 0.57, -r * 0.10, r * 0.43, r * 0.30);
      ctx.strokeRect(r * 0.14, -r * 0.10, r * 0.43, r * 0.30);
      shadowLine(ctx, [-r * 0.14, r * 0.02, r * 0.14, r * 0.02], ctx.strokeStyle, r * 0.05);
    }
    if (key === 'thomas') {
      ctx.fillStyle = theme.aura;
      ctx.shadowColor = theme.aura;
      ctx.shadowBlur = r * 0.20;
      ell(ctx, 0, -r * 0.78, r * 0.10, r * 0.10); ctx.fill();
      ctx.shadowBlur = 0;
    }
    if (key === 'darel') {
      ctx.fillStyle = '#56352a';
      ell(ctx, 0, r * 0.60, r * 0.20, r * 0.10); ctx.fill();
    }
    ctx.restore();
  }

  function drawShadowWeapon(ctx, key, x, y, S, t, act, flip) {
    var theme = SHADOW_THEMES[key];
    if (!theme) return;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.rotate(-0.18 + (act === 'frapper' ? Math.sin(t / 140) * 0.35 : 0) + Math.sin(t / 500) * 0.06);
    ctx.shadowColor = theme.aura;
    ctx.shadowBlur = S * 0.07;
    if (key === 'darel') {
      shadowPoly(ctx, [0, -S * 0.025, S * 0.28, -S * 0.040, S * 0.36, 0, S * 0.28, S * 0.040, 0, S * 0.025], '#ff405f', '#ffd6df', S * 0.010);
      shadowLine(ctx, [S * 0.06, 0, S * 0.29, 0], '#ffd6df', S * 0.010);
      shadowPoly(ctx, [S * 0.02, -S * 0.05, S * 0.08, -S * 0.05, S * 0.08, S * 0.05, S * 0.02, S * 0.05], '#d9bd68', null, 0);
    } else if (key === 'lina') {
      ctx.strokeStyle = theme.aura;
      ctx.lineWidth = S * 0.025;
      ctx.beginPath(); ctx.arc(S * 0.04, 0, S * 0.24, -1.2, 1.2); ctx.stroke();
      shadowLine(ctx, [S * 0.04, -S * 0.22, S * 0.04, S * 0.22], '#f3d37b', S * 0.012);
      shadowLine(ctx, [-S * 0.10, 0, S * 0.25, 0], '#dffff0', S * 0.010);
    } else if (key === 'romane') {
      shadowLine(ctx, [0, S * 0.18, 0, -S * 0.34], '#6b4d30', S * 0.035);
      ctx.fillStyle = '#b77aff';
      ell(ctx, 0, -S * 0.43, S * 0.085, S * 0.085); ctx.fill();
      ctx.strokeStyle = '#f2dcff';
      ctx.lineWidth = S * 0.012;
      ctx.beginPath(); ctx.arc(0, -S * 0.43, S * 0.12, 0, Math.PI * 2); ctx.stroke();
    } else if (key === 'thomas') {
      shadowPoly(ctx, [-S * 0.030, S * 0.12, -S * 0.040, -S * 0.48, 0, -S * 0.64, S * 0.040, -S * 0.48, S * 0.030, S * 0.12], '#8d94b8', theme.aura, S * 0.014);
      shadowLine(ctx, [-S * 0.10, S * 0.10, S * 0.10, S * 0.10], '#6b4d30', S * 0.035);
    } else if (key === 'emilie') {
      shadowPoly(ctx, [0, -S * 0.035, S * 0.26, -S * 0.035, S * 0.26, S * 0.025, S * 0.07, S * 0.025, S * 0.04, S * 0.16, -S * 0.02, S * 0.12], '#39404f', '#c9d4e8', S * 0.012);
      shadowLine(ctx, [S * 0.18, -S * 0.02, S * 0.31, -S * 0.02], theme.aura, S * 0.018);
    } else if (key === 'adrien') {
      shadowPoly(ctx, [-S * 0.13, -S * 0.08, S * 0.10, -S * 0.12, S * 0.14, S * 0.10, -S * 0.10, S * 0.14], '#3a2233', '#ffd9a8', S * 0.012);
      ctx.fillStyle = theme.aura;
      ell(ctx, S * 0.20, -S * 0.12, S * 0.065, S * 0.065); ctx.fill();
      shadowLine(ctx, [-S * 0.07, -S * 0.01, S * 0.07, -S * 0.03], '#ffd9a8', S * 0.010);
    }
    ctx.restore();
  }

  /* Personnage fruit de secours - tête de fruit expressive et corps humanoïde avec vêtements. */
  function drawFruitCharacter(ctx, si, inScene, s, o) {
    var S = o.S;
    var th = o.th;
    var headR = S * 0.18;
    var headY = -S * 1.00;
    var bx = 0, by = -S * 0.48, brx = S * 0.16, bry = S * 0.32;
    ctx.save();
    ctx.translate(o.cx, o.feetY);
    ctx.rotate(o.lean);
    ctx.scale((1 / o.squash) * (0.82 + 0.18 * o.enter), o.squash * (0.82 + 0.18 * o.enter));
    ctx.globalAlpha = o.enter;

    /* jambes courtes + baskets */
    var pantsColor = o.hero === 'fraise' ? '#b32e33' : (o.hero === 'mangue' ? '#22344f' : (o.hero === 'pasteque' ? '#f5f5f2' : (o.hero === 'avocat' ? '#4c7326' : '#2f6f9f')));
    ctx.fillStyle = pantsColor;
    var legSwing = o.act === 'courir' ? Math.sin(inScene / 90) * S * 0.06 : 0;
    ell(ctx, -S * 0.10 + legSwing, -S * 0.18, S * 0.075, S * 0.25); ctx.fill();
    ell(ctx, S * 0.10 - legSwing, -S * 0.18, S * 0.075, S * 0.25); ctx.fill();
    ctx.fillStyle = '#f5f5f2';
    ell(ctx, -S * 0.11, -S * 0.005, S * 0.10, S * 0.045); ctx.fill();
    ell(ctx, S * 0.11, -S * 0.005, S * 0.10, S * 0.045); ctx.fill();
    ctx.fillStyle = '#d8d4cc';
    ell(ctx, -S * 0.11, S * 0.02, S * 0.10, S * 0.012); ctx.fill();
    ell(ctx, S * 0.11, S * 0.02, S * 0.10, S * 0.012); ctx.fill();

    /* corps du fruit : modeles radial + lumiere de studio */
    var bodyG = typeof ctx.createRadialGradient === 'function'
      ? ctx.createRadialGradient(-brx * 0.35, by - bry * 0.4, brx * 0.2, bx, by, Math.max(brx, bry) * 1.3)
      : ctx.createLinearGradient(-brx, by, brx, by);
    bodyG.addColorStop(0, th.hi);
    bodyG.addColorStop(0.55, th.a);
    bodyG.addColorStop(1, th.b);
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(bx, by, brx, bry, 0, 0, Math.PI * 2);
    else ctx.arc(bx, by, brx, 0, Math.PI * 2);
    ctx.fill();
    /* reflet brillant + ombre de contact */
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ell(ctx, -brx * 0.4, by - bry * 0.5, brx * 0.16, bry * 0.10); ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ell(ctx, 0, by + bry * 0.78, brx * 0.62, bry * 0.16); ctx.fill();

    /* details par fruit : graines, rayures, chair */
    if (o.hero === 'fraise') {
      /* graines dorees disposees sur tout le corps */
      ctx.fillStyle = '#ffd763';
      var seeds = [[-0.16, -0.62], [0.10, -0.68], [-0.05, -0.50], [0.20, -0.46], [-0.22, -0.38], [0.05, -0.32], [-0.12, -0.22], [0.17, -0.24], [-0.02, -0.14], [0.02, -0.78], [-0.24, -0.52], [0.24, -0.60]];
      for (var sd = 0; sd < seeds.length; sd++) {
        ell(ctx, seeds[sd][0] * S, seeds[sd][1] * S, S * 0.017, S * 0.027); ctx.fill();
      }
    } else if (o.hero === 'pasteque') {
      /* rayures vert fonce courbees comme une vraie pastaque */
      ctx.strokeStyle = 'rgba(28, 90, 40, 0.85)';
      ctx.lineWidth = S * 0.045;
      for (var st = -2; st <= 2; st++) {
        ctx.beginPath();
        ctx.moveTo(st * S * 0.12, by - bry * 0.96);
        ctx.quadraticCurveTo(st * S * 0.21, by, st * S * 0.12, by + bry * 0.96);
        ctx.stroke();
      }
    } else if (o.hero === 'avocat') {
      /* chair cremeuse au centre */
      ctx.fillStyle = 'rgba(255, 244, 214, 0.9)';
      ell(ctx, 0, by + bry * 0.08, brx * 0.60, bry * 0.64); ctx.fill();
      ctx.fillStyle = 'rgba(150, 110, 40, 0.85)';
      ell(ctx, 0, by + bry * 0.10, brx * 0.16, bry * 0.18); ctx.fill();
    } else if (o.hero === 'mangue') {
      /* joue coloree orange-rose typique de la mangue */
      ctx.fillStyle = 'rgba(240, 110, 60, 0.4)';
      ell(ctx, brx * 0.45, by - bry * 0.28, brx * 0.55, bry * 0.42); ctx.fill();
    }

    var shirtColors = o.hero === 'fraise' ? ['#fff7f7', '#ffd6d6', '#e8a0a0'] : (o.hero === 'mangue' ? ['#fff3b0', '#ffd166', '#e6a92e'] : (o.hero === 'pasteque' ? ['#f4fff0', '#c8f7c5', '#8ed081'] : (o.hero === 'avocat' ? ['#fff8e7', '#e8dfc8', '#c9b99a'] : ['#ffffff', '#e8f4ff', '#b9d7ea'])));
    var torsoG = ctx.createLinearGradient(-brx, by, brx, by);
    torsoG.addColorStop(0, shirtColors[0]);
    torsoG.addColorStop(0.55, shirtColors[1]);
    torsoG.addColorStop(1, shirtColors[2]);
    ctx.fillStyle = torsoG;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(bx, by, brx * 1.02, bry * 0.98, 0, 0, Math.PI * 2);
    else ctx.arc(bx, by, brx, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ell(ctx, 0, by - bry * 0.62, brx * 0.34, bry * 0.07); ctx.fill();

    /* tige + feuilles au sommet, qui suivent le mouvement */
    ctx.save();
    ctx.translate(0, headY - headR * 0.90);
    ctx.rotate(o.hairSway);
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = S * 0.035;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(S * 0.02, -S * 0.09, S * 0.05, -S * 0.15);
    ctx.stroke();
    ctx.fillStyle = th.leaf;
    if (o.hero === 'fraise' || o.hero === 'pasteque') {
      /* calice de feuilles */
      for (var lf = -2; lf <= 2; lf++) {
        ctx.save();
        ctx.translate(lf * S * 0.085, S * 0.015);
        ctx.rotate(lf * 0.55);
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, S * 0.078, S * 0.032, 0, 0, Math.PI * 2);
        else ctx.arc(0, 0, S * 0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      /* grande feuille unique */
      ctx.save();
      ctx.translate(S * 0.07, -S * 0.12);
      ctx.rotate(-0.6);
      ctx.beginPath();
      if (typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, S * 0.115, S * 0.048, 0, 0, Math.PI * 2);
      else ctx.arc(0, 0, S * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    /* bras avec coudes + mains moufles, geste leve sur les mots forts */
    var armTopY = by - bry * 0.20;
    var raise = o.emph * 1.15;
    var swing = Math.sin(inScene / 420 + si) * S * 0.045;
    for (var side = -1; side <= 1; side += 2) {
      var sx = side * (brx + S * 0.01);
      var exx = side * (brx + S * 0.11) + swing * side;
      var eyy = armTopY + S * 0.16;
      var hxx = side * (brx + S * 0.07) + swing * side;
      var hyy = armTopY + S * 0.32;
      if (raise > 0.05 && side > 0) {
        exx = brx + S * 0.16;
        eyy = armTopY - S * 0.13 * raise;
        hxx = brx + S * 0.13;
        hyy = armTopY - S * 0.34 * raise;
      }
      ctx.strokeStyle = th.b;
      ctx.lineWidth = S * 0.062;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, armTopY);
      ctx.lineTo(exx, eyy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(exx, eyy);
      ctx.lineTo(hxx, hyy);
      ctx.stroke();
      ctx.fillStyle = th.a;
      ell(ctx, hxx, hyy, S * 0.052, S * 0.052); ctx.fill();
    }

    /* visage humanoïde */
    ctx.save();
    ctx.translate(0, headY);
    ctx.rotate(o.headTilt * 0.6);
    ctx.fillStyle = th.a;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, headR, headR * 1.05, 0, 0, Math.PI * 2);
    else ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = th.b;
    ell(ctx, -headR * 0.98, 0, headR * 0.12, headR * 0.18); ctx.fill();
    ell(ctx, headR * 0.98, 0, headR * 0.12, headR * 0.18); ctx.fill();

    /* sourcils expressifs selon l emotion */
    var browY = -headR * 0.50;
    var browA = o.emo === 'colere' ? 0.5 : (o.emo === 'sad' ? -0.42 : 0.06);
    var browLift = (o.emo === 'wow' || o.emo === 'peur') ? headR * 0.18 : 0;
    ctx.strokeStyle = '#3c2a1e';
    ctx.lineWidth = headR * 0.105;
    ctx.lineCap = 'round';
    ctx.save();
    ctx.translate(-headR * 0.36, browY - browLift);
    ctx.rotate(-browA);
    ctx.beginPath(); ctx.moveTo(-headR * 0.14, 0); ctx.lineTo(headR * 0.14, 0); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(headR * 0.36, browY - browLift);
    ctx.rotate(browA);
    ctx.beginPath(); ctx.moveTo(-headR * 0.14, 0); ctx.lineTo(headR * 0.14, 0); ctx.stroke();
    ctx.restore();

    /* yeux tres grands et brillants : iris, pupille, double reflet */
    var eyeY = 0;
    var eyeH0 = o.emo === 'peur' ? headR * 0.42 : (o.emo === 'wow' ? headR * 0.38 : (o.emo === 'colere' ? headR * 0.18 : (o.emo === 'sad' ? headR * 0.24 : headR * 0.32)));
    var eyeH = o.blink ? headR * 0.03 : eyeH0;
    ctx.fillStyle = '#ffffff';
    ell(ctx, -headR * 0.34, eyeY, headR * 0.22, Math.max(1, eyeH)); ctx.fill();
    ell(ctx, headR * 0.34, eyeY, headR * 0.22, Math.max(1, eyeH)); ctx.fill();
    if (!o.blink) {
      ctx.fillStyle = o.emo === 'sad' ? '#3d6d8f' : (o.emo === 'colere' ? '#7a3b2e' : '#2f6f9f');
      ell(ctx, -headR * 0.34 + o.pupilDX, eyeY + o.pupilDY, headR * 0.145 * o.pS, eyeH * 0.92); ctx.fill();
      ell(ctx, headR * 0.34 + o.pupilDX, eyeY + o.pupilDY, headR * 0.145 * o.pS, eyeH * 0.92); ctx.fill();
      ctx.fillStyle = '#1d2632';
      ell(ctx, -headR * 0.34 + o.pupilDX, eyeY + o.pupilDY, headR * 0.075 * o.pS, eyeH * 0.55); ctx.fill();
      ell(ctx, headR * 0.34 + o.pupilDX, eyeY + o.pupilDY, headR * 0.075 * o.pS, eyeH * 0.55); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ell(ctx, -headR * 0.41 + o.pupilDX, eyeY + o.pupilDY - eyeH * 0.32, headR * 0.05, headR * 0.05); ctx.fill();
      ell(ctx, headR * 0.27 + o.pupilDX, eyeY + o.pupilDY - eyeH * 0.32, headR * 0.05, headR * 0.05); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ell(ctx, -headR * 0.29 + o.pupilDX, eyeY + o.pupilDY + eyeH * 0.26, headR * 0.028, headR * 0.028); ctx.fill();
      ell(ctx, headR * 0.39 + o.pupilDX, eyeY + o.pupilDY + eyeH * 0.26, headR * 0.028, headR * 0.028); ctx.fill();
    }

    if (o.hero === 'citron') {
      ctx.fillStyle = '#20242a';
      ell(ctx, -headR * 0.34, eyeY, headR * 0.25, headR * 0.16); ctx.fill();
      ell(ctx, headR * 0.34, eyeY, headR * 0.25, headR * 0.16); ctx.fill();
      ctx.strokeStyle = '#20242a';
      ctx.lineWidth = headR * 0.07;
      ctx.beginPath();
      ctx.moveTo(-headR * 0.10, eyeY);
      ctx.lineTo(headR * 0.10, eyeY);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ell(ctx, -headR * 0.42, eyeY - headR * 0.05, headR * 0.06, headR * 0.035); ctx.fill();
      ell(ctx, headR * 0.26, eyeY - headR * 0.05, headR * 0.06, headR * 0.035); ctx.fill();
    }

    /* bouche : visemes A/E/O avec langue, sourire au repos */
    var my2 = headR * 0.40;
    if (o.speaking && o.mouth > 0.3) {
      var mw2 = headR * (o.mouthShape === 1 ? 0.36 : (o.mouthShape === 2 ? 0.20 : 0.28));
      var mh2 = headR * (o.mouthShape === 2 ? 0.10 + 0.30 * o.mouth : 0.07 + 0.22 * o.mouth);
      ctx.fillStyle = '#5c2330';
      ell(ctx, 0, my2, mw2, mh2); ctx.fill();
      if (mh2 > headR * 0.16) {
        ctx.fillStyle = '#e0637a';
        ell(ctx, 0, my2 + mh2 * 0.42, mw2 * 0.55, mh2 * 0.40); ctx.fill();
      }
    } else {
      ctx.strokeStyle = '#5c2330';
      ctx.lineWidth = headR * 0.055;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, my2 - headR * 0.07, headR * 0.16, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }

    /* joues qui rougissent */
    ctx.fillStyle = 'rgba(255, 110, 110, 0.35)';
    ell(ctx, -headR * 0.64, headR * 0.20, headR * 0.12, headR * 0.075); ctx.fill();
    ell(ctx, headR * 0.64, headR * 0.20, headR * 0.12, headR * 0.075); ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  function visemeForWord(word, index) {
    var value = String(word || '').toLowerCase();
    if (/[ou]/.test(value)) return 2;
    if (/[ei]/.test(value)) return 1;
    return index % 3;
  }

  function drawCharacter(ctx, si, inScene, s, options) {
    options = options || {};
    var actorKey = options.hero || heroKey;
    var shadow = shadowColors(actorKey);
    var S = options.scale ? WIDTH * options.scale : WIDTH * 0.36;
    var emo = sceneEmotion(s);
    var bob = Math.sin(inScene / 300 + si) * S * 0.02;
    var lean = Math.sin(inScene / 640 + si * 1.3) * 0.045;
    var cx = options.cx == null ? WIDTH * 0.5 + Math.sin(inScene / 1100 + si * 0.8) * S * 0.06 : options.cx;
    var speech = options.text == null ? ((s && s.say) || '') : options.text;
    var words = String(speech || '').split(' ').filter(function (w) { return w; });
    var speaking = options.speaking == null ? words.length > 0 : options.speaking;
    var sceneMs = options.duration || (s && s._sceneMs) || SCENE_MS;
    var wordLen = speaking && words.length ? sceneMs / words.length : sceneMs;
    var wIdx = words.length ? Math.min(words.length - 1, Math.floor(inScene / wordLen)) : 0;
    var wPos = speaking && words.length ? (inScene - wIdx * wordLen) / wordLen : 0;
    var raw = words[wIdx] || '';
    /* Mot fort : long, en majuscules ou ponctue d un point d exclamation. */
    var strong = raw.length >= 7 || (raw === raw.toUpperCase() && raw.length >= 4) || raw.indexOf('!') !== -1;
    var emph = speaking && strong && wPos < 0.4 ? (1 - wPos / 0.4) : 0;
    var jump = emph * S * 0.05;
    var feetY = (options.feetY == null ? HEIGHT * 0.70 : options.feetY) + bob - jump;
    var headR = fruitColors(actorKey) ? S * 0.18 : (shadow ? S * 0.14 : S * 0.17);
    var headY = shadow ? -S * 0.94 : -S * 0.98;
    var blink = ((inScene + (options.blinkOffset || 0)) % 3200) < 130;
    var mouth = speaking ? (wPos < 0.85 ? 0.25 + 0.75 * Math.abs(Math.sin(inScene / 95 + wIdx)) : 0.12) : 0.08;
    var mouthShape = speaking ? visemeForWord(raw, wIdx) : -1;
    var headNod = speaking && wPos < 0.35 ? Math.sin(wPos * Math.PI) * 0.05 : 0;
    var headTilt = lean * 0.7 + headNod + Math.sin(inScene / 900 + si * 2.2) * 0.02;
    var hairSway = Math.sin(inScene / 380 + si * 1.6) * 0.05 + emph * 0.12;
    var squash = 1 + Math.sin(inScene / 300 + si) * 0.018 + emph * 0.03;
    var pupilDX = options.lookX == null ? Math.sin(inScene / 1700 + si * 2.1) * headR * 0.07 : options.lookX;
    var pupilDY = options.lookY == null ? Math.cos(inScene / 2300 + si) * headR * 0.04 : options.lookY;
    var pS = emo === 'peur' ? 0.72 : 1;
    var act = sceneAction(s);
    var actionProgress = Math.max(0, Math.min(1, inScene / Math.max(1, sceneMs)));
    var punch = act === 'frapper' ? (Math.sin(inScene / 160) + 1) / 2 : 0;
    var legSwing = 0;
    if (act === 'courir') {
      lean += 0.10;
      cx += (actionProgress - 0.5) * S * 0.65;
      legSwing = Math.sin(inScene / 90) * S * 0.12;
    }
    if (act === 'tomber') lean += 0.16;
    if (act === 'sauter') jump = Math.max(jump, Math.abs(Math.sin(inScene / 240)) * S * 0.11);
    if (act === 'voler') feetY = HEIGHT * 0.66 + Math.sin(inScene / 300) * S * 0.04;
    if (act === 'frapper') cx += punch * S * 0.16;
    if (act === 'reculer') {
      cx -= actionProgress * S * 0.22;
      lean -= 0.08;
    }
    if (act === 'examiner') {
      lean += 0.04;
      headTilt += Math.sin(inScene / 500) * 0.035;
    }
    if (act === 'danser') {
      lean += Math.sin(inScene / 300) * 0.12;
      cx += Math.sin(inScene / 300) * S * 0.18;
      feetY += Math.sin(inScene / 240) * S * 0.04;
      legSwing = Math.sin(inScene / 240) * S * 0.08;
    }
    var th = fruitColors(actorKey);
    var akira = actorKey === 'akira';
    var skinA = th ? th.a : (shadow ? shadow.skinA : (akira ? '#f2c14e' : '#e0b08a'));
    var skinB = th ? th.b : (shadow ? shadow.skinB : (akira ? '#c98a2e' : '#c58e68'));
    var handC = th ? th.hand : (shadow ? shadow.skinA : (akira ? '#f2c14e' : '#e0b08a'));
    var pantsColor = th ? th.c3 : (shadow ? shadow.pants : (akira ? '#202020' : '#33507a'));
    var shirtColors = th ? [th.c1, th.c2, th.c3] : (shadow ? [shadow.coatHi, shadow.coat, shadow.shirt] : (akira ? ['#f4f1ea', '#d8d8d8', '#b9b9b9'] : (actorKey === 'heroine' ? ['#f7a8c4', '#e77da9', '#b95782'] : ['#3d5a8a', '#2b3f63', '#22344f'])));
    var faceLine = shadow ? shadow.hair : '#3a2a20';

    if (shadow) drawShadowAura(ctx, cx, feetY, S, inScene, shadow);
    drawActionFX(ctx, act, inScene, cx, feetY, S);
    /* entree animee : pop avec ease-out au debut de chaque scene */
    var born = Math.min(1, inScene / 450);
    var enter = 1 - Math.pow(1 - born, 3);
    ctx.globalAlpha = enter;

    /* Personnage IA : sprite detoure anime par alternance de poses (lip flap). */
    var activeSprites = options.spriteSet === 'companion' ? companionSpriteCanvases : spriteCanvases;
    var spA = options.allowSprites === false ? null : activeSprites[0];
    if (spA) {
      var flap = speaking && mouth > 0.45 && Math.floor(inScene / 60) % 2 === 0;
      var dance = act === 'danser';
      var sp = spA;
      var nextSp = null;
      if (dance && activeSprites[5]) {
        sp = activeSprites[5];
        nextSp = activeSprites[6] || spA;
      } else if ((act === 'frapper' || act === 'courir') && activeSprites[3]) sp = activeSprites[3];
      else if ((emo === 'peur' || emo === 'wow') && activeSprites[2]) sp = activeSprites[2];
      else if (emo === 'sad' && activeSprites[4]) sp = activeSprites[4];
      else if (flap && activeSprites[1]) sp = activeSprites[1];
      if (!nextSp && flap && activeSprites[1]) nextSp = sp === activeSprites[1] ? spA : activeSprites[1];
      else if (!nextSp && (act === 'frapper' || act === 'courir') && activeSprites[3]) nextSp = sp === activeSprites[3] ? spA : activeSprites[3];
      if (nextSp === sp) nextSp = null;
      var transition = Math.min(1, inScene / 320);
      var blend = nextSp ? Math.max(0.08, (1 - transition) * 0.45) : 0;
      if (dance && nextSp) blend = 0.5 + 0.5 * Math.sin(inScene / 300);
      else if (flap && activeSprites[1] && !dance) blend = 0.16 + 0.22 * (0.5 + 0.5 * Math.sin(inScene / 70));
      var sh = S * 2.15;
      var sw2 = sh * (sp.width / Math.max(1, sp.height));
      if (sw2 > S * 1.6) sw2 = S * 1.6;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ell(ctx, cx, HEIGHT * 0.70 + S * 0.03, S * 0.34 * (1 - emph * 0.25), S * 0.08);
      ctx.fill();
      ctx.save();
      var slideIn = (1 - enter) * (si % 2 ? -WIDTH * 0.14 : WIDTH * 0.14);
      ctx.translate(cx + slideIn, feetY);
      ctx.rotate(lean + (emo === 'sad' ? 0.05 : 0) + (emo === 'hype' ? Math.sin(inScene / 210) * 0.03 : 0));
      var breathe = 1 + Math.sin(inScene / 620) * 0.012;
      ctx.scale((0.82 + 0.18 * enter) * (1 + emph * 0.05) * breathe, (0.82 + 0.18 * enter) * squash * (1 + emph * 0.05) * breathe);
      if (act === 'frapper') ctx.translate(Math.sin(inScene / 140) * S * 0.06, 0);
      ctx.globalAlpha = enter * (1 - blend);
      ctx.drawImage(sp, -sw2 / 2, -sh, sw2, sh);
      if (nextSp) {
        ctx.globalAlpha = enter * blend;
        ctx.drawImage(nextSp, -sw2 / 2, -sh, sw2, sh);
      }
      ctx.globalAlpha = enter;
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }

    if (artKey === 'salade2fruit' && !th && global.PrismVideoEngine && typeof global.PrismVideoEngine.drawCharacter === 'function') {
      var engineAction = act === 'danser' ? 'dance' : (act === 'frapper' ? 'fight' : (act === 'courir' ? 'run' : (act === 'sauter' || act === 'voler' ? 'jump' : (act === 'tomber' ? 'fall' : (act === 'examiner' ? 'examine' : 'talk')))));
      global.PrismVideoEngine.drawCharacter(ctx, actorKey, cx, feetY, S, inScene, s, {
        action: engineAction,
        speaking: speaking,
        sceneMs: sceneMs,
        enter: enter,
        flip: options.flip
      });
      ctx.globalAlpha = 1;
      return;
    }

    /* burst d energie jaune derriere le personnage sur les mots forts */
    if (emph > 0.05) {
      ctx.save();
      ctx.translate(cx, feetY - S * 0.5);
      for (var fb = 0; fb < 14; fb++) {
        var fan = (fb / 14) * Math.PI * 2 + si;
        ctx.strokeStyle = 'rgba(255, 214, 10, ' + (0.55 * emph).toFixed(3) + ')';
        ctx.lineWidth = 3 + 4 * emph;
        ctx.beginPath();
        ctx.moveTo(Math.cos(fan) * S * 0.34, Math.sin(fan) * S * 0.30);
        ctx.lineTo(Math.cos(fan) * S * 0.47, Math.sin(fan) * S * 0.41);
        ctx.stroke();
      }
      ctx.restore();
    }

    /* ombre au sol (retraccit quand le personnage saute) */
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ell(ctx, cx, HEIGHT * 0.70 + S * 0.03, S * 0.34 * (1 - emph * 0.25), S * 0.08);
    ctx.fill();
    ctx.globalAlpha = 1;

    /* mode fruit : personnage de qualite studio dedie (si les poses IA sont absentes) */
    if (th) { drawFruitCharacter(ctx, si, inScene, s, { S: S, emo: emo, cx: cx, feetY: feetY, headR: headR, blink: blink, mouth: mouth, emph: emph, enter: enter, hairSway: hairSway, squash: squash, pupilDX: pupilDX, pupilDY: pupilDY, headTilt: headTilt, mouthShape: mouthShape, speaking: speaking, pS: pS, th: th, hero: actorKey, act: act }); return; }

    ctx.save();
    ctx.translate(cx, feetY);
    ctx.rotate(lean);
    ctx.scale((1 / squash) * (0.82 + 0.18 * enter), squash * (0.82 + 0.18 * enter));
    ctx.globalAlpha = enter;

    /* jambes */
    if (shadow) {
      drawShadowLegs(ctx, S, legSwing, shadow);
    } else {
      ctx.fillStyle = pantsColor;
      ell(ctx, -S * 0.10 + legSwing, -S * 0.20, S * 0.075, S * 0.20); ctx.fill();
      ell(ctx, S * 0.10 - legSwing, -S * 0.20, S * 0.075, S * 0.20); ctx.fill();
      /* baskets */
      ctx.fillStyle = '#f5f5f2';
      ell(ctx, -S * 0.11 + legSwing, -S * 0.005, S * 0.10, S * 0.045); ctx.fill();
      ell(ctx, S * 0.11 - legSwing, -S * 0.005, S * 0.10, S * 0.045); ctx.fill();
      ctx.fillStyle = '#d8d4cc';
      ell(ctx, -S * 0.11 + legSwing, S * 0.02, S * 0.10, S * 0.012); ctx.fill();
      ell(ctx, S * 0.11 - legSwing, S * 0.02, S * 0.10, S * 0.012); ctx.fill();
    }

    /* corps (sweat a capuche bleu marine) */
    var bodyG = ctx.createLinearGradient(-S * 0.2, 0, S * 0.2, 0);
    bodyG.addColorStop(0, shirtColors[0]);
    bodyG.addColorStop(0.5, shirtColors[1]);
    bodyG.addColorStop(1, shirtColors[2]);
    ctx.fillStyle = bodyG;
    ell(ctx, 0, -S * 0.36, S * 0.20, S * 0.26); ctx.fill();
    /* poche ventrale du sweat */
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(-S * 0.015, -S * 0.58, S * 0.03, S * 0.40);
    ell(ctx, 0, -S * 0.40, S * 0.115, S * 0.045); ctx.fill();
    if (akira) {
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = S * 0.018;
      ctx.beginPath();
      ctx.arc(0, -S * 0.53, S * 0.15, 0, Math.PI);
      ctx.stroke();
    }
    if (shadow) drawShadowOutfit(ctx, actorKey, S, shadow);

    /* cordons de capuche qui se balancent (mouvement secondaire) - sauf en mode fruit */
    if (!th && !akira && !shadow) {
      ctx.strokeStyle = '#e8ecf4';
      ctx.lineWidth = S * 0.012;
      var cord = Math.sin(inScene / 300 + si * 2) * S * 0.02;
      ctx.beginPath();
      ctx.moveTo(-S * 0.045, -S * 0.52);
      ctx.quadraticCurveTo(-S * 0.05 + cord, -S * 0.44, -S * 0.045 + cord * 1.6, -S * 0.37);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(S * 0.045, -S * 0.52);
      ctx.quadraticCurveTo(S * 0.05 + cord, -S * 0.44, S * 0.045 + cord * 1.6, -S * 0.37);
      ctx.stroke();
    }

    /* bras : balancement + geste leve sur les mots forts */
    var armSwing = Math.sin(inScene / 420 + si) * 0.16;
    var raise = emph * 1.15 + (act === 'examiner' ? 0.28 : 0) + (act === 'danser' ? 0.45 + 0.35 * Math.sin(inScene / 300) : 0);
    var punchReach = act === 'frapper' ? punch * S * 0.32 : 0;
    var leftHandX = -S * 0.21 + Math.sin(armSwing) * S * 0.05;
    var leftHandY = -S * 0.24 - punch * S * 0.08;
    var rightHandX = S * 0.21 - Math.sin(armSwing) * S * 0.05 + raise * S * 0.06 + punchReach;
    var rightHandY = -S * 0.24 - raise * S * 0.22 - punch * S * 0.12;
    ctx.strokeStyle = th ? th.c2 : (shadow ? shadow.skinB : (akira ? skinB : '#2b3f63'));
    ctx.lineWidth = S * 0.065;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-S * 0.17, -S * 0.50);
    ctx.lineTo(-S * 0.22 + Math.sin(armSwing) * S * 0.04, -S * 0.38);
    ctx.lineTo(leftHandX, leftHandY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(S * 0.17, -S * 0.50);
    ctx.lineTo(S * 0.23 - Math.sin(armSwing) * S * 0.04 + punchReach * 0.35, -S * 0.38 - punch * S * 0.08);
    ctx.lineTo(rightHandX, rightHandY);
    ctx.stroke();
    ctx.fillStyle = handC;
    ell(ctx, leftHandX, leftHandY, S * 0.045, S * 0.045); ctx.fill();
    ell(ctx, rightHandX, rightHandY, S * 0.045, S * 0.045); ctx.fill();
    ell(ctx, leftHandX + S * 0.02, leftHandY + S * 0.025, S * 0.02, S * 0.02); ctx.fill();
    ell(ctx, rightHandX - S * 0.02, rightHandY + S * 0.025, S * 0.02, S * 0.02); ctx.fill();
    if (shadow) {
      drawShadowWeapon(ctx, actorKey, rightHandX, rightHandY, S, inScene, act, false);
      if (actorKey === 'darel') drawShadowWeapon(ctx, actorKey, leftHandX, leftHandY, S, inScene, act, true);
    }

    ctx.fillStyle = skinB;
    ell(ctx, 0, -S * 0.69, S * 0.075, S * 0.12); ctx.fill();

    /* tete : groupe entier (tilt + hochement de narration) */
    ctx.save();
    ctx.translate(0, headY);
    ctx.rotate(headTilt);

    /* capuche derriere la tete */
    if (!th) {
      if (!akira && !shadow) {
        ctx.fillStyle = th ? th.c3 : '#22344f';
        ctx.beginPath();
        ctx.arc(0, headR * 0.08, headR * 1.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* oreilles */
    ctx.fillStyle = skinB;
    ell(ctx, -headR * 0.98, headR * 0.05, headR * 0.14, headR * 0.18); ctx.fill();
    ell(ctx, headR * 0.98, headR * 0.05, headR * 0.14, headR * 0.18); ctx.fill();
    if (akira) {
      ctx.fillStyle = '#ffd60a';
      ell(ctx, headR * 1.02, headR * 0.20, headR * 0.05, headR * 0.08); ctx.fill();
    }

    /* visage */
    var headG = ctx.createLinearGradient(-headR, 0, headR, 0);
    headG.addColorStop(0, skinA);
    headG.addColorStop(1, skinB);
    ctx.fillStyle = headG;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, headR * 0.90, headR * 1.08, 0, 0, Math.PI * 2);
    else ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.fill();
    if (shadow) {
      ctx.strokeStyle = 'rgba(70, 40, 35, 0.38)';
      ctx.lineWidth = headR * 0.035;
      ctx.beginPath();
      ctx.moveTo(-headR * 0.62, headR * 0.28);
      ctx.quadraticCurveTo(0, headR * 0.98, headR * 0.62, headR * 0.28);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 235, 215, 0.28)';
      ctx.lineWidth = headR * 0.045;
      ctx.beginPath();
      ctx.moveTo(headR * 0.02, -headR * 0.04);
      ctx.lineTo(-headR * 0.07, headR * 0.27);
      ctx.lineTo(headR * 0.08, headR * 0.30);
      ctx.stroke();
    }

    if (th) {
      /* fruit : tige + feuille au lieu des cheveux */
      ctx.strokeStyle = '#5a3d28';
      ctx.lineWidth = headR * 0.10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -headR * 0.86);
      ctx.quadraticCurveTo(hairSway * headR * 0.4, -headR * 1.18, hairSway * headR * 0.8, -headR * 1.34);
      ctx.stroke();
      ctx.save();
      ctx.translate(hairSway * headR * 0.9, -headR * 1.30);
      ctx.rotate(hairSway);
      ctx.fillStyle = th.leaf;
      ctx.beginPath();
      if (typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, headR * 0.34, headR * 0.16, -0.5, 0, Math.PI * 2);
      else ctx.arc(0, 0, headR * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (akira) {
      ctx.fillStyle = '#2f6b3a';
      ctx.beginPath();
      ctx.arc(0, -headR * 0.12, headR * 0.98, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      for (var ak = -3; ak <= 3; ak++) {
        ctx.save();
        ctx.translate(ak * headR * 0.25, -headR * 0.72);
        ctx.rotate(hairSway + ak * 0.10);
        ctx.beginPath();
        ctx.moveTo(-headR * 0.12, 0);
        ctx.lineTo(0, -headR * (0.58 + (3 - Math.abs(ak)) * 0.08));
        ctx.lineTo(headR * 0.12, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (shadow) {
      drawShadowHair(ctx, actorKey, headR, hairSway, shadow);
    } else {
      /* cheveux : casque + meches qui suivent le mouvement */
      ctx.fillStyle = actorKey === 'heroine' ? '#241b2d' : '#3a2a20';
      ctx.beginPath();
      ctx.arc(0, -headR * 0.12, headR * 0.98, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      ell(ctx, 0, -headR * 0.52, headR * 0.92, headR * 0.42); ctx.fill();
      for (var hk = -2; hk <= 2; hk++) {
        ctx.save();
        ctx.translate(hk * headR * 0.34, -headR * 0.78);
        ctx.rotate(hairSway + hk * 0.06);
        ctx.beginPath();
        ctx.moveTo(-headR * 0.10, 0);
        ctx.quadraticCurveTo(0, -headR * 0.30, headR * 0.05, -headR * 0.26);
        ctx.quadraticCurveTo(headR * 0.06, -headR * 0.08, headR * 0.10, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (actorKey === 'heroine') {
        ctx.fillStyle = '#241b2d';
        ell(ctx, -headR * 0.82, headR * 0.30, headR * 0.18, headR * 0.68); ctx.fill();
        ell(ctx, headR * 0.82, headR * 0.30, headR * 0.18, headR * 0.68); ctx.fill();
      }
    }

    /* yeux grands et vivants : pupilles mobiles, reflets, etoile */
    var eyeY = headR * 0.05;
    var eyeW = headR * (shadow ? 0.12 : (th ? 0.16 : 0.12));
    var eyeH0 = emo === 'peur' ? headR * (th ? 0.26 : 0.20) : (emo === 'wow' ? headR * (th ? 0.23 : 0.18) : (emo === 'colere' ? headR * 0.12 : (emo === 'sad' ? headR * 0.14 : headR * (th ? 0.18 : 0.14))));
    if (shadow) eyeH0 *= 0.72;
    var eyeH = blink ? headR * 0.03 : eyeH0;
    ctx.fillStyle = '#ffffff';
    ell(ctx, -headR * 0.34, eyeY, eyeW, Math.max(1, eyeH)); ctx.fill();
    ell(ctx, headR * 0.34, eyeY, eyeW, Math.max(1, eyeH)); ctx.fill();
    if (!blink) {
      ctx.fillStyle = shadow ? shadow.eye : (emo === 'sad' ? '#3d6d8f' : (emo === 'colere' ? '#7a3b2e' : '#2f6f9f'));
      ell(ctx, -headR * 0.34 + pupilDX, eyeY + pupilDY, eyeW * 0.62 * pS, eyeH * 0.9); ctx.fill();
      ell(ctx, headR * 0.34 + pupilDX, eyeY + pupilDY, eyeW * 0.62 * pS, eyeH * 0.9); ctx.fill();
      ctx.fillStyle = '#22303f';
      ell(ctx, -headR * 0.34 + pupilDX, eyeY + pupilDY, eyeW * 0.34 * pS, eyeH * 0.55); ctx.fill();
      ell(ctx, headR * 0.34 + pupilDX, eyeY + pupilDY, eyeW * 0.34 * pS, eyeH * 0.55); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ell(ctx, -headR * 0.30 + pupilDX, eyeY - headR * 0.05 + pupilDY, headR * 0.04, headR * 0.04); ctx.fill();
      ell(ctx, headR * 0.38 + pupilDX, eyeY - headR * 0.05 + pupilDY, headR * 0.04, headR * 0.04); ctx.fill();
      /* etoile scintillante, tour a tour dans chaque oeil */
      var spark = ((inScene + si * 640) % 4300) / 4300;
      if (spark < 0.12) {
        var sa = Math.sin((spark / 0.12) * Math.PI);
        drawStar4(ctx, (si % 2 === 0 ? -1 : 1) * headR * 0.30 + pupilDX, eyeY + headR * 0.02, headR * 0.14, sa * 0.95);
      }
    }
    /* ligne de cils superieure : regard anime marque */
    ctx.strokeStyle = faceLine;
    ctx.lineWidth = headR * 0.055;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-headR * 0.34, eyeY, eyeW, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headR * 0.34, eyeY, eyeW, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    /* sourcils expressifs selon l emotion */
    ctx.strokeStyle = faceLine;
    ctx.lineWidth = headR * 0.07;
    ctx.lineCap = 'round';
    var browLift = emo === 'peur' ? headR * 0.22 : (emo === 'wow' ? headR * 0.16 : (emo === 'hype' ? headR * 0.10 : (emo === 'colere' ? -headR * 0.06 : 0)));
    var browTilt = emo === 'sad' ? headR * 0.10 : (emo === 'colere' ? -headR * 0.14 : (emo === 'hype' ? -headR * 0.05 : 0));
    ctx.beginPath();
    ctx.moveTo(-headR * 0.52, eyeY - headR * 0.34 - browLift + browTilt);
    ctx.lineTo(-headR * 0.18, eyeY - headR * 0.40 - browLift - browTilt);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(headR * 0.18, eyeY - headR * 0.40 - browLift - browTilt);
    ctx.lineTo(headR * 0.52, eyeY - headR * 0.34 - browLift + browTilt);
    ctx.stroke();

    if (shadow) drawShadowFaceExtras(ctx, actorKey, headR, shadow);

    /* nez + joues qui rougissent : visage plus travaille */
    ctx.strokeStyle = 'rgba(214, 150, 100, 0.9)';
    ctx.lineWidth = headR * 0.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(headR * 0.02, headR * 0.30, headR * 0.09, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.fillStyle = 'rgba(240, 130, 120, 0.30)';
    ell(ctx, -headR * 0.62, headR * 0.30, headR * 0.13, headR * 0.08); ctx.fill();
    ell(ctx, headR * 0.62, headR * 0.30, headR * 0.13, headR * 0.08); ctx.fill();

    /* bouche : visemes A / E / O synchronises mot a mot sur la narration */
    var mouthY = headR * 0.52;
    if (mouth > 0.1) {
      var mw, mh;
      if (mouthShape === 0) { mw = 0.10; mh = 0.22; }
      else if (mouthShape === 1) { mw = 0.24; mh = 0.09; }
      else { mw = 0.15; mh = 0.15; }
      ctx.fillStyle = '#7c2f35';
      ell(ctx, 0, mouthY, headR * mw * (0.7 + 0.6 * mouth), headR * mh * (0.5 + 0.8 * mouth)); ctx.fill();
      if (mouth > 0.55) {
        ctx.fillStyle = '#e2686e';
        ell(ctx, 0, mouthY + headR * 0.09 * mouth, headR * mw * 0.55 * mouth, headR * mh * 0.45 * mouth); ctx.fill();
      }
    } else {
      ctx.strokeStyle = '#8a4a3a';
      ctx.lineWidth = headR * 0.05;
      ctx.beginPath();
      ctx.arc(0, mouthY - headR * 0.04, headR * 0.14, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
    ctx.restore(); /* tete */
    ctx.restore(); /* corps */
  }

  /* Onde de choc : cercle qui balaie l ecran a chaque coupe. */
  function drawShockwave(ctx, si, inScene) {
    var cutA = SCENE_MS / 3;
    var cutB = SCENE_MS / 3 * 2;
    var cutP = Math.min(Math.abs(inScene - cutA), Math.abs(inScene - cutB));
    if (cutP >= 260) return;
    var k = 1 - cutP / 260;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, ' + (0.4 * k).toFixed(3) + ')';
    ctx.lineWidth = 3 + 9 * k;
    ctx.beginPath();
    ctx.arc(WIDTH / 2, HEIGHT * 0.46, WIDTH * (0.18 + 0.85 * (1 - k)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* Lignes de vitesse manga : burst radial au debut de scene et aux coupes. */
  function drawSpeedLines(ctx, si, inScene) {
    var burst = inScene < 420 ? 1 - inScene / 420 : 0;
    var cutA = SCENE_MS / 3;
    var cutB = SCENE_MS / 3 * 2;
    var cutP = Math.min(Math.abs(inScene - cutA), Math.abs(inScene - cutB));
    if (cutP < 140) burst = Math.max(burst, 1 - cutP / 140);
    if (burst <= 0.02) return;
    ctx.save();
    ctx.translate(WIDTH / 2, HEIGHT * 0.42);
    for (var i = 0; i < 22; i++) {
      var an = (i / 22) * Math.PI * 2 + si * 0.7;
      var r0 = WIDTH * 0.40 + WIDTH * 0.04 * Math.sin(inScene / 60 + i * 2.3);
      var len = WIDTH * 0.28 * burst;
      ctx.strokeStyle = 'rgba(10, 14, 22, ' + (0.55 * burst).toFixed(3) + ')';
      ctx.lineWidth = 2 + 6 * burst * (((i % 3) + 1) / 3);
      ctx.beginPath();
      ctx.moveTo(Math.cos(an) * r0, Math.sin(an) * r0 * 1.35);
      ctx.lineTo(Math.cos(an) * (r0 + len), Math.sin(an) * (r0 + len) * 1.35);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* Petales de cerisier : derive en avant-plan, signature anime. */
  function drawSakura(ctx, si, inScene) {
    for (var i = 0; i < 9; i++) {
      var seed = i * 97 + si * 31;
      var speed = 0.05 + ((seed % 7) / 7) * 0.05;
      var px = ((seed % 1000) / 1000) * WIDTH + Math.sin(inScene / 900 + i * 1.7) * 46;
      var py = ((inScene * speed + (seed % 900)) % (HEIGHT + 160)) - 80;
      var r = 4 + (seed % 5);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(inScene / 650 + i * 1.3);
      ctx.fillStyle = 'rgba(255, 178, 194, ' + (0.30 + ((seed % 4) / 4) * 0.22).toFixed(3) + ')';
      ell(ctx, 0, 0, r, r * 0.55);
      ctx.fill();
      ctx.restore();
    }
  }

  /* Camera vivante : balancement organique permanent (jamais fige). */
  function swayX(si, inScene) { return Math.sin(inScene / 820 + si * 1.7) * 5; }
  function swayY(si, inScene) { return Math.cos(inScene / 1140 + si) * 4; }
  function drawShot(ctx, image, si, inScene, prog, zoom, s) {
    var action = sceneAction(s);
    var emotion = sceneEmotion(s);
    var energy = action === 'courir' ? 1 : (action ? 0.55 : 0.25);
    var shake = Math.sin(inScene / 170 + si) * 3 * energy;
    var rotation = emotion === 'peur' ? Math.sin(inScene / 140) * 0.006 : 0;
    var breathing = 1 + energy * 0.015 * Math.sin(inScene / 230 + si);
    ctx.save();
    ctx.translate(swayX(si, inScene) + shake, swayY(si, inScene));
    ctx.rotate(rotation);
    drawCoverMove(ctx, image, camMove(si), prog, (zoom || 1) * 1.04 * breathing);
    ctx.restore();
  }

  /* Plans B (2e keyframe) : coupe + fondu a mi-scene, comme un vrai montage. */
  var motionImages = [];
  function setMotionImages(list) { motionImages = Array.isArray(list) ? list : []; }
  var motion2Images = [];
  function setMotionImages2(list) { motion2Images = Array.isArray(list) ? list : []; }

  /* Personnage IA : 7 poses générées sur écran vert, détourées puis animées. */
  var SPRITE_COUNT = 7;
  function normalizeSpriteList(list) {
    var out = Array.isArray(list) ? list.slice(0, SPRITE_COUNT) : [];
    while (out.length < SPRITE_COUNT) out.push(null);
    return out;
  }
  function emptySpriteCanvases() {
    return [null, null, null, null, null, null, null];
  }
  var spriteImages = normalizeSpriteList([]);
  var spriteCanvases = emptySpriteCanvases();
  function setCharacterSprites(list) {
    spriteImages = normalizeSpriteList(list);
    spriteCanvases = emptySpriteCanvases();
    prepareSprites();
  }
  var companionSpriteImages = normalizeSpriteList([]);
  var companionSpriteCanvases = emptySpriteCanvases();
  function setCompanionSprites(list) {
    companionSpriteImages = normalizeSpriteList(list);
    companionSpriteCanvases = emptySpriteCanvases();
    prepareCompanionSprites();
  }
  function keySprite(img) {
    if (typeof document === 'undefined') return null;
    try {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width || 0;
      c.height = img.naturalHeight || img.height || 0;
      if (!c.width || !c.height) return null;
      var g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      var d = g.getImageData(0, 0, c.width, c.height);
      var px = d.data;
      for (var i = 0; i < px.length; i += 4) {
        var r = px[i], gr = px[i + 1], b = px[i + 2];
        if (gr > 85 && gr - Math.max(r, b) > 38) px[i + 3] = 0;
      }
      /* anti-halo vert + bords doux : seulement les pixels au bord du decoupage */
      var cw2 = c.width, ch2 = c.height;
      var soft = new Uint8ClampedArray(px);
      for (var y2 = 0; y2 < ch2; y2++) {
        for (var x2 = 0; x2 < cw2; x2++) {
          var q = (y2 * cw2 + x2) * 4;
          if (soft[q + 3] === 0) continue;
          var edge = (x2 > 0 && soft[q - 1] === 0) || (x2 < cw2 - 1 && soft[q + 7] === 0) ||
            (y2 > 0 && soft[q - cw2 * 4 + 3] === 0) || (y2 < ch2 - 1 && soft[q + cw2 * 4 + 3] === 0);
          if (!edge) continue;
          var rr = soft[q], gg = soft[q + 1], bb = soft[q + 2];
          var moy = (rr + bb) / 2;
          if (gg > moy + 12) { px[q] = Math.round(rr * 0.92); px[q + 1] = Math.round(moy + 12); px[q + 2] = Math.round(bb * 0.92); }
          if (px[q + 3] > 190) px[q + 3] = 190;
        }
      }
      g.putImageData(d, 0, 0);
      return c;
    } catch (eK) { return null; }
  }
  function prepareSpriteSet(images, canvases) {
    for (var i = 0; i < images.length; i++) {
      (function (idx) {
        var im = images[idx];
        if (!im || canvases[idx]) return;
        if (im.complete && im.naturalWidth > 8) canvases[idx] = keySprite(im);
        else {
          var on = function () { canvases[idx] = keySprite(im); im.removeEventListener('load', on); };
          im.addEventListener('load', on);
        }
      })(i);
    }
  }
  function prepareSprites() { prepareSpriteSet(spriteImages, spriteCanvases); }
  function prepareCompanionSprites() { prepareSpriteSet(companionSpriteImages, companionSpriteCanvases); }
  function spritesReady(companion) {
    var canvases = companion ? companionSpriteCanvases : spriteCanvases;
    var indexes = artKey === 'salade2fruit' ? [0, 1, 3, 5] : [0, 1, 2, 3, 4, 5, 6];
    for (var i = 0; i < indexes.length; i++) {
      var canvas = canvases[indexes[i]];
      if (!canvas || !canvas.width || !canvas.height) return false;
    }
    return true;
  }

  function castForProject(project, scene) {
    var hero = (project && project.hero) || heroKey;
    var cast = project && Array.isArray(project.cast) ? project.cast : (scene && Array.isArray(scene.cast) ? scene.cast : null);
    var fallback = [
      { speaker: 'hero', name: 'Akira', hero: hero },
      { speaker: 'companion', name: 'Lina', hero: 'heroine' }
    ];
    if (global.PrismVideoStory && typeof global.PrismVideoStory.castForHero === 'function') fallback = global.PrismVideoStory.castForHero(hero);
    if (global.PrismVideoStory && typeof global.PrismVideoStory.normalizeCast === 'function') return global.PrismVideoStory.normalizeCast(cast, fallback);
    var source = Array.isArray(cast) ? cast : [];
    return [0, 1].map(function (index) {
      var candidate = source[index];
      var member = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate : {};
      var base = fallback[index];
      return Object.assign({}, base, member, {
        speaker: index === 0 ? 'hero' : 'companion',
        name: member.name || base.name,
        hero: member.hero || member.key || base.hero || base.key
      });
    });
  }

  function dialogueLinesFor(project, scene) {
    var cast = castForProject(project, scene);
    var source = scene && scene.dialogue;
    if (global.PrismVideoStory && typeof global.PrismVideoStory.normalizeDialogue === 'function') {
      source = global.PrismVideoStory.normalizeDialogue(source, { cast: cast, hero: (project && project.hero) || heroKey });
    } else if (Array.isArray(source)) {
      source = source.map(function (line, index) {
        var item = typeof line === 'string' ? { text: line } : (line || {});
        var speaker = item.speaker === 'companion' || index === 1 ? 'companion' : 'hero';
        return { speaker: speaker, name: cast[speaker === 'companion' ? 1 : 0].name, text: item.text || item.say || '' };
      });
    }
    if (!Array.isArray(source)) source = [];
    source = source.map(function (line) {
      if (!line || line.delivery || !scene || !scene.delivery) return line;
      var copy = Object.assign({}, line);
      copy.delivery = scene.delivery;
      return copy;
    });
    source = source.filter(function (line) { return line && String(line.text || '').trim(); });
    if (!source.length && scene && scene.say) source = [{ speaker: 'hero', name: cast[0].name, text: scene.say }];
    return source;
  }

  function dialogueWeight(line, scene) {
    var text = String(line && line.text || '');
    var weight = Math.max(3, text.split(/\s+/).filter(Boolean).length);
    if (scene && scene.delivery && scene.delivery.naturalTiming) {
      if (/[.!?…]/.test(text)) weight += 1;
      if (/[,;:—]/.test(text)) weight += 0.5;
    }
    return weight;
  }

  function dialogueTiming(project, scene, inScene, sceneMs) {
    var lines = dialogueLinesFor(project, scene);
    if (!lines.length) return null;
    var weights = [];
    var totalWeight = 0;
    for (var w = 0; w < lines.length; w++) {
      var weight = dialogueWeight(lines[w], scene);
      weights.push(weight);
      totalWeight += weight;
    }
    var starts = [];
    var durations = [];
    var cursor = 0;
    for (var d = 0; d < lines.length; d++) {
      var duration = sceneMs * weights[d] / totalWeight;
      starts.push(cursor);
      durations.push(duration);
      cursor += duration;
    }
    var index = lines.length - 1;
    for (var i = 0; i < lines.length; i++) {
      if (inScene < starts[i] + durations[i] || i === lines.length - 1) { index = i; break; }
    }
    return {
      lines: lines,
      line: lines[index],
      index: index,
      lineMs: durations[index],
      localMs: Math.max(0, inScene - starts[index]),
      starts: starts,
      durations: durations,
      text: lines[index].text,
      speaker: lines[index].speaker
    };
  }

  function cinemaShot(project, scene, si, inScene, sceneMs) {
    var timing = dialogueTiming(project, scene, inScene, sceneMs);
    var phase = timing ? timing.localMs / Math.max(1, timing.lineMs) : (inScene % 2400) / 2400;
    var wide = timing ? phase < 0.26 : si % 2 === 0;
    var speaker = timing ? timing.speaker : (si % 2 ? 'companion' : 'hero');
    return {
      wide: wide,
      speaker: speaker,
      phase: phase,
      timing: timing,
      focusX: speaker === 'companion' ? WIDTH * 0.73 : WIDTH * 0.27,
      focusY: HEIGHT * 0.47,
      zoom: wide ? 1.025 : 1.28
    };
  }

  function applyCinemaCamera(ctx, shot, inScene) {
    var zoom = shot.zoom + (shot.wide ? 0 : shot.phase * 0.035);
    var driftX = Math.sin(inScene / 620) * (shot.wide ? 3 : 6);
    var driftY = Math.cos(inScene / 730) * 3;
    ctx.translate(WIDTH / 2 + driftX, HEIGHT * 0.46 + driftY);
    ctx.scale(zoom, zoom);
    ctx.translate(-(shot.wide ? WIDTH / 2 : shot.focusX), -shot.focusY);
  }

  function drawReactionBubble(ctx, x, y, scene) {
    var emotion = sceneEmotion(scene);
    var icon = emotion === 'peur' ? '!' : (emotion === 'wow' ? '?' : (emotion === 'hype' ? '♪' : '…'));
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.arc(x, y, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#24202e';
    ctx.font = '900 28px ' + FONT_STACK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, x, y + 1);
    ctx.restore();
  }

  function drawActorTag(ctx, name, x, y, active) {
    var label = String(name || '').toUpperCase();
    ctx.save();
    ctx.font = '800 22px ' + FONT_STACK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var width = ctx.measureText(label).width + 30;
    ctx.fillStyle = active ? 'rgba(255,214,10,0.94)' : 'rgba(8,12,22,0.68)';
    ctx.fillRect(x - width / 2, y - 19, width, 38);
    ctx.fillStyle = active ? '#17130a' : '#ffffff';
    ctx.fillText(label, x, y + 1);
    ctx.restore();
  }

  function drawDialogueCast(ctx, project, si, inScene, sceneMs, scene, shot) {
    var cast = castForProject(project, scene);
    shot = shot || cinemaShot(project, scene, si, inScene, sceneMs);
    var timing = shot.timing || dialogueTiming(project, scene, inScene, sceneMs);
    for (var i = 0; i < cast.length; i++) {
      var actor = cast[i] || {};
      var active = timing ? timing.line.speaker === actor.speaker : i === 0;
      if (!shot.wide && !active) continue;
      var x = cast.length > 1 ? WIDTH * (i === 0 ? 0.27 : 0.73) : WIDTH * 0.5;
      x += Math.sin(inScene / 730 + i * 2.1) * WIDTH * 0.012;
      var actorTime = active && timing ? timing.localMs : inScene;
      drawCharacter(ctx, si + i * 1.37, actorTime, scene, {
        hero: actor.hero || (i === 0 ? heroKey : 'citron'),
        spriteSet: i === 1 ? 'companion' : 'hero',
        cx: x,
        feetY: HEIGHT * 0.72,
        scale: artKey === 'salade2fruit' ? (shot.wide ? 0.31 : 0.40) : (shot.wide ? 0.25 : 0.34),
        duration: timing ? timing.lineMs : sceneMs,
        text: active && timing ? timing.line.text : '',
        speaking: active,
        allowSprites: true,
        blinkOffset: i * 730,
        lookX: shot.wide && !active ? (i === 0 ? 1 : -1) * 8 : 0
      });
      drawActorTag(ctx, actor.name, x, shot.wide ? HEIGHT * 0.77 : HEIGHT * 0.84, active);
      if (shot.wide && !active) drawReactionBubble(ctx, x + (i === 0 ? -1 : 1) * WIDTH * 0.09, HEIGHT * 0.59, scene);
    }
    return timing;
  }

  function drawFrame(ctx, project, tMs, images) {
    var scenes = sceneList(project);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (!scenes.length) { ctx.restore(); return; }
    var t = Math.max(0, Math.min(tMs, totalDuration(project) - 1));
    var si = sceneAt(project, t);
    var s = scenes[si] || {};
    var timing = sceneTiming(project, si, t);
    var sceneMs = timing.duration;
    var inScene = timing.inScene;
    var prog = timing.progress;
    s._sceneMs = sceneMs;
    s._inScene = inScene;
    var cinema = cinemaShot(project, s, si, inScene, sceneMs);
    ctx.save();
    applyCinemaCamera(ctx, cinema, inScene);

    /* Secousse de camera a chaque coupe, facon impact anime. */
    var cutA = sceneMs / 3;
    var cutB = sceneMs / 3 * 2;
    var cutDist = Math.min(Math.abs(inScene - cutA), Math.abs(inScene - cutB));
    var shake = cutDist < 150 ? 1 - cutDist / 150 : 0;
    if (shake > 0.01) {
      ctx.translate(Math.sin(inScene / 21) * 7 * shake, Math.cos(inScene / 17) * 5 * shake);
    }
    /* Hit-stop anime : le temps se gele 70 ms sur la frame d impact. */
    if (inScene >= cutA && inScene < cutA + 70) inScene = cutA;
    else if (inScene >= cutB && inScene < cutB + 70) inScene = cutB;

    var img = images && images[si];
    var aiBackgrounds = !!(project && project.aiBackgrounds === true);
    var hasImg = aiBackgrounds && !!(img && img.complete && img.naturalWidth > 8);
    var inTrans = si > 0 && inScene < TRANS_MS;
    if (inTrans) {
      if (scenes[si - 1]) scenes[si - 1]._inScene = inScene;
      var prevImg = images ? images[si - 1] : null;
      if (aiBackgrounds && prevImg && prevImg.complete && prevImg.naturalWidth > 8) drawShot(ctx, prevImg, si - 1, inScene, 1, 1);
      else { drawSceneBackdrop(ctx, si - 1, scenes[si - 1]); }
      ctx.globalAlpha = Math.min(1, inScene / TRANS_MS);
    }
    var punch = 1 + 0.06 * Math.pow(1 - Math.min(1, inScene / 350), 2);
    if (hasImg) {
      var motion = motionImages && motionImages[si];
      var motionReady = motion && motion.complete && motion.naturalWidth > 8;
      var motion2 = motion2Images && motion2Images[si];
      var motion2Ready = motion2 && motion2.complete && motion2.naturalWidth > 8;
      var frame = img;
      if (motion2Ready && inScene >= cutB) frame = motion2;
      else if (motionReady && inScene >= cutA) frame = motion;
      var impact = (motionReady || motion2Ready) && cutDist < 90 ? 1 - cutDist / 90 : 0;
      drawShot(ctx, frame, si, inScene, prog, punch * (1 + 0.07 * impact), s);
      if (impact > 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.5 * impact).toFixed(3) + ')';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
      }
    } else {
      drawSceneBackdrop(ctx, si, s);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(10, 14, 22, ' + (hasImg ? '0.10' : '0.22') + ')';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawGrade(ctx);
    drawVignette(ctx, hasImg);
    drawGrain(ctx, t, hasImg);
    drawParticles(ctx, si, inScene);
    drawLightSweep(ctx, inScene);
    drawShockwave(ctx, si, inScene);
    drawSpeedLines(ctx, si, inScene);

    var imageHasCast = hasImg && project.art !== 'salade2fruit' && project.animationIA !== true;
    var dialogue = imageHasCast ? dialogueTiming(project, s, inScene, sceneMs) : drawDialogueCast(ctx, project, si, inScene, sceneMs, s, cinema);
    ctx.restore();
    drawProgress(ctx, project, si, prog);
    drawTitle(ctx, project);
    drawBigText(ctx, s.text, inScene);
    if (dialogue) drawSubtitles(ctx, dialogue.text, dialogue.localMs, dialogue.lineMs);
    else drawSubtitles(ctx, s.say, inScene, sceneMs);

    if (si === 0 && inScene < FADE_MS) {
      ctx.fillStyle = 'rgba(0,0,0,' + (1 - inScene / FADE_MS).toFixed(3) + ')';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    ctx.restore();
  }

  function play(canvas, project, images, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var total = totalDuration(project);
    var start = null;
    var lastScene = -1;
    var stopped = false;
    var done = false;
    var deadline = null;
    function finish() {
      if (stopped || done) return;
      done = true;
      if (deadline) clearTimeout(deadline);
      try { drawFrame(ctx, project, Math.max(0, total - 1), images); } catch (eFinishDraw) {}
      if (opts.onProgress) { try { opts.onProgress(100); } catch (eFinishProgress) {} }
      if (opts.onDone) { try { opts.onDone(); } catch (eFinishDone) {} }
    }
    function frame(now) {
      if (stopped || done) return;
      try {
        if (start === null) start = now;
        var t = now - start;
        if (t >= total) {
          finish();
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
      } catch (eFrame) { finish(); }
    }
    deadline = setTimeout(finish, total + 100);
    requestAnimationFrame(frame);
    return function stop() {
      stopped = true;
      if (deadline) clearTimeout(deadline);
    };
  }

  function pickMime(preferred) {
    if (typeof MediaRecorder === 'undefined') return '';
    var cands = preferred === 'mp4'
      ? ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      : ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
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
      try { stream = canvas.captureStream(60); } catch (eCap) {
        try { stream = canvas.captureStream(30); } catch (eCap2) { reject(eCap2); return; }
      }
      if (opts.audioTrack) { try { stream.addTrack(opts.audioTrack); } catch (eTrack) {} }
      var mime = pickMime(opts.preferMp4 ? 'mp4' : '');
      var rec = null;
      try {
        rec = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 16000000 }) : new MediaRecorder(stream);
      } catch (eRec) {
        try { rec = new MediaRecorder(stream); } catch (e2) { releaseStream(); reject(e2); return; }
      }
      var chunks = [];
      var finishTimer = null;
      var deadline = null;
      var finished = false;
      var stopPlayback = null;
      var streamReleased = false;
      function output() {
        var type = (rec.mimeType || mime || 'video/webm').split(';')[0];
        return new Blob(chunks, { type: type });
      }
      function clearTimers() {
        if (finishTimer) clearTimeout(finishTimer);
        if (deadline) clearTimeout(deadline);
        finishTimer = null;
        deadline = null;
      }
      function stopPlaybackNow() {
        if (!stopPlayback) return;
        try { stopPlayback(); } catch (ePlaybackStop) {}
        stopPlayback = null;
      }
      function releaseStream() {
        if (streamReleased) return;
        streamReleased = true;
        stopPlaybackNow();
        if (!stream || typeof stream.getTracks !== 'function') return;
        var tracks = stream.getTracks();
        for (var i = 0; i < tracks.length; i++) {
          try { tracks[i].stop(); } catch (eTrackStop) {}
        }
      }
      function finish() {
        if (finished) return;
        finished = true;
        clearTimers();
        stopPlaybackNow();
        try { rec.stop(); } catch (eStop) { releaseStream(); resolve(output()); }
      }
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        clearTimers();
        releaseStream();
        resolve(output());
      };
      rec.onerror = function () {
        clearTimers();
        releaseStream();
        reject(new Error('record'));
      };
      try {
        rec.start(250);
        if (opts.onStart) { try { opts.onStart(); } catch (eStart2) {} }
        deadline = setTimeout(finish, totalDuration(project) + 350);
        stopPlayback = play(canvas, project, images, {
          onScene: opts.onScene,
          onProgress: opts.onProgress,
          onDone: function () {
            if (finishTimer) clearTimeout(finishTimer);
            finishTimer = setTimeout(finish, 350);
          }
        });
      } catch (eRecordStart) {
        clearTimers();
        releaseStream();
        reject(eRecordStart);
      }
    });
  }

  function whenLoaded(images, timeoutMs) {
    var list = Array.isArray(images) ? images : [];
    var budget = Number(timeoutMs) || 8000;
    return new Promise(function (resolve) {
      var left = list.length;
      if (!left) { resolve(); return; }
      var done = false;
      function settle() { if (!done) { done = true; resolve(); } }
      var timer = setTimeout(settle, budget);
      function one() { left--; if (left <= 0) { clearTimeout(timer); settle(); } }
      for (var i = 0; i < list.length; i++) {
        var im = list[i];
        if (!im) { one(); continue; }
        if (im.complete) { one(); continue; }
        im.addEventListener('load', one);
        im.addEventListener('error', one);
      }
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
    drawSceneBackdrop: drawSceneBackdrop,
    setMotionImages: setMotionImages,
    setMotionImages2: setMotionImages2,
    setCharacterSprites: setCharacterSprites,
    setCompanionSprites: setCompanionSprites,
    spritesReady: spritesReady,
    setHeroKey: setHeroKey,
    setArtKey: setArtKey,
    fruitColors: fruitColors,
    shadowColors: shadowColors,
    SHADOW_THEMES: SHADOW_THEMES,
    drawCharacter: drawCharacter,
    visemeForWord: visemeForWord,
    castForProject: castForProject,
    dialogueLinesFor: dialogueLinesFor,
    dialogueWeight: dialogueWeight,
    dialogueTiming: dialogueTiming,
    cinemaShot: cinemaShot,
    applyCinemaCamera: applyCinemaCamera,
    drawDialogueCast: drawDialogueCast,
    HL_COLOR: HL_COLOR,
    normalizeSceneDurations: normalizeSceneDurations,
    totalDuration: totalDuration,
    sceneDuration: sceneDuration,
    sceneStart: sceneStart,
    sceneTiming: sceneTiming,
    sceneAt: sceneAt,
    markedWords: markedWords,
    wrapLines: wrapLines,
    drawFrame: drawFrame,
    drawSubtitles: drawSubtitles,
    play: play,
    record: record,
    whenLoaded: whenLoaded,
    pickMime: pickMime,
    loadImages: loadImages
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideos = api;
})(typeof window !== 'undefined' ? window : globalThis);
