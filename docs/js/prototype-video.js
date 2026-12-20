(function (global) {
  'use strict';

  var WIDTH = 720;
  var HEIGHT = 1280;
  var CHARACTER = 'Akira, homme humanoïde de 20 ans, corps musclé aux proportions humaines, peau dorée chaleureuse, cheveux vert foncé en pics pointus façon couronne de feuilles, grands yeux bruns expressifs, sourcils épais, T-shirt blanc légèrement lavande, pantalon noir ample, baskets blanches, chaîne en or épaisse, boucle d oreille, expression confiante et charismatique. Rendu 3D semi-réaliste de film d animation, visage naturel, pas une grosse tête cartoon, pas un fruit rond.';
  var SETTING = 'Club de danse nocturne immersif, lumières magenta, cyan et orange, bokeh cinématographique, profondeur de champ, ambiance musicale intense.';
  var SCENES = [
    {
      text: 'AKIRA A UN *SECRET*',
      say: 'Ce danseur exceptionnel cache un passé terrible.',
      img: 'Akira se tient au centre du club, regard intense vers la caméra, expression mystérieuse, gros plan cinématographique.',
      motion: 'Akira avance d un pas vers la caméra, regard toujours intense, même visage et même tenue.'
    },
    {
      text: 'IL REJOINTE LE *CLUB*',
      say: 'Dans ce club exigeant, il doit prouver sa valeur.',
      img: 'Akira danse au milieu des autres danseurs, corps musclé en mouvement, expression déterminée, plan vertical dynamique.',
      motion: 'Akira exécute une figure de danse plus ample, bras ouverts, expression concentrée, même décor et même personnage.'
    },
    {
      text: 'SA MÈRE EST LIÉE AU *DRAME*',
      say: 'Un événement tragique relie sa mère à ce club.',
      img: 'Akira découvre une photo ancienne dans le club, visage choqué, lumière dramatique, gros plan sur son expression.',
      motion: 'Akira recule brusquement en regardant la photo, expression de choc, même photo et même décor.'
    },
    {
      text: 'IL DOIT *GAGNER*',
      say: 'Pour les championnats du monde, Akira doit choisir entre danser ou fuir.',
      img: 'Akira se prépare sur la scène des championnats du monde, poing serré, expression déterminée, lumière spectaculaire.',
      motion: 'Akira avance vers le projecteur principal, determine, prêt à danser, même scène et même personnage.'
    }
  ];
  var DURATIONS = [1800, 4400, 4400, 4400];

  function sceneDurations() { return DURATIONS.slice(); }
  function totalDuration() {
    var total = 0;
    for (var i = 0; i < DURATIONS.length; i++) total += DURATIONS[i];
    return total;
  }
  function sceneAt(tMs) {
    var cursor = 0;
    var t = Math.max(0, Number(tMs) || 0);
    for (var i = 0; i < DURATIONS.length; i++) {
      if (t < cursor + DURATIONS[i] || i === DURATIONS.length - 1) return i;
      cursor += DURATIONS[i];
    }
    return DURATIONS.length - 1;
  }
  function sceneTiming(tMs) {
    var index = sceneAt(tMs);
    var start = 0;
    for (var i = 0; i < index; i++) start += DURATIONS[i];
    var inScene = Math.max(0, Math.min(DURATIONS[index], (Number(tMs) || 0) - start));
    return { index: index, start: start, duration: DURATIONS[index], inScene: inScene, progress: inScene / DURATIONS[index] };
  }
  function ease(x) {
    x = Math.max(0, Math.min(1, x));
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
  function buildPrompt(index, keyframe) {
    var scene = SCENES[index] || SCENES[0];
    var action = keyframe ? 'MÊME PLAN, MÊME PERSONNAGE, MÊME DÉCOR : ' + scene.motion : scene.img;
    return CHARACTER + ' ' + SETTING + ' ' + action + ' Image verticale 9:16, éclairage cinématographique, détails réalistes, aucun texte, aucun logo.';
  }

  function markedWords(text) {
    var out = [];
    var parts = String(text || '').split(/(\*[^*]+\*)/g);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      var highlighted = part.charAt(0) === '*' && part.charAt(part.length - 1) === '*';
      var clean = highlighted ? part.slice(1, -1) : part;
      var split = clean.split(/\s+/).filter(Boolean);
      for (var j = 0; j < split.length; j++) out.push({ text: split[j], highlighted: highlighted });
    }
    return out;
  }
  function layoutWords(ctx, words, maxWidth, font) {
    ctx.font = font;
    var space = ctx.measureText(' ').width;
    var lines = [];
    var line = [];
    var width = 0;
    for (var i = 0; i < words.length; i++) {
      var wordWidth = ctx.measureText(words[i].text).width;
      var add = line.length ? space + wordWidth : wordWidth;
      if (width + add > maxWidth && line.length) {
        lines.push(line);
        line = [words[i]];
        width = wordWidth;
      } else {
        line.push(words[i]);
        width += add;
      }
    }
    if (line.length) lines.push(line);
    return { lines: lines, space: space };
  }
  function drawTextBlock(ctx, text, y, font, maxWidth, lineHeight, baseSize) {
    var layout = layoutWords(ctx, markedWords(text), maxWidth, font);
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, baseSize * 0.14);
    ctx.strokeStyle = 'rgba(0,0,0,0.88)';
    for (var i = 0; i < layout.lines.length; i++) {
      var line = layout.lines[i];
      var widths = [];
      var total = 0;
      for (var j = 0; j < line.length; j++) {
        var width = ctx.measureText(line[j].text).width;
        widths.push(width);
        total += width + (j ? layout.space : 0);
      }
      var x = WIDTH / 2 - total / 2;
      var lineY = y + i * lineHeight;
      for (var k = 0; k < line.length; k++) {
        ctx.strokeText(line[k].text, x, lineY);
        ctx.fillStyle = line[k].highlighted ? '#ffd60a' : '#ffffff';
        ctx.fillText(line[k].text, x, lineY);
        x += widths[k] + layout.space;
      }
    }
  }
  function drawBackground(ctx, tMs, sceneIndex) {
    var gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    gradient.addColorStop(0, '#17132f');
    gradient.addColorStop(0.55, '#29213f');
    gradient.addColorStop(1, '#0c1020');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    var colors = ['#ff3ea5', '#38d9ff', '#ffb43c', '#8b5cff'];
    for (var i = 0; i < 12; i++) {
      var x = ((i * 149 + sceneIndex * 71 + tMs * 0.012 * (1 + i % 3)) % (WIDTH + 180)) - 90;
      var y = 170 + ((i * 83 + sceneIndex * 47) % 720);
      var radius = 24 + (i % 4) * 15;
      if (typeof ctx.createRadialGradient === 'function') {
        var glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
        glow.addColorStop(0, colors[i % colors.length] + '88');
        glow.addColorStop(1, colors[i % colors.length] + '00');
        ctx.fillStyle = glow;
      } else {
        ctx.fillStyle = colors[i % colors.length] + '33';
      }
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function imageReady(img) {
    return !!(img && img.complete && img.naturalWidth > 8 && img.naturalHeight > 8);
  }
  function drawCover(ctx, img, timing, sceneIndex, alpha) {
    var iw = img.naturalWidth;
    var ih = img.naturalHeight;
    var e = ease(timing.progress);
    var zoom = 1.04 + e * 0.08;
    var scale = Math.max(WIDTH / iw, HEIGHT / ih) * zoom;
    var dw = iw * scale;
    var dh = ih * scale;
    var driftX = (sceneIndex % 2 ? 1 : -1) * 18 * e;
    var driftY = -12 * e;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (WIDTH - dw) / 2 + driftX, (HEIGHT - dh) / 2 + driftY, dw, dh);
    ctx.restore();
  }
  function drawSceneImages(ctx, set, timing, sceneIndex) {
    var first = set && set[0];
    var second = set && set[1];
    var firstReady = imageReady(first);
    var secondReady = imageReady(second);
    if (firstReady) drawCover(ctx, first, timing, sceneIndex, 1);
    if (secondReady) {
      if (!firstReady) {
        drawCover(ctx, second, timing, sceneIndex, 1);
      } else {
        var mix = timing.progress < 0.42 ? 0 : (timing.progress > 0.58 ? 1 : (timing.progress - 0.42) / 0.16);
        if (mix > 0) drawCover(ctx, second, timing, sceneIndex, mix);
      }
    } else if (!firstReady) {
      ctx.fillStyle = 'rgba(8,10,20,0.42)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.font = '700 28px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('GÉNÉRATION DE LA SCÈNE IA', WIDTH / 2, HEIGHT * 0.52);
    }
  }
  function drawFrame(ctx, tMs, images) {
    var timing = sceneTiming(tMs);
    var scene = SCENES[timing.index];
    drawBackground(ctx, tMs, timing.index);
    drawSceneImages(ctx, images && images[timing.index], timing, timing.index);
    var top = ctx.createLinearGradient(0, 0, 0, 250);
    top.addColorStop(0, 'rgba(5,7,18,0.76)');
    top.addColorStop(1, 'rgba(5,7,18,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, WIDTH, 250);
    var bottom = ctx.createLinearGradient(0, 1010, 0, HEIGHT);
    bottom.addColorStop(0, 'rgba(5,7,18,0)');
    bottom.addColorStop(1, 'rgba(5,7,18,0.82)');
    ctx.fillStyle = bottom;
    ctx.fillRect(0, 1010, WIDTH, 270);
    ctx.font = '800 25px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('AKIRA LE DANSEUR', WIDTH / 2, 70);
    drawTextBlock(ctx, scene.text, 145, '900 52px "Segoe UI", Arial, sans-serif', 630, 60, 52);
    drawTextBlock(ctx, scene.say, 1100, '700 30px "Segoe UI", Arial, sans-serif', 630, 40, 30);
    var pad = 22;
    var gap = 8;
    var segment = (WIDTH - pad * 2 - gap * 3) / 4;
    for (var i = 0; i < 4; i++) {
      ctx.fillStyle = i < timing.index ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.28)';
      ctx.fillRect(pad + i * (segment + gap), 24, segment, 7);
      if (i === timing.index) {
        ctx.fillStyle = '#ffd60a';
        ctx.fillRect(pad + i * (segment + gap), 24, segment * timing.progress, 7);
      }
    }
    if (timing.index === 0 && timing.inScene < 220) {
      ctx.fillStyle = 'rgba(0,0,0,' + (1 - timing.inScene / 220).toFixed(3) + ')';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }
  function createPlayer(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var start = null;
    var currentScene = -1;
    var frameId = null;
    var playing = false;
    function frame(now) {
      if (!playing) return;
      if (start === null) start = now;
      var t = now - start;
      if (t >= totalDuration()) {
        drawFrame(ctx, totalDuration() - 1, opts.images || []);
        playing = false;
        frameId = null;
        if (opts.onDone) opts.onDone();
        return;
      }
      var timing = sceneTiming(t);
      if (timing.index !== currentScene) {
        currentScene = timing.index;
        if (opts.onScene) opts.onScene(timing);
      }
      drawFrame(ctx, t, opts.images || []);
      if (opts.onProgress) opts.onProgress(Math.round(t / totalDuration() * 100));
      frameId = requestAnimationFrame(frame);
    }
    function play() {
      if (playing) return false;
      playing = true;
      start = null;
      currentScene = -1;
      if (opts.onPlay) opts.onPlay();
      frameId = requestAnimationFrame(frame);
      return true;
    }
    function pause() {
      playing = false;
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
      if (opts.onPause) opts.onPause();
    }
    function restart() {
      pause();
      return play();
    }
    function isPlaying() { return playing; }
    return { play: play, pause: pause, restart: restart, isPlaying: isPlaying };
  }

  var api = {
    WIDTH: WIDTH,
    HEIGHT: HEIGHT,
    CHARACTER: CHARACTER,
    SETTING: SETTING,
    SCENES: SCENES,
    DURATIONS: DURATIONS,
    sceneDurations: sceneDurations,
    totalDuration: totalDuration,
    sceneAt: sceneAt,
    sceneTiming: sceneTiming,
    ease: ease,
    buildPrompt: buildPrompt,
    markedWords: markedWords,
    drawFrame: drawFrame,
    createPlayer: createPlayer
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoPrototype = api;
})(typeof window !== 'undefined' ? window : globalThis);
