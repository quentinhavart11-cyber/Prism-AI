(function (global) {
  'use strict';

  var DEFAULT_SCENE_MS = 4200;

  function withTimeout(promise, timeoutMs) {
    var ms = Math.max(0, Number(timeoutMs) || 0);
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('timeout'));
      }, ms);
      Promise.resolve(promise).then(function (value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }, function (error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function cleanText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function plainText(value) {
    return cleanText(value).replace(/\*/g, '');
  }

  function sceneList(project) {
    return project && Array.isArray(project.scenes) ? project.scenes : [];
  }

  function requestedDuration(project) {
    var seconds = Number(project && project.seconds);
    return isFinite(seconds) && seconds > 0 ? Math.max(0, Math.round(seconds * 1000)) : 0;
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
    return durations.map(function (value) { return value >= 1000 ? value : DEFAULT_SCENE_MS; });
  }

  function sceneDuration(project, index) {
    var value = Number(normalizeSceneDurations(project)[index]);
    var requested = requestedDuration(project);
    return isFinite(value) && (value >= 1000 || (requested && value >= 0)) ? value : DEFAULT_SCENE_MS;
  }

  function dialogueWeight(line, scene) {
    var text = String(typeof line === 'string' ? line : (line && (line.text || line.say || line.line)) || '');
    var weight = Math.max(3, text.split(/\s+/).filter(Boolean).length);
    if (scene && scene.delivery && scene.delivery.naturalTiming) {
      if (/[.!?…]/.test(text)) weight += 1;
      if (/[,;:—]/.test(text)) weight += 0.5;
    }
    return weight;
  }

  function subtitleCues(project) {
    var scenes = project && Array.isArray(project.scenes) ? project.scenes : [];
    var cues = [];
    var cursor = 0;
    for (var i = 0; i < scenes.length; i++) {
      var scene = scenes[i] || {};
      var duration = sceneDuration(project, i);
      var source = Array.isArray(scene.dialogue) ? scene.dialogue : [];
      var lines = [];
      for (var j = 0; j < source.length; j++) {
        var line = source[j] || {};
        var value = plainText(typeof line === 'string' ? line : (line.text || line.say || line.line));
        if (value) lines.push(value);
      }
      if (lines.length) {
        var weights = [];
        var totalWeight = 0;
        for (var w = 0; w < lines.length; w++) {
          var weight = dialogueWeight(lines[w], scene);
          weights.push(weight);
          totalWeight += weight;
        }
        var lineCursor = cursor;
        for (var l = 0; l < lines.length; l++) {
          var lineEnd = l === lines.length - 1 ? cursor + duration : lineCursor + duration * weights[l] / totalWeight;
          cues.push({ start: lineCursor, end: lineEnd, text: lines[l] });
          lineCursor = lineEnd;
        }
      } else {
        var fallback = plainText(scene.say || scene.text);
        if (fallback) cues.push({ start: cursor, end: cursor + duration, text: fallback });
      }
      cursor += duration;
    }
    return cues;
  }

  function pad(value, length) {
    var result = String(value);
    while (result.length < length) result = '0' + result;
    return result;
  }

  function timecode(value) {
    var number = Number(value);
    var total = isFinite(number) ? Math.max(0, Math.round(number)) : 0;
    var hours = Math.floor(total / 3600000);
    var minutes = Math.floor((total % 3600000) / 60000);
    var seconds = Math.floor((total % 60000) / 1000);
    var milliseconds = total % 1000;
    return pad(hours, 2) + ':' + pad(minutes, 2) + ':' + pad(seconds, 2) + ',' + pad(milliseconds, 3);
  }

  function srt(project) {
    var cues = subtitleCues(project);
    if (!cues.length) return '';
    var blocks = [];
    for (var i = 0; i < cues.length; i++) {
      blocks.push((i + 1) + '\n' + timecode(cues[i].start) + ' --> ' + timecode(cues[i].end) + '\n' + cues[i].text);
    }
    return blocks.join('\n\n') + '\n';
  }

  function fileBase(value) {
    var result = String(value || 'prism-video').toLowerCase();
    try { result = result.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (eNormalize) {}
    result = result.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    return result || 'prism-video';
  }

  function titleOptions(project) {
    var source = project && (Array.isArray(project.titleOptions) ? project.titleOptions : (Array.isArray(project.titles) ? project.titles : null));
    var options = [];
    if (Array.isArray(source)) {
      for (var i = 0; i < source.length && options.length < 3; i++) {
        var value = cleanText(source[i]);
        if (value && options.indexOf(value) === -1) options.push(value);
      }
    }
    var title = cleanText(project && (project.title || project.topic)) || 'Ma vidéo Prism';
    if (!options.length) options.push(title);
    return options;
  }

  function publicationText(project) {
    project = project || {};
    var title = cleanText(project.title || project.topic) || 'Ma vidéo Prism';
    var options = titleOptions(project);
    var lines = ['TITRE PRINCIPAL : ' + title, '', 'AUTRES TITRES :'];
    var alternatives = 0;
    for (var i = 0; i < options.length; i++) {
      if (options[i] !== title) { lines.push('- ' + options[i]); alternatives++; }
    }
    if (!alternatives) lines.push('- Choisis un titre court et spécifique à ton sujet.');
    var scenes = Array.isArray(project.scenes) ? project.scenes : [];
    var cover = scenes.length ? plainText(scenes[0].text || scenes[0].say) : title;
    lines.push('', 'TEXTE DE COUVERTURE : ' + (cover || title));
    lines.push('', 'LÉGENDE :', cleanText(project.caption), '');
    lines.push('HASHTAGS :', Array.isArray(project.hashtags) ? project.hashtags.join(' ') : '');
    var narrativeStyle = project.narrativeStyle || (project.continuity && project.continuity.narrativeStyle) || project.style;
    var cta = narrativeStyle === 'serial' ? 'Pour qui votes-tu ? Explique ton choix en commentaire.' : (narrativeStyle === 'histoire' ? 'Qui est ton suspect ? Explique ton choix en commentaire.' : 'Dis-moi ce que tu en penses en commentaire.');
    lines.push('', 'APPEL À L’ACTION : ' + cta);
    return lines.join('\n');
  }

  function capcutGuide(extension) {
    var format = extension === 'mp4' ? 'MP4' : 'WebM';
    return [
      'CAPCUT — EXPORT PRISM',
      '',
      '1. Décompresse ce ZIP et ouvre CapCut.',
      '2. Crée un projet vertical 9:16 et importe la vidéo ' + format + '.',
      '3. Ouvre l’outil de sous-titres et importe le fichier subtitles.srt.',
      '4. Si cover.png est inclus, utilise-le comme couverture.',
      '',
      extension === 'mp4' ? 'La vidéo est au format MP4.' : 'Ce navigateur a produit du WebM. Pour un MP4 natif, refais l’export dans Chrome ou Edge récent, ou convertis la vidéo.',
      '',
      'Vérifie les faits, les images et les droits musicaux avant publication.'
    ].join('\n');
  }

  var api = {
    DEFAULT_SCENE_MS: DEFAULT_SCENE_MS,
    normalizeSceneDurations: normalizeSceneDurations,
    withTimeout: withTimeout,
    dialogueWeight: dialogueWeight,
    subtitleCues: subtitleCues,
    timecode: timecode,
    srt: srt,
    fileBase: fileBase,
    titleOptions: titleOptions,
    publicationText: publicationText,
    capcutGuide: capcutGuide
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
