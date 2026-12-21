(function (global) {
  'use strict';

  var WIDTH = 720;
  var HEIGHT = 1280;
  var SCENE_MS = 4200;
  var FONT = '"Segoe UI", Roboto, Arial, sans-serif';
  var YELLOW = '#ffd60a';
  var heroKey = 'akira';
  var artKey = 'salade2fruit';
  var motionImages = [];
  var motion2Images = [];
  var characterSprites = [];

  var THEMES = {
    akira: { skin: '#d9a04e', skinHi: '#f2c14e', hair: '#2f6b3a', hairHi: '#4f8a4c', shirt: '#f4f4f0', coat: '#f4f4f0', pants: '#202733', shoe: '#f2f2ed', accent: '#ffd60a', style: 'short' },
    heros: { skin: '#d5a07b', skinHi: '#efc09c', hair: '#4a2f22', hairHi: '#6b4633', shirt: '#f4f4f0', coat: '#203b63', pants: '#26364c', shoe: '#f5f5f2', accent: '#ffd60a', style: 'short' },
    heroine: { skin: '#e2b49a', skinHi: '#f4cfb5', hair: '#211b2c', hairHi: '#49354f', shirt: '#f7d8e5', coat: '#7b3155', pants: '#25232e', shoe: '#f4f4f0', accent: '#ff8fc7', style: 'long' },
    garcon: { skin: '#d5a07b', skinHi: '#efc09c', hair: '#4a2f22', hairHi: '#6b4633', shirt: '#f4f4f0', coat: '#203b63', pants: '#26364c', shoe: '#f5f5f2', accent: '#ffd60a', style: 'short' },
    fraise: { skin: '#ff8b91', skinHi: '#ffc0c3', hair: '#b83b45', hairHi: '#e56b72', shirt: '#fff7f2', coat: '#d94b58', pants: '#a92f3d', shoe: '#fff7f2', accent: '#ffd60a', style: 'fruit' },
    mangue: { skin: '#f5bd54', skinHi: '#ffdb85', hair: '#6b4a2c', hairHi: '#96703e', shirt: '#fff7e8', coat: '#e5a83b', pants: '#29415d', shoe: '#fff7e8', accent: '#ffd60a', style: 'fruit' },
    pasteque: { skin: '#83c96b', skinHi: '#b4e69b', hair: '#285c38', hairHi: '#438c50', shirt: '#f4fff1', coat: '#4b9b5d', pants: '#f4f4f0', shoe: '#f4f4f0', accent: '#ffd60a', style: 'fruit' },
    avocat: { skin: '#b5d77c', skinHi: '#d5eba9', hair: '#4e6b32', hairHi: '#74934a', shirt: '#f7f4e8', coat: '#6b9143', pants: '#355c38', shoe: '#f7f4e8', accent: '#ffd60a', style: 'fruit' },
    citron: { skin: '#f5d95e', skinHi: '#fff0a0', hair: '#4b8b45', hairHi: '#72ad5b', shirt: '#fffdf0', coat: '#e6bd35', pants: '#3b6fa0', shoe: '#fffdf0', accent: '#ffd60a', style: 'fruit' },
    darel: { skin: '#9b6244', skinHi: '#bd8060', hair: '#171210', hairHi: '#34251f', shirt: '#17191d', coat: '#111317', pants: '#101216', shoe: '#090a0c', accent: '#ff4768', style: 'afro' },
    lina: { skin: '#e8c5ae', skinHi: '#f4d7c2', hair: '#17151a', hairHi: '#39343e', shirt: '#17191f', coat: '#20242c', pants: '#31506c', shoe: '#20242b', accent: '#8effbb', style: 'ponytail' },
    romane: { skin: '#f0d7c6', skinHi: '#f8e4d5', hair: '#c7ad63', hairHi: '#f3d982', shirt: '#17191b', coat: '#24232b', pants: '#111214', shoe: '#08090a', accent: '#c08cff', style: 'bun' },
    thomas: { skin: '#f0d7c6', skinHi: '#f8e4d5', hair: '#3d2f26', hairHi: '#5a463a', shirt: '#151420', coat: '#26233a', pants: '#121119', shoe: '#0a090e', accent: '#9d7bff', style: 'cap' },
    emilie: { skin: '#f0d7c6', skinHi: '#f8e4d5', hair: '#241d18', hairHi: '#3a2f26', shirt: '#1a1c22', coat: '#23262e', pants: '#17181d', shoe: '#0c0d10', accent: '#9fb4d8', style: 'hat' },
    adrien: { skin: '#eed4c4', skinHi: '#f7e1d3', hair: '#20181c', hairHi: '#39282e', shirt: '#181024', coat: '#31244a', pants: '#1c1428', shoe: '#0e0a14', accent: '#ff8c3a', style: 'wild' }
  };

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
      var base = Math.floor(total / count);
      var remainder = total % count;
      var short = [];
      for (var i = 0; i < count; i++) short.push(base + (i < remainder ? 1 : 0));
      return short;
    }
    var hook = Math.max(2400, Math.min(3600, Math.round(total * 0.18)));
    var remaining = total - hook;
    var step = Math.floor(remaining / (count - 1));
    var durations = [hook];
    for (var j = 1; j < count; j++) durations.push(j === count - 1 ? remaining - step * (count - 2) : step);
    return durations;
  }

  function normalizeSceneDurations(project) {
    var scenes = sceneList(project);
    var source = project && (project.sceneDurations || project.durations);
    var matches = Array.isArray(source) && source.length === scenes.length;
    var requested = requestedDuration(project);
    var durations = [];
    var sum = 0;
    var valid = matches;
    for (var i = 0; i < scenes.length; i++) {
      var value = matches ? Number(source[i]) : 0;
      if (!isFinite(value) || value < 1000) valid = false;
      durations.push(isFinite(value) && value > 0 ? Math.round(value) : 0);
      sum += isFinite(value) && value > 0 ? Math.round(value) : 0;
    }
    if (requested && (!valid || sum !== requested)) return distributeDuration(requested, scenes.length);
    return durations.map(function (value) { return value >= 1000 ? value : SCENE_MS; });
  }

  function sceneDuration(project, index) {
    var value = Number(normalizeSceneDurations(project)[index]);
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
    var scenes = sceneList(project);
    if (!scenes.length) return -1;
    var cursor = 0;
    for (var i = 0; i < scenes.length; i++) {
      var duration = sceneDuration(project, i);
      if (tMs < cursor + duration || i === scenes.length - 1) return i;
      cursor += duration;
    }
    return scenes.length - 1;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function norm(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function ellipse(ctx, x, y, rx, ry) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, rx), 0, Math.PI * 2);
    ctx.restore();
  }

  function roundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function line(ctx, x1, y1, x2, y2, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function joint(ctx, x, y, length, angle, width, color) {
    var x2 = x + Math.sin(angle) * length;
    var y2 = y + Math.cos(angle) * length;
    line(ctx, x, y, x2, y2, width, color);
    return { x: x2, y: y2 };
  }

  function gradient(ctx, x0, y0, x1, y1, stops) {
    var g = typeof ctx.createLinearGradient === 'function' ? ctx.createLinearGradient(x0, y0, x1, y1) : null;
    if (!g) return stops[0][1];
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }

  function radialGradient(ctx, x0, y0, r0, x1, y1, r1, stops) {
    if (typeof ctx.createRadialGradient !== 'function') return stops[0][1];
    var g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }

  function themeFor(key) {
    return THEMES[key] || THEMES[heroKey] || THEMES.akira;
  }

  function setHeroKey(key) {
    heroKey = THEMES[key] ? key : 'akira';
  }

  function setArtKey(key) {
    artKey = ['salade2fruit', 'hyper3d', 'manga', 'anime3d', 'bd'].indexOf(key) !== -1 ? key : 'salade2fruit';
  }

  function fruitColors(key) {
    return THEMES[key] && THEMES[key].style === 'fruit' ? THEMES[key] : null;
  }

  function shadowColors(key) {
    return THEMES[key] && ['afro', 'ponytail', 'bun', 'cap', 'hat', 'wild'].indexOf(THEMES[key].style) !== -1 ? THEMES[key] : null;
  }

  function setMotionImages(value) { motionImages = Array.isArray(value) ? value : []; }
  function setMotionImages2(value) { motion2Images = Array.isArray(value) ? value : []; }
  function setCharacterSprites(value) { characterSprites = Array.isArray(value) ? value : []; }

  function actionFor(scene) {
    var text = norm((scene && scene.action || '') + ' ' + (scene && scene.text || '') + ' ' + (scene && scene.say || '') + ' ' + (scene && scene.img || ''));
    if (/danse|musique|choregraphie|beat/.test(text)) return 'dance';
    if (/frappe|combat|bagarre|affronte|poing|attaque/.test(text)) return 'fight';
    if (/court|cours|fuit|fuir|poursuit|vitesse/.test(text)) return 'run';
    if (/saute|saut|bondit|grimpe/.test(text)) return 'jump';
    if (/tombe|chute|effondre/.test(text)) return 'fall';
    if (/examine|observe|compare|decouvre|ouvre|montre|verifie|regarde|ecoute|lit/.test(text)) return 'examine';
    if (/victoire|gagne|bravo|celebre/.test(text)) return 'cheer';
    return 'talk';
  }

  function poseFor(action, t, sceneMs) {
    var phase = t / 1000;
    var pose = { bob: Math.sin(t / 320) * 2, lean: 0, head: 0, jump: 0, leftArm: -0.18, rightArm: 0.18, leftLeg: 0, rightLeg: 0, mouth: 0.12 };
    if (action === 'run') {
      pose.bob = Math.abs(Math.sin(t / 110)) * 8;
      pose.lean = 0.14;
      pose.leftLeg = Math.sin(t / 110) * 0.72;
      pose.rightLeg = -pose.leftLeg;
      pose.leftArm = -pose.leftLeg * 0.75;
      pose.rightArm = -pose.rightLeg * 0.75;
    } else if (action === 'fight') {
      pose.lean = 0.10;
      pose.rightArm = -1.15 + Math.sin(t / 130) * 0.45;
      pose.leftArm = 0.55;
      pose.leftLeg = 0.28;
      pose.rightLeg = -0.28;
      pose.mouth = 0.35;
    } else if (action === 'dance') {
      pose.bob = Math.abs(Math.sin(t / 180)) * 10;
      pose.leftArm = -0.85 + Math.sin(t / 180) * 0.55;
      pose.rightArm = 0.85 + Math.cos(t / 180) * 0.55;
      pose.leftLeg = Math.sin(t / 180) * 0.25;
      pose.rightLeg = -pose.leftLeg;
      pose.head = Math.sin(t / 240) * 0.10;
    } else if (action === 'jump') {
      pose.jump = -Math.abs(Math.sin(t / 260)) * 42;
      pose.leftArm = -1.25;
      pose.rightArm = 1.25;
      pose.leftLeg = 0.35;
      pose.rightLeg = -0.35;
    } else if (action === 'fall') {
      pose.lean = 0.48;
      pose.bob = 22;
      pose.leftArm = -0.65;
      pose.rightArm = 0.65;
    } else if (action === 'examine') {
      pose.rightArm = -0.82 + Math.sin(t / 400) * 0.08;
      pose.head = 0.10;
      pose.mouth = 0.08;
    } else if (action === 'cheer') {
      pose.leftArm = -1.35;
      pose.rightArm = 1.35;
      pose.bob = -Math.abs(Math.sin(t / 220)) * 8;
      pose.mouth = 0.42;
    } else {
      pose.leftArm = -0.28 + Math.sin(phase * 2) * 0.08;
      pose.rightArm = 0.32 + Math.cos(phase * 2) * 0.08;
    }
    pose.mouth = clamp(pose.mouth + (action === 'talk' ? (Math.sin(t / 95) + 1) * 0.16 : 0), 0, 0.75);
    return pose;
  }

  function drawHair(ctx, theme, r, t, style) {
    ctx.fillStyle = theme.hair;
    if (style === 'long' || style === 'ponytail') {
      ellipse(ctx, 0, -r * 0.48, r * 1.02, r * 0.72); ctx.fill();
      ellipse(ctx, r * 0.78, r * 0.18, r * 0.28, r * 0.88); ctx.fill();
      ctx.strokeStyle = theme.hairHi;
      ctx.lineWidth = r * 0.09;
      ctx.beginPath();
      ctx.moveTo(r * 0.65, -r * 0.55);
      ctx.quadraticCurveTo(r * 1.15, r * 0.05, r * 0.82 + Math.sin(t / 300) * r * 0.08, r * 0.86);
      ctx.stroke();
    } else if (style === 'afro') {
      for (var i = 0; i < 12; i++) {
        var a = i / 12 * Math.PI * 2;
        ellipse(ctx, Math.cos(a) * r * 0.78, -r * 0.48 + Math.sin(a) * r * 0.48, r * 0.30, r * 0.28); ctx.fill();
      }
    } else if (style === 'bun') {
      ellipse(ctx, 0, -r * 0.52, r * 0.98, r * 0.62); ctx.fill();
      ellipse(ctx, 0, -r * 1.02, r * 0.38, r * 0.34); ctx.fill();
    } else if (style === 'wild') {
      ellipse(ctx, 0, -r * 0.52, r * 1.02, r * 0.62); ctx.fill();
      for (var j = -2; j <= 2; j++) {
        ctx.beginPath();
        ctx.moveTo(j * r * 0.28 - r * 0.12, -r * 0.62);
        ctx.lineTo(j * r * 0.28, -r * (1.10 + (2 - Math.abs(j)) * 0.08));
        ctx.lineTo(j * r * 0.28 + r * 0.12, -r * 0.62);
        ctx.closePath(); ctx.fill();
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, -r * 0.20, r * 0.98, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      ellipse(ctx, 0, -r * 0.55, r * 0.90, r * 0.42); ctx.fill();
    }
    if (style === 'cap' || style === 'hat') {
      ctx.fillStyle = theme.coat;
      roundedRect(ctx, -r * 1.02, -r * 1.02, r * 2.04, r * 0.34, r * 0.12); ctx.fill();
      roundedRect(ctx, -r * 0.72, -r * 1.28, r * 1.44, r * 0.40, r * 0.12); ctx.fill();
    }
    ctx.strokeStyle = theme.hairHi;
    ctx.lineWidth = r * 0.055;
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.65);
    ctx.quadraticCurveTo(0, -r * 0.98, r * 0.62, -r * 0.65);
    ctx.stroke();
  }

  function drawCharacter(ctx, key, cx, feetY, scale, t, scene, options) {
    options = options || {};
    var theme = themeFor(key);
    var action = options.action || actionFor(scene);
    var pose = poseFor(action, t, options.sceneMs || SCENE_MS);
    var speaking = !!options.speaking;
    var flip = options.flip ? -1 : 1;
    var enter = clamp(options.enter == null ? 1 : options.enter, 0, 1);
    var S = scale;
    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ellipse(ctx, cx, feetY + S * 0.025, S * 0.22 * (1 - Math.min(0.35, -pose.jump / (S * 2))), S * 0.035); ctx.fill();
    ctx.translate(cx, feetY + pose.bob + pose.jump);
    ctx.scale(flip * (0.92 + enter * 0.08), 0.92 + enter * 0.08);
    ctx.rotate(pose.lean);
    var hipY = -S * 0.42;
    var shoulderY = -S * 0.78;
    var headY = -S * 1.00;
    var r = S * 0.125;
    var legWidth = S * 0.085;
    var leftHip = joint(ctx, -S * 0.085, hipY, S * 0.23, pose.leftLeg, legWidth, theme.pants);
    joint(ctx, leftHip.x, leftHip.y, S * 0.20, -pose.leftLeg * 0.65, legWidth * 0.88, theme.pants);
    var rightHip = joint(ctx, S * 0.085, hipY, S * 0.23, pose.rightLeg, legWidth, theme.pants);
    joint(ctx, rightHip.x, rightHip.y, S * 0.20, -pose.rightLeg * 0.65, legWidth * 0.88, theme.pants);
    line(ctx, -S * 0.15, -S * 0.015, S * 0.02, -S * 0.015, S * 0.065, theme.shoe);
    line(ctx, S * 0.02, -S * 0.015, S * 0.18, -S * 0.015, S * 0.065, theme.shoe);
    var bodyG = gradient(ctx, -S * 0.18, shoulderY, S * 0.18, hipY, [[0, theme.coat], [0.55, theme.coat], [1, theme.shirt]]);
    ctx.fillStyle = bodyG;
    roundedRect(ctx, -S * 0.17, shoulderY, S * 0.34, S * 0.38, S * 0.07); ctx.fill();
    ctx.fillStyle = theme.shirt;
    ctx.beginPath();
    ctx.moveTo(-S * 0.07, shoulderY);
    ctx.lineTo(S * 0.07, shoulderY);
    ctx.lineTo(S * 0.045, hipY);
    ctx.lineTo(-S * 0.045, hipY);
    ctx.closePath(); ctx.fill();
    line(ctx, -S * 0.16, shoulderY + S * 0.03, -S * 0.10, hipY - S * 0.03, S * 0.018, theme.accent);
    line(ctx, S * 0.16, shoulderY + S * 0.03, S * 0.10, hipY - S * 0.03, S * 0.018, theme.accent);
    var leftShoulder = { x: -S * 0.16, y: shoulderY + S * 0.04 };
    var rightShoulder = { x: S * 0.16, y: shoulderY + S * 0.04 };
    var leftElbow = joint(ctx, leftShoulder.x, leftShoulder.y, S * 0.18, pose.leftArm, S * 0.065, theme.coat);
    joint(ctx, leftElbow.x, leftElbow.y, S * 0.16, pose.leftArm * 0.55, S * 0.052, theme.skin);
    var rightElbow = joint(ctx, rightShoulder.x, rightShoulder.y, S * 0.18, pose.rightArm, S * 0.065, theme.coat);
    joint(ctx, rightElbow.x, rightElbow.y, S * 0.16, pose.rightArm * 0.55, S * 0.052, theme.skin);
    ctx.fillStyle = theme.skin;
    ellipse(ctx, 0, shoulderY - S * 0.015, S * 0.055, S * 0.065); ctx.fill();
    var skinG = radialGradient(ctx, -r * 0.35, headY - r * 0.35, r * 0.10, 0, headY, r * 1.25, [[0, theme.skinHi], [0.65, theme.skin], [1, theme.skin]]);
    ctx.fillStyle = skinG;
    ellipse(ctx, 0, headY, r * 0.88, r * 1.05); ctx.fill();
    ctx.fillStyle = theme.skin;
    ellipse(ctx, -r * 0.88, headY + r * 0.08, r * 0.16, r * 0.23); ctx.fill();
    ellipse(ctx, r * 0.88, headY + r * 0.08, r * 0.16, r * 0.23); ctx.fill();
    ctx.save();
    ctx.translate(0, headY);
    ctx.rotate(pose.head);
    ctx.translate(0, -headY);
    drawHair(ctx, theme, r, t, theme.style);
    var blink = ((t + (key.length * 431)) % 3700) < 120;
    var eyeY = headY + r * 0.02;
    ctx.fillStyle = '#f8f8f4';
    ellipse(ctx, -r * 0.32, eyeY, r * 0.18, blink ? r * 0.025 : r * 0.13); ctx.fill();
    ellipse(ctx, r * 0.32, eyeY, r * 0.18, blink ? r * 0.025 : r * 0.13); ctx.fill();
    if (!blink) {
      ctx.fillStyle = '#17232b';
      ellipse(ctx, -r * 0.32, eyeY, r * 0.085, r * 0.10); ctx.fill();
      ellipse(ctx, r * 0.32, eyeY, r * 0.085, r * 0.10); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ellipse(ctx, -r * 0.29, eyeY - r * 0.035, r * 0.035, r * 0.035); ctx.fill();
      ellipse(ctx, r * 0.35, eyeY - r * 0.035, r * 0.035, r * 0.035); ctx.fill();
    }
    ctx.strokeStyle = theme.hair;
    ctx.lineWidth = r * 0.065;
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, eyeY - r * 0.22);
    ctx.lineTo(-r * 0.15, eyeY - r * 0.27);
    ctx.moveTo(r * 0.15, eyeY - r * 0.27);
    ctx.lineTo(r * 0.52, eyeY - r * 0.22);
    ctx.stroke();
    ctx.fillStyle = theme.skinHi;
    ellipse(ctx, 0, headY + r * 0.28, r * 0.10, r * 0.16); ctx.fill();
    var mouthOpen = speaking ? clamp(pose.mouth + 0.18, 0.12, 0.72) : pose.mouth * 0.45;
    ctx.fillStyle = '#57303a';
    ellipse(ctx, 0, headY + r * 0.57, r * 0.25, r * (0.055 + mouthOpen * 0.20)); ctx.fill();
    if (mouthOpen > 0.28) {
      ctx.fillStyle = '#f7f1e8';
      roundedRect(ctx, -r * 0.17, headY + r * 0.49, r * 0.34, r * 0.07, r * 0.02); ctx.fill();
    }
    ctx.restore();
    if (theme.style === 'fruit') {
      ctx.fillStyle = '#3f9b4f';
      ctx.beginPath();
      ctx.moveTo(0, headY - r * 0.92);
      ctx.quadraticCurveTo(r * 0.45, headY - r * 1.45, r * 0.72, headY - r * 1.02);
      ctx.quadraticCurveTo(r * 0.30, headY - r * 0.92, 0, headY - r * 0.92);
      ctx.fill();
    }
    if (key === 'darel' || key === 'thomas') {
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = S * 0.018;
      ctx.shadowColor = theme.accent;
      ctx.shadowBlur = S * 0.06;
      line(ctx, S * 0.18, shoulderY + S * 0.10, S * 0.42, shoulderY - S * 0.20, S * 0.025, theme.accent);
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  function environmentFor(project, scene) {
    var text = norm((scene && scene.setting || '') + ' ' + (project && project.topic || '') + ' ' + (scene && scene.img || ''));
    if (/foret|bois|arbre|jungle|montagne/.test(text)) return 'forest';
    if (/espace|planet|galaxie|neptune|venus|soleil|vaisseau/.test(text)) return 'space';
    if (/mer|ocean|plage|ile|plongeur|grotte/.test(text)) return 'ocean';
    if (/laboratoire|science|experience|instrument/.test(text)) return 'lab';
    if (/villa|piscine|balcon|tropical/.test(text)) return 'villa';
    if (/ecole|classe|prof|eleve|cours|tableau/.test(text)) return 'school';
    if (/rue|ville|cite|immeuble|gratte|city/.test(text)) return 'city';
    return 'room';
  }

  function drawBackground(ctx, project, sceneIndex, t, images) {
    var scenes = sceneList(project);
    var scene = scenes[sceneIndex] || {};
    var env = environmentFor(project, scene);
    var palettes = {
      forest: ['#102c2a', '#1e5a48', '#d39b62'],
      space: ['#090d25', '#251b55', '#7768d8'],
      ocean: ['#123b59', '#287ea0', '#f4b26a'],
      lab: ['#172238', '#285577', '#65d5e8'],
      villa: ['#33234f', '#b65b78', '#ffc477'],
      school: ['#26343a', '#527064', '#e7c47a'],
      city: ['#191d31', '#394361', '#e58b68'],
      room: ['#211d2c', '#49354f', '#d68b68']
    };
    var palette = palettes[env] || palettes.room;
    if (artKey === 'bd') palette = ['#e9e2d2', '#c7d9d2', '#d68b68'];
    var bg = gradient(ctx, 0, 0, 0, HEIGHT, [[0, palette[0]], [0.62, palette[1]], [1, palette[2]]]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ellipse(ctx, WIDTH * 0.78, HEIGHT * 0.16, 54, 54); ctx.fill();
    var parallax = Math.sin(t / 1800) * 12;
    if (env === 'forest') {
      for (var layer = 0; layer < 3; layer++) {
        ctx.fillStyle = ['rgba(8,35,30,0.48)', 'rgba(15,65,46,0.62)', 'rgba(24,85,54,0.78)'][layer];
        for (var i = 0; i < 7; i++) {
          var x = i * 125 - 60 + parallax * (layer + 1) * 0.4;
          var h = 230 + layer * 90 + (i % 3) * 35;
          ctx.beginPath();
          ctx.moveTo(x, HEIGHT * 0.72);
          ctx.lineTo(x + 55, HEIGHT * 0.72 - h);
          ctx.lineTo(x + 110, HEIGHT * 0.72);
          ctx.closePath(); ctx.fill();
        }
      }
    } else if (env === 'space') {
      ctx.fillStyle = '#ffffff';
      for (var s = 0; s < 34; s++) {
        var sx = (s * 97 + 31) % WIDTH;
        var sy = (s * 53 + 70) % (HEIGHT * 0.65);
        ellipse(ctx, sx, sy, 1.5 + (s % 3), 1.5 + (s % 3)); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(160,140,255,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(WIDTH * 0.50, HEIGHT * 0.42, 150 + parallax, 0, Math.PI * 2); ctx.stroke();
    } else if (env === 'ocean') {
      ctx.fillStyle = 'rgba(8,60,90,0.35)';
      ctx.fillRect(0, HEIGHT * 0.60, WIDTH, HEIGHT * 0.40);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 4;
      for (var w = 0; w < 5; w++) {
        ctx.beginPath();
        ctx.moveTo(0, HEIGHT * (0.64 + w * 0.055));
        ctx.quadraticCurveTo(WIDTH * 0.25, HEIGHT * (0.61 + w * 0.055) + Math.sin(t / 500 + w) * 12, WIDTH * 0.5, HEIGHT * (0.64 + w * 0.055));
        ctx.quadraticCurveTo(WIDTH * 0.75, HEIGHT * (0.67 + w * 0.055), WIDTH, HEIGHT * (0.64 + w * 0.055));
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = 'rgba(10,15,25,0.28)';
      for (var b = 0; b < 7; b++) {
        var bw = 80 + (b % 3) * 25;
        var bh = 160 + (b % 4) * 70;
        var bx = b * 115 - 30 + parallax * 0.5;
        ctx.fillRect(bx, HEIGHT * 0.70 - bh, bw, bh);
        ctx.fillStyle = 'rgba(255,220,140,0.35)';
        for (var wy = 0; wy < 3; wy++) ctx.fillRect(bx + 18, HEIGHT * 0.70 - bh + 25 + wy * 42, 14, 18);
        ctx.fillStyle = 'rgba(10,15,25,0.28)';
      }
    }
    var floor = gradient(ctx, 0, HEIGHT * 0.70, 0, HEIGHT, [[0, 'rgba(10,15,25,0.05)'], [1, 'rgba(10,15,25,0.72)']]);
    ctx.fillStyle = floor;
    ctx.fillRect(0, HEIGHT * 0.70, WIDTH, HEIGHT * 0.30);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    for (var p = 0; p < 6; p++) {
      ctx.beginPath();
      ctx.moveTo(WIDTH / 2, HEIGHT * 0.70);
      ctx.lineTo(p * 150 - 100, HEIGHT);
      ctx.stroke();
    }
    var sceneImage = images && images[sceneIndex];
    if (project && project.aiBackgrounds && sceneImage && sceneImage.complete && sceneImage.naturalWidth) {
      ctx.save();
      ctx.globalAlpha = 0.32;
      var scale = Math.max(WIDTH / sceneImage.naturalWidth, HEIGHT / sceneImage.naturalHeight);
      var iw = sceneImage.naturalWidth * scale;
      var ih = sceneImage.naturalHeight * scale;
      ctx.drawImage(sceneImage, (WIDTH - iw) / 2, (HEIGHT - ih) / 2, iw, ih);
      ctx.restore();
      ctx.fillStyle = 'rgba(10,12,24,0.28)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    for (var d = 0; d < 12; d++) {
      var dx = (d * 83 + t * 0.012) % (WIDTH + 80) - 40;
      var dy = HEIGHT * 0.30 + (d * 47) % (HEIGHT * 0.35) + Math.sin(t / 700 + d) * 12;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.08 + (d % 3) * 0.035) + ')';
      ellipse(ctx, dx, dy, 2 + d % 3, 2 + d % 3); ctx.fill();
    }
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
    var source = scene && Array.isArray(scene.dialogue) ? scene.dialogue : [];
    if (global.PrismVideoStory && typeof global.PrismVideoStory.normalizeDialogue === 'function') source = global.PrismVideoStory.normalizeDialogue(source, { cast: cast, hero: (project && project.hero) || heroKey });
    else source = source.map(function (item, index) {
      var line = typeof item === 'string' ? { text: item } : (item || {});
      var speaker = line.speaker === 'companion' || index === 1 ? 'companion' : 'hero';
      return { speaker: speaker, name: cast[speaker === 'companion' ? 1 : 0].name, text: line.text || line.say || '' };
    });
    if (!Array.isArray(source)) source = [];
    source = source.map(function (line) {
      if (!line || line.delivery || !scene || !scene.delivery) return line;
      var copy = Object.assign({}, line);
      copy.delivery = scene.delivery;
      return copy;
    });
    source = source.filter(function (line) { return line && String(line.text || '').trim(); });
    if (!source.length && scene && scene.say) source = [{ speaker: 'hero', name: cast[0].name, text: scene.say, delivery: scene.delivery }];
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
    return { lines: lines, line: lines[index], index: index, lineMs: durations[index], localMs: Math.max(0, inScene - starts[index]), starts: starts, durations: durations, text: lines[index].text, speaker: lines[index].speaker };
  }

  function textLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var candidate = current ? current + ' ' + words[i] : words[i];
      if (current && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current);
        current = words[i];
      } else current = candidate;
    }
    if (current) lines.push(current);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(3, lines[maxLines - 1].length - 1)) + '…';
    }
    return lines;
  }

  function drawBigText(ctx, text, inScene) {
    var clean = String(text || '').replace(/\*/g, '').toUpperCase();
    if (!clean) return;
    if (clean.length > 48) clean = clean.slice(0, 47) + '…';
    var size = Math.round(WIDTH * 0.072);
    ctx.font = '900 ' + size + 'px ' + FONT;
    var lines = textLines(ctx, clean, WIDTH - 100, 3);
    var lineH = size * 1.12;
    var startY = 150 - (lines.length - 1) * lineH / 2;
    var pop = clamp(inScene / 360, 0, 1);
    ctx.save();
    ctx.globalAlpha = pop;
    ctx.translate(WIDTH / 2, startY);
    ctx.scale(1.10 - pop * 0.10, 1.10 - pop * 0.10);
    ctx.translate(-WIDTH / 2, -startY);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.82)';
    ctx.fillStyle = '#ffffff';
    for (var i = 0; i < lines.length; i++) {
      var y = startY + i * lineH;
      ctx.strokeText(lines[i], WIDTH / 2, y);
      ctx.fillText(lines[i], WIDTH / 2, y);
    }
    ctx.restore();
  }

  function drawSubtitles(ctx, project, sceneIndex, inScene, sceneMs) {
    var scenes = sceneList(project);
    var scene = scenes[sceneIndex] || {};
    var timing = dialogueTiming(project, scene, inScene, sceneMs);
    var text = timing ? timing.text : (scene.say || scene.text || '');
    var words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return;
    var perPage = 5;
    var pages = [];
    for (var i = 0; i < words.length; i += perPage) pages.push(words.slice(i, i + perPage));
    var pageMs = sceneMs / pages.length;
    var pageIndex = clamp(Math.floor(inScene / pageMs), 0, pages.length - 1);
    var page = pages[pageIndex];
    var wordMs = pageMs / page.length;
    var active = clamp(Math.floor((inScene - pageIndex * pageMs) / wordMs), 0, page.length - 1);
    var size = 34;
    ctx.font = '800 ' + size + 'px ' + FONT;
    var lines = textLines(ctx, page.join(' '), WIDTH - 90, 2);
    var startY = HEIGHT * 0.86 - (lines.length - 1) * size * 1.25 / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.88)';
    var globalIndex = pageIndex * perPage;
    for (var l = 0; l < lines.length; l++) {
      var lineWords = lines[l].split(/\s+/).filter(Boolean);
      var widths = lineWords.map(function (word) { return ctx.measureText(word).width; });
      var total = widths.reduce(function (sum, width) { return sum + width; }, 0) + (lineWords.length - 1) * ctx.measureText(' ').width;
      var x = WIDTH / 2 - total / 2;
      var y = startY + l * size * 1.25;
      for (var w = 0; w < lineWords.length; w++) {
        var wordIndex = globalIndex + w;
        ctx.fillStyle = wordIndex === pageIndex * perPage + active ? YELLOW : '#ffffff';
        ctx.strokeText(lineWords[w], x + widths[w] / 2, y);
        ctx.fillText(lineWords[w], x + widths[w] / 2, y);
        x += widths[w] + ctx.measureText(' ').width;
      }
      globalIndex += lineWords.length;
    }
    ctx.restore();
  }

  function drawFrame(ctx, project, tMs, images) {
    var scenes = sceneList(project);
    ctx.save();
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (!scenes.length) {
      ctx.fillStyle = '#17202b';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.restore();
      return;
    }
    var total = totalDuration(project);
    var t = clamp(Number(tMs) || 0, 0, Math.max(0, total - 1));
    var sceneIndex = sceneAt(project, t);
    var scene = scenes[sceneIndex] || {};
    var timing = sceneTiming(project, sceneIndex, t);
    var inScene = timing.inScene;
    var sceneMs = timing.duration;
    drawBackground(ctx, project, sceneIndex, t, images);
    var dialogue = dialogueTiming(project, scene, inScene, sceneMs);
    var action = actionFor(scene);
    var shot = dialogue && dialogue.lineMs ? dialogue.localMs / Math.max(1, dialogue.lineMs) : inScene / sceneMs;
    var close = shot > 0.22 && shot < 0.78;
    var scale = HEIGHT * (close ? 0.35 : 0.31);
    var feetY = HEIGHT * (close ? 0.79 : 0.76);
    var heroX = WIDTH * (close ? 0.50 : 0.35);
    var companionX = WIDTH * (close ? 0.76 : 0.70);
    var hero = castForProject(project, scene)[0];
    var companion = castForProject(project, scene)[1];
    var heroSpeaking = dialogue && dialogue.speaker === 'hero';
    var companionSpeaking = dialogue && dialogue.speaker === 'companion';
    ctx.save();
    if (action === 'fight' && inScene % 700 < 90) ctx.translate(Math.sin(inScene / 35) * 5, Math.cos(inScene / 41) * 3);
    drawCharacter(ctx, (hero && hero.hero) || heroKey, heroX, feetY, scale * (heroSpeaking ? 1.04 : 0.96), inScene, scene, { action: action, speaking: heroSpeaking, sceneMs: sceneMs, enter: clamp(inScene / 350, 0, 1) });
    drawCharacter(ctx, (companion && companion.hero) || 'heroine', companionX, feetY + 8, scale * (companionSpeaking ? 1.04 : 0.94), inScene + 170, scene, { action: action === 'talk' ? 'examine' : action, speaking: companionSpeaking, sceneMs: sceneMs, enter: clamp((inScene - 120) / 350, 0, 1), flip: true });
    ctx.restore();
    drawBigText(ctx, scene.text, inScene);
    drawSubtitles(ctx, project, sceneIndex, inScene, sceneMs);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(0, 0, WIDTH, 5);
    ctx.fillStyle = YELLOW;
    ctx.fillRect(0, 0, WIDTH * clamp(t / Math.max(1, total), 0, 1), 5);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundedRect(ctx, 24, 32, 250, 42, 21); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(project.title || project.topic || 'Prism').slice(0, 28), 42, 54);
    if (inScene < 220) {
      ctx.fillStyle = 'rgba(0,0,0,' + (1 - inScene / 220) + ')';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
    ctx.restore();
  }

  function loadImages(urls) {
    var list = Array.isArray(urls) ? urls : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i]) { out.push(null); continue; }
      var image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = list[i];
      out.push(image);
    }
    return out;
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
        var image = list[i];
        if (!image || image.complete) { one(); continue; }
        image.addEventListener('load', one);
        image.addEventListener('error', one);
      }
    });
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
        if (t >= total) { finish(); return; }
        var sceneIndex = sceneAt(project, t);
        if (sceneIndex !== lastScene) {
          lastScene = sceneIndex;
          if (opts.onScene) opts.onScene(sceneIndex);
        }
        drawFrame(ctx, project, t, images);
        if (opts.onProgress) opts.onProgress(Math.round(t / Math.max(1, total) * 100));
        requestAnimationFrame(frame);
      } catch (eFrame) { finish(); }
    }
    deadline = setTimeout(finish, total + 100);
    requestAnimationFrame(frame);
    return function stop() { stopped = true; if (deadline) clearTimeout(deadline); };
  }

  function pickMime(preferred) {
    if (typeof MediaRecorder === 'undefined') return '';
    var candidates = preferred === 'mp4' ? ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'] : ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < candidates.length; i++) {
      try { if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i]; } catch (e) {}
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
      rec.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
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
        if (opts.onStart) { try { opts.onStart(); } catch (eStart) {} }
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

  var api = {
    WIDTH: WIDTH,
    HEIGHT: HEIGHT,
    SCENE_MS: SCENE_MS,
    normalizeSceneDurations: normalizeSceneDurations,
    totalDuration: totalDuration,
    sceneDuration: sceneDuration,
    sceneStart: sceneStart,
    sceneTiming: sceneTiming,
    sceneAt: sceneAt,
    setHeroKey: setHeroKey,
    setArtKey: setArtKey,
    fruitColors: fruitColors,
    shadowColors: shadowColors,
    setMotionImages: setMotionImages,
    setMotionImages2: setMotionImages2,
    setCharacterSprites: setCharacterSprites,
    castForProject: castForProject,
    dialogueLinesFor: dialogueLinesFor,
    dialogueWeight: dialogueWeight,
    dialogueTiming: dialogueTiming,
    actionFor: actionFor,
    drawCharacter: drawCharacter,
    drawFrame: drawFrame,
    loadImages: loadImages,
    whenLoaded: whenLoaded,
    play: play,
    record: record,
    pickMime: pickMime
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
