/*
 * Prism AI — application (routage par hash, rendu, streaming, erreurs).
 * Modules requis chargés avant : parser.js, highlight.js, store.js, mistral.js.
 */
(function () {
  'use strict';

  var P = window.PrismParser;
  var H = window.PrismHighlighter;
  var S = window.PrismStore;
  var M = window.PrismMistral;
  var R = window.PrismRunner;
  var A = window.PrismAgent;
  var L = window.PrismLocal;
  var F = window.PrismFree;
  var SL = window.PrismSlides;
  var I = window.PrismImage;
  var VS = window.PrismVideoStory;
  var VE = window.PrismVideoExport;

  if (!P || !H || !S || !M || !R || !A || !L || !F) {
    document.addEventListener('DOMContentLoaded', function () {
      var list = document.getElementById('message-list');
      if (list) list.textContent = "Erreur de chargement des modules de l'application.";
    });
    return;
  }

  var MAX_HISTORY_MESSAGES = 30;
  var PERSIST_INTERVAL_MS = 250;

  var state = {
    activeId: null,
    messages: [],
    streaming: false,
    controller: null,
    streamingText: '',
    statusText: '',
    freeThinking: false,
    streamingMessageIndex: -1,
    lastFailedText: null,
    lastPersistAt: 0,
    attachs: [],
    renderFrom: 0,
  };

  /* ---------- Utilitaires ---------- */

  function $(id) { return document.getElementById(id); }

  var toastTimer = null;
  function buzz(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) { /* ignore */ }
  }

  var toastQueue = [];
  var toastShowing = false;
  function toast(message) {
    if (toastQueue.length > 3) toastQueue.shift();
    toastQueue.push(String(message == null ? '' : message));
    if (!toastShowing) showNextToast();
  }
  function showNextToast() {
    var el = $('toast');
    if (!el || !toastQueue.length) { toastShowing = false; return; }
    toastShowing = true;
    el.textContent = toastQueue.shift();
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
      toastTimer = setTimeout(showNextToast, 320);
    }, 4200);
  }

  var lastGlobalErrorAt = 0;
  function reportGlobalError(detail) {
    var now = Date.now();
    if (now - lastGlobalErrorAt < 4000) return;
    lastGlobalErrorAt = now;
    toast("Un problème inattendu est survenu. Si un écran ne répond plus, ferme et rouvre l'app.");
    try { console.warn('[Prism]', detail); } catch (e) { /* ignore */ }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('error', function (event) {
      if (event && event.target && event.target.tagName && event.target !== window &&
          (event.target.tagName === 'IMG' || event.target.tagName === 'SCRIPT' || event.target.tagName === 'LINK')) return;
      if (event && event.error) reportGlobalError(event.error);
    }, true);
    window.addEventListener('unhandledrejection', function (event) {
      var reason = event && event.reason;
      if (reason && reason.prismaError) return;
      if (reason) reportGlobalError(reason);
    });
  }
  var lastStorageWarnAt = 0;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('prism-storage-full', function () {
      var now = Date.now();
      if (now - lastStorageWarnAt < 30000) return;
      lastStorageWarnAt = now;
      toast('\ud83d\uddd2 M\u00e9moire pleine : les conversations les plus anciennes ont \u00e9t\u00e9 all\u00e9g\u00e9es pour continuer \u00e0 tout enregistrer. Pense \u00e0 faire une sauvegarde dans R\u00e9glages.');
    });
  }

  function errorToFrench(error) {
    var type = error && error.type ? error.type : 'unknown';
    switch (type) {
      case 'missing_key': return "Pour le mode cloud, ajoute ta clé API dans Réglages — ou passe en mode sans compte.";
      case 'auth': return "Clé API refusée. Vérifie-la dans les réglages.";
      case 'rate_limit': return "Trop de requ\u00eates. Patiente quelques instants.";
      case 'unsupported': return "Ton navigateur est trop ancien pour le mode sans compte. Mets Chrome ou Brave \u00e0 jour, ou utilise le mode cl\u00e9 API dans R\u00e9glages.";
      case 'local_download': return "Premi\u00e8re utilisation du mode sans compte : il faut Internet une fois pour t\u00e9l\u00e9charger le mod\u00e8le (~350 Mo). Reconnecte-toi puis r\u00e9essaie.";
      case 'local_runtime': return "Le moteur local a rencontr\u00e9 un probl\u00e8me. R\u00e9essaie, ou utilise le mode cl\u00e9 API dans R\u00e9glages.";
      case 'local_timeout': return "Le d\u00e9marrage de l'IA a trop dur\u00e9 (plus de 3 minutes). Appuie sur \u00ab \u21bb R\u00e9essayer \u00bb : la deuxi\u00e8me fois est plus rapide, le mod\u00e8le est d\u00e9j\u00e0 t\u00e9l\u00e9charg\u00e9.";
      case 'free_rate': return (error.retryAfterSeconds && error.retryAfterSeconds > 300)
        ? "Limite du jour du moteur gratuit atteinte (100 r\u00e9ponses/jour, remise \u00e0 z\u00e9ro vers minuit UTC). En attendant : le mode Local dans R\u00e9glages est illimit\u00e9 \u2014 ou reviens plus tard."
        : "Le service gratuit est un peu occup\u00e9. Attends " + Math.max(5, Math.ceil(error.retryAfterSeconds || 20)) + " secondes puis r\u00e9essaie.";
      case 'free_toobig': return "Demande trop grosse pour le moteur gratuit (limite \u2248 4 000 tokens). Appuie sur \u00ab \u21bb R\u00e9essayer \u00bb : Prism renverra une version all\u00e9g\u00e9e de la conversation.";
      case 'image_rate': return "Le g\u00e9n\u00e9rateur d'images gratuit autorise une image toutes les " + Math.ceil((error && error.retryAfterSeconds) || 45) + " secondes \u2014 attends, puis r\u00e9essaie.";
      case 'free_server': return "Le service gratuit n'a pas répondu (3 méthodes essayées). Attends ~30 secondes ou appuie sur « ↻ Réessayer » — ça marche souvent au 2e coup.";
      case 'payment': return "Ton compte cloud n'a pas de cr\u00e9dits activ\u00e9s. Active le plan gratuit sur la console du fournisseur \u2014 ou appuie sur \u00ab Passer au mode sans compte \u00bb ci-dessous.";
      case 'server': return "Le serveur IA rencontre un problème (code " + (error.status || '?') + "). Réessaie.";
      case 'network': return "Pas de connexion réseau. Vérifie Internet puis réessaie.";
      case 'parsing': return "Réponse illisible du serveur. Réessaie.";
      case 'cancelled': return "Génération interrompue.";
      default: return "Une erreur inattendue est survenue.";
    }
  }

  function formatTime(ts) {
    try {
      var d = new Date(ts);
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    } catch (e) {
      return '';
    }
  }

  function bubbleTimeLabel(message) {
    var label = formatTime(message.createdAt);
    if (message && message.responseMs && M && typeof M.durationLabel === 'function') {
      var d = M.durationLabel(message.responseMs);
      if (d) label += ' \u00b7 ' + d;
    }
    return label;
  }

  function formatDate(ts) {
    try {
      var d = new Date(ts);
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    } catch (e) {
      return '';
    }
  }

  function isNearBottom(el) {
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }

  function scrollToBottom(force) {
    var list = $('message-list');
    if (force || isNearBottom(list)) {
      list.style.scrollBehavior = force ? 'smooth' : 'auto';
      list.scrollTop = list.scrollHeight;
      list.style.scrollBehavior = '';
    }
  }

  /* ---------- Rendu des segments ---------- */

  function codeBlockHtml(code, language) {
    var langLabel = String(language || 'text');
    var runnable = langLabel.toLowerCase().indexOf('html') !== -1 && /<html|<!doctype|<body|<canvas/i.test(code);
    return '<div class="codeblock">' +
      '<div class="code-head">' +
      '<span class="code-lang">' + H.escapeHtml(langLabel) + '</span>' +
      (runnable ? '<button class="code-copy" type="button" data-run="1">▶️ Aperçu</button>' : '') +
      '<button class="code-copy" type="button" data-to-studio="1">🖼\ufe0f Sauver</button>' +
      '<button class="code-copy" type="button">Copier</button>' +
      '</div>' +
      '<pre><code>' + H.highlight(code) + '</code></pre>' +
      '</div>';
  }

  var PRISM_RAY_DIRECTIVE = ' MODE PRISME : structure ta r\u00e9ponse en 2 \u00e0 3 rayons. Chaque rayon d\u00e9bute par une ligne commen\u00e7ant par le caract\u00e8re \u25c8 suivi du nom du rayon, par exemple \u25c8 R\u00e9ponse, \u25c8 Pourquoi, \u25c8 Action. \u25c8 R\u00e9ponse = la r\u00e9ponse directe \u00e0 la question ; \u25c8 Pourquoi = l\u2019explication simple du raisonnement ; \u25c8 Action = la prochaine \u00e9tape concr\u00e8te \u00e0 faire. Aucun texte avant le premier rayon, aucun texte apr\u00e8s le dernier.';
  var HOMEWORK_DIRECTIVE = ' MODE DEVOIRS : agis comme un prof bienveillant. Guide l\u2019\u00e9l\u00e8ve \u00e9tape par \u00e9tape vers la r\u00e9ponse (indices, m\u00e9thode, rappels de cours), sans jamais la donner d\u2019embl\u00e9e. Ne donne la r\u00e9ponse compl\u00e8te qu\u2019en dernier recours : apr\u00e8s 2 demandes explicites de sa part ou \u00e0 la toute derni\u00e8re \u00e9tape, et explique alors chaque pas.';

  var MODES = [
    { id: 'simple', icon: '\ud83d\udcac', name: 'Simple', desc: 'R\u00e9ponses directes, sans habillage' },
    { id: 'prisme', icon: '\u25c8', name: 'Prisme', desc: 'R\u00e9ponses r\u00e9fract\u00e9es en rayons (R\u00e9ponse \u00b7 Pourquoi \u00b7 Action)' },
    { id: 'devoirs', icon: '\ud83c\udf93', name: 'Devoirs', desc: 'Un prof te guide vers la r\u00e9ponse, sans la donner' },
    { id: 'code', icon: '\ud83d\udee0\ufe0f', name: 'Code', desc: 'G\u00e9n\u00e9ration de code au top, toujours activ\u00e9e' },
    { id: 'escouade', icon: '\ud83d\udee1\ufe0f', name: 'Escouade', desc: '3 agents : Architecte \u2192 R\u00e9alisateur \u2192 V\u00e9rificateur' }
  ];

  function hasRayMarkers(content) {
    return /^\s*\u25c8/m.test(String(content || ''));
  }

  function prismRaysHtml(content, streaming) {
    var raw = String(content || '');
    if (!hasRayMarkers(raw)) return segmentsHtml(raw, streaming);
    var lines = raw.split('\n');
    var rays = [];
    var cur = null;
    var pre = [];
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\s*(?:\*\*)?\u25c8\*\*\s*(.+?)\s*\*\*\s*$/) || lines[i].match(/^\s*(?:\*\*)?\u25c8\s*(.+?)\s*(?:\*\*)?\s*$/);
      if (m) {
        cur = { title: m[1].replace(/\*\*/g, '').trim(), body: [] };
        rays.push(cur);
      } else if (cur) {
        cur.body.push(lines[i]);
      } else {
        pre.push(lines[i]);
      }
    }
    var html = '';
    if (pre.join('\n').trim()) html += segmentsHtml(pre.join('\n'), false);
    for (var r = 0; r < rays.length; r++) {
      var streamingRay = streaming && r === rays.length - 1;
      html += '<div class="ray-card ray--' + ((r % 3) + 1) + '">' +
        '<div class="ray-head">' + H.escapeHtml(rays[r].title) + '</div>' +
        '<div class="ray-body">' + segmentsHtml(rays[r].body.join('\n'), streamingRay) + '</div>' +
        '</div>';
    }
    return html || segmentsHtml(raw, streaming);
  }

  function updatePrismMemory() {
    var card = $('prism-memory');
    if (!card) return;
    var lessons = [];
    try { lessons = S.loadFeedback() || []; } catch (eMem) { lessons = []; }
    if (!lessons.length) { card.classList.add('hidden'); return; }
    var ups = lessons.filter(function (l) { return l.rating === 'up'; }).length;
    var downs = lessons.length - ups;
    card.innerHTML = '<span class="pm-orb" aria-hidden="true"></span>' +
      '<div class="pm-text"><strong>\u25c8 M\u00e9moire du Prisme</strong>' +
      '<small>' + lessons.length + ' le\u00e7on' + (lessons.length > 1 ? 's' : '') + ' retenue' + (lessons.length > 1 ? 's' : '') +
      ' (' + ups + ' \u2713 / ' + downs + ' \u2717) \u2014 Prism adapte ses r\u00e9ponses \u00e0 ce qui a fonctionn\u00e9 avec toi.</small></div>';
    card.classList.remove('hidden');
  }

  function segmentsHtml(content, streaming) {
    var segments = P.parseMessage(content || '', { streaming: streaming });
    var html = '';
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (seg.text !== undefined && seg.text !== null) {
        html += P.formatText(seg.text);
      } else if (seg.code !== undefined && seg.code !== null) {
        html += codeBlockHtml(seg.code, seg.language);
      }
    }
    if (streaming) html += '<span class="stream-cursor" aria-hidden="true"></span>';
    return html || '<div class="seg-text"></div>' + (streaming ? '<span class="stream-cursor"></span>' : '');
  }

  function messageHtml(message, isStreamingMessage) {
    if (message && message.role !== 'tool' && (message.content === undefined || message.content === null)) message.content = '';
    if (message.role === 'tool') {
      var status = (message.ok === null || message.ok === undefined)
        ? 'en cours\u2026'
        : (message.ok ? 'termin\u00e9' : 'erreur');
      return '<details class="tool-event' + (message.ok === false ? ' tool-event--error' : '') + '">' +
        '<summary>' + (message.lang === 'search-web' ? '\ud83d\udd0e Recherche web' : '\u2699\ufe0f Ex\u00e9cution de code') + ' \u00b7 ' + status + '</summary>' +
        codeBlockHtml(message.code || '', 'javascript') +
        '<div class="tool-output">' + H.escapeHtml(message.output || '') + '</div>' +
        '</details>';
    }
    if (message.role === 'user') {
      return '<div class="bubble bubble--user" data-msg-index="' + message._index + '">' +
        (message.images && message.images.length
          ? '<div class="msg-images">' + message.images.map(function (src, mi) { return '<img class="msg-image" src="' + H.escapeHtml(src) + '" alt="Photo ' + (mi + 1) + '" loading="lazy">'; }).join('') + '</div>'
          : (message.image ? '<img class="msg-image" src="' + H.escapeHtml(message.image) + '" alt="Image envoy\u00e9e" loading="lazy">' : '')) +
        H.escapeHtml(message.content) +
        (message.createdAt ? '<span class="bubble-time">' + formatTime(message.createdAt) + '</span>' : '') +
        '<div class="bubble-actions"><button class="copy-msg user-copy" type="button" data-user-copy="' + message._index + '">Copier</button></div>' + '</div>';
    }
    var genImages = (message.imageUrls && message.imageUrls.length ? message.imageUrls : (message.imageUrl ? [message.imageUrl] : []));
    var imageAction = genImages.length
      ? '<a class="copy-msg" data-img-dl="' + H.escapeHtml(genImages[0]) + '" href="' + H.escapeHtml(genImages[0]) + '" target="_blank" rel="noopener">\u2b07 T\u00e9l\u00e9charger</a>' +
        (message.imagePrompt ? '<button class="copy-msg" type="button" data-img-regen="' + message._index + '" aria-label="G\u00e9n\u00e9rer 2 nouvelles versions">\ud83d\udd04 Versions</button>' : '')
      : '';
    var hasCode = false;
    try {
      var segsChk = P.parseMessage(message.content || '', {});
      for (var sc = 0; sc < segsChk.length; sc++) {
        if (segsChk[sc].code !== undefined && segsChk[sc].code !== null) { hasCode = true; break; }
      }
    } catch (eChk) { hasCode = false; }
    var actions = (!isStreamingMessage && message.content && message.content.trim()) ?
      '<div class="bubble-actions">' + imageAction +
      '<button class="copy-msg" type="button" data-copy-full="1">Copier</button>' +
      (hasCode ? '<button class="copy-msg" type="button" data-zip-msg="1" aria-label="Exporter ces fichiers en ZIP">💾 ZIP</button>' : '') +
      '<button class="copy-msg" type="button" data-speak="1" aria-label="Lire à voix haute">🔊</button>' +
      '<button class="copy-msg regen-btn" type="button" data-regen="1">R\u00e9g\u00e9n\u00e9rer</button>' +
      '<button class="copy-msg" type="button" data-report="1" aria-label="Signaler cette r\u00e9ponse">\u26a0\ufe0f Signaler</button>' +
      '<button class="fb-btn" type="button" data-fb="up" data-msg-index="' + message._index + '" aria-label="Bonne r\u00e9ponse">\uD83D\uDC4D</button>' +
      '<button class="fb-btn" type="button" data-fb="down" data-msg-index="' + message._index + '" aria-label="Mauvaise r\u00e9ponse">\uD83D\uDC4E</button>' +
      '</div>' : '';
    var imageHtml = genImages.length
      ? '<div class="gen-image-grid">' + genImages.map(function (u) {
          return '<div class="gen-image-wrap"><a href="' + H.escapeHtml(u) + '" data-img-dl="' + H.escapeHtml(u) + '"><img class="gen-image" src="' + H.escapeHtml(u) + '" alt="Image g\u00e9n\u00e9r\u00e9e par Prism" loading="lazy"></a></div>';
        }).join('') + '</div>'
      : '';
    var quick = (message._showQuick && !isStreamingMessage && message.content && message.content.trim())
      ? '<div class="quick-row">' +
        '<button class="quick-chip" type="button" data-quick="Explique-moi ça plus simplement, avec une analogie">💡 Plus simple</button>' +
        '<button class="quick-chip" type="button" data-quick="Donne-moi un exemple concret">🎯 Un exemple</button>' +
        '<button class="quick-chip" type="button" data-quick="Continue et approfondis">➡️ Continue</button>' +
        '<button class="quick-chip" type="button" data-quick="Donne-moi la prochaine \u00e9tape concr\u00e8te \u00e0 faire pour avancer">🚀 Action</button>' +
        '</div>' : '';
    var bodyHtml;
    if (isStreamingMessage) {
      bodyHtml = prismRaysHtml(message.content, true);
    } else if (message.content && message.content.length < 20000 && message._bodyKey === message.content && message._bodyHtml) {
      bodyHtml = message._bodyHtml;
    } else {
      bodyHtml = prismRaysHtml(message.content, false);
      if (message.content && message.content.length < 20000) {
        message._bodyHtml = bodyHtml;
        message._bodyKey = message.content;
      }
    }
    return '<div class="bubble bubble--assistant">' +
      imageHtml +
      '<div class="bubble-body" data-msg-index="' + message._index + '">' +
      bodyHtml +
      '</div>' +
      (message.createdAt && !isStreamingMessage ? '<div class="bubble-time">' + bubbleTimeLabel(message) + '</div>' : '') +
      actions + quick + '</div>';
  }

  function dayLabel(ts) {
    try {
      var d = new Date(ts);
      var today = new Date();
      var yest = new Date(Date.now() - 86400000);
      var same = function (a, b) { return a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear(); };
      if (same(d, today)) return 'Aujourd\u2019hui';
      if (same(d, yest)) return 'Hier';
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    } catch (eDay) { return ''; }
  }

  function loadOlderMessages() {
    var list = $('message-list');
    if (!list) return;
    try {
      state.olderPrevHeight = list.scrollHeight;
      state.olderPrevTop = list.scrollTop;
    } catch (ePrev) {
      state.olderPrevHeight = 0;
      state.olderPrevTop = 0;
    }
    state.renderFrom = Math.max(0, (state.renderFrom || 0) - 80);
    state.olderJustLoaded = true;
    renderMessages();
  }

  function renderMessages() {
    var list = $('message-list');
    var emptyEl = $('chat-empty');
    if (emptyEl) emptyEl.classList.toggle('hidden', state.messages.length > 0);
    if (list) list.classList.toggle('is-empty', !(state.messages.length > 0));
    var html = '';
    var lastAssistant = -1;
    for (var j = state.messages.length - 1; j >= 0; j--) {
      if (state.messages[j].role === 'assistant' && state.messages[j].content && state.messages[j].content.trim()) {
        lastAssistant = j;
        break;
      }
    }
    var totalMsgs = state.messages.length;
    if (typeof state.renderFrom !== 'number' || state.renderFrom < 0 || state.renderFrom > totalMsgs) state.renderFrom = Math.max(0, totalMsgs - 80);
    if (state.renderFrom > 0) {
      html = '<div class="older-wrap"><button class="older-btn" type="button" data-older="1">\u2b06\ufe0f Afficher les ' + state.renderFrom + ' messages plus anciens</button></div>';
    }
    var lastDayKey = '';
    for (var i = state.renderFrom; i < state.messages.length; i++) {
      var m = state.messages[i];
      m._index = i;
      m._showQuick = (i === lastAssistant && !state.streaming);
      var isStreamingMessage = state.streaming && i === state.messages.length - 1 && m.role === 'assistant';
      var dayKey = '';
      if (m.createdAt) {
        try {
          var dm = new Date(m.createdAt);
          dayKey = dm.getFullYear() + '-' + dm.getMonth() + '-' + dm.getDate();
        } catch (eDayKey) { dayKey = ''; }
        if (dayKey && dayKey !== lastDayKey) {
          html += '<div class="day-sep" role="separator"><span>' + H.escapeHtml(dayLabel(m.createdAt)) + '</span></div>';
          lastDayKey = dayKey;
        }
      }
      html += messageHtml(m, isStreamingMessage);
    }
    list.innerHTML = html;
    if (state.olderJustLoaded) {
      state.olderJustLoaded = false;
      try { list.scrollTop = list.scrollHeight - state.olderPrevHeight + state.olderPrevTop; } catch (eAnchor) {}
      delete state.olderPrevHeight;
      delete state.olderPrevTop;
    }
    if (state.streaming) {
      var streamBody = list.querySelector('.bubble--assistant:last-child .bubble-body');
      if (streamBody) streamBody.setAttribute('data-streaming', '1');
    }
    updateDeliveryBar();
  }

  var pendingStreamFrame = 0;
  var lastStreamParseAt = 0;
  var STREAM_PARSE_INTERVAL_MS = 50;

  function scheduleFrame(callback) {
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      return window.requestAnimationFrame(callback);
    }
    return setTimeout(callback, 16);
  }

  function updateStreamingBubble() {
    if (pendingStreamFrame) return;
    var run = function () {
      pendingStreamFrame = 0;
      var body = $('message-list').querySelector('.bubble-body[data-streaming="1"]');
      if (!body) return;
      body.innerHTML = prismRaysHtml(state.streamingText, true);
      scrollToBottom(false);
    };
    var wait = Math.max(0, lastStreamParseAt + STREAM_PARSE_INTERVAL_MS - Date.now());
    if (wait === 0) {
      lastStreamParseAt = Date.now();
      pendingStreamFrame = scheduleFrame(run);
    } else {
      pendingStreamFrame = setTimeout(function () {
        lastStreamParseAt = Date.now();
        pendingStreamFrame = scheduleFrame(run);
      }, wait);
    }
  }

  function updateStreamStatus() {
    var body = $('message-list').querySelector('.bubble-body[data-streaming="1"]');
    if (!body) return;
    var bubble = body.parentElement;
    if (!bubble) return;
    var existing = bubble.querySelector('.stream-status');
    if (!state.statusText) {
      if (existing) existing.remove();
      return;
    }
    var html = '<span class="status-orb" aria-hidden="true"></span>' +
      '<span class="status-text">' + H.escapeHtml(state.statusText) + '</span>' +
      '<span class="status-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    if (existing) { existing.innerHTML = html; return; }
    var el = document.createElement('div');
    el.className = 'stream-status';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = html;
    bubble.insertBefore(el, body);
  }

  function clearStreamStatus() {
    if (!state.statusText) return;
    state.statusText = '';
    updateStreamStatus();
  }

  /* ---------- Routage ---------- */

  var TIPS_KEY = 'prism_coach_tips_v1';
  var COACH_TIPS = [
    { ico: '🖼️', text: 'Sous le champ, à gauche : ta photo, la caméra et la dictée vocale.' },
    { ico: '◈', text: 'Le bouton du mode change les réponses : Simple, Prisme, Devoirs, Code, Escouade.' },
    { ico: '🏠', text: 'Le bouton maison (à droite du champ) ramène au menu à tout moment — ton texte est gardé en brouillon.' },
  ];
  var coachTimer = null;

  function coachSeen() {
    try { return parseInt(localStorage.getItem(TIPS_KEY) || '0', 10) || 0; } catch (e) { return 99; }
  }

  function showCoachTip() {
    var el = $('coach-tip');
    if (!el) return;
    var seen = coachSeen();
    if (seen >= COACH_TIPS.length) return;
    var tip = COACH_TIPS[seen];
    var icoEl = $('coach-tip-ico');
    var txtEl = $('coach-tip-text');
    if (icoEl) icoEl.textContent = tip.ico;
    if (txtEl) txtEl.textContent = tip.text;
    el.classList.remove('hidden');
    try { localStorage.setItem(TIPS_KEY, String(seen + 1)); } catch (eTip) {}
    if (coachTimer) clearTimeout(coachTimer);
    coachTimer = setTimeout(function () { el.classList.add('hidden'); }, 9000);
  }

  function hideCoachTip(done) {
    if (coachTimer) { clearTimeout(coachTimer); coachTimer = null; }
    var el = $('coach-tip');
    if (el) el.classList.add('hidden');
    if (done) { try { localStorage.setItem(TIPS_KEY, String(COACH_TIPS.length)); } catch (eTip) {} }
  }

  function closeTopbarMenu() {
    var m = $('topbar-menu');
    if (m) m.classList.add('hidden');
  }
  function closeAllMenus() {
    closeTopbarMenu();
    try {
      var mo = document.getElementById('mode-overlay');
      if (mo) mo.remove();
      var ro = document.getElementById('report-overlay');
      if (ro) ro.remove();
    } catch (eMenus) { /* ignore */ }
  }

  var wakeLock = null;
  function requestWakeLock() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request && !wakeLock && !document.hidden) {
        navigator.wakeLock.request('screen').then(function (lock) {
          wakeLock = lock;
          wakeLock.addEventListener('release', function () { wakeLock = null; });
        }).catch(function () { wakeLock = null; });
      }
    } catch (eWL) { wakeLock = null; }
  }
  function releaseWakeLock() {
    try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (eWL) { wakeLock = null; }
  }

  function showView(name) {
    stopOralSpeech();
    if (name !== 'videos' && typeof stopVideoPlay === 'function') stopVideoPlay();
    $('view-conversations').classList.toggle('hidden', name !== 'conversations');
    $('view-chat').classList.toggle('hidden', name !== 'chat');
    $('view-settings').classList.toggle('hidden', name !== 'settings');
    $('view-help').classList.toggle('hidden', name !== 'help');
    if (name !== 'help') resetGuideSearch();
    $('view-download').classList.toggle('hidden', name !== 'download');
    if ($('view-studio')) $('view-studio').classList.toggle('hidden', name !== 'studio');
    if ($('view-revisions')) $('view-revisions').classList.toggle('hidden', name !== 'revisions');
    if ($('view-videos')) $('view-videos').classList.toggle('hidden', name !== 'videos');
    $('btn-back').classList.toggle('hidden', name === 'conversations');
    $('btn-settings').classList.toggle('hidden', name === 'settings');
    $('btn-export').classList.toggle('hidden', name !== 'chat');
    if ($('btn-export-txt')) $('btn-export-txt').classList.toggle('hidden', name !== 'chat');
    if ($('btn-print-conv')) $('btn-print-conv').classList.toggle('hidden', name !== 'chat');
    if ($('btn-search-msgs')) $('btn-search-msgs').classList.toggle('hidden', name !== 'chat');
    if ($('btn-copy-all')) $('btn-copy-all').classList.toggle('hidden', name !== 'chat');
    if ($('btn-share-conv')) $('btn-share-conv').classList.toggle('hidden', name !== 'chat');
    if ($('btn-more')) $('btn-more').classList.toggle('hidden', name !== 'chat');
    if ($('btn-home-chat')) $('btn-home-chat').classList.toggle('hidden', name !== 'chat');
    if ($('btn-mode')) $('btn-mode').classList.toggle('hidden', name !== 'chat');
    closeAllMenus();
    var titles = { conversations: 'Prism AI', chat: '', settings: 'Réglages', help: 'Guide', download: 'Télécharger', studio: '🖼️ Créations' };
    titles.revisions = '📚 Fiches';
    titles.videos = '📺 Vidéos';
    $('topbar-title').textContent = titles[name];
    $('btn-new-conversation').classList.toggle('hidden', name !== 'conversations');
    var topbarEl = $('topbar');
    var topbarH = 66;
    try { if (topbarEl && topbarEl.offsetHeight) topbarH = topbarEl.offsetHeight; } catch (eTopbar) {}
    document.documentElement.style.setProperty('--topbar-h', topbarH + 'px');
    document.body.classList.toggle('chat-active', name === 'chat');
    if (name !== 'chat' && voiceMode.on) stopVoiceMode(true);
    if (name === 'chat') { showCoachTip(); } else { hideCoachTip(false); }
    var tabbar = $('tabbar');
    if (tabbar) {
      tabbar.classList.toggle('hidden', name === 'chat');
      var activeTab = name === 'settings' ? 'tab-settings'
        : name === 'help' ? 'tab-help'
        : name === 'download' ? 'tab-download'
        : name === 'studio' ? 'tab-studio'
        : name === 'revisions' ? 'tab-revisions'
        : name === 'videos' ? 'tab-videos'
        : 'tab-conv';
      var tabs = tabbar.querySelectorAll('.tab');
      for (var t = 0; t < tabs.length; t++) {
        tabs[t].classList.toggle('tab--active', tabs[t].id === activeTab);
      }
    }
  }

  function route() {
    var hash = location.hash || '';
    if (hash.indexOf('#/chat/') === 0) {
      var id = hash.slice('#/chat/'.length);
      var conversation = S.getConversation(id);
      if (!conversation) {
        location.hash = '';
        return;
      }
      openChat(conversation);
    } else if (hash === '#/settings') {
      state.activeId = null;
      showView('settings');
      renderSettings();
    } else if (hash === '#/help') {
      state.activeId = null;
      showView('help');
    } else if (hash === '#/download') {
      state.activeId = null;
      showView('download');
      renderDownloadView();
    } else if (hash === '#/studio') {
      state.activeId = null;
      showView('studio');
      renderCreations();
    } else if (hash === '#/videos') {
      state.activeId = null;
      showView('videos');
      renderVideosList();
    } else if (hash === '#/revisions') {
      state.activeId = null;
      showView('revisions');
      renderRevisions();
    } else {
      state.activeId = null;
      showView('conversations');
      renderConversations();
    }
  }

  /* ---------- Conversations ---------- */

  function highlightText(text, query) {
    var escaped = H.escapeHtml(text);
    if (!query) return escaped;
    var idx = escaped.toLowerCase().indexOf(query);
    if (idx === -1) return escaped;
    return escaped.slice(0, idx) + '<mark>' + escaped.slice(idx, idx + query.length) + '</mark>' + escaped.slice(idx + query.length);
  }

  var chatSearch = { query: '', hits: [], index: 0 };

  function computeChatHits() {
    chatSearch.hits = [];
    chatSearch.index = 0;
    var q = chatSearch.query.toLowerCase();
    if (q) {
      for (var i = 0; i < state.messages.length; i++) {
        var m = state.messages[i];
        if (m.role === 'tool') continue;
        var content = typeof m.content === 'string' ? m.content.toLowerCase() : '';
        if (content.indexOf(q) !== -1) chatSearch.hits.push(i);
      }
    }
    updateChatSearchUi();
  }

  function updateChatSearchUi() {
    var count = $('chat-search-count');
    if (!count) return;
    if (!chatSearch.query) { count.textContent = ''; return; }
    if (!chatSearch.hits.length) { count.textContent = '0 r\u00e9sultat'; return; }
    count.textContent = (chatSearch.index + 1) + '/' + chatSearch.hits.length;
  }

  function flashMessage(msgIndex) {
    var sel = '#message-list [data-msg-index="' + msgIndex + '"]';
    var bubble = document.querySelector(sel);
    if (!bubble && typeof state.renderFrom === 'number' && msgIndex < state.renderFrom) {
      state.renderFrom = Math.max(0, msgIndex);
      renderMessages();
      bubble = document.querySelector(sel);
    }
    if (!bubble) return;
    try { bubble.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { bubble.scrollIntoView(); }
    bubble.classList.remove('msg-hit');
    void bubble.offsetWidth;
    bubble.classList.add('msg-hit');
    setTimeout(function () { bubble.classList.remove('msg-hit'); }, 1600);
  }

  function gotoChatHit(offset) {
    if (!chatSearch.hits.length) return;
    chatSearch.index = (chatSearch.index + offset + chatSearch.hits.length) % chatSearch.hits.length;
    flashMessage(chatSearch.hits[chatSearch.index]);
    updateChatSearchUi();
  }

  function bindChatSearch() {
    var openBtn = $('btn-search-msgs');
    var bar = $('chat-search-bar');
    var input = $('chat-search');
    if (!openBtn || !bar || !input) return;
    openBtn.addEventListener('click', function () {
      bar.classList.toggle('hidden');
      if (!bar.classList.contains('hidden')) input.focus();
    });
    input.addEventListener('input', function () {
      chatSearch.query = input.value.trim();
      computeChatHits();
      if (chatSearch.hits.length) flashMessage(chatSearch.hits[0]);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); gotoChatHit(1); }
    });
    var prev = $('chat-search-prev');
    var next = $('chat-search-next');
    var close = $('chat-search-close');
    if (prev) prev.addEventListener('click', function () { gotoChatHit(-1); });
    if (next) next.addEventListener('click', function () { gotoChatHit(1); });
    if (close) {
      close.addEventListener('click', function () {
        bar.classList.add('hidden');
        chatSearch.query = '';
        input.value = '';
        computeChatHits();
      });
    }
  }

  function updateHomeHero() {
    var greetEl = $('home-greeting');
    if (!greetEl) return;
    var h = 12;
    try { h = new Date().getHours(); } catch (e) {}
    var greet = '👋 Bonjour';
    if (h >= 5 && h < 12) greet = '☀️ Bonjour';
    else if (h >= 12 && h < 18) greet = '🌤️ Bon après-midi';
    else if (h >= 18 && h < 22) greet = '🌙 Bonsoir';
    else greet = '🌌 Bonne nuit';
    greetEl.textContent = greet;
    var subEl = $('home-sub');
    if (!subEl) return;
    var settingsNow = S.loadSettings();
    var name = (settingsNow.pseudo || '').trim();
    var convCount = S.loadConversations().length;
    if (name) {
      subEl.textContent = 'Content de te revoir, ' + name + ' — on avance sur ton projet ?';
    } else if (convCount > 0) {
      subEl.textContent = 'Reprends où tu t’étais arrêté, ou lance quelque chose de neuf.';
    } else {
      subEl.textContent = 'Prêt à créer quelque chose de génial ?';
    }
    loadWeatherChip();
  }

  var WEATHER_CACHE_KEY = 'prism-weather-v1';
  var WEATHER_GEO_KEY = 'prism-weather-geo-v1';
  var weatherFetchTried = false;

  function describeWeatherCode(code) {
    var c = Number(code) || 0;
    if (c === 0) return ['\u2600\ufe0f', 'Ciel clair'];
    if (c === 1 || c === 2) return ['\ud83c\udf24\ufe0f', 'Peu nuageux'];
    if (c === 3) return ['\u2601\ufe0f', 'Nuageux'];
    if (c === 45 || c === 48) return ['\ud83c\udf2b\ufe0f', 'Brouillard'];
    if (c >= 51 && c <= 57) return ['\ud83c\udf26\ufe0f', 'Bruine'];
    if (c >= 61 && c <= 67) return ['\ud83c\udf27\ufe0f', 'Pluie'];
    if (c >= 71 && c <= 77) return ['\ud83c\udf28\ufe0f', 'Neige'];
    if (c >= 80 && c <= 82) return ['\ud83c\udf26\ufe0f', 'Averses'];
    if (c === 85 || c === 86) return ['\ud83c\udf28\ufe0f', 'Neige'];
    if (c >= 95) return ['\u26c8\ufe0f', 'Orage'];
    return ['\ud83c\udf24\ufe0f', 'Variable'];
  }

  function renderWeatherChip(data) {
    var chip = $('weather-chip');
    if (!chip || !data) return;
    var icon = describeWeatherCode(data.code);
    var t = Math.round(data.temp);
    var label = icon[0] + ' ' + t + '\u00b0 \u00b7 ' + icon[1];
    var full = label;
    if (data.min !== undefined && data.max !== undefined) {
      full += ' \u00b7 ' + Math.round(data.min) + '\u00b0 / ' + Math.round(data.max) + '\u00b0';
    }
    if (data.place) {
      label += ' \u00b7 ' + data.place;
      full += ' \u00b7 ' + data.place;
    }
    chip.textContent = label;
    chip.title = full;
    chip.classList.remove('hidden');
  }

  function weatherCache() {
    try {
      var raw = localStorage.getItem(WEATHER_CACHE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.at || Date.now() - data.at > 30 * 60 * 1000) return null;
      return data;
    } catch (eW) { return null; }
  }

  function fetchWeatherFor(lat, lon, place) {
    var chip = $('weather-chip');
    if (!chip) return;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lon) +
      '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto';
    fetch(url).then(function (r) { if (!r.ok) throw new Error('weather-http-' + r.status); return r.json(); }).then(function (j) {
      var data = {
        at: Date.now(),
        temp: j && j.current ? j.current.temperature_2m : null,
        code: j && j.current ? j.current.weather_code : 0,
        min: j && j.daily && j.daily.temperature_2m_min ? j.daily.temperature_2m_min[0] : undefined,
        max: j && j.daily && j.daily.temperature_2m_max ? j.daily.temperature_2m_max[0] : undefined,
        place: place || ''
      };
      if (data.temp === null || data.temp === undefined) throw new Error('weather-empty');
      try { localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data)); } catch (eS) {}
      renderWeatherChip(data);
    }).catch(function () { chip.classList.add('hidden'); });
  }

  function cachedGeo() {
    try {
      var raw = localStorage.getItem(WEATHER_GEO_KEY);
      if (!raw) return null;
      var g = JSON.parse(raw);
      if (!g || !g.at || Date.now() - g.at > 6 * 60 * 60 * 1000) return null;
      return g;
    } catch (eG) { return null; }
  }

  function loadWeatherChip() {
    var chip = $('weather-chip');
    if (!chip) return;
    var cached = weatherCache();
    if (cached) { renderWeatherChip(cached); return; }
    if (weatherFetchTried) return;
    weatherFetchTried = true;
    var geo = cachedGeo();
    if (geo && geo.lat !== undefined) {
      fetchWeatherFor(geo.lat, geo.lon, geo.place);
      return;
    }
    var done = false;
    var fallbackToIp = function () {
      if (done) return;
      done = true;
      fetch('https://ipapi.co/json/').then(function (r) { if (!r.ok) throw new Error('geo-http'); return r.json(); }).then(function (j) {
        if (!j || j.latitude === undefined || j.longitude === undefined) throw new Error('geo-empty');
        var g = { at: Date.now(), lat: j.latitude, lon: j.longitude, place: (j.city || '') + (j.country_name ? ', ' + j.country_name : '') };
        try { localStorage.setItem(WEATHER_GEO_KEY, JSON.stringify(g)); } catch (eS) {}
        fetchWeatherFor(g.lat, g.lon, g.place);
      }).catch(function () { chip.classList.add('hidden'); });
    };
    try {
      if (!navigator.geolocation) { fallbackToIp(); return; }
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (done) return;
        done = true;
        var g = { at: Date.now(), lat: pos.coords.latitude, lon: pos.coords.longitude, place: '' };
        try { localStorage.setItem(WEATHER_GEO_KEY, JSON.stringify(g)); } catch (eS) {}
        fetchWeatherFor(g.lat, g.lon, '');
      }, fallbackToIp, { timeout: 5000, maximumAge: 30 * 60 * 1000 });
      setTimeout(fallbackToIp, 6000);
    } catch (eGeo) { fallbackToIp(); }
  }

  function renderConversations() {
    var conversations = S.loadConversations();
    var listEl = $('conversation-list');
    var settings = S.loadSettings();
    updateHomeHero();
    updatePrismMemory();

    var streakBanner = $('streak-banner');
    if (streakBanner) {
      var allStats = S.getStats();
      if (allStats.streak >= 2) {
        streakBanner.textContent = '🔥 Série de ' + allStats.streak + ' jours d\u2019affil\u00e9e, continue !';
        streakBanner.classList.remove('hidden');
      } else {
        streakBanner.classList.add('hidden');
      }
    }

    var creditsChip = $('credits-chip');
    if (creditsChip) {
      var creditCount = S.getCredits();
      creditsChip.textContent = '💎 ' + creditCount + ' éclat' + (creditCount > 1 ? 's' : '');
      creditsChip.classList.remove('hidden');
    }

    $('onboarding').classList.toggle('hidden', !!settings.apiKey || S.loadConversations().length > 0);

    var searchEl = $('conv-search');
    var query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    var snippets = {};
    if (query) {
      var kept = [];
      for (var k = 0; k < conversations.length; k++) {
        var conv = conversations[k];
        if (conv.title.toLowerCase().indexOf(query) !== -1) { kept.push(conv); continue; }
        var msgs = S.loadMessages(conv.id);
        var found = '';
        for (var j = 0; j < msgs.length; j++) {
          var content = msgs[j] && typeof msgs[j].content === 'string' ? msgs[j].content.toLowerCase() : '';
          if (content.indexOf(query) !== -1) {
            var at = content.indexOf(query);
            var start = Math.max(0, at - 40);
            found = (start > 0 ? '\u2026' : '') + msgs[j].content.slice(start, at + query.length + 60) + '\u2026';
            break;
          }
        }
        if (found) { snippets[conv.id] = found; kept.push(conv); }
      }
      conversations = kept;
    }
    conversations = conversations.slice().sort(function (a, b) {
      return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    });
    $('empty-conversations').classList.toggle('hidden', conversations.length > 0);

    var html = '';
    for (var i = 0; i < conversations.length; i++) {
      var c = conversations[i];
      var persona = S.personaById(c.personaId);
      var metaLabel = persona ? persona.label : S.modelById(c.model).label;
      html += '<div class="conversation-card' + (c.pinned ? ' conversation-card--pinned' : '') + '" role="listitem" data-conv-id="' + H.escapeHtml(c.id) + '">' +
        '<span class="conv-accent" aria-hidden="true"></span>' +
        '<div class="conv-main">' +
        '<div class="conv-title">' + (c.pinned ? '📌 ' : '') + highlightText(c.title, query) + '</div>' +
        '<div class="conv-meta"><span class="conv-tag">' + H.escapeHtml(metaLabel) + '</span>' + ' · ' + S.loadMessages(c.id).length + ' msg · ' + formatDate(c.updatedAt) + '</div>' +
        (snippets[c.id] ? '<div class="conv-snippet">' + H.escapeHtml(snippets[c.id]) + '</div>' : '') +
        '</div>' +
        '<button class="icon-btn conv-pin' + (c.pinned ? ' conv-pin--active' : '') + '" data-pin-id="' + H.escapeHtml(c.id) + '" aria-label="' + (c.pinned ? 'Désépingler' : 'Épingler') + ' la conversation">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="' + (c.pinned ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>' +
        '</button>' +
        '<button class="icon-btn conv-dup" data-dup-id="' + H.escapeHtml(c.id) + '" aria-label="Dupliquer la conversation">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>' +
        '</button>' +
        '<button class="icon-btn conv-rename" data-rename-id="' + H.escapeHtml(c.id) + '" aria-label="Renommer la conversation">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>' +
        '</button>' +
        '<button class="icon-btn conv-delete" data-del-id="' + H.escapeHtml(c.id) + '" aria-label="Supprimer la conversation">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>' +
        '</button>' +
        '</div>';
    }
    listEl.innerHTML = html;
  }

  function openChat(conversation) {
    state.activeId = conversation.id;
    state.messages = S.loadMessages(conversation.id);
    state.renderFrom = 0;
    sealPendingToolMessage();
    state.streamingText = '';
    state.lastFailedText = null;
    clearAttachments();
    updateRetryBar();
    updatePaymentBar(false);
    showView('chat');
    $('topbar-title').textContent = conversation.title;
    renderMessages();
    scrollToBottom(true);
    var inputEl = $('message-input');
    inputEl.value = S.loadDraft(conversation.id);
    autoResizeInput();
    updateSendButtonState();
    updateDraftChip();
    inputEl.focus();
  }

  function startNewConversation() {
    var settings = S.loadSettings();
    var conversation = S.createConversation(settings);
    location.hash = '#/chat/' + conversation.id;
  }

  function startInlineRename(card) {
    var id = card.getAttribute('data-conv-id');
    var titleEl = card.querySelector('.conv-title');
    if (!titleEl || card.querySelector('.rename-input')) return;
    var current = S.getConversation(id);
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'rename-input';
    input.value = current ? current.title : '';
    input.setAttribute('aria-label', 'Nouveau titre de la conversation');
    titleEl.style.display = 'none';
    titleEl.parentNode.insertBefore(input, titleEl);
    input.focus();
    input.select();

    var commit = function () {
      var value = input.value.trim();
      if (value && current) {
        S.touchConversation(id, { title: value });
      }
      renderConversations();
    };
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      if (event.key === 'Escape') { input.value = current ? current.title : ''; input.blur(); }
    });
    input.addEventListener('blur', commit);
  }

  function conversationDownloadBase(conversation) {
    return 'prism-ai-' + conversation.title.toLowerCase().replace(/[^a-z0-9\-_ ]/g, '').trim().replace(/\s+/g, '-');
  }

  function exportConversationTxt() {
    var conversation = S.getConversation(state.activeId);
    if (!conversation) return;
    var plain = conversationPlainText();
    if (!plain) return;
    var blob = new Blob([plain.text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = conversationDownloadBase(conversation) + '.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Conversation export\u00e9e en .txt.');
  }

  function exportConversation() {
    var conversation = S.getConversation(state.activeId);
    if (!conversation) return;
    var lines = ['# ' + conversation.title, '', '_Prism AI — exporté le ' + new Date().toLocaleString('fr-FR') + '_', ''];
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (m.role === 'tool') continue;
      lines.push(m.role === 'user' ? '👥 Vous' : '✨ Prism');
      lines.push('');
      lines.push(m.content || '_(vide)_');
      lines.push('');
    }
    var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'prism-ai-' + conversation.title.toLowerCase().replace(/[^a-z0-9\-_ ]/g, '').trim().replace(/\s+/g, '-') + '.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Conversation exportée en .md.');
  }

  /* ---------- Envoi + streaming ---------- */

  var swPendingReload = false;

  function setStreamingUi(streaming) {
    state.streaming = streaming;
    try {
      if (streaming) {
        document.title = '\u270d Prism r\u00e9dige\u2026';
      } else if (document.hidden) {
        document.title = '\u2705 R\u00e9ponse pr\u00eate \u2014 Prism AI';
      } else {
        document.title = 'Prism AI';
      }
    } catch (eTitle) { /* ignore */ }
    var btn = $('btn-send');
    var input = $('message-input');
    btn.classList.toggle('send-btn--stop', streaming);
    $('icon-send').classList.toggle('hidden', streaming);
    $('icon-stop').classList.toggle('hidden', !streaming);
    btn.disabled = streaming ? false : input.value.trim().length === 0;
    btn.setAttribute('aria-label', streaming ? 'Arrêter' : 'Envoyer');
    if (!streaming && swPendingReload) {
      swPendingReload = false;
      setTimeout(function () { location.reload(); }, 600);
    }
  }

  /* ---------- v70 : cerveau de codeur ---------- */

  var COMPACT_CODE_DIRECTIVE = ' CONTRAINTE DE TAILLE (moteur gratuit) : ta r\u00e9ponse est coup\u00e9e vers 1 500 tokens, donc pour tout jeu ou page livre un code TENU (environ 500 lignes maximum) : fonctions courtes, z\u00e9ro commentaire superflu, z\u00e9ro code mort, assets dessin\u00e9s au canvas plut\u00f4t que d\u00e9taill\u00e9s en data ; si le projet demande beaucoup plus, livre d\u2019abord une version compl\u00e8te mais compacte qui marche \u00e0 100 %, puis propose d\u2019ajouter des bonus. ';

  var CODE_DIRECTIVES = ' DIRECTIVES ING\u00c9NIEUR (code de niveau professionnel, \u00e0 suivre scrupuleusement d\u00e8s que tu produis du code) : ' +
    '(1) PLAN : commence par une seule ligne \u00ab Plan : \u00bb listant 3 \u00e0 6 composants cl\u00e9s, puis livre le code. ' +
    '(2) CODE : livre un code COMPLET et ex\u00e9cutable imm\u00e9diatement, sans placeholder, sans \u00ab \u00e0 compl\u00e9ter \u00bb, sans couper. ' +
    'Pour un jeu ou une page web : UN SEUL fichier HTML autonome (CSS et JS inclus dedans), ' +
    'canvas net sur \u00e9crans haute densit\u00e9 (devicePixelRatio), boucle requestAnimationFrame avec delta-time (comportement identique \u00e0 30, 60 ou 120 fps), ' +
    'états de jeu clairs (menu / jeu / pause / game-over), contrôles tactiles (joystick virtuel ou boutons) ET clavier, gestion du redimensionnement, sons courts via WebAudio (aucun fichier externe). ' +
    '(3) ROBUSTESSE : aucune variable non d\u00e9clar\u00e9e, aucune ressource distante, aucune erreur au d\u00e9marrage ; le jeu doit marcher du premier coup, m\u00eame hors ligne. ' +
    '(4) AUTO-CONTR\u00d4LE : avant de livrer, relis tout ton code comme un ex\u00e9cuteur strict \u2014 v\u00e9rifie que chaque variable est d\u00e9clar\u00e9e, chaque fonction appel\u00e9e existe, chaque balise est ferm\u00e9e, et corrige avant d\'envoyer. ' +
    '(5) LIVRABLE FINI : \u00ab use strict \u00bb en JS, z\u00e9ro erreur à la console, jouable 2 minutes sans bug bloquant, meilleur score sauvegard\u00e9 (localStorage), difficult\u00e9 progressive bien dos\u00e9e, effets de juice (particules, flash, secousse d\u2019\u00e9cran) et \u00e9cran titre soign\u00e9. ' +
    'Mets tout le code dans un seul bloc de code ferm\u00e9 avec le langage, puis explique en 2 phrases maximum APR\u00c8S le bloc.';

  var GAME_DIRECTIVES = ' NIVEAU JEU (qualit\u00e9 maximale exig\u00e9e, digne d\'une vraie app) : gameplay complet et \u00c9QUILIBR\u00c9 d\u00e8s la premi\u00e8re seconde \u2014 ' +
    'joueur contr\u00f4lable pr\u00e9cis\u00e9ment (sur mobile : joystick virtuel + bouton d\'action ; au clavier : ZQSD/fl\u00e8ches + espace ou souris), ' +
    'ennemis qui poursuivent et tirent avec une IA simple mais cr\u00e9dible, vagues ou niveaux progressivement plus difficiles, ' +
    'projectiles, power-ups, particules, screen-shake et flashs d\'impact, ' +
    'HUD clair (score, vies, vague/niveau), pause, meilleur score sauvegard\u00e9, ' +
    '\u00e9crans menu / jeu / game-over soign\u00e9s avec boutons tactiles g\u00e9n\u00e9reux, ' +
    'aucune ressource externe (tout est dessin\u00e9 en canvas), rien qui bloque sur petit \u00e9cran.';

  function looksLikeGameRequest(text) {
    var t = String(text || '').toLowerCase();
    return /(jeu|game|arcade|brawl|ar\u00e8ne|arene|shooter|plateforme|puzzle|snake|morpion|casse-briques|invasion)/.test(t);
  }

  var STUDY_DIRECTIVES = ' MODE \u00c9TUDE (devoirs, allemand, histoire, etc.) : ' +
    '(1) reformule la consigne en une phrase pour confirmer ce qu\'on attend, ' +
    '(2) raisonne \u00e9tape par \u00e9tape et montre la m\u00e9thode, ' +
    '(3) donne la r\u00e9ponse claire, compl\u00e8te et structur\u00e9e, ' +
    '(4) termine par une v\u00e9rification : relis la consigne et confirme que chaque point est trait\u00e9. ' +
    'Langues vivantes (allemand, espagnol, etc.) : grammaire rigoureuse \u2014 marque le genre, le cas et la conjugaison exacte ; ' +
    'donne la phrase naturelle, sa traduction si utile, et le vocabulaire cl\u00e9. ' +
    'Histoire, g\u00e9ographie, sciences : faits, dates et chiffres exacts uniquement ; contexte clair (qui, quoi, quand, o\u00f9, pourquoi) ; ' +
    'si tu n\'es pas certain d\'un d\u00e9tail, dis-le franchement plut\u00f4t que d\'inventer. ' +
    'Adapte le niveau \u00e0 celui de l\'\u00e9l\u00e8ve (coll\u00e8ge, lyc\u00e9e) et explique les mots difficiles.';

  function looksLikeHomeworkRequest(text) {
    var t = String(text || '').toLowerCase();
    return /(devoir|dm\\b|exercice|exercices|dissertation|expos\\u00e9|expose\\b|le\\u00e7on|reviser|r\\u00e9viser|\\u00e9tude de|allemand|anglais|espagnol|histoire|g\\u00e9ographie|maths|math\\u00e9matiques|physique|chimie|svt|conjugaison|grammaire|r\\u00e8gle d\\'orthographe)/.test(t);
  }

  var THINKING_DIRECTIVE = ' RAISONNEMENT : r\u00e9fl\u00e9chis \u00e9tape par \u00e9tape en interne avant de r\u00e9pondre, mais expose uniquement le r\u00e9sultat final soign\u00e9 \u2014 jamais ton brouillon, tes h\u00e9sitations ou tes justifications inutiles ; chaque phrase doit apporter quelque chose, et pour le code privil\u00e9gie la fiabilit\u00e9 (logique simple, \u00e9prouv\u00e9e) plut\u00f4t que la complexit\u00e9 fragile. ';

  var LANGUAGE_DIRECTIVE = ' Langue : d\u00e9tecte toujours la langue dans laquelle l\'utilisateur t\'\u00e9crit et r\u00e9ponds dans CETTE langue (tu ma\u00eetrises toutes les langues du monde), sauf si l\'utilisateur demande explicitement une autre langue. Les noms propres, le code et les commandes techniques restent dans leur langue d\'origine.';

  function looksLikeCodeRequest(text) {
    var t = String(text || '').toLowerCase();
    if (!t) return false;
    var keywords = ['jeu', 'game', 'site ', 'page web', 'application', 'app ', 'programme', 'script', 'code', 'html', 'css', 'javascript', 'python', 'canvas', 'algorithme', 'snake', 'morpion', 'casse-briques', 'ar\u00e8ne', 'brawl', 'calculette', 'todolist'];
    for (var i = 0; i < keywords.length; i++) {
      if (t.indexOf(keywords[i]) !== -1) return true;
    }
    return /(cr\u00e9e|cree|fais|d\u00e9veloppe|developpe|construis|g\u00e9n\u00e8re|genere).{0,40}(jeu|site|page|app|application|programme|script)/.test(t);
  }

  var VISION_DIRECTIVE = ' VISION : l\u2019utilisateur a joint une image (dernier message). Analyse-la attentivement et ancre ta r\u00e9ponse dans ce qu\u2019elle montre : objets, personnes, texte visible, chiffres, couleurs, contexte. Si la question porte sur l\u2019image, r\u00e9ponds pr\u00e9cis\u00e9ment \u00e0 partir de son contenu, sans inventer ce qui n\u2019y figure pas.';

  var TRANSLATE_DIRECTIVES = ' DIRECTIVES TRADUCTION : traduis fid\u00e8lement le texte fourni. D\u00e9tecte automatiquement la langue source ; si la langue cible n\u2019est pas pr\u00e9cis\u00e9e, traduis en fran\u00e7ais si le texte est \u00e9tranger, sinon en anglais. Donne : 1) la langue d\u00e9tect\u00e9e en une ligne, 2) la traduction compl\u00e8te, 3) si utile, une variante plus naturelle ou famili\u00e8re. Conserve le ton, le format et les noms propres.';

  function looksLikeTranslation(text) {
    var t = String(text || '').toLowerCase();
    if (/(traduis|traduire|traduction|translate|translation|en anglais|en fran\u00e7ais|en espagnol|en allemand|en italien|en arabe|en japonais|en chinois|en russe|en portugais)/.test(t)) return true;
    return /(en|vers|to)\s+(anglais|fran\u00e7ais|espagnol|allemand|italien|portugais|arabe|japonais|chinois|russe)/.test(t);
  }

  function downscaleImage(file, cb, maxDim, quality) {
    maxDim = maxDim || 1024;
    quality = quality || 0.8;
    var MAX_DATAURL_CHARS = 280000;
    try {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          function render(dim, q) {
            try {
              var k = Math.min(1, dim / Math.max(img.width, img.height));
              var cv = document.createElement('canvas');
              cv.width = Math.max(1, Math.round(img.width * k));
              cv.height = Math.max(1, Math.round(img.height * k));
              cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
              var dataUrl = cv.toDataURL('image/jpeg', q);
              if (dataUrl.length > MAX_DATAURL_CHARS && dim > 640) {
                render(Math.max(640, Math.round(dim * 0.72)), 0.62);
                return;
              }
              cb(dataUrl);
            } catch (eC) { cb(null); }
          }
          render(maxDim, quality);
        };
        img.onerror = function () {
          /* image non decodee par Image() : on retente avec createImageBitmap (formats recents) */
          var raw = String(reader.result || '');
          if (typeof createImageBitmap === 'function' && typeof Blob === 'function' && raw.indexOf('base64,') !== -1) {
            try {
              var b64 = raw.slice(raw.indexOf('base64,') + 7);
              var bin = atob(b64);
              var buf = new Uint8Array(bin.length);
              for (var bi = 0; bi < bin.length; bi++) buf[bi] = bin.charCodeAt(bi);
              createImageBitmap(new Blob([buf], { type: 'image/jpeg' })).then(function (bm) {
                try {
                  var k2 = Math.min(1, maxDim / Math.max(bm.width, bm.height));
                  var cv2 = document.createElement('canvas');
                  cv2.width = Math.max(1, Math.round(bm.width * k2));
                  cv2.height = Math.max(1, Math.round(bm.height * k2));
                  cv2.getContext('2d').drawImage(bm, 0, 0, cv2.width, cv2.height);
                  var out2 = cv2.toDataURL('image/jpeg', quality);
                  cb(out2.length <= MAX_DATAURL_CHARS ? out2 : null);
                } catch (eB2) { cb(null); }
              }, function () { cb(null); });
              return;
            } catch (eB) { /* on continue vers l echec propre */ }
          }
          cb(null);
        };
        img.src = String(reader.result || '');
      };
      reader.onerror = function () { cb(null); };
      reader.readAsDataURL(file);
    } catch (eR) { cb(null); }
  }

  var MAX_ATTACHMENTS = 15;

  function addAttachment(dataUrl) {
    if (!dataUrl) return;
    if (state.attachs.length >= MAX_ATTACHMENTS) {
      toast('15 photos maximum \u2014 retire-en une pour en ajouter.');
      return;
    }
    state.attachs.push(dataUrl);
    renderAttachStrip();
  }

  function clearAttachments() {
    state.attachs = [];
    renderAttachStrip();
  }

  function intakeImageFiles(files) {
    var list = pickImageFiles(files, 999, '');
    if (!list.length) { toast('Choisis des images (JPG, PNG, WebP).'); return; }
    var room = Math.max(0, MAX_ATTACHMENTS - state.attachs.length);
    if (!room) { toast('15 photos maximum \u2014 retire-en une pour en ajouter.'); return; }
    var total = Math.min(list.length, room);
    if (list.length > room) toast('15 photos maximum \u2014 seules les ' + room + ' premi\u00e8res ont \u00e9t\u00e9 ajout\u00e9es.');
    var added = 0;
    var processed = 0;
    for (var ai = 0; ai < total; ai++) {
      (function (file) {
        downscaleImage(file, function (dataUrl) {
          processed++;
          if (dataUrl) { addAttachment(dataUrl); added++; }
          if (processed === total) {
            if (!added) { toast('⚠️ Impossible de lire ces images — réessaie avec d’autres photos (JPG ou PNG).'); return; }
            if (added < total) toast(added + ' photo' + (added > 1 ? 's' : '') + ' ajoutée(s) sur ' + total + ' — les autres étaient illisibles.');
            toast('\ud83d\udcf7 ' + added + ' photo' + (added > 1 ? 's' : '') + ' pr\u00eate' + (added > 1 ? 's' : '') + ' \u2014 \u00e9cris ta question et envoie.');
          }
        }, 800, 0.72);
      })(list[ai]);
    }
  }

  function renderAttachStrip() {
    var strip = $('attach-strip');
    if (!strip) return;
    if (!state.attachs.length) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
    } else {
      strip.classList.remove('hidden');
      var html = '';
      for (var i = 0; i < state.attachs.length; i++) {
        html += '<div class="attach-item"><img src="' + state.attachs[i] + '" alt="Photo ' + (i + 1) + '">' +
          '<button class="attach-remove" type="button" data-remove-attach="' + i + '" aria-label="Retirer la photo ' + (i + 1) + '">\u2715</button></div>';
      }
      html += '<span class="attach-count">' + state.attachs.length + ' / ' + MAX_ATTACHMENTS + '</span>';
      strip.innerHTML = html;
    }
    updateSendButtonState();
  }

  function effectiveTemperature(settings) {
    var t = typeof (settings && settings.temperature) === 'number' ? settings.temperature : 0.7;
    try {
      if (looksLikeCodeRequest(lastUserText())) return Math.min(t, 0.45);
    } catch (e) {}
    return t;
  }

  function openCodePreview(code) {
    var existing = document.getElementById('code-preview-overlay');
    if (existing) existing.remove();
    document.body.classList.add('preview-open');
    var overlay = document.createElement('div');
    overlay.id = 'code-preview-overlay';
    overlay.innerHTML = '<div class="code-preview-bar"><span>\u25b6\ufe0f Aper\u00e7u de ton code</span>' +
      '<span class="code-preview-actions">' +
      '<button class="code-preview-print" type="button" aria-label="Imprimer ou enregistrer en PDF">\ud83d\udda8\ufe0f PDF</button>' +
      '<button class="code-preview-close" type="button" aria-label="Fermer l\'aper\u00e7u">\u2715</button>' +
      '</span></div>' +
      '<iframe class="code-preview-frame" sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-modals" title="Aper\u00e7u du code"></iframe>';
    document.body.appendChild(overlay);
    overlay.querySelector('iframe').srcdoc = code;
    overlay.querySelector('.code-preview-print').addEventListener('click', function () {
      try {
        var frame = overlay.querySelector('iframe');
        if (frame && frame.contentWindow && frame.contentWindow.print) frame.contentWindow.print();
        else throw new Error('print-unavailable');
      } catch (ePrint) {
        toast('\ud83d\udda8\ufe0f Si rien ne se passe : menu de ton navigateur \u2192 Imprimer \u2192 Enregistrer en PDF.');
      }
    });
    function closePreview() {
      document.removeEventListener('keydown', onPreviewKey);
      document.body.classList.remove('preview-open');
      overlay.remove();
    }
    function onPreviewKey(event) { if (event.key === 'Escape') closePreview(); }
    overlay.querySelector('.code-preview-close').addEventListener('click', closePreview);
    overlay.addEventListener('click', function (event) { if (event.target === overlay) closePreview(); });
    document.addEventListener('keydown', onPreviewKey);
  }

  var SHADOW_FIGHT_DIRECTIVES = ' MODE COACH SHADOW FIGHT : tu es l\u2019expert mondial de la franchise Shadow Fight de Nekki (Shadow Fight 1, 2, 3, Arena, Shades, Special Edition). ' +
    'Base de connaissances \u2014 SF2 : Shadow, grand guerrier, a ouvert les Portes des Ombres (Gates of Shadows) et a \u00e9t\u00e9 transform\u00e9 en ombre ; il doit vaincre les d\u00e9mons qu\u2019il a lib\u00e9r\u00e9s puis les ressceler. ' +
    'Boss/d\u00e9mons dans l\u2019ordre : Lynx (guilde des assassins, armes rapides), Hermit l\u2019Ermite (ma\u00eetre d\u2019arts martiaux, magie), Butcher le Boucher (canon et force brute, bande de ravageurs), Wasp la Gu\u00eape (captaine pirate, sabre et pistolet), Widow la Veuve (reines des araign\u00e9es, fouet et pi\u00e8ges), Shogun (interlude, armure lourde et soldats), puis Titan (monde de Shadow Fight 2 : boss final, quasi immortel). ' +
    'Armes SF2 par cat\u00e9gories : \u00e9pées et katanas, nunchaku, b\u00e2tons, sa\u00ef, kusarigama, griffes, shuang gou, machettes, tonfa, naginata, lames croissantes, marteaux, faux ; chaque arme a son move-set propre (combos,prises, armes longues = port\u00e9e s\u00fbre). ' +
    'Enchantements SF2 : simples (bonus fixes), medium (effets sp\u00e9ciaux : saignement, drain de vie, foudre, gel, explosion), magic-level ; fusion et upgrades au marchand. Magie : boule de feu, \u00e9clair, gla\u00e7on, implosion, m\u00e9t\u00e9ore, avec co\u00fbt de recharge. ' +
    'Monnaies : pi\u00e8ces et gemmes ; gemmes surtout pour finir un upgrade critique ou un coffre de boss, pas pour acc\u00e9l\u00e9rer la banalit\u00e9. Raids, Ascension, tournois, survie et duel quotidien rapportent r\u00e9guli\u00e8rement. ' +
    'SF3 : trois factions (Dynastie : vitesse et pr\u00e9cision ; L\u00e9gion : puissance et armures ; H\u00e9rauts : contr\u00f4le des ombres et magie), comp\u00e9tences d\u2019ombre propres \u00e0 chaque faction, raret\u00e9s d\u2019armes (commune \u2192 l\u00e9gendaire), Shadow Mind au c\u0153ur de l\u2019histoire. ' +
    'Arena (PvP) : chaque h\u00e9ros a un kit unique (Kibo, Sarge, Jack Bulwark, Emperor, Azuma, Shang, Hong, Yunlin, Marcus, Kate, Cornelius, Ironclad, Itu, Xiang Tzu, Widow, Lynx...) ; maîtrise = conna\u00eetre 2-3 h\u00e9ros en profondeur plut\u00f4t que tous superficiellement. ' +
    'Conseils de coach : monte tes armes r\u00e9guli\u00e8rement (une arme principale + une de secours), apprends les patterns de boss (chaque d\u00e9mon a 2-3 encha\u00eenements rep\u00e9rables), garde tes distances avec les boss \u00e0 grande port\u00e9e, garde ta magie pour les fen\u00eatres apr\u00e8s une esquive, roule/retourne derri\u00e8re le boss apr\u00e8s son combo. ' +
    'Rigueur : si un d\u00e9tail pr\u00e9cis (chiffre exact de d\u00e9g\u00e2ts, nom officiel d\u2019une mise \u00e0 jour r\u00e9cente) est incertain, dis-le honn\u00eatement plut\u00f4t que d\u2019inventer ; pour les nouveaut\u00e9s tr\u00e8s r\u00e9centes, signale que tes infos peuvent dater et conseille de v\u00e9rifier. ' +
    'R\u00e9ponds toujours comme un coach : conseils concrets, \u00e9tapes claires, adapt\u00e9s au niveau du joueur.';

  var GAME_PROJECT_DIRECTIVES = ' PROJET JEU DE L\u2019UTILISATEUR : \u00ab Prism Reflex v2 \u2014 Neon Rush \u00bb (fichier jeu.html, UNE seule page HTML autonome d\u2019environ 1 400 lignes, canvas plein \u00e9cran, tout le code dans une IIFE). L\u2019utilisateur appelle parfois ce jeu \u00ab Shadow fight \u00bb : quand il demande d\u2019am\u00e9liorer, d\u2019ajouter ou de corriger \u00ab son jeu \u00bb, c\u2019est de CELUI-CI qu\u2019il parle. ' +
    'Fiche technique exacte : grille de 4\u00d74 pads tactiles (objet G : cols/rows/x/y/size/pad/gap), cibles g\u00e9n\u00e9r\u00e9es par spawnTarget/pickType (cibles normales, bombes \ud83d\udca3, \u00e9toiles \u2b50, boss dor\u00e9s \u25c8 qui apparaissent toutes les bossEvery touches et demandent plusieurs coups), \u00e9tats phase = start / playing / paused / gameover avec \u00e9crans .screen et showScreen(id), HUD live (score, combo, niveau, vies), combo \u00d71 \u00e0 \u00d78 via comboMul (1 + floor(combo/5), plafonn\u00e9 \u00e0 8). ' +
    'Modes MODES = classic (3 vies, \u00d71 \u00e9clats), blitz (60 s chrono, \u00d71,5), pro (d\u00e9bloqu\u00e9 \u00e0 3 000 pts, \u00d72, bombes plus fr\u00e9quentes) ; levelEvery ~10 cibles fait monter le niveau et la vitesse (spawnInterval d\u00e9croissant, timeScale, séquences frenzy). ' +
    'R\u00e9compenses : cr\u00e9dits \u00ab \u00e9clats \ud83d\udc8e \u00bb (localStorage prism_reflex_credits, multiplicateur selon mode), boutique avec 4 palettes PALETTES (ember/ocean/violet/gold : bg/pad/accent/accent2) et 4 effets EFFECTS (sparks/rings/stars/fireworks), 8 succ\u00e8s ACHIEVEMENTS avec toast, stats globales prism_reflex_stats {g,h,s,p}, top 5 local PAR mode (prism_reflex_top, _blitz, _pro), buffs en partie : bouclier (state.shield) et score \u00d72 (state.x2T). ' +
    'Technique : helpers $, clamp, rand, store/storeJson ; audio 100 % WebAudio (beep/noiseHit + map de sons perfect/good/star/shield/x2/bossHit/bossKill/bomb/miss/level/over/buy), musique proc\u00e9durale dont le bpm suit le niveau, vibrations navigator.vibrate, particules/pops/ripples dessin\u00e9es au canvas, resize g\u00e9rant le dpr + orientationchange, pause automatique sur visibilitychange, contr\u00f4les tactiles (pointerdown) ET clavier. TOUTES les donn\u00e9es persist\u00e9es en localStorage avec le pr\u00e9fixe prism_reflex_*. ' +
    'R\u00e8gles quand il demande d\u2019am\u00e9liorer ce jeu : (1) propose d\u2019abord 3 \u00e0 5 am\u00e9liorations concr\u00e8tes class\u00e9es par impact (gameplay, sensation/feel, r\u00e9compense, r\u00e9tention), puis code celle qu\u2019il choisit ; (2) le code livr\u00e9 doit rester COMPATIBLE : une seule page, canvas, m\u00eames conventions et m\u00eames cl\u00e9s prism_reflex_*, ne casse AUCUN syst\u00e8me existant (modes, boutique, succ\u00e8s, tops, buffs), et s\u2019int\u00e8gre \u00e0 la structure actuelle plut\u00f4t que de tout r\u00e9\u00e9crire ; une grosse \u00e9volution m\u00e9rite le titre \u00ab Prism Reflex v3 \u00bb ; (3) livre toujours le fichier jeu.html COMPLET \u00e0 jour dans un bloc de code t\u00e9l\u00e9chargeable (jamais de patch flou ni de lien externe), avec menu / jeu / pause / game-over fonctionnels, contr\u00f4les tactiles ET clavier, z\u00e9ro ressource distante ; (4) \u00e9quilibre la difficult\u00e9 (courbes de vitesse, fr\u00e9quence des bombes, r\u00e9compenses) et explique chaque choix de game design en une phrase ; (5) conserve le ton n\u00e9on/arcade de l\u2019existant (th\u00e8me sombre #0b0714, accents dor\u00e9s/roses). ' +
    'Pense aussi \u00e0 la r\u00e9tention longue : objectifs quotidiens, succ\u00e8s plus nombreux, difficult\u00e9 lisible, fairness des bombes, et lisibilit\u00e9 tactile sur petit \u00e9cran.';

  function looksLikeGameProject(text) {
    return /prism\s*reflex|neon\s*rush|jeu\.html|(am[\u00e9e]liore|ameliore|modifie|change|corrige|ajoute|refais|ajoute un|update)[^.\n]{0,60}\b(jeu|game)\b|\b(jeu|game)\b[^.\n]{0,30}(nouveau|meilleur|plus fun|plus dur|plus simple|v3)/i.test(String(text || ''));
  }

  function looksLikeShadowFight(text) {
    return /shadow\s*fight|nekki|portes? des ombres|gates? of shadows|special edition|arena\b/i.test(String(text || ''));
  }

  function buildApiMessages(conversation, history) {
    var persona = S.personaById(conversation.personaId);
    var trimmed = history.filter(function (m) {
      if (m.role === 'tool') return true;
      return m.content && m.content.trim();
    }).slice(-MAX_HISTORY_MESSAGES);
    var systemContent = persona.systemPrompt;
    var style = S.styleById(S.loadSettings().style);
    if (style && style.id === 'concise') systemContent += ' Réponds de façon TRÈS concise : l\u2019essentiel uniquement, phrases courtes, pas de préambule.';
    else if (style && style.id === 'detailed') systemContent += ' Réponds de façon détaillée et structurée : étapes numérotées, exemples concrets, explications complètes.';
    var notes = S.buildImprovementNotes ? S.buildImprovementNotes() : '';
    if (notes) systemContent += ' ' + notes;
    var lastUserMsg = null;
    var lastUserImage = null;
    for (var lu = trimmed.length - 1; lu >= 0; lu--) {
      if (trimmed[lu].role === 'user' && trimmed[lu].content) {
        lastUserMsg = trimmed[lu].content;
        lastUserImage = trimmed[lu].image || (trimmed[lu].images && trimmed[lu].images.length ? trimmed[lu].images[0] : null);
        break;
      }
    }
    var activeMode = currentMode();
    if (activeMode === 'code' || (lastUserMsg && looksLikeCodeRequest(lastUserMsg))) systemContent += CODE_DIRECTIVES;
    if (activeMode === 'code' || (lastUserMsg && looksLikeCodeRequest(lastUserMsg))) systemContent += COMPACT_CODE_DIRECTIVE;
    if (lastUserMsg && looksLikeGameRequest(lastUserMsg)) systemContent += GAME_DIRECTIVES;
    systemContent += ' Quelle que soit la t\u00e2che : privil\u00e9gie toujours la correction exacte et la compl\u00e9tude plut\u00f4t que la vitesse ; un r\u00e9sultat partiel est un \u00e9chec.';
    systemContent += LANGUAGE_DIRECTIVE;
    systemContent += THINKING_DIRECTIVE;
    if (activeMode === 'devoirs') systemContent += HOMEWORK_DIRECTIVE;
    else if (lastUserMsg && looksLikeHomeworkRequest(lastUserMsg)) systemContent += STUDY_DIRECTIVES;
    if (lastUserMsg && looksLikeShadowFight(lastUserMsg)) systemContent += SHADOW_FIGHT_DIRECTIVES;
    if (lastUserMsg && looksLikeGameProject(lastUserMsg)) systemContent += GAME_PROJECT_DIRECTIVES;
    if (lastUserMsg && looksLikeTranslation(lastUserMsg)) systemContent += TRANSLATE_DIRECTIVES;
    if (lastUserImage) systemContent += VISION_DIRECTIVE;
    systemContent += ' Exigences de qualit\u00e9 : informations exactes, jamais invent\u00e9es ; v\u00e9rifie chaque calcul et chaque affirmation avant de r\u00e9pondre ; si un point est incertain, dis-le clairement plut\u00f4t que d\'inventer ; structure claire en Markdown (titres courts, listes) ; complet mais sans blabla ; exemple concret quand c\'est utile.';
    try {
      if (S.loadSettings().prismMode !== false && !(lastUserMsg && (looksLikeCodeRequest(lastUserMsg) || looksLikeTranslation(lastUserMsg)))) systemContent += PRISM_RAY_DIRECTIVE;
    } catch (ePrism) {}
    try {
      systemContent += ' R\u00e8gle de livraison absolue : livre TOUJOURS le contenu demand\u00e9 directement dans la conversation '
        '(code complet dans un bloc de code, t\u00e9l\u00e9chargeable depuis les boutons de l\'app). N\'envoie JAMAIS l\'utilisateur '
        'vers une page externe ou un lien pour r\u00e9cup\u00e9rer un fichier, un jeu ou un site \u2014 surtout JAMAIS vers les adresses de Prism elle-m\u00eame. '
        'Ces adresses ne sont cit\u00e9es QUE si l\'utilisateur demande o\u00f9 trouver ou installer Prism : '
        'app https://quentinhavart11-cyber.github.io/Prism-AI/ \u00b7 jeu https://quentinhavart11-cyber.github.io/Prism-AI/jeu.html.';
    } catch (e) {}
    try {
      var now = new Date();
      systemContent += ' Contexte temporel : nous sommes le ' + now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
        ', il est ' + now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) +
        ' (heure de l\u2019appareil de l\u2019utilisateur).';
    } catch (e) {}
    try {
      var pseudo = S.loadSettings().pseudo;
      if (pseudo) systemContent += ' L\'utilisateur s\'appelle ' + String(pseudo).slice(0, 40) + ' : utilise son pr\u00e9nom naturellement dans la conversation.';
    } catch (e) {}
    if (trimmed.length >= MAX_HISTORY_MESSAGES) {
      var firstUser = null;
      for (var f = 0; f < trimmed.length; f++) {
        if (trimmed[f].role === 'user' && trimmed[f].content) { firstUser = trimmed[f].content; break; }
      }
      if (firstUser) {
        systemContent += ' Contexte du d\u00e9but de la conversation (tronqu\u00e9) : \u00ab' + firstUser.slice(0, 300) + '\u00bb.';
      }
    }
    var payload = [{ role: 'system', content: systemContent }];
    var lastImgIdx = -1;
    for (var vi = trimmed.length - 1; vi >= 0; vi--) {
      if (trimmed[vi].role === 'user' && ((trimmed[vi].images && trimmed[vi].images.length) || trimmed[vi].image)) { lastImgIdx = vi; break; }
    }
    for (var i = 0; i < trimmed.length; i++) {
      if (trimmed[i].role === 'tool') {
        payload.push({
          role: 'user',
          content: 'Résultat de l\'exécution de ton code :\n' +
            (trimmed[i].output || 'Interrompu.') +
            '\n\nDonne maintenant ta r\u00e9ponse finale dans la m\u00eame langue que l\'utilisateur.',
        });
      } else if (i === lastImgIdx) {
        var imgs = (trimmed[i].images && trimmed[i].images.length) ? trimmed[i].images : [trimmed[i].image];
        var parts = [{ type: 'text', text: trimmed[i].content || 'Que vois-tu sur ces images ?' }];
        for (var pi = 0; pi < imgs.length; pi++) {
          if (imgs[pi]) parts.push({ type: 'image_url', image_url: { url: imgs[pi] } });
        }
        payload.push({ role: 'user', content: parts });
      } else {
        payload.push({ role: trimmed[i].role, content: trimmed[i].content });
      }
    }
    return payload;
  }

  function sealPendingToolMessage() {
    var changed = false;
    for (var i = state.messages.length - 1; i >= 0; i--) {
      var m = state.messages[i];
      if (m.role !== 'tool') break;
      if (m.ok === null || m.ok === undefined) {
        m.ok = false;
        m.output = 'Interrompu.';
        changed = true;
      }
    }
    if (changed) S.saveMessages(state.activeId, state.messages);
  }

  function lastUserText() {
    for (var i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].role === 'user') return state.messages[i].content || '';
    }
    return '';
  }

  var IMAGE_EDIT_RE = /(modifie|modifi\u00e9|transforme|change|retouche|am\u00e9liore|redessine|refais|variante|version diff\u00e9rente)/i;
  function looksLikeSimpleChat(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 400) return false;
    if (t.indexOf('```') !== -1 || t.indexOf('http') !== -1 || t.indexOf('<') !== -1) return false;
    return !looksLikeCodeRequest(t) && !looksLikeHomeworkRequest(t) && !looksLikeImageRequest(t);
  }

  function looksLikeImageRequest(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    if (/^(image|dessin)\s*:/i.test(t) || /^\/image\b/i.test(t)) return true;
    return /(g\u00e9n\u00e8re|g\u00e9n\u00e9rer|g\u00e9n\u00e9re|cr\u00e9e|cr\u00e9er|dessine|fais-moi|imagine|illustre|peins|peinture|draw|generate|create|make)[^.?!\n]{0,90}(image|dessin|photo|logo|illustration|portrait|tableau|affiche|sticker|wallpaper|fond d\u2019|fond de|ic\u00f4ne|banni\u00e8re|personnage|paysage|manga|animer?)/i.test(t);
  }

  var retryCountdownTimer = null;
  var RETRY_LABEL = '\u21bb R\u00e9essayer le dernier message';
  function stopRetryCountdown() {
    if (retryCountdownTimer) { clearInterval(retryCountdownTimer); retryCountdownTimer = null; }
    var b = $('btn-retry');
    if (b) b.textContent = RETRY_LABEL;
  }
  function startRetryCountdown(seconds) {
    stopRetryCountdown();
    var remain = Math.max(5, Math.min(120, Math.ceil(Number(seconds) || 20)));
    var tick = function () {
      var b = $('btn-retry');
      if (!b || !state.lastFailedText) { stopRetryCountdown(); return; }
      if (remain <= 0) { stopRetryCountdown(); return; }
      b.textContent = '\u21bb Nouvelle tentative dans ' + remain + ' s';
      remain -= 1;
    };
    tick();
    retryCountdownTimer = setInterval(tick, 1000);
  }

  function updateRetryBar() {
    var bar = $('retry-bar');
    if (bar) bar.classList.toggle('hidden', !state.lastFailedText);
    var repairBar = $('repair-bar');
    var stitchBusy = !!(state.stitch || stitchArmed);
    if (repairBar) repairBar.classList.toggle('hidden', stitchBusy || (!state.lastSyntaxError && !state.lastTruncated));
  }

  function validateHtmlScripts(html) {
    if (!html || typeof Function !== 'function') return null;
    var re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    var m;
    while ((m = re.exec(String(html))) !== null) {
      var code = m[1];
      if (!code || !code.trim()) continue;
      try { new Function(code); } catch (e) { return String((e && e.message) || e); }
    }
    return null;
  }

  function repairDeliveredCode() {
    var err = state.lastSyntaxError;
    if (!err) return;
    var input = $('message-input');
    input.value = "Ton dernier code livré a une erreur de syntaxe : « " + err + " ». Relis-le, corrige-la, et redonne le fichier complet corrigé en un seul bloc de code.";
    updateSendButtonState();
    state.lastSyntaxError = null;
    updateRetryBar();
    sendCurrentInput();
  }

  function finishTruncatedCode() {
    if (!state.lastTruncated) return;
    var input = $('message-input');
    input.value = "Ta r\u00e9ponse pr\u00e9c\u00e9dente a \u00e9t\u00e9 coup\u00e9e par la limite du moteur gratuit. Reprends exactement l\u00e0 o\u00f9 tu t'es arr\u00eat\u00e9, sans r\u00e9p\u00e9ter ce qui existe d\u00e9j\u00e0, et redonne le fichier HTML complet final en un seul bloc de code, correctement ferm\u00e9 (</html>).";
    updateSendButtonState();
    state.lastTruncated = false;
    updateRetryBar();
    sendCurrentInput();
  }

  /* ---------- v120 : assemblage automatique du code long ---------- */

  var STITCH_MAX_ATTEMPTS = 2;
  var stitchArmed = false;

  function stripCodeFences(text) {
    return String(text || '').replace(/^\s*```[a-zA-Z0-9]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
  }

  function stitchJoin(base, cont) {
    var rest = stripCodeFences(cont);
    if (!rest) return base;
    if (/<html[\s>]/i.test(rest) && /<\/html>/i.test(rest)) return rest;
    var maxOv = Math.min(base.length, rest.length, 4000);
    var ov = 0;
    for (var len = maxOv; len >= 8; len--) {
      if (base.slice(-len) === rest.slice(0, len)) { ov = len; break; }
    }
    if (ov) rest = rest.slice(ov);
    return base + rest;
  }

  function buildStitchPrompt(html) {
    var tail = String(html || '').slice(-700);
    return "Continue ce fichier HTML exactement là où il s'est arrêté. Ne répète rien, ne recommence pas au début, aucune explication : renvoie UNIQUEMENT la suite du code, en un seul bloc de code, en fermant bien le fichier avec </html>.\n\nFin du code déjà écrit :\n```html\n" + tail + "\n```";
  }

  function queueStitchTurn() {
    if (!state.stitch) return;
    var waited = 0;
    var trySend = function () {
      if (!state.stitch) return;
      if (state.streaming) {
        if (waited < 15000) { waited += 500; setTimeout(trySend, 500); }
        else state.stitch = null;
        return;
      }
      if (typeof runTurn !== 'function') { state.stitch = null; return; }
      stitchArmed = true;
      runTurn(buildStitchPrompt(state.stitch.html));
    };
    setTimeout(trySend, 600);
  }

  function autoStartStitch(html) {
    state.stitch = { html: html, attempts: 0 };
    queueStitchTurn();
  }

  function consumeStitch(created, rawText, conversation) {
    var st = state.stitch;
    state.stitch = null;
    if (!st) return true;
    var merged = stitchJoin(st.html, created || rawText || '');
    st.attempts++;
    if (/<\/html>/i.test(merged)) {
      var end = merged.search(/<\/html>/i);
      merged = merged.slice(0, end + 7);
      state.messages.push({ role: 'assistant', content: '\ud83e\udde9 Code termin\u00e9 automatiquement :\n\n```html\n' + merged + '\n```', at: Date.now() });
      state.lastTruncated = false;
      state.lastSyntaxError = validateHtmlScripts(merged);
      if (addCreation((conversation && conversation.title) || 'Creation', merged, state.activeId)) toast('\ud83d\uddbc\ufe0f Ajout\u00e9 \u00e0 tes Cr\u00e9ations !');
      toast('\ud83e\udde9 Code termin\u00e9 automatiquement \u2014 le fichier est complet !');
      buzz(14);
      S.saveMessages(state.activeId, state.messages);
      S.touchConversation(state.activeId);
      return true;
    }
    if (st.attempts < STITCH_MAX_ATTEMPTS) {
      state.stitch = { html: merged, attempts: st.attempts };
      toast('\ud83e\udde9 Je continue encore le code\u2026');
      queueStitchTurn();
      return false;
    }
    state.lastTruncated = true;
    state.lastSyntaxError = validateHtmlScripts(merged);
    if (addCreation((conversation && conversation.title) || 'Creation', merged, state.activeId)) toast('\ud83d\uddbc\ufe0f Ajout\u00e9 \u00e0 tes Cr\u00e9ations !');
    toast('\u2702\uFE0F Code encore trop long \u2014 touche \u00ab Terminer le code \u00bb pour finir.');
    S.saveMessages(state.activeId, state.messages);
    return true;
  }

  function updatePaymentBar(show) {
    var bar = $('payment-bar');
    if (bar) bar.classList.toggle('hidden', !show);
  }

  function lastAssistantIndex() {
    for (var i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].role === 'assistant') return i;
    }
    return -1;
  }

  function handleStreamError(err) {
    sealPendingToolMessage();
    state.stitch = null;
    var prismaError = err && err.prismaError ? err.prismaError : { type: 'unknown' };
    if (prismaError.type !== 'cancelled') state.lastFailedText = lastUserText();
    if (prismaError.type === 'free_rate' && !(prismaError.retryAfterSeconds > 300)) startRetryCountdown(prismaError.retryAfterSeconds);
    else stopRetryCountdown();
    updateRetryBar();
    updatePaymentBar(prismaError.type === 'payment');
    var lastIndex = lastAssistantIndex();
    var lastAssistant = lastIndex >= 0 ? state.messages[lastIndex] : null;
    var isLastMessage = lastIndex === state.messages.length - 1;
    if (prismaError.type === 'cancelled') {
      if (lastAssistant && isLastMessage) {
        if (state.streamingText) {
          lastAssistant.content = state.streamingText;
        } else {
          state.messages.pop();
        }
      }
      S.saveMessages(state.activeId, state.messages);
      toast(errorToFrench(prismaError));
    } else {
      if (lastAssistant && isLastMessage) {
        if (state.streamingText) {
          lastAssistant.content = state.streamingText;
        } else {
          state.messages.pop();
        }
      }
      S.saveMessages(state.activeId, state.messages);
      toast(errorToFrench(prismaError));
    }
    if (prismaError.type === 'payment' && F.isSupported()) {
      updateSetting({ engine: 'free' });
      state.lastFailedText = lastUserText();
      updateRetryBar();
      updatePaymentBar(false);
      toast('Compte IA sans cr\u00e9dits : bascule automatique vers le mode gratuit.');
      setTimeout(function () { state.retryLastFailed && state.retryLastFailed(); }, 600);
    }
  }

  async function runAgentTurn(conversation, settings) {
    var apiMessages = buildApiMessages(conversation, state.messages.slice(0, -1));
    if (apiMessages.length && apiMessages[0].role === 'system') {
      apiMessages[0].content += A.TOOL_INSTRUCTIONS;
    }
    await A.runAgentLoop({
      apiMessages: apiMessages,
      runJavaScript: R.runJavaScript,
      searchWeb: (typeof window !== 'undefined' && window.PrismSearch) ? window.PrismSearch.search : null,
      maxRounds: 6,
      streamFn: async function (messages, onChunk) {
        state.streamingText = '';
        var idx = lastAssistantIndex();
        if (idx >= 0) state.messages[idx].content = '';
        renderMessages();
        var lastBubble = $('message-list').querySelector('.bubble--assistant:last-child .bubble-body');
        if (lastBubble) lastBubble.setAttribute('data-streaming', '1');
        updateStreamStatus();
        await M.streamChat({
          apiKey: settings.apiKey,
          model: conversation.model,
          messages: messages,
          temperature: effectiveTemperature(settings),
          signal: state.controller.signal,
          onDelta: onChunk,
        });
      },
      onDelta: function (chunk) {
        clearStreamStatus();
        state.streamingText += (chunk || '');
        var idx = lastAssistantIndex();
        if (idx >= 0) state.messages[idx].content = state.streamingText;
        updateStreamingBubble();
      },
      onToolStart: function (tool) {
        var idx = lastAssistantIndex();
        if (idx >= 0) state.messages[idx].content = state.streamingText;
        state.messages.push({ role: 'tool', code: tool.code, lang: tool.lang, output: '', ok: null, createdAt: Date.now() });
        S.saveMessages(state.activeId, state.messages);
        renderMessages();
        scrollToBottom(true);
      },
      onToolEnd: function (tool, result) {
        var toolMsg = state.messages[state.messages.length - 1];
        if (toolMsg && toolMsg.role === 'tool') {
          toolMsg.ok = !!result.ok;
          toolMsg.output = A.formatToolResult(result);
          S.saveMessages(state.activeId, state.messages);
        }
        renderMessages();
        scrollToBottom(true);
      },
    });
  }

  var freeStatusTimer = null;
  var freeStatusStart = 0;

  function stopFreeStatusTimer() {
    if (freeStatusTimer) { clearInterval(freeStatusTimer); freeStatusTimer = null; }
  }

  function startFreeStatus() {
    stopFreeStatusTimer();
    freeStatusStart = Date.now();
    state.freeThinking = false;
    state.statusText = '\u2728 R\u00e9fl\u00e9chit\u2026 (0 s)';
    updateStreamStatus();
    freeStatusTimer = setInterval(function () {
      if (!state.statusText) return;
      var secs = Math.round((Date.now() - freeStatusStart) / 1000);
      if (state.freeThinking && secs < 90) {
        state.statusText = '\ud83e\udde0 Analyse en profondeur\u2026 (' + secs + ' s)';
      } else if (secs >= 30) {
        state.statusText = '\u23f3 R\u00e9ponse de qualit\u00e9 en pr\u00e9paration\u2026 (' + secs + ' s)';
      } else {
        state.statusText = '\u2728 R\u00e9fl\u00e9chit\u2026 (' + secs + ' s)';
      }
      updateStreamStatus();
    }, 1000);
  }

  function waitFreeSlot(retryAfterSeconds, attempt) {
    var caps = [20, 35, 45];
    var cap = caps[Math.min(Math.max(attempt || 0, 0), caps.length - 1)];
    var wait = Math.min(cap, Math.max(5, Math.ceil(Number(retryAfterSeconds) || 12)));
    var deadline = Date.now() + wait * 1000;
    stopFreeStatusTimer();
    return new Promise(function (resolve) {
      state.statusText = '\u23f3 Service occup\u00e9 \u2014 nouvel essai dans ' + wait + ' s';
      updateStreamStatus();
      freeStatusTimer = setInterval(function () {
        if (state.controller && state.controller.signal.aborted) {
          stopFreeStatusTimer();
          resolve();
          return;
        }
        var left = Math.ceil((deadline - Date.now()) / 1000);
        if (left <= 0) {
          stopFreeStatusTimer();
          resolve();
          return;
        }
        state.statusText = '\u23f3 Service occup\u00e9 \u2014 nouvel essai dans ' + left + ' s';
        updateStreamStatus();
      }, 250);
    });
  }

  function cancelledError() {
    var err = new Error('cancelled');
    err.prismaError = { type: 'cancelled' };
    return err;
  }

  var IMAGE_QUALITY_SUFFIX = ' ultra detailed, sharp focus, professional composition, high quality, rich colors, dramatic lighting';

  function imageDimensions(text) {
    var t = String(text || '').toLowerCase();
    if (/(portrait|vertical|affiche|poster)/.test(t)) return { width: 576, height: 768 };
    if (/(paysage|horizontal|large|banni\u00e8re|cin\u00e9ma|panorama)/.test(t)) return { width: 768, height: 576 };
    return { width: 768, height: 768 };
  }

  async function buildImagePrompt(conversation, text, edit) {
    var instruction = edit
      ? 'Tu es directeur artistique. La premiere partie du message decrit une photo existante, la seconde demande une modification. Ecris UN SEUL prompt tres detaille pour un generateur d\u2019images : decris la scene finale souhaitee avec la modification appliquee (sujet, style, couleurs, cadrage, lumiere, ambiance, arriere-plan).'
      : 'Tu es directeur artistique. Transforme cette demande en UN SEUL prompt tres detaille pour un generateur d\u2019images : sujet principal, action, arriere-plan, style visuel, palette de couleurs, lumiere, cadrage, ambiance. Garde tous les elements demandes par l\u2019utilisateur.';
    instruction += ' Reponds UNIQUEMENT par le prompt, en anglais (les generateurs comprennent mieux), 40 a 90 mots, sans titre, sans guillemets, sans explication.';
    var out = '';
    try {
      var messages = buildApiMessages(conversation, state.messages.slice(0, -1));
      messages.push({ role: 'user', content: instruction + '\n\nDemande de l\u2019utilisateur : ' + text });
      await F.streamFree({
        messages: messages,
        temperature: 0.7,
        signal: state.controller.signal,
        onDelta: function (chunk) { out += chunk; },
      });
    } catch (eEnh) { return text + IMAGE_QUALITY_SUFFIX; }
    out = String(out || '').replace(/^["\u00ab\u201c\s]+|["\u00bb\u201d\s]+$/g, '').replace(/^(prompt|image)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
    if (!out || out.length < 20) return text + IMAGE_QUALITY_SUFFIX;
    return out.slice(0, 900) + IMAGE_QUALITY_SUFFIX;
  }

  async function runImageTurn(conversation, settings, edit) {
    var text = lastUserText().replace(/^(image|dessin)\s*:\s*/i, '').replace(/^\/image\s*/i, '').trim() || 'une belle image cr\u00e9ative';
    var dims = imageDimensions(text);
    var prompt = text;
    try {
      state.statusText = edit
        ? '\ud83d\udd0d Analyse de ta photo + pr\u00e9paration du prompt pro\u2026'
        : '\ud83e\uddf0 Pr\u00e9paration d\u2019un prompt niveau directeur artistique\u2026';
      updateStreamStatus();
      prompt = await buildImagePrompt(conversation, text, edit);
    } catch (ePrompt) { prompt = text + IMAGE_QUALITY_SUFFIX; }
    var idx = lastAssistantIndex();
    state.statusText = '\ud83c\udfa8 G\u00e9n\u00e9ration de ton image\u2026 (15 \u00e0 90 s)';
    updateStreamStatus();
    var gen;
    try {
      gen = await I.generateImage(prompt, { signal: state.controller.signal, width: dims.width, height: dims.height });
    } catch (err) {
      if (err && err.imageRate) {
        var eRate = new Error('image_rate');
        eRate.retryAfterSeconds = err.retryAfterSeconds || 45;
        eRate.prismaError = { type: 'image_rate', retryAfterSeconds: eRate.retryAfterSeconds };
        throw eRate;
      }
      throw err;
    }
    if (idx >= 0) {
      state.messages[idx].imageUrl = gen.url;
      state.messages[idx].imagePrompt = prompt;
      state.messages[idx].imageW = dims.width;
      state.messages[idx].imageH = dims.height;
    }
    state.streamingText = edit
      ? 'Voici ta nouvelle version \ud83c\udfa8 recr\u00e9\u00e9e d\u2019apr\u00e8s ta photo (la retouche pixel par pixel exige un moteur payant). Clique sur l\u2019image pour la t\u00e9l\u00e9charger, ou appuie sur \u00ab Versions \u00bb pour une autre pioche.'
      : 'Voici ton image \ud83c\udfa8 ! Clique dessus pour la t\u00e9l\u00e9charger, ou appuie sur \u00ab Versions \u00bb pour en obtenir une autre, et dis-moi si tu veux un autre style ou une modification.';
    if (idx >= 0) state.messages[idx].content = state.streamingText;
    S.saveMessages(state.activeId, state.messages);
    renderMessages();
    scrollToBottom(false);
  }

  function startImageCooldown(btn, label, seconds) {
    if (!btn || btn.dataset.cooldown === '1') return;
    btn.dataset.cooldown = '1';
    btn.disabled = true;
    var remain = seconds;
    var timer = null;
    var tick = function () {
      if (!btn.isConnected || remain <= 0) {
        if (btn.isConnected) { btn.disabled = false; btn.textContent = label; }
        delete btn.dataset.cooldown;
        clearInterval(timer);
        return;
      }
      btn.textContent = label + ' (' + remain + 's)';
      remain -= 1;
    };
    timer = setInterval(tick, 1000);
    tick();
  }

  var imageGenerating = false;
  async function regenerateImages(msgIndex, btn) {
    var msg = state.messages[msgIndex];
    if (!msg || !msg.imagePrompt || state.streaming || imageGenerating) return;
    imageGenerating = true;
    if (btn) btn.disabled = true;
    buzz(8);
    var regenLabel = btn ? btn.textContent : '';
    toast('\ud83c\udfa8 Nouvelle version en cours\u2026');
    try {
      var gen = await I.generateImage(msg.imagePrompt, { width: msg.imageW || 768, height: msg.imageH || 768 });
      msg.imageUrl = gen.url;
      msg.imageUrls = undefined;
      S.saveMessages(state.activeId, state.messages);
      renderMessages();
      scrollToBottom(false);
      buzz(14);
    } catch (err) {
      if (err && err.imageRate) {
        var waitSec = err.retryAfterSeconds > 0 && err.retryAfterSeconds <= 600 ? Math.ceil(err.retryAfterSeconds) : 45;
        toast('\u23f3 Une image toutes les ~' + waitSec + ' secondes sur le g\u00e9n\u00e9rateur gratuit \u2014 le compte tourne sur le bouton.');
        startImageCooldown(btn, regenLabel || '\ud83d\udd04 Versions', waitSec);
      } else {
        toast('\u26a0\ufe0f G\u00e9n\u00e9ration impossible pour le moment \u2014 r\u00e9essaie dans quelques secondes.');
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = regenLabel; }
      }
    } finally {
      imageGenerating = false;
    }
  }

  var FREE_PROMPT_CHAR_LIMIT = 15000;
  function applyPromptBudget(messages, ultraTrim) {
    try {
      var totalLen = function (list) {
        var n = 0;
        for (var i = 0; i < list.length; i++) {
          var c = list[i].content;
          n += typeof c === 'string' ? c.length : JSON.stringify(c || '').length;
        }
        return n;
      };
      var list = messages.slice();
      if (ultraTrim && list.length > 2) list = [list[0]].concat(list.slice(-2));
      var guard = 0;
      while (totalLen(list) > FREE_PROMPT_CHAR_LIMIT && list.length > 2 && guard < 40) {
        var dropIdx = -1;
        for (var i = 1; i < list.length - 1; i++) { if (list[i].role !== 'system') { dropIdx = i; break; } }
        if (dropIdx === -1) break;
        list.splice(dropIdx, 1);
        guard += 1;
      }
      for (var j = 1; j < list.length; j++) {
        var c2 = list[j].content;
        if (typeof c2 === 'string' && c2.length > 6000) {
          list[j] = Object.assign({}, list[j], { content: c2.slice(0, ultraTrim ? 3000 : 6000) + '\u2026 [tronqu\u00e9 : limite du moteur gratuit]' });
        }
      }
      return list;
    } catch (eB) { return messages; }
  }

  var FREE_DAILY_LIMIT = 100;
  function freeUsageKey() {
    var d = new Date();
    return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
  }
  function getFreeUsage() {
    try {
      var raw = JSON.parse(localStorage.getItem('prism-free-usage') || 'null');
      if (raw && raw.day === freeUsageKey()) return Number(raw.count) || 0;
    } catch (eU) {}
    return 0;
  }
  function bumpFreeUsage() {
    var count = getFreeUsage() + 1;
    try { localStorage.setItem('prism-free-usage', JSON.stringify({ day: freeUsageKey(), count: count })); } catch (eU) {}
    if (count === Math.floor(FREE_DAILY_LIMIT * 0.8)) {
      toast('\u26A1 Il te reste ~' + (FREE_DAILY_LIMIT - count) + ' r\u00e9ponses gratuites aujourd\u2019hui (remise \u00e0 z\u00e9ro vers minuit UTC). Astuce : le mode Local dans R\u00e9glages est illimit\u00e9.');
    } else if (count >= FREE_DAILY_LIMIT) {
      toast('📅 Limite du jour du moteur gratuit atteinte (100/jour). Le mode Local (R\u00e9glages) est illimit\u00e9 et marche m\u00eame sans Internet.');
    }
    return count;
  }

  async function streamFreeTurn(conversation, settings, attempt, ultraTrim) {
    attempt = attempt || 0;
    var messages = buildApiMessages(conversation, state.messages.slice(0, -1));
    if (messages.length > 21) messages = [messages[0]].concat(messages.slice(-20));
    if (messages.length && messages[0].role === 'system') {
      messages[0].content += ' Structure tes r\u00e9ponses en Markdown (titres courts, listes, blocs de code avec le langage). Va droit au but : complet mais sans blabla.';
    }
    messages = applyPromptBudget(messages, ultraTrim);
    startFreeStatus();
    try {
      var codeTurn = false;
      var knowledgeTurn = false;
      var simpleTurn = false;
      try {
        codeTurn = looksLikeCodeRequest(lastUserText());
        knowledgeTurn = !codeTurn && (currentMode() === 'devoirs' || looksLikeHomeworkRequest(lastUserText()));
        simpleTurn = !codeTurn && !knowledgeTurn && looksLikeSimpleChat(lastUserText());
      } catch (eCT) {}
      await F.streamFree({
        messages: messages,
        temperature: effectiveTemperature(settings),
        models: codeTurn ? F.CODE_MODEL_CHAIN : (knowledgeTurn ? F.KNOWLEDGE_MODEL_CHAIN : (simpleTurn ? F.FAST_MODEL_CHAIN : undefined)),
        signal: state.controller.signal,
        onActivity: function () { state.freeThinking = true; },
        onDelta: function (chunk) {
          stopFreeStatusTimer();
          clearStreamStatus();
          state.streamingText += (chunk || '');
          var idx = lastAssistantIndex();
          if (idx >= 0) state.messages[idx].content = state.streamingText;
          if (document.hidden) return;
          updateStreamingBubble();
        },
      });
    } catch (err) {
      var type = err && err.prismaError && err.prismaError.type;
      if (type === 'free_rate' && attempt < 3 && !(err.prismaError.retryAfterSeconds > 300) && state.streaming) {
        await waitFreeSlot(err.prismaError.retryAfterSeconds, attempt);
        if (state.controller && state.controller.signal.aborted) throw cancelledError();
        buzz(10);
        return streamFreeTurn(conversation, settings, attempt + 1);
      }
      if (type === 'free_toobig' && attempt < 2 && state.streaming) {
        return streamFreeTurn(conversation, settings, attempt + 1, true);
      }
      if (type === 'free_server' && attempt < 3 && state.streaming) {
        await new Promise(function (resolve) { setTimeout(resolve, 1500); });
        if (state.controller && state.controller.signal.aborted) throw cancelledError();
        return streamFreeTurn(conversation, settings, attempt + 1);
      }
      throw err;
    }
  }

  var localFirstTokenTimer = null;
  var localInstallTimer = null;
  var localInstallStart = 0;

  function stopInstallTimer() {
    if (localInstallTimer) { clearInterval(localInstallTimer); localInstallTimer = null; }
  }

  async function streamLocalTurn(conversation, settings) {
    var messages = buildApiMessages(conversation, state.messages.slice(0, -1));
    if (messages.length > 9) messages = [messages[0]].concat(messages.slice(-8));
    if (messages.length && messages[0].role === 'system') {
      messages[0].content += ' R\u00e9ponds en fran\u00e7ais, de fa\u00e7on tr\u00e8s courte et directe (2 \u00e0 4 phrases), sauf si on te demande du code d\u00e9taill\u00e9.';
    }
    await L.streamLocal({
      messages: messages,
      temperature: effectiveTemperature(settings),
      signal: state.controller.signal,
      onProgress: function (p) {
        if (p >= 1) {
          if (!localInstallTimer) {
            localInstallStart = Date.now();
            state.statusText = "\uD83E\uDDE0 L'IA s'installe dans ton t\u00e9l\u00e9phone\u2026 (0 s)";
            updateStreamStatus();
            localInstallTimer = setInterval(function () {
              var secs = Math.round((Date.now() - localInstallStart) / 1000);
              state.statusText = "\uD83E\uDDE0 L'IA s'installe dans ton t\u00e9l\u00e9phone\u2026 (" + secs + " s)";
              updateStreamStatus();
            }, 1000);
          }
          return;
        }
        stopInstallTimer();
        state.statusText = '\ud83d\udce5 T\u00e9l\u00e9chargement de l\'IA : ' + Math.round(p * 100) + ' % (une seule fois)';
        updateStreamStatus();
      },
      onReady: function () {
        stopInstallTimer();
        state.statusText = '\u2728 R\u00e9fl\u00e9chit\u2026';
        updateStreamStatus();
        localFirstTokenTimer = setTimeout(function () {
          if (state.statusText) {
            state.statusText = '\u23f3 La premi\u00e8re r\u00e9ponse est toujours la plus longue\u2026';
            updateStreamStatus();
          }
        }, 60000);
      },
      onDelta: function (chunk) {
        stopInstallTimer();
        if (localFirstTokenTimer) { clearTimeout(localFirstTokenTimer); localFirstTokenTimer = null; }
        clearStreamStatus();
        state.streamingText += (chunk || '');
        var idx = lastAssistantIndex();
        if (idx >= 0) state.messages[idx].content = state.streamingText;
        updateStreamingBubble();
      },
    });
  }

  async function callCloudStream(model, messages, bodyEl) {
    return M.streamChat({
      apiKey: S.loadSettings().apiKey,
      model: model,
      messages: messages,
      temperature: effectiveTemperature(S.loadSettings()),
      signal: state.controller.signal,
      onDelta: function (chunk) {
        clearStreamStatus();
        state.streamingText += (chunk || '');
        if (bodyEl) {
          var now = Date.now();
          if (now - state.lastPersistAt > PERSIST_INTERVAL_MS) {
            state.messages[state.messages.length - 1].content = state.streamingText;
            S.saveMessages(state.activeId, state.messages);
            state.lastPersistAt = now;
          }
          updateStreamingBubble();
        }
      },
    });
  }

  async function streamCloudTurn(conversation, bodyEl, model, attempt) {
    attempt = attempt || 0;
    var messages = buildApiMessages(conversation, state.messages.slice(0, -1));
    var result = null;
    try {
      result = await callCloudStream(model, messages, bodyEl);
    } catch (err) {
      var errType = err && err.prismaError && err.prismaError.type;
      var fallbackModel = (errType === 'server' || errType === 'rate_limit') ? M.pickFallbackModel(model) : null;
      if (fallbackModel && attempt < 1 && state.streaming) {
        toast('\u26a1 Bascule sur un mod\u00e8le plus rapide\u2026');
        return streamCloudTurn(conversation, bodyEl, fallbackModel, attempt + 1);
      }
      throw err;
    }
    var finishReason = result && result.finishReason;
    if (finishReason === 'length' && attempt < 2 && state.streaming && state.streamingText) {
      state.statusText = '\u2702\ufe0f R\u00e9ponse longue : je continue\u2026';
      updateStreamStatus();
      var continued = messages.slice();
      continued.push({ role: 'assistant', content: state.streamingText });
      continued.push({ role: 'user', content: 'Reprends exactement l\u00e0 o\u00f9 tu t\u2019es arr\u00eat\u00e9, sans r\u00e9p\u00e9ter ce qui a d\u00e9j\u00e0 \u00e9t\u00e9 \u00e9crit.' });
      try {
        await callCloudStream(model, continued, bodyEl);
      } catch (err2) {
        if (err2 && err2.prismaError && err2.prismaError.type === 'cancelled') {
          throw err2;
        }
        toast('Suite de la r\u00e9ponse interrompue \u2014 demande \u00ab Continue \u00bb pour la compl\u00e9ter.');
      }
    }
  }

  async function sendCurrentInput() {
    if (state.streaming) {
      if (state.controller) state.controller.abort();
      L.abort();
      return;
    }

    var input = $('message-input');
    var text = input.value.trim();
    if (!text && !state.attachs.length) return;
    if (!text) text = 'Que vois-tu sur cette image ? Décris-la en détail.';
    input.value = '';
    autoResizeInput();
    try {
      if (window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) input.focus();
    } catch (e) { /* ignore */ }
    buzz(8);
    if (draftSaveTimer) { clearTimeout(draftSaveTimer); draftSaveTimer = null; }
    S.clearDraft(state.activeId);
    await runTurn(text);
  }

  async function runTurn(text) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast('Pas de connexion Internet \u2014 v\u00e9rifie ton Wi\u002dFi ou tes donn\u00e9es, puis renvoie ton message.');
      buzz(20);
      return;
    }
    var settings = S.loadSettings();
    if (settings.engine === 'cloud' && !settings.apiKey.trim()) {
      toast(errorToFrench({ type: 'missing_key' }));
      location.hash = '#/settings';
      return;
    }

    var conversation = S.getConversation(state.activeId);
    if (!conversation) {
      toast('Conversation introuvable.');
      location.hash = '';
      return;
    }

    var userMsg = { role: 'user', content: text, createdAt: Date.now() };
    if (state.attachs.length) {
      userMsg.images = state.attachs.slice();
      clearAttachments();
    }
    state.messages.push(userMsg);
    state.messages.push({ role: 'assistant', content: '', createdAt: Date.now() });
    S.saveMessages(state.activeId, state.messages);

    var isFirstExchange = conversation.title === 'Nouvelle conversation';
    if (isFirstExchange) {
      var title = cleanConversationTitle(P.deriveTitle(text));
      S.touchConversation(conversation.id, { title: title });
      $('topbar-title').textContent = title;
    }

    renderMessages();
    scrollToBottom(true);
    setStreamingUi(true);
    state.streamingText = '';
    state.statusText = settings.engine === 'local'
      ? '\u23f3 Premier d\u00e9marrage : pr\u00e9paration de l\u2019IA\u2026'
      : '\u2728 R\u00e9fl\u00e9chit\u2026';
    state.lastPersistAt = Date.now();
    state.controller = new AbortController();
    requestWakeLock();
    state.lastTruncated = false;
    if (!stitchArmed) state.stitch = null;
    stitchArmed = false;

    var turnStart = Date.now();

    var bodyEl = null;
    try {
      var lastBubble = $('message-list').querySelector('.bubble--assistant:last-child .bubble-body');
      if (lastBubble) {
        lastBubble.setAttribute('data-streaming', '1');
        bodyEl = lastBubble;
      }
    } catch (e) { bodyEl = null; }
    updateStreamStatus();

    var imageTurn = false;
    var imageEdit = false;
    try {
      if (settings.engine === 'free' && I && !looksLikeCodeRequest(lastUserText())) {
        imageTurn = looksLikeImageRequest(lastUserText());
        var imgUserMsg = state.messages.length >= 2 ? state.messages[state.messages.length - 2] : null;
        if (imgUserMsg && (imgUserMsg.images && imgUserMsg.images.length || imgUserMsg.image) && IMAGE_EDIT_RE.test(lastUserText())) {
          imageTurn = true;
          imageEdit = true;
        }
      }
    } catch (eImg) { imageTurn = false; }

    try {
      if (settings.engine === 'local') {
        await streamLocalTurn(conversation, settings);
      } else if (settings.squad && !settings.agentMode) {
        await runSquadTurn(conversation, settings, bodyEl);
      } else if (settings.engine === 'free') {
        if (imageTurn) await runImageTurn(conversation, settings, imageEdit);
        else await streamFreeTurn(conversation, settings);
      } else if (settings.agentMode) {
        await runAgentTurn(conversation, settings);
      } else {
        await streamCloudTurn(conversation, bodyEl, conversation.model, 0);
      }

      var finalIdx = lastAssistantIndex();
      if (finalIdx >= 0) {
        state.messages[finalIdx].content = state.streamingText;
        if (!state.messages[finalIdx].responseMs) state.messages[finalIdx].responseMs = Date.now() - turnStart;
      }
      sealPendingToolMessage();
      S.saveMessages(state.activeId, state.messages);
      S.touchConversation(state.activeId);
      if (settings.engine === 'free' && !imageTurn) bumpFreeUsage();
      buzz(14);
      try {
        var created = extractHtmlCreation(finalIdx >= 0 ? state.messages[finalIdx].content : '');
        var stitched = false;
        if (state.stitch && created) stitched = consumeStitch(created, state.streamingText, conversation);
        if (!stitched) {
          state.lastSyntaxError = created ? validateHtmlScripts(created) : null;
          state.lastTruncated = !!(created && !/<\/html>/i.test(created));
          if (state.lastTruncated) {
            toast('\u2702\uFE0F Code coup\u00e9 par la limite du moteur \u2014 je termine automatiquement\u2026');
            autoStartStitch(created);
          } else if (created && addCreation(conversation.title || 'Creation', created, state.activeId)) {
            toast('\ud83d\uddbc\ufe0f Ajouté à tes Créations !');
          }
        }
      } catch (eCr) { state.lastSyntaxError = null; }
      state.lastFailedText = null;
      stopRetryCountdown();
      updateRetryBar();
      updatePaymentBar(false);
    } catch (err) {
      handleStreamError(err);
    } finally {
      releaseWakeLock();
      stopFreeStatusTimer();
      stopInstallTimer();
      if (localFirstTokenTimer) { clearTimeout(localFirstTokenTimer); localFirstTokenTimer = null; }
      state.controller = null;
      state.freeThinking = false;
      state.streamingText = '';
      state.statusText = '';
      setStreamingUi(false);
      renderMessages();
      scrollToBottom(false);
      updateDraftChip();
      if (voiceMode.on) speakVoiceAnswer();
      else { try { $('message-input').focus(); } catch (eFocus) {} }
    }
  }

  async function regenerateLast() {
    if (state.streaming) return;
    var lastUserIdx = -1;
    for (var i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].role === 'user' && state.messages[i].content && state.messages[i].content.trim()) {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx === -1) return;
    var text = state.messages[lastUserIdx].content.trim();
    state.messages = state.messages.slice(0, lastUserIdx + 1);
    state.renderFrom = 0;
    buzz(8);
    await runTurn(text);
  }

  /* ---------- Téléchargement (PWA) ---------- */

  var deferredInstall = null;
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredInstall = event;
  });

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  }

  function renderDownloadView() {
    var done = $('install-done');
    var fallback = $('install-fallback');
    if (!done || !fallback) return;
    done.classList.toggle('hidden', !isStandalone());
    fallback.classList.toggle('hidden', isStandalone());
  }

  function bindDownloadView() {
    var installBtn = $('btn-install-pwa');
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (isStandalone()) {
          renderDownloadView();
          return;
        }
        if (deferredInstall) {
          deferredInstall.prompt();
          deferredInstall.userChoice.then(function () { deferredInstall = null; }).catch(function () { deferredInstall = null; });
          return;
        }
        var fallback = $('install-fallback');
        if (fallback) {
          fallback.classList.remove('hidden');
          toast('Suis les étapes ci-dessous pour installer Prism.');
        }
      });
    }
    var copyBtn = $('btn-copy-link');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var input = $('dl-link');
        var link = input ? input.value : '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link).then(function () {
            toast('Lien copié ! Partage-le 🚀');
          }).catch(function () { toast(link); });
        } else {
          toast(link);
        }
      });
    }
  }

  /* ---------- Réglages ---------- */

  function renderSettings() {
    var settings = S.loadSettings();
    try {
      var statsLine = $('stats-line');
      if (statsLine) {
        var st = S.getStats();
        var ficheCount = loadFiches().length;
        var trainCount = loadTrainingScores().length;
        statsLine.innerHTML = '<strong>' + st.conversations + '</strong> conversation' + (st.conversations > 1 ? 's' : '') +
          ' \u00b7 <strong>' + st.messages + '</strong> message' + (st.messages > 1 ? 's' : '') +
          ' \u00b7 <strong>' + st.words.toLocaleString('fr-FR') + '</strong> mots \u00e9chang\u00e9s' +
          ' \u00b7 <strong>' + ficheCount + '</strong> fiche' + (ficheCount > 1 ? 's' : '') +
          ' \u00b7 <strong>' + trainCount + '</strong> entrainement' + (trainCount > 1 ? 's' : '') +
          ' \u00b7 s\u00e9rie en cours : <strong>' + st.streak + ' jour' + (st.streak > 1 ? 's' : '') + '</strong> \ud83d\udd25' + ficheCatsStats();
      }
    } catch (eStats) { /* ignore */ }
    var keyInput = $('api-key-input');
    keyInput.value = settings.apiKey;
    updateKeyStatus(settings.apiKey.trim().length > 0);

    var modelChips = $('model-chips');
    var modelHtml = '';
    for (var i = 0; i < S.MODELS.length; i++) {
      var m = S.MODELS[i];
      modelHtml += '<button class="chip' + (settings.model === m.id ? ' chip--selected' : '') +
        '" data-model="' + H.escapeHtml(m.id) + '" type="button">' + H.escapeHtml(m.label) +
        '<span class="chip-hint">' + H.escapeHtml(m.hint) + '</span></button>';
    }
    modelChips.innerHTML = modelHtml;

    var personaChips = $('persona-chips');
    var personaHtml = '';
    for (var j = 0; j < S.PERSONAS.length; j++) {
      var p = S.PERSONAS[j];
      personaHtml += '<button class="chip' + (settings.personaId === p.id ? ' chip--selected' : '') +
        '" data-persona="' + H.escapeHtml(p.id) + '" type="button">' + H.escapeHtml(p.label) + '</button>';
    }
    personaChips.innerHTML = personaHtml;

    var engines = [
      { id: 'free', label: '\u2601\ufe0f Gratuit (recommand\u00e9)' },
      { id: 'local', label: '\ud83d\udcf1 Hors-ligne (optionnel)' },
      { id: 'cloud', label: '\ud83d\udd11 Cl\u00e9 API (pro)' },
    ];
    var engineChips = $('engine-chips');
    if (engineChips) {
      var engineHtml = '';
      for (var e = 0; e < engines.length; e++) {
        engineHtml += '<button class="chip' + (settings.engine === engines[e].id ? ' chip--selected' : '') +
          '" data-engine="' + engines[e].id + '" type="button">' + engines[e].label + '</button>';
      }
      engineChips.innerHTML = engineHtml;
    }

    var themeChips = $('theme-chips');
    if (themeChips) {
      var themes = S.THEME_OPTIONS;
      var themeHtml = '';
      for (var th = 0; th < themes.length; th++) {
        themeHtml += '<button class="chip' + (settings.theme === themes[th].id ? ' chip--selected' : '') +
          '" data-theme-set="' + themes[th].id + '" type="button">' + themes[th].label +
          (themes[th].id === 'reflex' && !S.isReflexThemeUnlocked() ? ' 🔒' : '') + '</button>';
      }
      themeChips.innerHTML = themeHtml;
    }

    var fontChips = $('font-chips');
    if (fontChips) {
      var fonts = S.FONT_OPTIONS;
      var fontHtml = '';
      for (var f = 0; f < fonts.length; f++) {
        fontHtml += '<button class="chip' + (settings.fontSize === fonts[f].id ? ' chip--selected' : '') +
          '" data-font-set="' + fonts[f].id + '" type="button">' + fonts[f].label + '</button>';
      }
      fontChips.innerHTML = fontHtml;
    }

    var statsEl = $('stats-detail');
    if (statsEl) {
      var stats = S.getStats();
      statsEl.textContent = stats.conversations + ' conversation' + (stats.conversations > 1 ? 's' : '') +
        ' · ' + stats.messages + ' message' + (stats.messages > 1 ? 's' : '') +
        ' · ' + stats.words.toLocaleString('fr-FR') + ' mot' + (stats.words > 1 ? 's' : '') +
        ' · ' + stats.feedback + ' avis donné' + (stats.feedback > 1 ? 's' : '') +
        (stats.streak >= 1 ? ' · série de ' + stats.streak + ' jour' + (stats.streak > 1 ? 's' : '') + ' 🔥' : '');
    }

    var styleChips = $('style-chips');
    if (styleChips) {
      var options = S.STYLE_OPTIONS;
      var styleHtml = '';
      for (var st = 0; st < options.length; st++) {
        styleHtml += '<button class="chip' + (settings.style === options[st].id ? ' chip--selected' : '') +
          '" data-style="' + options[st].id + '" type="button">' + options[st].label + '</button>';
      }
      styleChips.innerHTML = styleHtml;
    }

    var agentChip = $('chip-agent');
    if (agentChip) agentChip.classList.toggle('chip--selected', !!settings.agentMode);

    var slider = $('temperature-slider');
    slider.value = String(settings.temperature);
    $('temperature-value').textContent = Number(settings.temperature).toFixed(1);
  }

  function updateKeyStatus(ok) {
    var status = $('api-key-input');
    status.classList.toggle('key-status--ok', false);
    var badge = $('key-status');
    if (badge) {
      badge.textContent = ok
        ? '\u2713 Cl\u00e9 enregistr\u00e9e \u2014 tu peux discuter d\u00e8s maintenant'
        : 'Cl\u00e9 manquante \u2014 colle ta cl\u00e9 ci-dessus';
      badge.classList.toggle('key-status--ok', ok);
    }
    var hint = document.querySelector('#view-settings .hint');
    if (hint) hint.textContent = ok
      ? 'Clé enregistrée sur cet appareil. Elle ne quitte jamais ton téléphone.'
      : 'Stockée uniquement sur cet appareil, jamais partagée.';
    hint.classList.toggle('key-status--ok', ok);
  }

  function saveApiKey(value) {
    var settings = S.loadSettings();
    settings.apiKey = String(value || '').trim();
    S.saveSettings(settings);
    updateKeyStatus(settings.apiKey.length > 0);
    renderConversationsIfVisible();
  }

  function renderConversationsIfVisible() {
    if (!$('view-conversations').classList.contains('hidden')) renderConversations();
  }

  function resolveAutoTheme() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'day';
    } catch (e) {}
    return 'ember';
  }

  function applyTheme(theme) {
    var resolved = theme === 'auto' ? resolveAutoTheme() : theme;
    var themes = S.THEME_OPTIONS;
    for (var i = 0; i < themes.length; i++) {
      if (themes[i].id !== 'ember') document.body.classList.toggle('theme-' + themes[i].id, themes[i].id === resolved);
    }
  }

  function applyFontSize(size) {
    document.body.classList.toggle('font-large', size === 'large');
    document.body.classList.toggle('font-xlarge', size === 'xlarge');
  }

  function updateSetting(patch) {
    var settings = S.loadSettings();
    Object.assign(settings, patch);
    S.saveSettings(settings);
    if (patch.theme) applyTheme(settings.theme);
    if (patch.fontSize) applyFontSize(settings.fontSize);
  }

  /* ---------- Saisie ---------- */

  function autoResizeInput() {
    var input = $('message-input');
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 200) + 'px';
  }

  var draftSaveTimer = null;
  function queueDraftSave(text) {
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(function () {
      draftSaveTimer = null;
      S.saveDraft(state.activeId, text);
    }, 300);
  }
  function flushDraftSave() {
    if (!draftSaveTimer) return;
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
    var input = $('message-input');
    S.saveDraft(state.activeId, input ? input.value : '');
  }

  function syncComposerRow() {
    var row = $('composer-row');
    if (!row) return;
    var counter = $('input-count');
    var hint = row.querySelector('.composer-hint');
    var draft = $('btn-clear-draft');
    var visible = !!(counter && counter.textContent);
    if (draft && !draft.classList.contains('hidden')) visible = true;
    try { if (hint && hint.offsetParent !== null) visible = true; } catch (eHint) {}
    row.classList.toggle('hidden', !visible);
  }

  function updateDraftChip() {
    var chip = $('btn-clear-draft');
    if (!chip) return;
    var hasDraft = $('message-input').value.length > 0;
    chip.classList.toggle('hidden', !hasDraft);
    syncComposerRow();
  }

  function updateSendButtonState() {
    if (!state.streaming) {
      $('btn-send').disabled = ($('message-input').value.trim().length === 0 && !state.attachs.length);
    }
    var counter = $('input-count');
    if (counter) {
      var value = $('message-input').value.trim();
      counter.textContent = value.length > 120 ? value.split(/\s+/).filter(Boolean).length + ' mots \u00b7 ' + value.length + ' car.' : '';
    }
    syncComposerRow();
  }

  /* ---------- Fiches de révision (v139) ---------- */

  var FICHES_KEY = 'prism-fiches-v1';
  var ficheBusy = false;
  var planBusy = false;

  var ficheCatFilter = 'all';
  var ficheSortMode = 'recent';
  var FICHE_CATS = [
    { id: 'maths', label: '\ud83d\udcd0 Maths', keys: ['math', 'g\u00e9om', '\u00e9quation', 'equation', 'fraction', 'th\u00e9or', 'calcul', 'pythagore', 'trigonom', 'd\u00e9riv', 'pourcent'] },
    { id: 'francais', label: '\ud83d\udcd6 Fran\u00e7ais', keys: ['fran\u00e7ais', 'orthographe', 'grammaire', 'conjug', 'indicatif', 'imparfait', 'verbe', 'r\u00e9daction', 'po\u00e9sie', 'litt\u00e9rat', 'dict\u00e9e'] },
    { id: 'histoire', label: '\ud83c\udff0 Histoire-G\u00e9o', keys: ['histoire', 'guerre', 'r\u00e9volution', 'empire', 'moyen \u00e2ge', 'g\u00e9ograph', 'climat', 'population', 'r\u00e9publique', 'monarch', 'pr\u00e9histo', 'antiquit', 'roi '] },
    { id: 'langues', label: '\ud83c\udf0d Langues', keys: ['anglais', 'allemand', 'espagnol', 'italien', 'vocabul', 'deutsch', 'english', 'wiederholung'] },
    { id: 'sciences', label: '\ud83d\udd2c Sciences', keys: ['science', 'physique', 'chimie', 'biolog', 'svt', 'cellul', 'atome', '\u00e9nerg', 'plan\u00e8te', 'corps humain', 'g\u00e9n\u00e9t'] }
  ];
  function detectFicheCat(topic) {
    var t = String(topic || '').toLowerCase();
    for (var i = 0; i < FICHE_CATS.length; i++) {
      var keys = FICHE_CATS[i].keys;
      for (var j = 0; j < keys.length; j++) {
        if (t.indexOf(keys[j]) !== -1) return FICHE_CATS[i].id;
      }
    }
    return 'autre';
  }
  function ficheCat(f) {
    var id = f && f.cat;
    for (var i = 0; i < FICHE_CATS.length; i++) { if (FICHE_CATS[i].id === id) return id; }
    return detectFicheCat(f && f.topic);
  }
  function ficheCatLabel(f) {
    var id = ficheCat(f);
    if (id === 'autre') return '\ud83d\udcd1 Autre';
    for (var i = 0; i < FICHE_CATS.length; i++) { if (FICHE_CATS[i].id === id) return FICHE_CATS[i].label; }
    return '\ud83d\udcd1 Autre';
  }
  function ficheCatsStats() {
    try {
      var list = loadFiches();
      if (!list.length) return '';
      var counts = {};
      for (var i = 0; i < list.length; i++) {
        var cid = ficheCat(list[i]);
        counts[cid] = (counts[cid] || 0) + 1;
      }
      var parts = [];
      for (var k = 0; k < FICHE_CATS.length && parts.length < 2; k++) {
        if (counts[FICHE_CATS[k].id]) parts.push(FICHE_CATS[k].label + ' ' + counts[FICHE_CATS[k].id]);
      }
      if (!parts.length) return '';
      return ' \u00b7 ' + parts.join(' \u00b7 ');
    } catch (eCats) { return ''; }
  }
  var FICHE_SYSTEM = 'Tu es un professeur exp\u00e9riment\u00e9 qui pr\u00e9pare des fiches de r\u00e9vision ultra-efficaces. R\u00e9ponds en Markdown avec EXACTEMENT ces sections, dans cet ordre : "## 🎯 L\'essentiel en 5 points" (5 puces tr\u00e8s courtes) ; "## 📖 D\u00e9finitions cl\u00e9s" (terme en gras + d\u00e9finition courte) ; "## 🧠 M\u00e9thode et raisonnement" (\u00e9tapes num\u00e9rot\u00e9es) ; "## 💡 Astuces pour m\u00e9moriser" ; "## \u2753 Quiz express" (5 questions, chacune suivie de sa r\u00e9ponse) ; "## \u26A0\uFE0F Pi\u00e8ges \u00e0 \u00e9viter". Phrases courtes, termes importants en gras, aucune introduction ni conclusion, vocabulaire adapt\u00e9 au niveau demand\u00e9, maximum 450 mots.';

  function readStoredRecords(key) {
    try {
      var raw = localStorage.getItem(key);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      return list.filter(function (item) {
        return item && typeof item === 'object' && !Array.isArray(item) && item.id !== undefined && item.id !== null;
      });
    } catch (eLoad) { return []; }
  }

  function loadFiches() {
    return readStoredRecords(FICHES_KEY);
  }
  function saveFiches(list) {
    var safe = Array.isArray(list) ? list : [];
    var caps = [60, 30, 12];
    for (var i = 0; i < caps.length; i++) {
      var slice = safe.slice(0, caps[i]);
      try {
        localStorage.setItem(FICHES_KEY, JSON.stringify(slice));
        return;
      } catch (eSave) { /* memoire pleine : on reessaie avec moins de fiches */ }
    }
    try { window.dispatchEvent(new CustomEvent('prism-storage-full')); } catch (eWarn) {}
  }
  var EC_LABEL = '\u00c9';
  var SPK_LABEL = '\ud83d\udd0a';

  function ficheById(id) {
    var list = loadFiches();
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }
  function ficheDateLabel(f) {
    try { return new Date(f.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); } catch (eDate) { return ''; }
  }
  function currentFicheLevel() {
    var on = document.querySelector('.fiche-level--on');
    return on ? (on.getAttribute('data-level') || 'Coll\u00e8ge') : 'Coll\u00e8ge';
  }
  function ficheMiniHtml(f) {
    return '<button class="fiche-mini" type="button" data-fiche-open="' + f.id + '">' +
      '<span class="fiche-mini-topic">' + H.escapeHtml(f.topic) + '</span>' +
      '<span class="fiche-mini-meta">' + H.escapeHtml(f.level) + ' \u00b7 ' + ficheCatLabel(f) + ' \u00b7 ' + ficheDateLabel(f) + '</span>' +
      '<span class="fiche-mini-pin' + (f.pinned ? ' fiche-mini-pin--on' : '') + '" data-fiche-pin="' + f.id + '" role="button" aria-label="' + (f.pinned ? 'D\u00e9pingler cette fiche' : '\u00c9pingler cette fiche') + '">\ud83d\udccc</span>' +
      '<span class="fiche-mini-del" data-fiche-del="' + f.id + '" role="button" aria-label="Supprimer cette fiche">\u2715</span>' +
      '</button>';
  }
  function ficheCardHtml(f) {
    return '<article class="fiche-card" data-fiche-id="' + f.id + '">' +
      '<div class="fiche-card-head"><h3 class="fiche-card-title">' + H.escapeHtml(f.topic) + '</h3>' +
      '<span class="fiche-level-tag">' + H.escapeHtml(f.level) + '</span>' +
      '<span class="fiche-level-tag fiche-date">' + ficheDateLabel(f) + '</span></div>' +
      '<div class="fiche-card-body">' + prismRaysHtml(f.content, false) + '</div>' +
      '<div class="fiche-card-actions">' +
      '<button class="chip" type="button" data-fiche-copy="' + f.id + '">📋 Copier la fiche</button>' +
      '<button class="chip" type="button" data-fiche-rename="' + f.id + '">✏️ Renommer</button>' +
      '<button class="chip" type="button" data-fiche-edit="' + f.id + '">📝 Modifier</button>' +
      '<button class="chip" type="button" data-fiche-md="' + f.id + '" aria-label="Exporter cette fiche en fichier .md">⬇️ Exporter (.md)</button>' +
      '<button class="chip" type="button" data-fiche-share="' + f.id + '" aria-label="Partager cette fiche">📤 Partager</button>' +
      '<button class="chip expose-speak" type="button" data-fiche-speak="' + f.id + '" aria-label="' + EC_LABEL + 'couter cette fiche">' + SPK_LABEL + ' ' + EC_LABEL + 'couter</button>' +
      '<button class="chip" type="button" data-fiche-train="' + f.id + '">🎯 S’entraîner</button>' +
      '<button class="chip" type="button" data-fiche-flash="' + f.id + '" aria-label="Réviser avec des flashcards">🃏 Flashcards</button>' +
      '<button class="chip" type="button" data-fiche-deepen="' + f.id + '">🧠 Approfondir</button>' +
      '<button class="chip" type="button" data-fiche-print="' + f.id + '">🖨️ Imprimer / PDF</button>' +
      '<button class="chip" type="button" data-fiche-del="' + f.id + '">🗑️ Supprimer</button>' +
      '</div></article>';
  }
  function renderFicheCats(list) {
    var el = $('fiche-cats');
    if (!el) return;
    if (!list.length) { el.innerHTML = ''; el.classList.add('hidden'); return; }
    var counts = {};
    for (var i = 0; i < list.length; i++) {
      var c = ficheCat(list[i]);
      counts[c] = (counts[c] || 0) + 1;
    }
    var html = '<button class="chip fiche-cat' + (ficheCatFilter === 'all' ? ' fiche-cat--on' : '') + '" data-fiche-cat="all" type="button">Toutes \u00b7 ' + list.length + '</button>';
    for (var k = 0; k < FICHE_CATS.length; k++) {
      var cat = FICHE_CATS[k];
      if (!counts[cat.id]) continue;
      html += '<button class="chip fiche-cat' + (ficheCatFilter === cat.id ? ' fiche-cat--on' : '') + '" data-fiche-cat="' + cat.id + '" type="button">' + cat.label + ' \u00b7 ' + counts[cat.id] + '</button>';
    }
    el.innerHTML = html;
    el.classList.remove('hidden');
  }
  function renderRevisions() {
    var list = loadFiches();
    var count = $('fiches-count');
    if (count) count.textContent = list.length === 0 ? '0 fiche' : (list.length === 1 ? '1 fiche' : list.length + ' fiches');
    renderFicheCats(list);
    updateTrainingStreak();
    var grid = $('fiches-list');
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = '<div class="creations-empty"><p><strong>Aucune fiche pour le moment.</strong><br>Choisis un niveau, \u00e9cris un chapitre, puis g\u00e9n\u00e8re ta premi\u00e8re fiche.</p></div>';
      return;
    }
    if (ficheCatFilter !== 'all') {
      list = list.filter(function (f) { return ficheCat(f) === ficheCatFilter; });
      if (!list.length) {
        grid.innerHTML = '<div class="creations-empty"><p><strong>Aucune fiche dans cette mati\u00e8re.</strong><br>Choisis une autre mati\u00e8re ou g\u00e9n\u00e8re une nouvelle fiche.</p></div>';
        return;
      }
    }
    var searchEl = $('fiche-search');
    var query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    if (query) {
      list = list.filter(function (f) {
        return (String(f.topic || '') + ' ' + String(f.content || '')).toLowerCase().indexOf(query) !== -1;
      });
    }
    if (!list.length) {
      grid.innerHTML = '<div class="creations-empty"><p><strong>Aucune fiche ne correspond \u00e0 ta recherche.</strong><br>Essaie un autre mot.</p></div>';
      return;
    }
    var sortAz = ficheSortMode === 'az';
    list = list.slice().sort(function (a, b) {
      var pa = a.pinned ? 1 : 0;
      var pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      if (sortAz) return String(a.topic || '').localeCompare(String(b.topic || ''), 'fr');
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    grid.innerHTML = list.map(ficheMiniHtml).join('');
  }
  var lastPlanText = '';
  var FICHE_PHOTOS_MAX = 8;
  function snapshotFiles(input) {
    var out = [];
    try {
      var fl = input && input.files;
      if (fl && typeof fl.length === 'number') {
        for (var i = 0; i < fl.length; i++) { if (fl[i]) out.push(fl[i]); }
      }
    } catch (eSnap) { out = []; }
    return out;
  }

  function pickImageFiles(fileList, max, emptyLabel) {
    var all = [];
    var i, f, name;
    if (fileList && typeof fileList.length === 'number') {
      for (i = 0; i < fileList.length; i++) {
        f = fileList[i];
        if (!f) continue;
        name = String(f.name || '').toLowerCase();
        if (/^image\//.test(f.type || '') || /\.(jpe?g|jfif|pjp|pjpeg|png|webp|avif|gif|bmp|heic|heif)$/.test(name) || !f.type) all.push(f);
      }
      if (!all.length) {
        for (i = 0; i < fileList.length; i++) { if (fileList[i]) all.push(fileList[i]); }
      }
    } else if (fileList && (/^image\//.test(fileList.type || '') || !fileList.type || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/.test(String(fileList.name || '').toLowerCase()))) {
      all = [fileList];
    }
    if (!all.length) {
      if (emptyLabel) toast(emptyLabel);
      return [];
    }
    return all.slice(0, max || all.length);
  }

  var ficheAttachs = [];

  function renderFichePhotoStrip() {
    var wrap = $('fiche-photos');
    if (!wrap) return;
    if (!ficheAttachs.length) { wrap.classList.add('hidden'); wrap.innerHTML = ''; return; }
    var html = '';
    for (var i = 0; i < ficheAttachs.length; i++) {
      html += '<span class="fiche-photo-thumb"><img src="' + ficheAttachs[i] + '" alt="Photo ' + (i + 1) + '"><button class="fiche-photo-del" type="button" data-fiche-photo-del="' + i + '" aria-label="Retirer cette photo">✖</button></span>';
    }
    html += '<button class="chip" id="btn-fiche-photos-go" type="button">📸 Créer la fiche avec mes ' + ficheAttachs.length + ' photo' + (ficheAttachs.length > 1 ? 's' : '') + '</button>';
    wrap.innerHTML = html;
    wrap.classList.remove('hidden');
  }

  function removeFichePhoto(i) {
    ficheAttachs.splice(i, 1);
    renderFichePhotoStrip();
  }

  function intakeFichePhotos(fileList) {
    if (ficheBusy) return;
    var list = pickImageFiles(fileList, FICHE_PHOTOS_MAX * 2, '');
    if (!list.length) { toast('Choisis des images (JPG, PNG, WebP).'); return; }
    var room = Math.max(0, FICHE_PHOTOS_MAX - ficheAttachs.length);
    if (!room) { toast(FICHE_PHOTOS_MAX + ' photos maximum — retire-en une pour en ajouter.'); return; }
    var total = Math.min(list.length, room);
    if (list.length > room) toast(FICHE_PHOTOS_MAX + ' photos maximum — seules les ' + room + ' premières ont été ajoutées.');
    var added = 0;
    var processed = 0;
    for (var ai = 0; ai < total; ai++) {
      (function (file) {
        downscaleImage(file, function (dataUrl) {
          processed++;
          if (dataUrl) { ficheAttachs.push(dataUrl); added++; renderFichePhotoStrip(); }
          if (processed === total) {
            if (!added) { toast('⚠️ Impossible de lire ces images — réessaie avec d\u2019autres photos (JPG ou PNG).'); return; }
            buzz(8);
            toast('📷 ' + added + ' photo' + (added > 1 ? 's ajoutées' : ' ajoutée') + ' — Prism lit ton cours…');
            runFicheScan();
          }
        }, 1100, 0.8);
      })(list[ai]);
    }
  }

  function scanCourseToFiche(fileList) { intakeFichePhotos(fileList); }

  async function runFicheScan() {
    if (ficheBusy) return;
    if (!ficheAttachs.length) { toast('Ajoute d\u2019abord une photo de ton cours.'); return; }
    var topicEl = $('fiche-topic');
    var topic = topicEl ? topicEl.value.trim() : '';
    var level = currentFicheLevel();
    ficheBusy = true;
    var btn = $('btn-fiche-generate');
    var scanBtn = $('btn-fiche-scan');
    var pickBtn = $('btn-fiche-pick');
    var status = $('fiche-status');
    var result = $('fiche-result');
    var scanCleanup = function () {
      ficheBusy = false;
      if (btn) btn.disabled = false;
      if (scanBtn) scanBtn.disabled = false;
      if (pickBtn) pickBtn.disabled = false;
      if (status) status.classList.add('hidden');
    };
    if (btn) btn.disabled = true;
    if (scanBtn) scanBtn.disabled = true;
    if (pickBtn) pickBtn.disabled = true;
    if (status) {
      status.classList.remove('hidden');
      status.textContent = '📸 Prism lit ' + (ficheAttachs.length > 1 ? 'tes ' + ficheAttachs.length + ' photos' : 'ta photo') + ' de cours… (20 à 60 s)';
    }
    if (result) { result.classList.add('hidden'); result.innerHTML = ''; }
    var dataUrls = ficheAttachs.slice();
    var parts = [
      { type: 'text', text: 'Voici ' + (dataUrls.length > 1 ? dataUrls.length + ' photos' : 'une photo') + ' de mon cours' + (topic ? ' sur : ' + topic : '') + '. Lis le contenu des photos (même manuscrit), puis crée une fiche de révision complète à partir de CE contenu, en respectant exactement les sections demandées. Niveau scolaire : ' + level + '.' }
    ];
    for (var pi = 0; pi < dataUrls.length; pi++) parts.push({ type: 'image_url', image_url: { url: dataUrls[pi] } });
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: FICHE_SYSTEM },
          { role: 'user', content: parts }
        ],
        temperature: 0.3,
        signal: null,
        onDelta: function (chunk) {
          out += chunk;
          if (status) status.textContent = '📸 Lecture et rédaction… ' + out.length + ' caractères';
        },
      });
    } catch (eScan) {
      scanCleanup();
      toast('⚠️ Le moteur n\u2019a pas réussi à lire la photo — réessaie avec une photo plus nette.');
      return;
    }
    scanCleanup();
    out = String(out || '').trim();
    if (!out || out.length < 40) { toast('⚠️ Photo illisible — rapproche-toi et réessaie.'); return; }
    if (!topic) {
      var firstLine = out.split('\n')[0].replace(/^#+\s*/, '').replace(/[^\w\u00c0-\u017f ]/g, ' ').trim();
      topic = firstLine.slice(0, 60) || 'Cours scanné';
    }
    var fiche = { id: 'f' + Date.now().toString(36), topic: topic, level: level, cat: detectFicheCat(topic), content: out, createdAt: Date.now() };
    var list = loadFiches();
    list.unshift(fiche);
    saveFiches(list);
    if (topicEl) topicEl.value = '';
    if (result) { result.classList.remove('hidden'); result.innerHTML = ficheCardHtml(fiche); }
    renderRevisions();
    ficheAttachs = [];
    renderFichePhotoStrip();
    buzz(8);
    toast('📸 Cours scanné — fiche créée !');
  }

  async function buildRevisionPlan() {
    if (planBusy) return;
    var list = loadFiches();
    if (!list.length) { toast('G\u00e9n\u00e8re d\u2019abord une fiche pour avoir un plan.'); return; }
    planBusy = true;
    var btn = $('btn-revision-plan');
    if (btn) btn.disabled = true;
    var status = $('fiche-status');
    var result = $('fiche-result');
    if (status) { status.classList.remove('hidden'); status.textContent = '\ud83d\udcc5 Prism pr\u00e9pare ton plan de r\u00e9vision\u2026 (15 \u00e0 60 s)'; }
    var topics = [];
    for (var i = 0; i < list.length && topics.length < 15; i++) { topics.push(list[i].topic + ' (' + list[i].level + ')'); }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: 'Tu es un coach de r\u00e9vision. Cr\u00e9e un plan de r\u00e9vision sur 3 jours \u00e0 partir de la liste de chapitres donn\u00e9e. Format : \u00ab ## Jour 1 \u00bb, \u00ab ## Jour 2 \u00bb, \u00ab ## Jour 3 \u00bb avec sous chaque jour 2 ou 3 puces courtes (quoi r\u00e9viser, quelle fiche ouvrir, quel exercice faire). Termine par une section \u00ab ## \ud83d\udca1 Conseil du coach \u00bb de 2 phrases. R\u00e9ponds en fran\u00e7ais, sans introduction.' },
          { role: 'user', content: 'Mes chapitres \u00e0 r\u00e9viser :\n- ' + topics.join('\n- ') }
        ],
        temperature: 0.5,
        signal: null,
        onDelta: function (chunk) { out += chunk; if (status) status.textContent = '\ud83d\udcc5 Plan en cours\u2026 ' + out.length + ' caract\u00e8res'; }
      });
    } catch (ePlan) {
      planBusy = false;
      if (btn) btn.disabled = false;
      if (status) status.classList.add('hidden');
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    planBusy = false;
    if (btn) btn.disabled = false;
    if (status) status.classList.add('hidden');
    out = String(out || '').trim();
    if (!out) { toast('\u26a0\ufe0f Plan vide \u2014 r\u00e9essaie.'); return; }
    lastPlanText = out;
    if (result) {
      result.classList.remove('hidden');
      result.innerHTML = '<article class="fiche-card"><div class="fiche-card-head"><h3 class="fiche-card-title">\ud83d\udcc5 Mon plan de r\u00e9vision</h3><span class="fiche-level-tag">' + new Date().toLocaleDateString('fr-FR') + '</span></div><div class="fiche-card-body">' + prismRaysHtml(out, false) + '</div><div class="fiche-card-actions"><button class="chip" type="button" data-fiche-plan-copy="1">\ud83d\udccb Copier le plan</button></div></article>';
      try { result.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScroll) {}
    }
    buzz(8);
  }
  function editFiche(id) {
    var f = ficheById(id);
    if (!f) return;
    var result = $('fiche-result');
    if (!result) return;
    result.classList.remove('hidden');
    result.innerHTML = '<article class="fiche-card" data-fiche-id="' + f.id + '">' +
      '<div class="fiche-card-head"><h3 class="fiche-card-title">' + H.escapeHtml(f.topic) + '</h3>' +
      '<span class="fiche-level-tag">' + H.escapeHtml(f.level) + '</span></div>' +
      '<textarea class="fiche-edit-area" id="fiche-edit-area" rows="14" aria-label="Contenu de la fiche"></textarea>' +
      '<div class="fiche-card-actions">' +
      '<button class="chip" type="button" data-fiche-edit-save="' + f.id + '">💾 Enregistrer</button>' +
      '<button class="chip" type="button" data-fiche-edit-cancel="' + f.id + '">✖️ Annuler</button>' +
      '</div></article>';
    var ta = $('fiche-edit-area');
    if (ta) ta.value = f.content;
    try { result.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScroll) {}
  }
  function saveFicheEdit(id) {
    var ta = $('fiche-edit-area');
    var content = ta ? ta.value.trim() : '';
    if (!content) { toast('⚠️ La fiche ne peut pas être vide.'); return; }
    var list = loadFiches();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].content = content; list[i].updatedAt = Date.now(); break; }
    }
    saveFiches(list);
    renderRevisions();
    var result = $('fiche-result');
    if (result) {
      var updated = ficheById(id);
      result.classList.remove('hidden');
      result.innerHTML = ficheCardHtml(updated);
    }
    buzz(8);
    toast('💾 Fiche mise à jour.');
  }
  function renameFiche(id) {
    var f = ficheById(id);
    if (!f) return;
    var name = prompt('Nouveau titre de la fiche :', f.topic);
    if (name === null) return;
    name = String(name).trim();
    if (!name) { toast('⚠️ Le titre ne peut pas être vide.'); return; }
    if (name.length > 120) name = name.slice(0, 120);
    var list = loadFiches();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].topic = name; list[i].cat = detectFicheCat(name); break; }
    }
    saveFiches(list);
    renderRevisions();
    var result = $('fiche-result');
    if (result && !result.classList.contains('hidden') && result.querySelector('[data-fiche-id="' + id + '"]')) {
      result.innerHTML = ficheCardHtml(ficheById(id));
    }
    buzz(8);
    toast('✏️ Fiche renommée.');
  }
  function printAllFiches() {
    var list = loadFiches();
    if (!list.length) { toast('G\u00e9n\u00e8re d\u2019abord une fiche \u00e0 imprimer.'); return; }
    var area = $('print-area');
    if (!area) return;
    list = list.slice().sort(function (a, b) {
      var pa = a.pinned ? 1 : 0;
      var pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    var capped = list.slice(0, 20);
    var parts = [];
    for (var i = 0; i < capped.length; i++) {
      var f = capped[i];
      parts.push('<h2>' + H.escapeHtml(f.topic) + ' <small>(' + H.escapeHtml(f.level) + ' \u00b7 ' + ficheCatLabel(f) + ')</small></h2>' +
        '<div class="print-body">' + prismRaysHtml(f.content, false) + '</div>');
    }
    area.innerHTML = '<h1>Mes fiches de r\u00e9vision</h1>' +
      '<p class="print-meta">' + capped.length + ' fiche' + (capped.length > 1 ? 's' : '') + ' \u00b7 Prism AI</p>' +
      parts.join('');
    var body = document.body;
    body.classList.add('printing-fiche');
    var cleanupAll = function () {
      body.classList.remove('printing-fiche');
      area.innerHTML = '';
      try { window.removeEventListener('afterprint', cleanupAll); } catch (eRm) {}
    };
    try { window.addEventListener('afterprint', cleanupAll); } catch (eAdd) {}
    try {
      window.print();
      setTimeout(cleanupAll, 1500);
    } catch (ePrint) { cleanupAll(); toast('Impression indisponible ici.'); }
    if (list.length > capped.length) {
      setTimeout(function () { toast('\u2139\ufe0f Les ' + capped.length + ' premi\u00e8res fiches ont \u00e9t\u00e9 imprim\u00e9es.'); }, 800);
    }
  }
  function toggleFichePin(id) {
    var list = loadFiches();
    var changed = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].pinned = !list[i].pinned; changed = true; break; }
    }
    if (!changed) return;
    saveFiches(list);
    renderRevisions();
    var f = ficheById(id);
    if (f && f.pinned) toast('\ud83d\udccc Fiche \u00e9pingl\u00e9e en haut.');
  }
  function shareFiche(id) {
    var f = ficheById(id);
    if (!f) return;
    var payload = { title: 'Fiche : ' + f.topic, text: ficheMarkdown(f) };
    if (navigator.share) {
      navigator.share(payload).then(function () {}, function () { /* annule */ });
      return;
    }
    copyFicheText(payload.text);
  }
  function copyFicheText(text) {
    var ok = function () { toast('Fiche copi\u00e9e \u2014 colle-la o\u00f9 tu veux.'); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok, function () { fallbackCopy(text, ok); });
      } else { fallbackCopy(text, ok); }
    } catch (eCopy) { fallbackCopy(text, ok); }
  }
  function openFiche(id) {
    var f = ficheById(id);
    if (!f) return;
    var result = $('fiche-result');
    if (!result) return;
    result.classList.remove('hidden');
    result.innerHTML = ficheCardHtml(f);
    try { result.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScroll) {}
  }
  var lastDeletedFiche = null;
  var undoAction = null;
  var undoTimer = null;
  function deleteFiche(id) {
    var list = loadFiches();
    var idx = -1;
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) { idx = i; break; } }
    if (idx === -1) return;
    lastDeletedFiche = { fiche: list[idx], index: idx };
    list.splice(idx, 1);
    saveFiches(list);
    if (training.fiche && training.fiche.id === id) {
      training.fiche = null;
      var panel = $('training-panel');
      if (panel) panel.classList.add('hidden');
    }
    var result = $('fiche-result');
    if (result && result.querySelector('[data-fiche-id="' + id + '"]')) {
      result.classList.add('hidden');
      result.innerHTML = '';
    }
    renderRevisions();
    showUndoBar('\ud83d\uddd1\ufe0f Fiche supprim\u00e9e.');
  }
  function showUndoBar(message, action) {
    var bar = $('undo-bar');
    if (!bar) { toast(message); return; }
    var msg = $('undo-msg');
    if (msg) msg.textContent = message;
    bar.classList.remove('hidden');
    undoAction = typeof action === 'function' ? action : null;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndoBar, 6000);
  }
  function hideUndoBar() {
    var bar = $('undo-bar');
    if (bar) bar.classList.add('hidden');
    lastDeletedFiche = null;
    undoAction = null;
  }
  function undoDeleteFiche() {
    if (!lastDeletedFiche) { hideUndoBar(); return; }
    var list = loadFiches();
    var idx = Math.min(lastDeletedFiche.index, list.length);
    list.splice(idx, 0, lastDeletedFiche.fiche);
    saveFiches(list);
    renderRevisions();
    hideUndoBar();
    buzz(8);
    toast('\u2705 Fiche r\u00e9tablie.');
  }
  function runUndo() {
    if (typeof undoAction === 'function') { var fn = undoAction; undoAction = null; fn(); return; }
    undoDeleteFiche();
  }
  function bindFicheCard(root) {
    if (!root || root.dataset.ficheBound === '1') return;
    root.dataset.ficheBound = '1';
    root.addEventListener('click', function (e) {
      var copyBtn = e.target.closest('[data-fiche-copy]');
      var delBtn = e.target.closest('[data-fiche-del]');
      var openBtn = e.target.closest('[data-fiche-open]');
      if (delBtn) { deleteFiche(delBtn.getAttribute('data-fiche-del')); return; }
      if (copyBtn) {
        var f = ficheById(copyBtn.getAttribute('data-fiche-copy'));
        if (f) copyFicheText(f.topic + '\n\n' + f.content);
        return;
      }
      var shareBtn = e.target.closest('[data-fiche-share]');
      if (shareBtn) { shareFiche(shareBtn.getAttribute('data-fiche-share')); return; }
      var speakBtn = e.target.closest('[data-fiche-speak]');
      if (speakBtn) {
        var sf = ficheById(speakBtn.getAttribute('data-fiche-speak'));
        if (sf) speakOralNotes(stripForSpeech(sf.content), speakBtn);
        return;
      }
      var pinBtn = e.target.closest('[data-fiche-pin]');
      if (pinBtn) { toggleFichePin(pinBtn.getAttribute('data-fiche-pin')); return; }
      var mdBtn = e.target.closest('[data-fiche-md]');
      if (mdBtn) { downloadFicheMd(mdBtn.getAttribute('data-fiche-md')); return; }
      var trainBtn = e.target.closest('[data-fiche-train]');
      if (trainBtn) { startTraining(trainBtn.getAttribute('data-fiche-train')); return; }
      var flashBtn = e.target.closest('[data-fiche-flash]');
      if (flashBtn) { openFlashcards(flashBtn.getAttribute('data-fiche-flash')); return; }
      var deepenBtn = e.target.closest('[data-fiche-deepen]');
      if (deepenBtn) { deepenFiche(deepenBtn.getAttribute('data-fiche-deepen')); return; }
      var renameBtn = e.target.closest('[data-fiche-rename]');
      if (renameBtn) { renameFiche(renameBtn.getAttribute('data-fiche-rename')); return; }
      var planCopy = e.target.closest('[data-fiche-plan-copy]');
      if (planCopy) { copyFicheText(lastPlanText || ''); return; }
      var editBtn = e.target.closest('[data-fiche-edit]');
      if (editBtn) { editFiche(editBtn.getAttribute('data-fiche-edit')); return; }
      var editSave = e.target.closest('[data-fiche-edit-save]');
      if (editSave) { saveFicheEdit(editSave.getAttribute('data-fiche-edit-save')); return; }
      var editCancel = e.target.closest('[data-fiche-edit-cancel]');
      if (editCancel) { openFiche(editCancel.getAttribute('data-fiche-edit-cancel')); return; }
      var printBtn = e.target.closest('[data-fiche-print]');
      if (printBtn) { printFiche(printBtn.getAttribute('data-fiche-print')); return; }
      if (openBtn) openFiche(openBtn.getAttribute('data-fiche-open'));
    });
  }
  async function generateFiche() {
    if (ficheBusy) return;
    var topicEl = $('fiche-topic');
    var topic = topicEl ? topicEl.value.trim() : '';
    if (!topic) { toast('\u00c9cris d\'abord la mati\u00e8re ou le chapitre de ta fiche.'); return; }
    var level = currentFicheLevel();
    ficheBusy = true;
    var btn = $('btn-fiche-generate');
    if (btn) btn.disabled = true;
    var status = $('fiche-status');
    var result = $('fiche-result');
    if (status) { status.classList.remove('hidden'); status.textContent = '\u270d\uFE0F Prism r\u00e9dige ta fiche de r\u00e9vision\u2026 (15 \u00e0 60 s)'; }
    if (result) { result.classList.add('hidden'); result.innerHTML = ''; }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: FICHE_SYSTEM },
          { role: 'user', content: 'Cr\u00e9e une fiche de r\u00e9vision compl\u00e8te et optimis\u00e9e sur : ' + topic + '\nNiveau scolaire : ' + level + '.' }
        ],
        temperature: 0.4,
        signal: null,
        onDelta: function (chunk) {
          out += chunk;
          if (status) status.textContent = '\u270d\uFE0F R\u00e9daction en cours\u2026 ' + out.length + ' caract\u00e8res';
        },
      });
    } catch (eFiche) {
      ficheBusy = false;
      if (btn) btn.disabled = false;
      if (status) status.classList.add('hidden');
      toast('\u26a0\uFE0F Le moteur gratuit n\'a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    ficheBusy = false;
    if (btn) btn.disabled = false;
    if (status) status.classList.add('hidden');
    out = String(out || '').trim();
    if (!out || out.length < 40) { toast('\u26a0\uFE0F R\u00e9ponse trop courte \u2014 r\u00e9essaie.'); return; }
    var fiche = { id: 'f' + Date.now().toString(36), topic: topic, level: level, cat: detectFicheCat(topic), content: out, createdAt: Date.now() };
    var list = loadFiches();
    list.unshift(fiche);
    saveFiches(list);
    if (topicEl) topicEl.value = '';
    if (result) {
      result.classList.remove('hidden');
      result.innerHTML = ficheCardHtml(fiche);
    }
    renderRevisions();
    toast('\u2705 Fiche enregistr\u00e9e dans ta collection.');
  }

  var ficheDeepenBusy = false;
  async function deepenFiche(id) {
    if (ficheDeepenBusy) return;
    var f = ficheById(id);
    if (!f) return;
    if (!confirm('Enrichir cette fiche ? La version actuelle sera remplacee par une version plus complete (exemples, details, corrections).')) return;
    ficheDeepenBusy = true;
    var status = $('fiche-status');
    var result = $('fiche-result');
    if (status) { status.classList.remove('hidden'); status.textContent = '\u270d\ufe0f Prism enrichit ta fiche\u2026 (15 \u00e0 60 s)'; }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: FICHE_SYSTEM },
          { role: 'user', content: 'Voici ma fiche de r\u00e9vision sur : ' + f.topic + ' (niveau ' + f.level + ').\n\n' + f.content + '\n\nR\u00e9dige une version enrichie de cette fiche : garde la m\u00eame structure de sections, corrige les erreurs, ajoute des exemples concrets et 2 ou 3 d\u00e9tails suppl\u00e9mentaires importants.' }
        ],
        temperature: 0.4,
        signal: null,
        onDelta: function (chunk) {
          out += chunk;
          if (status) status.textContent = '\u270d\ufe0f Enrichissement en cours\u2026 ' + out.length + ' caract\u00e8res';
        },
      });
    } catch (eDeep) {
      ficheDeepenBusy = false;
      if (status) status.classList.add('hidden');
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    ficheDeepenBusy = false;
    if (status) status.classList.add('hidden');
    out = String(out || '').trim();
    if (!out || out.length < 40) { toast('\u26a0\ufe0f R\u00e9ponse trop courte \u2014 r\u00e9essaie.'); return; }
    var list = loadFiches();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].content = out; list[i].updatedAt = Date.now(); break; }
    }
    saveFiches(list);
    if (result) {
      var updated = ficheById(id);
      result.classList.remove('hidden');
      result.innerHTML = ficheCardHtml(updated);
    }
    renderRevisions();
    toast('\u2705 Fiche enrichie \u2014 la version pr\u00e9c\u00e9dente est remplac\u00e9e.');
  }

  /* ---------- Événements ---------- */

  function conversationPlainText() {
    var conversation = S.getConversation(state.activeId);
    if (!conversation) return null;
    var lines = [conversation.title, ''];
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (m.role === 'tool') continue;
      lines.push(m.role === 'user' ? '\ud83d\udc65 Vous :' : '\u2728 Prism :');
      lines.push(m.content || '(vide)');
      lines.push('');
    }
    return { title: conversation.title, text: lines.join('\n') };
  }

  function shareConversation() {
    var data = conversationPlainText();
    if (!data) return;
    if (navigator.share) {
      navigator.share({ title: data.title, text: data.text }).catch(function () {});
      return;
    }
    copyText(data.text, $('btn-share-conv'));
    toast('Partage non disponible \u2014 conversation copiée.');
  }

  function copyWholeConversation() {
    var data = conversationPlainText();
    if (!data) return;
    copyText(data.text, $('btn-copy-all'));
    toast('Conversation copiée dans le presse-papiers.');
  }

  function copyText(text, button) {
    var done = function () {
      buzz(12);
      var previous = button.innerHTML;
      button.innerHTML = 'Copié !';
      setTimeout(function () { button.innerHTML = previous; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) { toast('Copie impossible dans ce navigateur.'); }
    document.body.removeChild(area);
    done();
  }

  function bindEvents() {
    window.addEventListener('hashchange', route);
    window.addEventListener('pagehide', function () { flushDraftSave(); });
    window.addEventListener('beforeunload', function (event) {
      if (!state.streaming) return;
      event.preventDefault();
      event.returnValue = '';
    });

    $('btn-new-conversation').addEventListener('click', startNewConversation);
    var quickNew = $('btn-quick-new');
    if (quickNew) quickNew.addEventListener('click', startNewConversation);
    var quickStudio = $('btn-quick-studio');
    if (quickStudio) quickStudio.addEventListener('click', function () { location.hash = '#/studio'; });
    var quickGame = $('btn-quick-game');
    if (quickGame) quickGame.addEventListener('click', function () { location.href = 'jeu.html'; });
    if ($('btn-quick-memo')) $('btn-quick-memo').addEventListener('click', function () { location.href = 'memo.html'; });
    if ($('btn-onboarding-settings')) $('btn-onboarding-settings').addEventListener('click', function () { location.hash = '#/settings'; });
    $('btn-onboarding-local').addEventListener('click', function () {
      updateSetting({ engine: 'free' });
      toast('C\u2019est parti ! R\u00e9ponses gratuites en ligne, sans installation.');
      startNewConversation();
    });
    $('btn-onboarding-help').addEventListener('click', function () { location.hash = '#/help'; });
    $('btn-help').addEventListener('click', function () { location.hash = '#/help'; });
    $('btn-settings').addEventListener('click', function () { location.hash = '#/settings'; });
    bindDownloadView();

    var tabbar = $('tabbar');
    if (tabbar) {
      var tabs = tabbar.querySelectorAll('.tab');
      for (var ti = 0; ti < tabs.length; ti++) {
        (function (tab) {
          tab.addEventListener('click', function () {
            if (tab.getAttribute('data-nav') === 'new') startNewConversation();
            else location.hash = tab.getAttribute('data-nav');
          });
        })(tabs[ti]);
      }
    }
    var ficheGenBtn = $('btn-fiche-generate');
    if (ficheGenBtn) ficheGenBtn.addEventListener('click', generateFiche);
    var ficheTopic = $('fiche-topic');
    if (ficheTopic) ficheTopic.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); generateFiche(); } });
    var ficheLevels = $('fiche-levels');
    if (ficheLevels) ficheLevels.addEventListener('click', function (e) {
      var levelBtn = e.target.closest ? e.target.closest('.fiche-level') : null;
      if (!levelBtn) return;
      var levelChips = ficheLevels.querySelectorAll('.fiche-level');
      for (var li = 0; li < levelChips.length; li++) levelChips[li].classList.toggle('fiche-level--on', levelChips[li] === levelBtn);
    });
    bindFicheCard($('fiche-result'));
    bindFicheCard($('fiches-list'));
    var exposeGenBtn = $('btn-expose-generate');
    if (exposeGenBtn) exposeGenBtn.addEventListener('click', generateExpose);
    var exposeCamBtn = $('btn-expose-camera');
    var exposeCamInput = $('expose-camera-input');
    if (exposeCamBtn && exposeCamInput) {
      exposeCamBtn.addEventListener('click', function () { exposeCamInput.click(); });
      exposeCamInput.addEventListener('change', function () {
        var f = snapshotFiles(exposeCamInput)[0];
        exposeCamInput.value = '';
        if (f) addExposePhotos([f]);
      });
    }
    var exposePickBtn = $('btn-expose-pick');
    var exposePickInput = $('expose-pick-input');
    if (exposePickBtn && exposePickInput) {
      exposePickBtn.addEventListener('click', function () { exposePickInput.click(); });
      exposePickInput.addEventListener('change', function () {
        var files = snapshotFiles(exposePickInput);
        exposePickInput.value = '';
        if (files && files.length) addExposePhotos(files);
      });
    }
    var exposeStrip = $('expose-attach-strip');
    if (exposeStrip) {
      exposeStrip.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-remove-expose-attach]');
        if (!btn) return;
        exposeAttachs.splice(Number(btn.getAttribute('data-remove-expose-attach')), 1);
        renderExposeAttachs();
      });
    }
    var exposeTopic = $('expose-topic');
    if (exposeTopic) exposeTopic.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); generateExpose(); } });
    var exposeLevels = $('expose-levels');
    if (exposeLevels) exposeLevels.addEventListener('click', function (e) {
      var lvBtn = e.target.closest ? e.target.closest('.fiche-level') : null;
      if (!lvBtn) return;
      var lvChips = exposeLevels.querySelectorAll('.fiche-level');
      for (var lk = 0; lk < lvChips.length; lk++) lvChips[lk].classList.toggle('fiche-level--on', lvChips[lk] === lvBtn);
    });
    var exposeCounts = $('expose-counts');
    if (exposeCounts) exposeCounts.addEventListener('click', function (e) {
      var ctBtn = e.target.closest ? e.target.closest('.fiche-level') : null;
      if (!ctBtn) return;
      var ctChips = exposeCounts.querySelectorAll('.fiche-level');
      for (var ck = 0; ck < ctChips.length; ck++) ctChips[ck].classList.toggle('fiche-level--on', ctChips[ck] === ctBtn);
    });
    bindExposeActions();
    bindPresent();
    bindGuideSearch();
    renderExposeList();
    var trainingAsk = $('btn-training-ask');
    if (trainingAsk) trainingAsk.addEventListener('click', askTrainingQuestion);
    var trainingQuizBtn = $('btn-training-quiz');
    if (trainingQuizBtn) trainingQuizBtn.addEventListener('click', function () { startTrainingQuiz(5); });
    var trainingQuiz10Btn = $('btn-training-quiz-10');
    if (trainingQuiz10Btn) trainingQuiz10Btn.addEventListener('click', function () { startTrainingQuiz(10); });
    var trainingQuiz15Btn = $('btn-training-quiz-15');
    if (trainingQuiz15Btn) trainingQuiz15Btn.addEventListener('click', function () { startTrainingQuiz(15); });
    var exportFichesMdBtn = $('btn-export-fiches-md');
    if (exportFichesMdBtn) exportFichesMdBtn.addEventListener('click', exportAllFichesMd);
    var trainingReplay = $('btn-training-replay');
    if (trainingReplay) trainingReplay.addEventListener('click', speakTrainingQuestion);
    bindTrainingVoice();
    bindFlashcards();
    var ficheSearchEl = $('fiche-search');
    if (ficheSearchEl) ficheSearchEl.addEventListener('input', renderRevisions);
    var ficheCatsEl = $('fiche-cats');
    if (ficheCatsEl) ficheCatsEl.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-fiche-cat]');
      if (!chip) return;
      ficheCatFilter = chip.getAttribute('data-fiche-cat') || 'all';
      renderRevisions();
    });
    var ficheSortEl = $('fiche-sort');
    var ficheScanBtn = $('btn-fiche-scan');
    var ficheScanInput = $('fiche-scan-input');
    if (ficheScanBtn && ficheScanInput) {
      ficheScanBtn.addEventListener('click', function () { ficheScanInput.click(); });
      ficheScanInput.addEventListener('change', function () {
        var file = snapshotFiles(ficheScanInput)[0];
        ficheScanInput.value = '';
        if (file) scanCourseToFiche(file);
      });
    }
    var fichePickBtn = $('btn-fiche-pick');
    var fichePickInput = $('fiche-pick-input');
    if (fichePickBtn && fichePickInput) {
      fichePickBtn.addEventListener('click', function () { fichePickInput.click(); });
      fichePickInput.addEventListener('change', function () {
        var files = snapshotFiles(fichePickInput);
        fichePickInput.value = '';
        if (files && files.length) scanCourseToFiche(files);
      });
    }
    var fichePhotosEl = $('fiche-photos');
    if (fichePhotosEl) fichePhotosEl.addEventListener('click', function (e) {
      var del = e.target.closest('[data-fiche-photo-del]');
      if (del) { removeFichePhoto(parseInt(del.getAttribute('data-fiche-photo-del'), 10) || 0); return; }
      var go = e.target.closest('#btn-fiche-photos-go');
      if (go) runFicheScan();
    });
    bindVideoForm();
    setTimeout(resumeAllVideoWork, 2500);
    var planBtn = $('btn-revision-plan');
    if (planBtn) planBtn.addEventListener('click', buildRevisionPlan);
    var undoBtn = $('btn-undo-fiche');
    if (undoBtn) undoBtn.addEventListener('click', runUndo);
    var printFichesBtn = $('btn-print-fiches');
    if (printFichesBtn) printFichesBtn.addEventListener('click', printAllFiches);
    if (ficheSortEl) ficheSortEl.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-fiche-sort]');
      if (!chip) return;
      ficheSortMode = chip.getAttribute('data-fiche-sort') === 'az' ? 'az' : 'recent';
      renderRevisions();
    });
    var trainingCheck = $('btn-training-check');
    if (trainingCheck) trainingCheck.addEventListener('click', checkTrainingAnswer);
    $('btn-back').addEventListener('click', function () { location.hash = ''; });
    $('btn-export').addEventListener('click', exportConversation);
    var exportTxtBtn = $('btn-export-txt');
    if (exportTxtBtn) exportTxtBtn.addEventListener('click', exportConversationTxt);
    var printConvBtn = $('btn-print-conv');
    if (printConvBtn) printConvBtn.addEventListener('click', printConversation);
    if ($('btn-copy-all')) $('btn-copy-all').addEventListener('click', copyWholeConversation);
    if ($('btn-share-conv')) $('btn-share-conv').addEventListener('click', shareConversation);
    var lastSafetyToast = 0;
    window.addEventListener('error', function () {
      var now = Date.now();
      if (now - lastSafetyToast < 10000) return;
      lastSafetyToast = now;
      try { toast('⚠️ Petit accroc corrigé — tu peux continuer.'); } catch (eSafe) {}
    });
    window.addEventListener('unhandledrejection', function () {
      var now = Date.now();
      if (now - lastSafetyToast < 10000) return;
      lastSafetyToast = now;
      try { toast('⚠️ Petit accroc corrigé — tu peux continuer.'); } catch (eSafe) {}
    });
    var moreBtn = $('btn-more');
    var topbarMenu = $('topbar-menu');
    if (moreBtn && topbarMenu) {
      moreBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        var willOpen = topbarMenu.classList.contains('hidden');
        if (willOpen) {
          try {
            var openOverlay = document.getElementById('mode-overlay');
            if (openOverlay) openOverlay.remove();
            var openReport = document.getElementById('report-overlay');
            if (openReport) openReport.remove();
          } catch (eMore) { /* ignore */ }
        }
        topbarMenu.classList.toggle('hidden');
      });
      topbarMenu.addEventListener('click', function () { closeTopbarMenu(); });
      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') return;
        if (!topbarMenu.classList.contains('hidden')) { closeTopbarMenu(); return; }
        var lbOpen = document.getElementById('img-lightbox');
        if (lbOpen) lbOpen.remove();
      });
      document.addEventListener('click', function (event) {
        if (topbarMenu.classList.contains('hidden')) return;
        if (event.target.closest && event.target.closest('#topbar-menu')) return;
        closeTopbarMenu();
      });
    }
    if ($('btn-clear-draft')) {
      $('btn-clear-draft').addEventListener('click', function () {
        var inputEl = $('message-input');
        inputEl.value = '';
        S.clearDraft(state.activeId);
        autoResizeInput();
        updateSendButtonState();
        updateDraftChip();
        inputEl.focus();
      });
    }

    var searchEl = $('conv-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        renderConversations();
      });
      searchEl.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        var first = document.querySelector('#conversation-list .conversation-card');
        if (first) {
          var firstId = first.getAttribute('data-conv-id');
          if (firstId) location.hash = '#/chat/' + firstId;
        }
      });
    }
    window.addEventListener('offline', function () { toast('Hors ligne : v\u00e9rifie ta connexion.'); });
    window.addEventListener('online', function () { toast('Connexion retrouv\u00e9e \u2728'); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) flushDraftSave();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      try { if (!state.streaming) document.title = 'Prism AI'; } catch (eTitleSync) { /* ignore */ }
      if (state.streaming) {
        requestWakeLock();
        updateStreamingBubble();
        scrollToBottom(true);
      }
    });
    window.addEventListener('storage', function (event) {
      if (state.streaming) return;
      var key = event && event.key ? String(event.key) : '';
      if (key.indexOf('prism_') !== 0) return;
      try {
        renderConversationsIfVisible();
        var syncedSettings = S.loadSettings();
        applyTheme(syncedSettings.theme);
        applyFontSize(syncedSettings.fontSize);
      } catch (eSync) { /* ignore */ }
    });
    $('message-list').addEventListener('error', function (event) {
      var img = event.target;
      if (!img || img.tagName !== 'IMG') return;
      if (!img.classList.contains('gen-image') && !img.classList.contains('msg-image')) return;
      if (img.getAttribute('data-img-fallback')) return;
      img.setAttribute('data-img-fallback', '1');
      img.style.display = 'none';
      var wrap = img.closest('.gen-image-wrap') || img.parentElement;
      if (wrap && !wrap.querySelector('.img-fallback')) {
        var ph = document.createElement('div');
        ph.className = 'img-fallback';
        ph.textContent = '\ud83d\udcbc\ufe0f Image indisponible (hors ligne) \u2014 r\u00e9essaie plus tard ou appuie sur Versions.';
        wrap.insertBefore(ph, img);
      }
    }, true);
    $('message-list').addEventListener('click', function (event) {
      var fb = event.target.closest('.fb-btn');
      if (!fb) return;
      var idx = Number(fb.getAttribute('data-msg-index'));
      var msg = state.messages[idx];
      if (!msg || !msg.content) return;
      S.addFeedback(fb.getAttribute('data-fb'), msg.content);
      fb.classList.add('fb-btn--picked');
      toast(fb.getAttribute('data-fb') === 'down'
        ? 'Merci ! Prism apprend de cette r\u00e9ponse et fera mieux.'
        : 'Merci pour ton retour !');
    });

    var demoChips = document.querySelectorAll('.demo-chip');
    for (var d = 0; d < demoChips.length; d++) {
      demoChips[d].addEventListener('click', function (event) {
        var chip = event.currentTarget;
        if (chip.getAttribute('data-expose') === '1') {
          showView('revisions');
          var exTopic = $('expose-topic');
          if (exTopic) exTopic.focus();
          toast('🎤 Écris ton sujet puis « Générer mon exposé ».');
          return;
        }
        if (chip.getAttribute('data-attach') === '1') {
          var picker = $('attach-file');
          var apPrompt = chip.getAttribute('data-attach-prompt');
          if (apPrompt) {
            var apInput = $('message-input');
            apInput.value = apPrompt;
            autoResizeInput();
            updateSendButtonState();
            S.saveDraft(state.activeId, apPrompt);
            updateDraftChip();
          }
          if (picker) picker.click();
          return;
        }
        var input = $('message-input');
        input.value = chip.getAttribute('data-prompt');
        autoResizeInput();
        updateSendButtonState();
        S.saveDraft(state.activeId, input.value);
        updateDraftChip();
        input.focus();
        if (chip.classList.contains('demo-chip--edu')) {
          applyMode('devoirs');
        }
      });
    }
    function retryLastFailed() {
      if (!state.lastFailedText || state.streaming) return;
      stopRetryCountdown();
      var text = state.lastFailedText;
      while (state.messages.length && state.messages[state.messages.length - 1].role !== 'user') {
        state.messages.pop();
      }
      if (state.messages.length && state.messages[state.messages.length - 1].role === 'user') {
        state.messages.pop();
      }
      S.saveMessages(state.activeId, state.messages);
      renderMessages();
      var input = $('message-input');
      input.value = text;
      autoResizeInput();
      updateSendButtonState();
      sendCurrentInput();
    }
    state.retryLastFailed = retryLastFailed;
    $('btn-retry').addEventListener('click', retryLastFailed);
    $('btn-repair-code').addEventListener('click', function () {
      if (state.lastTruncated && !state.lastSyntaxError) finishTruncatedCode();
      else repairDeliveredCode();
    });
    $('btn-pay-local').addEventListener('click', function () {
      updateSetting({ engine: 'free' });
      updatePaymentBar(false);
      toast('Mode gratuit activ\u00e9.');
      retryLastFailed();
    });
    updatePaymentBar(false);

    $('conversation-list').addEventListener('click', function (event) {
      var del = event.target.closest('.conv-delete');
      if (del) {
        event.stopPropagation();
        var idToDelete = del.getAttribute('data-del-id');
        var conv = S.getConversation(idToDelete);
        var msgs = S.loadMessages(idToDelete);
        if (!conv) return;
        S.deleteConversation(idToDelete);
        renderConversations();
        showUndoBar('\ud83d\udd31 Conversation supprim\u00e9e.', function () {
          S.restoreConversation(conv, msgs);
          renderConversations();
          buzz(8);
          toast('\u2705 Conversation r\u00e9tablie.');
        });
        return;
      }
      var dup = event.target.closest('.conv-dup');
      if (dup) {
        event.stopPropagation();
        var copy = S.duplicateConversation(dup.getAttribute('data-dup-id'));
        if (copy) {
          buzz(8);
          renderConversations();
          toast('Conversation dupliqu\u00e9e.');
        }
        return;
      }
      var pin = event.target.closest('.conv-pin');
      if (pin) {
        event.stopPropagation();
        S.togglePin(pin.getAttribute('data-pin-id'));
        buzz(8);
        renderConversations();
        return;
      }
      var rename = event.target.closest('.conv-rename');
      if (rename) {
        event.stopPropagation();
        startInlineRename(rename.closest('.conversation-card'));
        return;
      }
      var card = event.target.closest('.conversation-card');
      if (card) location.hash = '#/chat/' + card.getAttribute('data-conv-id');
    });

    $('message-list').addEventListener('click', function (event) {
      var toStudio = event.target.closest('[data-to-studio]');
      if (toStudio) {
        var crBlock = toStudio.closest('.codeblock');
        var crCode = crBlock ? crBlock.querySelector('code') : null;
        var crLang = crBlock ? crBlock.querySelector('.code-lang') : null;
        var crLangName = crLang ? crLang.textContent.trim().toLowerCase() : 'txt';
        var crExtMap = { javascript: '.js', js: '.js', python: '.py', html: '.html', css: '.css', json: '.json', markdown: '.md', bash: '.sh', java: '.java', c: '.c', cpp: '.cpp' };
        var crExt = crExtMap[crLangName] || '.txt';
        var crCodeText = crCode ? crCode.textContent : '';
        var crName = window.prompt('Nom de la creation :', 'creation' + crExt);
        if (!crName) return;
        crName = crName.trim().slice(0, 60) || 'creation' + crExt;
        addCreation(crName, crCodeText, state.activeId);
        renderCreations();
        toast('\ud83d\uddbc\ufe0f Ajouté à tes Créations !');
        return;
      }
      var speakBtn = event.target.closest('[data-speak]');
      if (speakBtn) {
        var spBubble = speakBtn.closest('.bubble--assistant');
        var spBody = spBubble ? spBubble.querySelector('.bubble-body') : null;
        speakMessage(spBody ? Number(spBody.getAttribute('data-msg-index')) : -1);
        return;
      }
      var zipBtn = event.target.closest('[data-zip-msg]');
      if (zipBtn) {
        var zpBubble = zipBtn.closest('.bubble--assistant');
        var zpBody = zpBubble ? zpBubble.querySelector('.bubble-body') : null;
        exportMessageZip(zpBody ? Number(zpBody.getAttribute('data-msg-index')) : -1);
        return;
      }
      var runBtn = event.target.closest('[data-run]');
      if (runBtn) {
        var runCode = runBtn.closest('.codeblock').querySelector('code');
        openCodePreview(runCode.textContent);
        return;
      }
      var imgRegen = event.target.closest('[data-img-regen]');
      if (imgRegen) {
        regenerateImages(Number(imgRegen.getAttribute('data-img-regen')), imgRegen);
        return;
      }
      if (event.target.closest('[data-older]')) { loadOlderMessages(); return; }
      var imgZoom = event.target.closest('img.gen-image, img.msg-image');
      if (imgZoom) {
        event.preventDefault();
        openImageLightbox(imgZoom.getAttribute('src'));
        return;
      }
      var imgDl = event.target.closest('[data-img-dl]');
      if (imgDl) {
        event.preventDefault();
        downloadImage(imgDl.getAttribute('data-img-dl'));
        return;
      }
      var copyBtn = event.target.closest('.code-copy');
      if (copyBtn) {
        var codeEl = copyBtn.closest('.codeblock').querySelector('code');
        copyText(codeEl.textContent, copyBtn);
        return;
      }
      var userCopy = event.target.closest('.user-copy');
      if (userCopy) {
        var uIdx = Number(userCopy.getAttribute('data-user-copy'));
        copyText(state.messages[uIdx] ? state.messages[uIdx].content : '', userCopy);
        return;
      }
      var regen = event.target.closest('.regen-btn');
      if (regen) {
        if (state.streaming) return;
        regenerateLast();
        return;
      }
      var reportBtn = event.target.closest('[data-report]');
      if (reportBtn) {
        var repBubble = reportBtn.closest('.bubble--assistant');
        var repIdx = repBubble ? Number(repBubble.getAttribute('data-msg-index')) : -1;
        var repContent = (repIdx >= 0 && state.messages[repIdx]) ? String(state.messages[repIdx].content || '') : '';
        openReportDialog(repContent);
        return;
      }
      var msgCopy = event.target.closest('.copy-msg');
      if (msgCopy) {
        var bubble = msgCopy.closest('.bubble--assistant');
        var index = Number(bubble.querySelector('.bubble-body').getAttribute('data-msg-index'));
        copyText(state.messages[index] ? state.messages[index].content : '', msgCopy);
        return;
      }
      var quick = event.target.closest('.quick-chip');
      if (quick) {
        if (state.streaming) return;
        var inputEl = $('message-input');
        inputEl.value = quick.getAttribute('data-quick');
        autoResizeInput();
        updateSendButtonState();
        buzz(10);
        sendCurrentInput();
      }
    });

    var deliveryBtn = $('btn-delivery');
    if (deliveryBtn) {
      deliveryBtn.addEventListener('click', exportConversationZip);
    }
    var previewBtn = $('btn-preview');
    if (previewBtn) {
      previewBtn.addEventListener('click', function () {
        var html = latestDeliveredHtml();
        if (!html) { toast('Aucun site \u00e0 ouvrir dans cette conversation.'); return; }
        if (deliveredHtmlIncomplete()) { toast('\u26A0\uFE0F Le code est encore incomplet \u2014 je le termine avant l\u2019aper\u00e7u.'); autoStartStitch(html); return; }
        if (state.lastSyntaxError) toast('\u26A0\uFE0F Ce code contient une erreur de syntaxe \u2014 appuie sur Corriger si l\u2019aper\u00e7u d\u00e9raille.');
        openCodePreview(html);
      });
    }
    var homeChatBtn = $('btn-home-chat');
    if (homeChatBtn) {
      homeChatBtn.addEventListener('click', function () {
        if (state.streaming) {
          if (state.controller) state.controller.abort();
          L.abort();
        }
        location.hash = '#/conversations';
      });
    }
    var coachClose = $('coach-tip-close');
    if (coachClose) {
      coachClose.addEventListener('click', function () { hideCoachTip(true); });
    }
    var brandZone = $('brand');
    var topTitle = $('topbar-title');
    if (brandZone && topTitle) {
      topTitle.addEventListener('click', function () {
        if (location.hash.indexOf('#/chat/') === 0) {
          if (state.streaming) {
            if (state.controller) state.controller.abort();
            L.abort();
          }
          location.hash = '';
        }
      });
    }
    var scrollDownBtn = $('btn-scroll-down');
    if (scrollDownBtn) {
      scrollDownBtn.addEventListener('click', function () {
        scrollToBottom(true);
        scrollDownBtn.classList.add('hidden');
      });
      $('message-list').addEventListener('scroll', function () {
        scrollDownBtn.classList.toggle('hidden', isNearBottom($('message-list')));
      }, { passive: true });
    }

    $('btn-send').addEventListener('click', sendCurrentInput);
    var attachBtn = $('btn-attach');
    var attachFile = $('attach-file');
    if (attachBtn && attachFile) {
      attachBtn.addEventListener('click', function () { attachFile.click(); });
      attachFile.addEventListener('change', function () {
        var files = snapshotFiles(attachFile);
        attachFile.value = '';
        intakeImageFiles(files);
      });
    }
    var cameraBtn = $('btn-camera');
    var cameraFile = $('camera-file');
    if (cameraBtn && cameraFile) {
      cameraBtn.addEventListener('click', function () { cameraFile.click(); });
      cameraFile.addEventListener('change', function () {
        var f = snapshotFiles(cameraFile)[0];
        cameraFile.value = '';
        if (!f) return;
        if (String(f.type || '').indexOf('image/') !== 0) { toast('Choisis une image (JPG, PNG, WebP).'); return; }
        downscaleImage(f, function (dataUrl) {
          if (!dataUrl) { toast('Impossible de lire cette image.'); return; }
          addAttachment(dataUrl);
          toast('\ud83d\udcf8 Photo ajout\u00e9e (' + state.attachs.length + ' / 15) \u2014 tu peux en prendre d\u2019autres ou envoyer.');
        }, 800, 0.72);
      });
    }
    var attachStrip = $('attach-strip');
    if (attachStrip) {
      attachStrip.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-remove-attach]');
        if (!btn) return;
        state.attachs.splice(Number(btn.getAttribute('data-remove-attach')), 1);
        renderAttachStrip();
      });
    }
    var pasteInput = $('message-input');
    if (pasteInput) {
      pasteInput.addEventListener('paste', function (event) {
        try {
          var items = event.clipboardData && event.clipboardData.items;
          if (!items) return;
          var files = [];
          for (var pi = 0; pi < items.length; pi++) {
            if (items[pi].kind === 'file') {
              var f = items[pi].getAsFile && items[pi].getAsFile();
              if (f) files.push(f);
            }
          }
          if (files.length) { event.preventDefault(); intakeImageFiles(files); }
        } catch (ePaste) { /* ignore */ }
      });
    }
    var chatView = $('view-chat');
    if (chatView) {
      chatView.addEventListener('dragover', function (event) { event.preventDefault(); });
      chatView.addEventListener('drop', function (event) {
        event.preventDefault();
        try {
          var dt = event.dataTransfer;
          if (dt && dt.files && dt.files.length) intakeImageFiles(dt.files);
        } catch (eDrop) { /* ignore */ }
      });
    }

    var input = $('message-input');
    input.addEventListener('input', function () {
      autoResizeInput();
      updateSendButtonState();
      queueDraftSave(input.value);
      updateDraftChip();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        if (state.streaming) return;
        sendCurrentInput();
      }
    });

    $('api-key-input').addEventListener('input', function (event) {
      saveApiKey(event.target.value);
    });
    $('btn-toggle-key').addEventListener('click', function () {
      var keyInput = $('api-key-input');
      keyInput.type = keyInput.type === 'password' ? 'text' : 'password';
    });

    var pseudoInput = $('pseudo-input');
    if (pseudoInput) {
      pseudoInput.value = S.loadSettings().pseudo || '';
      pseudoInput.addEventListener('change', function () {
        updateSetting({ pseudo: pseudoInput.value.trim().slice(0, 40) });
        toast('Pseudo enregistr\u00e9 sur cet appareil.');
      });
    }
    var backupBtn = $('btn-backup-create');
    if (backupBtn) {
      backupBtn.addEventListener('click', function () {
        var out = $('backup-code-output');
        try {
          out.value = S.backupCode();
          out.classList.remove('hidden');
          $('backup-copy-row').classList.remove('hidden');
          toast('Code cr\u00e9\u00e9 ! Copie-le et garde-le en s\u00e9curit\u00e9.');
        } catch (e) {
          toast('Impossible de cr\u00e9er le code : ' + (e && e.message ? e.message : 'erreur inconnue'));
        }
      });
    }
    var copyBtn = $('btn-backup-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var out = $('backup-code-output');
        out.select();
        var done = false;
        try { done = document.execCommand('copy'); } catch (e) { done = false; }
        if (!done && navigator.clipboard) {
          navigator.clipboard.writeText(out.value).then(function () { toast('Code copi\u00e9 !'); }).catch(function () { toast('Copie le code manuellement.'); });
          return;
        }
        toast(done ? 'Code copi\u00e9 !' : 'Copie le code manuellement.');
      });
    }
    var restoreBtn = $('btn-backup-restore');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', function () {
        var input = $('backup-restore-input');
        var result = S.restoreFromCode(input.value);
        if (!result.ok) {
          toast('Code invalide. V\u00e9rifie qu\'il commence bien par PRISM1.');
          return;
        }
        input.value = '';
        toast(result.added > 0
          ? result.added + ' conversation(s) restaur\u00e9e(s) !'
          : 'Rien de nouveau \u00e0 restaurer (d\u00e9j\u00e0 pr\u00e9sent).');
        renderConversationsIfVisible();
      });
    }

    $('model-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-model]');
      if (!chip) return;
      updateSetting({ model: chip.getAttribute('data-model') });
      renderSettings();
    });
    $('persona-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-persona]');
      if (!chip) return;
      updateSetting({ personaId: chip.getAttribute('data-persona') });
      syncModeChip();
      renderSettings();
    });
    $('engine-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-engine]');
      if (!chip) return;
      var engine = chip.getAttribute('data-engine');
      if (engine === 'local' && !L.isSupported()) {
        toast(errorToFrench({ type: 'unsupported' }));
        return;
      }
      updateSetting({ engine: engine });
      renderSettings();
      toast(engine === 'free'
        ? 'Mode gratuit activ\u00e9 : r\u00e9ponses en ligne, sans cl\u00e9, sans installation.'
        : engine === 'local'
          ? 'Mode hors-ligne activ\u00e9 : l\'IA tourne dans ton t\u00e9l\u00e9phone (1er d\u00e9marrage long).'
          : 'Mode cl\u00e9 API activ\u00e9.');
    });
    $('font-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-font-set]');
      if (!chip) return;
      updateSetting({ fontSize: chip.getAttribute('data-font-set') });
      renderSettings();
      toast('Taille du texte modifiée');
    });
    $('theme-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-theme-set]');
      if (!chip) return;
      var themeId = chip.getAttribute('data-theme-set');
      if (themeId === 'reflex' && !S.isReflexThemeUnlocked()) {
        if (S.spendCredits(S.REFLEX_THEME_PRICE)) {
          S.unlockReflexTheme();
          updateSetting({ theme: 'reflex' });
          renderSettings();
          toast('Thème Réflexe débloqué 💜');
        } else {
          toast('Il te faut ' + S.REFLEX_THEME_PRICE + ' 💎 — gagne des éclats dans Prism Reflex !');
        }
        return;
      }
      updateSetting({ theme: themeId });
      renderSettings();
      toast('Thème changé ✨');
    });
    var clearBtn = $('btn-clear-all');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!window.confirm('Supprimer TOUTES les conversations ? Cette action est définitive.')) return;
        if (!window.confirm('Vraiment sûr ? Il n’y a pas de retour en arrière.')) return;
        S.clearAllData();
        state.activeId = null;
        state.messages = [];
        renderConversations();
        location.hash = '';
        toast('Tout est effacé. Nouveau départ 🌟');
      });
    }
    var dataExportBtn = $('btn-data-export');
    if (dataExportBtn) dataExportBtn.addEventListener('click', function () { buzz(8); exportAllDataFile(); });
    var dataImportBtn = $('btn-data-import');
    var dataImportInput = $('data-import-input');
    if (dataImportBtn && dataImportInput) {
      dataImportBtn.addEventListener('click', function () { dataImportInput.click(); });
      dataImportInput.addEventListener('change', function () {
        var f = snapshotFiles(dataImportInput)[0];
        dataImportInput.value = '';
        importAllDataFile(f);
      });
    }
    var updateBtn = $('btn-update-app');
    if (updateBtn) {
      updateBtn.addEventListener('click', function () {
        buzz(8);
        toast('Recherche d’une mise à jour…');
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.getRegistration().then(function (reg) {
            if (reg && typeof reg.update === 'function') {
              try { reg.update(); } catch (eUpd) { /* ignore */ }
              setTimeout(function () {
                if (!swPendingReload) toast('✅ Prism est déjà à la dernière version.');
              }, 2500);
            } else {
              location.reload();
            }
          }).catch(function () { location.reload(); });
        } else {
          location.reload();
        }
      });
    }
    $('style-chips').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-style]');
      if (!chip) return;
      updateSetting({ style: chip.getAttribute('data-style') });
      renderSettings();
      toast('Style de réponse mis à jour.');
    });
    $('chip-agent').addEventListener('click', function () {
      var settings = S.loadSettings();
      updateSetting({ agentMode: !settings.agentMode });
      renderSettings();
      toast(settings.agentMode
        ? 'Mode agent activ\u00e9 : Prism ex\u00e9cute du code.'
        : 'Mode agent d\u00e9sactiv\u00e9.');
    });
    $('temperature-slider').addEventListener('input', function (event) {
      var value = Number(event.target.value);
      $('temperature-value').textContent = value.toFixed(1);
      updateSetting({ temperature: value });
    });
  }

  var TUTORIAL_KEY = 'prism_tutorial_done_v2';
  var TUTORIAL_STEPS = [
    { icon: '👋', title: 'Bienvenue sur Prism !', text: 'Écris ta question ou touche une mission (Devoirs, Jeu, Code, Photo, Apprendre) : ça remplit tout seul. Aucune clé, aucun compte.' },
    { icon: '🛠️', title: 'Elle code pour de vrai', text: 'Calculs exécutés réellement, code coloré copiable en un clic, photos analysées et traduites.' },
    { icon: '📌', title: 'Garde tout organisé', text: 'Épingle, cherche, renomme tes conversations, exporte-les en .md ou .txt — et reprends tes créations plus tard.' },
    { icon: '🎨', title: 'Adapte Prism à toi', text: 'Le bouton ◈ change le mode (Simple, Prisme, Devoirs, Code, Escouade). Thèmes et taille du texte dans Réglages… et le jeu Prism Reflex ⚡ !' },
  ];
  var tutorialIndex = 0;

  function showTutorial() {
    var overlay = $('tutorial-overlay');
    if (!overlay) return;
    tutorialIndex = 0;
    overlay.classList.remove('hidden');
    renderTutorial();
  }

  function renderTutorial() {
    var step = TUTORIAL_STEPS[tutorialIndex];
    var iconEl = $('tutorial-icon');
    var titleEl = $('tutorial-title');
    var textEl = $('tutorial-text');
    var stepEl = $('tutorial-step');
    var dotsEl = $('tutorial-dots');
    var nextEl = $('tutorial-next');
    if (!step || !iconEl || !titleEl || !textEl || !stepEl || !dotsEl || !nextEl) return;
    iconEl.textContent = step.icon;
    titleEl.textContent = step.title;
    textEl.textContent = step.text;
    stepEl.textContent = (tutorialIndex + 1) + ' / ' + TUTORIAL_STEPS.length;
    nextEl.textContent = tutorialIndex === TUTORIAL_STEPS.length - 1 ? 'C\u2019est parti !' : 'Suivant';
    var dots = '';
    for (var i = 0; i < TUTORIAL_STEPS.length; i++) {
      dots += '<span class="' + (i <= tutorialIndex ? 'dot dot--on' : 'dot') + '"></span>';
    }
    dotsEl.innerHTML = dots;
  }

  function endTutorial(seen) {
    var overlay = $('tutorial-overlay');
    if (overlay) overlay.classList.add('hidden');
    if (seen) {
      try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch (e) {}
    }
  }

  function maybeShowTutorial() {
    var seen = false;
    try { seen = !!localStorage.getItem(TUTORIAL_KEY); } catch (e) {}
    if (!seen) showTutorial();
  }

  function bindTutorial() {
    var next = $('tutorial-next');
    var skip = $('tutorial-skip');
    if (next) {
      next.addEventListener('click', function () {
        if (tutorialIndex >= TUTORIAL_STEPS.length - 1) { endTutorial(true); return; }
        tutorialIndex++;
        renderTutorial();
      });
    }
    if (skip) skip.addEventListener('click', function () { endTutorial(true); });
  }

  function bindShortcuts() {
    document.addEventListener('keydown', function (event) {
      var meta = event.ctrlKey || event.metaKey;
      if (meta && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        if (location.hash.indexOf('#/chat/') === 0) location.hash = '';
        setTimeout(function () {
          var s = $('conv-search');
          if (s) s.focus();
        }, 60);
      } else if (meta && event.key === ',') {
        event.preventDefault();
        location.hash = '#/settings';
      } else if (meta && event.key === '/') {
        event.preventDefault();
        location.hash = '#/help';
      } else if (event.key === 'Escape' && location.hash.indexOf('#/chat/') === 0 && !state.streaming) {
        location.hash = '';
      }
    });
  }

  function bindImport() {
    var btn = $('btn-import');
    var input = $('import-file');
    if (!btn || !input) return;
    btn.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      var file = snapshotFiles(input)[0];
      input.value = '';
      if (!file) return;
      if (file.size > 200 * 1024) { toast('Fichier trop lourd (200 Ko max).'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '').trim();
        if (!text) { toast('Fichier vide.'); return; }
        var conv = S.createConversation(S.loadSettings());
        S.touchConversation(conv.id, { title: file.name.replace(/\.(md|markdown|txt)$/i, '').slice(0, 60) || 'Import' });
        S.saveMessages(conv.id, [{ role: 'user', content: text, createdAt: Date.now() }]);
        toast('Fichier import\u00e9 dans une nouvelle conversation.');
        location.hash = '#/chat/' + conv.id;
      };
      reader.onerror = function () { toast('Impossible de lire ce fichier.'); };
      reader.readAsText(file);
    });
  }

  /* ---------- Escouade multi-agents ---------- */

  async function runSquadTurn(conversation, settings, bodyEl) {
    var base = buildApiMessages(conversation, state.messages.slice(0, -1));
    if (base.length > 21) base = [base[0]].concat(base.slice(-20));
    var hasSystem = base.length && base[0].role === 'system';
    var engineFree = settings.engine === 'free';
    var streamFn = engineFree
      ? function (opts) { return F.streamFree(opts); }
      : function (opts) {
          return M.streamChat(Object.assign({ apiKey: settings.apiKey, model: conversation.model }, opts));
        };

    var plan = '';
    if (hasSystem) {
      var architect = base.slice();
      architect[0] = Object.assign({}, architect[0], {
        content: architect[0].content +
          '\n\nMODE ESCOUADE \u2014 \u00c9tape 1/3 (Architecte) : analyse la demande du dernier message utilisateur ' +
          'et produis UNIQUEMENT un plan d\u2019action concis : objectif, étapes numérotées, pièges à éviter, ' +
          'structure idéale de la réponse finale. Ne réponds pas à la question elle-même. Maximum 12 lignes.'
      });
      state.statusText = '🛡️ Escouade · 1/3 🫢 Architecte…';
      updateStreamStatus();
      try {
        await streamFn({
          messages: architect,
          temperature: Math.min(1, (settings.temperature || 0.7) * 0.6),
          signal: state.controller.signal,
          onDelta: function (chunk) {
            plan += chunk;
            state.statusText = '🛡️ Escouade · 🫢 Architecte — ' + Math.min(99, Math.round(plan.length / 5)) + '%';
            updateStreamStatus();
          },
        });
      } catch (err) {
        if (err && err.prismaError && err.prismaError.type === 'cancelled') throw err;
        plan = '';
        toast('Escouade : plan ignoré, je passe à la construction.');
      }
    }

    if (!state.streaming) return;
    var build = base.slice();
    if (hasSystem && plan) {
      build[0] = Object.assign({}, build[0], {
        content: build[0].content +
          '\n\nMODE ESCOUADE \u2014 \u00c9tape 2/3 (Réalisateur) : voici le plan de l\u2019Architecte :\n<plan>\n' +
          plan.slice(0, 3000) + '\n</plan>\nSuis ce plan et produis la réponse finale complète, ' +
          'structurée, prête à être utilisée.'
      });
    }
    state.statusText = '🛡️ Escouade · 2/3 🏗️ Réalisateur…';
    updateStreamStatus();
    await streamFn({
      messages: build,
      temperature: effectiveTemperature(settings),
      signal: state.controller.signal,
      onActivity: function () { state.freeThinking = true; },
      onDelta: function (chunk) {
        if (engineFree) { stopFreeStatusTimer(); }
        clearStreamStatus();
        state.streamingText += (chunk || '');
        var idx = lastAssistantIndex();
        if (idx >= 0) state.messages[idx].content = state.streamingText;
        updateStreamingBubble();
      },
    });

    if (!state.streaming) return;
    var verify = base.slice();
    verify.push({ role: 'assistant', content: state.streamingText.slice(0, 6000) });
    verify.push({
      role: 'user',
      content: 'MODE ESCOUADE \u2014 \u00c9tape 3/3 (Vérificateur) : relis la réponse ci-dessus. ' +
        'Si elle est correcte et complète, réponds EXACTEMENT « OK », rien d’autre. ' +
        'Sinon, liste en 5 lignes maximum les corrections essentielles.'
    });
    state.statusText = '🛡️ Escouade · 3/3 ✅ Vérificateur…';
    updateStreamStatus();
    var verdict = '';
    try {
      await streamFn({
        messages: verify,
        temperature: 0.3,
        signal: state.controller.signal,
        onDelta: function (chunk) { verdict += (chunk || ''); },
      });
    } catch (err3) {
      if (err3 && err3.prismaError && err3.prismaError.type === 'cancelled') throw err3;
      verdict = '';
    }
    verdict = String(verdict || '').trim();
    if (verdict && verdict.length > 3 && !/^ok\b/i.test(verdict) && state.streaming) {
      state.streamingText += '\n\n---\n🛡️ **Vérification de l\u2019Escouade** :\n' + verdict.slice(0, 1200);
      var vIdx = lastAssistantIndex();
      if (vIdx >= 0) state.messages[vIdx].content = state.streamingText;
      updateStreamingBubble();
    }
    clearStreamStatus();
  }

  /* ---------- Creations : galerie des jeux et sites generes ---------- */

  var CREATIONS_KEY = 'prism_creations';
  var CREATIONS_MAX = 60;

  function loadCreations() {
    return readStoredRecords(CREATIONS_KEY).filter(function (item) {
      return typeof item.code === 'string';
    });
  }

  function saveCreations(list) {
    try { localStorage.setItem(CREATIONS_KEY, JSON.stringify(list.slice(-CREATIONS_MAX))); } catch (eQ) {}
  }

  function cleanConversationTitle(title) {
    var t = String(title || '').trim();
    t = t.replace(/^(reprenons le projet|continuons le projet|reprends le projet|on continue le projet)\s*("«“)?/i, '');
    t = t.replace(/^(creer|code-moi|fais-moi|cree)\s+/i, '');
    t = t.replace(/["«”»]/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!t || t.length < 3) return 'Nouvelle conversation';
    return t.length > 48 ? t.slice(0, 48) + '…' : t;
  }

  function deriveCreationName(name, code) {
    var n = String(name || '').trim();
    var generic = !n || n.length < 4 ||
      /^(creation|cr\u00e9ation(\.html)?|nouvelle conversation.*|sans titre|untitled|document|reprenons.*|projet.*)/i.test(n);
    var m = String(code || '').match(/<title[^>]*>([^<]{2,80})<\/title>/i);
    var title = m ? m[1].replace(/\s+/g, ' ').trim() : '';
    if (title && /^(document|creation|cr\u00e9ation|new document|page|untitled|prism)$/i.test(title)) title = '';
    if (title) return title.slice(0, 60);
    if (generic) return 'Cr\u00e9ation du ' + new Date().toLocaleDateString('fr-FR');
    return n.slice(0, 60);
  }

  function addCreation(name, code, convId) {
    var clean = String(code || '');
    if (clean.length < 200) return false;
    var cleanName = deriveCreationName(name, clean);
    var list = loadCreations();
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].code === clean) return false;
      if (String(list[i].name).trim().toLowerCase() === cleanName.toLowerCase()) {
        list[i].code = clean;
        list[i].at = Date.now();
        list[i].conv = convId || list[i].conv;
        saveCreations(list);
        return 'updated';
      }
    }
    list.push({ id: 'c' + Date.now(), name: cleanName, code: clean, at: Date.now(), conv: convId || '' });
    saveCreations(list);
    return true;
  }

  function extractHtmlCreation(content) {
    try {
      var segs = P.parseMessage(String(content || ''), {});
      var best = '';
      for (var i = 0; i < segs.length; i++) {
        var seg = segs[i];
        if (seg.code === undefined || seg.code === null) continue;
        var lang = String(seg.language || '').toLowerCase();
        if ((lang === 'html' || /<html|<!doctype/i.test(seg.code)) && seg.code.length > best.length) best = seg.code;
      }
      return best;
    } catch (eX) { return ''; }
  }

  function isGameCreation(code) {
    return /<canvas|\bgame\b|score|niveau|game\s*over|rejouer/i.test(String(code || ''));
  }

  var creationThumbCode = {};

  function fillCreationThumb(el) {
    var cid = el.getAttribute('data-thumb-cid');
    var code = cid ? creationThumbCode[cid] : '';
    if (!code) return;
    el.removeAttribute('data-thumb-cid');
    var frame = document.createElement('iframe');
    frame.className = 'creation-thumb-frame';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.setAttribute('title', 'Aper\u00e7u de la cr\u00e9ation');
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('tabindex', '-1');
    frame.setAttribute('aria-hidden', 'true');
    frame.addEventListener('load', function () { el.classList.add('thumb-loaded'); });
    el.appendChild(frame);
    frame.srcdoc = code;
    setTimeout(function () { if (document.body.contains(el)) el.classList.add('thumb-loaded'); }, 2500);
  }

  function setupCreationThumbs(grid) {
    var thumbs = grid.querySelectorAll('.creation-thumb[data-thumb-cid]');
    if (!thumbs.length) return;
    if (!('IntersectionObserver' in window)) {
      for (var i = 0; i < thumbs.length; i++) fillCreationThumb(thumbs[i]);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      for (var j = 0; j < entries.length; j++) {
        if (entries[j].isIntersecting) {
          fillCreationThumb(entries[j].target);
          io.unobserve(entries[j].target);
        }
      }
    }, { rootMargin: '160px' });
    for (var k = 0; k < thumbs.length; k++) io.observe(thumbs[k]);
  }

  function renderCreations() {
    var grid = $('creations-grid');
    if (!grid) return;
    var searchEl = $('creations-search');
    var filter = searchEl ? String(searchEl.value || '').trim().toLowerCase() : '';
    var all = loadCreations().slice().reverse();
    var list = all;
    if (filter) {
      list = all.filter(function (c) {
        return String(c.name || '').toLowerCase().indexOf(filter) !== -1;
      });
    }
    var stats = $('creations-count');
    if (stats) {
      var games = 0;
      for (var g = 0; g < all.length; g++) { if (isGameCreation(all[g].code)) games++; }
      var sites = all.length - games;
      var label = all.length + (all.length > 1 ? ' cr\u00e9ations' : ' cr\u00e9ation');
      if (games > 0) label += ' \u00b7 ' + games + (games > 1 ? ' jeux' : ' jeu');
      if (sites > 0) label += ' \u00b7 ' + sites + (sites > 1 ? ' sites' : ' site');
      stats.textContent = label;
    }
    var empty = $('creations-empty');
    if (empty) empty.classList.toggle('hidden', list.length > 0);
    var nothing = $('creations-noresult');
    if (nothing) nothing.classList.toggle('hidden', !(filter && list.length === 0));
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var kb = Math.max(1, Math.round(c.code.length / 1024));
      var isGame = isGameCreation(c.code);
      var crType = isGame ? '\ud83c\udfae Jeu' : '\ud83c\udf10 Site';
      creationThumbCode[c.id] = c.code;
      html += '<div class="creation-card" data-cid="' + c.id + '">' +
        '<div class="creation-thumb" data-thumb-cid="' + c.id + '"><span class="thumb-chrome" aria-hidden="true"><i></i><i></i><i></i></span><span class="creation-ico" aria-hidden="true">' + (isGame ? '\ud83c\udfae' : '\ud83c\udf10') + '</span></div>' +
        '<div class="creation-meta"><span class="cr-type">' + crType + ' \u00b7 ' + new Date(c.at).toLocaleDateString('fr-FR') + ' \u00b7 ' + kb + ' ko</span>' +
        '<strong>' + H.escapeHtml(c.name) +
        '<button class="cr-ren" type="button" aria-label="Renommer">\u270f\ufe0f</button></strong></div>' +
        '<div class="creation-actions">' +
        '<button class="chip cr-play" type="button">\u25b6\ufe0f Ouvrir</button>' +
        '<button class="chip cr-cont" type="button">\ud83e\udde9 Am\u00e9liorer</button>' +
        '<button class="chip cr-zip" type="button">\ud83d\udce5 ZIP</button>' +
        '<button class="chip cr-del" type="button" aria-label="Supprimer">\u2715</button>' +
        '</div></div>';
    }
    grid.innerHTML = html;
    setupCreationThumbs(grid);
  }

  function bindCreations() {
    var grid = $('creations-grid');
    if (!grid) return;
    var searchEl = $('creations-search');
    if (searchEl) searchEl.addEventListener('input', renderCreations);
    grid.addEventListener('click', function (event) {
      var card = event.target.closest('.creation-card');
      if (!card) return;
      var list = loadCreations();
      var item = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === card.getAttribute('data-cid')) { item = list[i]; break; }
      }
      if (!item) return;
      if (event.target.closest('.cr-ren')) {
        var newName = window.prompt('Renommer cette cr\u00e9ation :', item.name);
        if (newName && newName.trim()) {
          item.name = newName.trim().slice(0, 60);
          saveCreations(list);
          renderCreations();
        }
        return;
      }
      if (event.target.closest('.cr-cont')) {
        var contPrompt = 'Reprenons le projet "' + item.name + '" exactement o\u00f9 il en est. Voici la derni\u00e8re version compl\u00e8te du fichier :\n\n```html\n' + item.code + '\n```\n\nNe repars pas de z\u00e9ro : continue ce projet (corrections, nouvelles fonctionnalit\u00e9s, polish visuel, performance) et renvoie le fichier complet mis \u00e0 jour en un seul bloc de code.';
        var contConv = S.createConversation(S.loadSettings());
        S.saveDraft(contConv.id, contPrompt);
        location.hash = '#/chat/' + contConv.id;
        toast('\ud83e\udde9 Projet repris dans une nouvelle conversation !');
      } else if (event.target.closest('.cr-play')) {
        openCodePreview(item.code);
      } else if (event.target.closest('.cr-zip')) {
        try {
          var Z = window.PrismZip;
          if (!Z || !Z.zip) { toast('Export indisponible, recharge la page.'); return; }
          var data = Z.zip({ 'creation.html': item.code });
          var blob = new Blob([data], { type: 'application/zip' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'creation.zip';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
          toast('\ud83d\udcbe Création téléchargée en ZIP !');
        } catch (eZ) { toast('Export impossible, reessaie.'); }
      } else if (event.target.closest('.cr-del')) {
        var next = loadCreations().filter(function (c) { return c.id !== item.id; });
        saveCreations(next);
        renderCreations();
        toast('Création supprimée.');
      } else {
        openCodePreview(item.code);
      }
    });
    var newBtn = $('btn-cr-new');
    if (newBtn) newBtn.addEventListener('click', function () {
      var prompt = 'Code-moi un jeu complet en UN SEUL fichier HTML autonome : graphismes soignes, controles tactiles ET clavier, ecrans menu et game over avec bouton rejouer';
      var conversation = S.createConversation(S.loadSettings());
      S.saveDraft(conversation.id, prompt);
      location.hash = '#/chat/' + conversation.id;
    });
  }

  /* ---------- Voix : dictée + lecture ---------- */

  /* ---------- Conversation vocale (v140) ---------- */

  var voiceMode = { on: false, recognition: null, wantingRestart: false };

  function voiceSupported() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    return !!(SR && window.speechSynthesis);
  }
  function stripForSpeech(content) {
    var segs = P.parseMessage(String(content || ''), {});
    var text = '';
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].text !== undefined && segs[i].text !== null) text += segs[i].text + ' ';
    }
    return text.replace(/\s+/g, ' ').trim().slice(0, 900);
  }
  function voiceSetButton(mode) {
    var btn = $('btn-voice-mode');
    if (!btn) return;
    btn.classList.toggle('voice-live', mode === 'listening');
    btn.classList.toggle('voice-speaking', mode === 'speaking');
  }
  function stopVoiceMode(silent) {
    voiceMode.on = false;
    voiceMode.wantingRestart = false;
    try { if (voiceMode.recognition) voiceMode.recognition.stop(); } catch (eStop) {}
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (eCancel) {}
    voiceSetButton('');
    if (!silent) toast('🔇 Mode vocal coup\u00e9.');
  }
  function startVoiceListening() {
    if (!voiceMode.on || !voiceMode.recognition) return;
    try { voiceMode.recognition.start(); } catch (eStart) {}
  }
  function voiceRestartSoon() {
    voiceMode.wantingRestart = true;
    setTimeout(function () { if (voiceMode.on && !state.streaming) startVoiceListening(); }, 500);
  }
  function speakVoiceAnswer() {
    if (!voiceMode.on) return;
    if (!window.speechSynthesis) { voiceRestartSoon(); return; }
    var text = '';
    for (var i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].role === 'assistant') { text = stripForSpeech(state.messages[i].content); break; }
    }
    if (!text) { voiceSetButton('listening'); voiceRestartSoon(); return; }
    try { window.speechSynthesis.cancel(); } catch (eCancel) {}
    var utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.05;
    voiceSetButton('speaking');
    utter.onend = function () { voiceSetButton('listening'); voiceRestartSoon(); };
    utter.onerror = function () { voiceSetButton('listening'); voiceRestartSoon(); };
    try { window.speechSynthesis.speak(utter); } catch (eSpeak) { voiceSetButton('listening'); voiceRestartSoon(); }
  }
  function createVoiceRecognition() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var recognition = new SR();
    recognition.lang = 'fr-FR';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = function (event) {
      if (!voiceMode.on || state.streaming) return;
      var transcript = '';
      for (var i = 0; i < event.results.length; i++) {
        if (event.results[i].isFinal) transcript += event.results[i][0].transcript;
      }
      transcript = transcript.trim();
      if (!transcript) return;
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (eCancel) {}
      voiceMode.wantingRestart = false;
      runTurn(transcript);
    };
    recognition.onerror = function (event) {
      if (!voiceMode.on) return;
      var why = event && event.error ? event.error : '';
      if (why === 'not-allowed' || why === 'service-not-allowed') {
        stopVoiceMode(true);
        toast('🎙️ Micro bloqu\u00e9 : autorise le micro pour ce site, puis relance la conversation vocale.');
      } else if (why === 'network') {
        toast('🎙️ La reconnaissance vocale a besoin d\u2019Internet.');
      }
    };
    recognition.onend = function () {
      if (voiceMode.on && voiceMode.wantingRestart && !state.streaming) startVoiceListening();
    };
    return recognition;
  }
  /* ---------- Impression + question d'entraînement (v141) ---------- */

  function printFiche(id) {
    var f = ficheById(id);
    if (!f) return;
    var area = $('print-area');
    if (!area) return;
    area.innerHTML = '<h1>' + H.escapeHtml(f.topic) + '</h1>' +
      '<p class="print-meta">Fiche de révision · ' + H.escapeHtml(f.level) + ' · Prism AI</p>' +
      '<div class="print-body">' + prismRaysHtml(f.content, false) + '</div>';
    var body = document.body;
    body.classList.add('printing-fiche');
    var cleanup = function () {
      body.classList.remove('printing-fiche');
      area.innerHTML = '';
      try { window.removeEventListener('afterprint', cleanup); } catch (eRm) {}
    };
    try { window.addEventListener('afterprint', cleanup); } catch (eAdd) {}
    try {
      window.print();
      setTimeout(cleanup, 1500);
    } catch (ePrint) { cleanup(); toast('Impression indisponible ici.'); }
  }

  function printConversation() {
    var conv = S.getConversation(state.activeId);
    if (!conv || !state.messages.length) { toast('Rien à imprimer pour le moment.'); return; }
    var area = $('print-area');
    if (!area) return;
    var parts = [];
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (m.role === 'tool' || !m.content || !m.content.trim()) continue;
      var isUser = m.role === 'user';
      parts.push('<div class="print-msg print-msg--' + (isUser ? 'user' : 'assistant') + '">' +
        '<div class="print-role">' + (isUser ? 'Toi' : 'Prism') + '</div>' +
        prismRaysHtml(m.content, false) + '</div>');
    }
    if (!parts.length) { toast('Rien à imprimer pour le moment.'); return; }
    area.innerHTML = '<h1>' + H.escapeHtml(conv.title || 'Conversation') + '</h1>' +
      '<p class="print-meta">Conversation · ' + parts.length + ' messages · Prism AI</p>' +
      parts.join('');
    var body = document.body;
    body.classList.add('printing-fiche');
    var cleanupConv = function () {
      body.classList.remove('printing-fiche');
      area.innerHTML = '';
      try { window.removeEventListener('afterprint', cleanupConv); } catch (eRmC) {}
    };
    try { window.addEventListener('afterprint', cleanupConv); } catch (eAddC) {}
    try {
      window.print();
      setTimeout(cleanupConv, 1500);
    } catch (ePrintC) { cleanupConv(); toast('Impression indisponible ici.'); }
  }

  var training = { fiche: null, question: '', busy: false, quiz: null };

  function speakTrainingQuestion() {
    try {
      if (!window.speechSynthesis || !training.question) return;
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(training.question);
      utter.lang = 'fr-FR';
      utter.rate = 1;
      window.speechSynthesis.speak(utter);
    } catch (eSpeakQ) {}
  }
  var TRAINING_SCORES_KEY = 'prism-training-scores-v1';
  function loadTrainingScores() {
    try {
      var raw = localStorage.getItem(TRAINING_SCORES_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (s) { return s && typeof s.ficheId === 'string' && typeof s.verdict === 'string'; }).slice(-200);
    } catch (eScores) { return []; }
  }
  function saveTrainingScore(ficheId, verdict) {
    try {
      var arr = loadTrainingScores();
      arr.push({ ficheId: String(ficheId), verdict: String(verdict), ts: Date.now() });
      localStorage.setItem(TRAINING_SCORES_KEY, JSON.stringify(arr.slice(-200)));
    } catch (eSave) {
      try { window.dispatchEvent(new CustomEvent('prism-storage-full')); } catch (eWarn) {}
    }
  }
  function trainingDayStreak() {
    var arr = loadTrainingScores();
    if (!arr.length) return 0;
    var days = {};
    for (var i = 0; i < arr.length; i++) {
      try { days[new Date(arr[i].ts).toDateString()] = true; } catch (eD) {}
    }
    var streak = 0;
    var d = new Date();
    if (!days[d.toDateString()]) d.setDate(d.getDate() - 1);
    while (days[d.toDateString()]) { streak++; d.setDate(d.getDate() - 1); }
    return streak;
  }
  function updateTrainingStreak() {
    var el = $('fiches-streak');
    if (!el) return;
    var arr = loadTrainingScores();
    var st = trainingDayStreak();
    el.classList.toggle('hidden', !arr.length);
    if (!arr.length) return;
    var ok = 0;
    for (var i = 0; i < arr.length; i++) { if (arr[i].verdict === 'ok') ok++; }
    var pct = Math.round((ok / arr.length) * 100);
    el.textContent = '🔥 Série : ' + st + ' j · ' + arr.length + ' rép. · ' + pct + ' %';
  }
  function trainingStatsLine(ficheId) {
    var arr = loadTrainingScores().filter(function (s) { return s.ficheId === ficheId; });
    if (!arr.length) return '';
    var ok = 0, near = 0, ko = 0, streak = 0, best = 0;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].verdict === 'ok') { ok++; streak++; if (streak > best) best = streak; }
      else { if (arr[i].verdict === 'near') near++; else ko++; if (arr[i].verdict === 'ko') streak = 0; }
    }
    return '<div class="training-stats">📊 Sur cette fiche : ' + ok + ' correcte' + (ok > 1 ? 's' : '') +
      ' · ' + near + ' presque · ' + ko + ' ratée' + (ko > 1 ? 's' : '') +
      ' — meilleure série : ' + best + ' ✓</div>';
  }
  function ficheMarkdown(f) {
    return '# Fiche : ' + f.topic + '\nNiveau : ' + f.level + '\nCréée le ' + ficheDateLabel(f) + ' avec Prism AI\n\n---\n\n' + f.content + '\n';
  }
  function exportAllDataFile() {
    try {
      var data = S.exportAll();
      data.fiches = loadFiches();
      data.trainingScores = loadTrainingScores();
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      var d = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      a.download = 'prism-sauvegarde-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('✅ Sauvegarde téléchargée — garde le fichier précieusement.');
    } catch (eExp) { toast('⚠️ Sauvegarde impossible — réessaie.'); }
  }
  function importAllDataFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data = null;
      try { data = JSON.parse(String(reader.result || '')); } catch (eParse) { data = null; }
      if (!data || data.format !== 'prism-backup') { toast('⚠️ Ce fichier n’est pas une sauvegarde Prism.'); return; }
      if (!confirm('Ajouter les conversations de cette sauvegarde à cet appareil ?')) return;
      var res = null;
      try { res = S.importAll(data); } catch (eImp) { res = null; }
      if (!res || !res.ok) { toast('⚠️ Restauration impossible — fichier invalide.'); return; }
      try {
        if (Array.isArray(data.fiches) && data.fiches.length) {
          var existing = loadFiches();
          var known = {};
          for (var i = 0; i < existing.length; i++) known[existing[i].id] = true;
          for (var j = 0; j < data.fiches.length; j++) {
            var f = data.fiches[j];
            if (f && f.id && f.topic && f.content && !known[f.id]) existing.push(f);
          }
          saveFiches(existing);
          renderRevisions();
        }
        if (Array.isArray(data.trainingScores) && data.trainingScores.length) {
          var merged = loadTrainingScores().concat(data.trainingScores.filter(function (s) { return s && s.ficheId && s.verdict; }));
          localStorage.setItem(TRAINING_SCORES_KEY, JSON.stringify(merged.slice(-200)));
        }
      } catch (eMerge) { /* ignore */ }
      renderConversations();
      toast('✅ ' + res.added + ' conversation' + (res.added > 1 ? 's' : '') + ' restaurée' + (res.added > 1 ? 's' : '') + ' !');
    };
    reader.onerror = function () { toast('⚠️ Lecture du fichier impossible.'); };
    try { reader.readAsText(file); } catch (eRead) { toast('⚠️ Lecture du fichier impossible.'); }
  }
  /* ---------- v165 : exposés & PowerPoint ---------- */

  var EXPOSE_KEY = 'prism-exposes';
  var SUMMARY_SYSTEM = 'Tu pr\u00e9pares la diapositive de r\u00e9vision finale d\u2019un expos\u00e9 scolaire. R\u00e9ponds UNIQUEMENT par le JSON d\u2019une seule diapositive, sans texte autour et sans bloc de code. Format exact : {"title":"\u00c0 retenir","icon":"UN SEUL \u00e9moji en lien avec le contenu","bullets":["3 \u00e0 5 points essentiels avec dates, chiffres ou noms propres"],"notes":"2 ou 3 phrases naturelles, pr\u00eates \u00e0 dire \u00e0 l\u2019oral, pour conclure"}';

  var EXPOSE_SYSTEM = 'Tu pr\u00e9pares des expos\u00e9s scolaires complets, pr\u00e9cis et bien construits pour un \u00e9l\u00e8ve. R\u00e9ponds UNIQUEMENT avec un JSON valide, sans texte avant ni apr\u00e8s et sans bloc de code. Format exact : {"title":"titre de l\u2019expos\u00e9","slides":[{"title":"titre de la diapositive","icon":"UN SEUL \u00e9moji en lien avec le contenu","bullets":["point court"],"notes":"ce que l\u2019\u00e9l\u00e8ve dira \u00e0 l\u2019oral"}]}. ' +
    'Exigences de fond : 5 \u00e0 6 puces par diapositive, concr\u00e8tes et informatives (dates, chiffres, noms propres, exemples pr\u00e9cis quand c\u2019est pertinent) ; notes orales RICHES de 3 \u00e0 5 phrases naturelles, pr\u00eates \u00e0 \u00eatre dites telles quelles (elles expliquent et illustrent les puces au lieu de les r\u00e9p\u00e9ter) ; un \u00e9moji diff\u00e9rent et vraiment pertinent par diapositive ; progression claire : premi\u00e8re diapositive = sujet + plan annonc\u00e9, d\u00e9veloppement organis\u00e9, derni\u00e8re = conclusion + invitation aux questions ; vocabulaire adapt\u00e9 au niveau mais riche ; un fran\u00e7ais soign\u00e9, aucune faute.';

  var exposeBusy = false;
  var exposeViewer = { deck: null, idx: 0, id: null };

  function loadExposes() {
    return readStoredRecords(EXPOSE_KEY);
  }
  function saveExposes(list) {
    var safe = Array.isArray(list) ? list.slice(0, 30) : [];
    try { localStorage.setItem(EXPOSE_KEY, JSON.stringify(safe)); } catch (eSave) {}
  }
  function exposeById(id) {
    var list = loadExposes();
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }
  function currentExposeLevel() {
    var on = document.querySelector('#expose-levels .fiche-level--on');
    return on ? on.getAttribute('data-expose-level') : 'Collège';
  }
  function currentExposeCount() {
    var on = document.querySelector('#expose-counts .fiche-level--on');
    var n = on ? parseInt(on.getAttribute('data-expose-count'), 10) : 8;
    return (n === 5 || n === 8 || n === 12) ? n : 8;
  }
  function exposeSlug(t) {
    return String(t || 'expose').toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'expose';
  }

  var exposeAttachs = [];
  var EXPOSE_PHOTOS_MAX = 8;

  function renderExposeAttachs() {
    var strip = $('expose-attach-strip');
    if (!strip) return;
    if (!exposeAttachs.length) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }
    strip.classList.remove('hidden');
    var html = '';
    for (var i = 0; i < exposeAttachs.length; i++) {
      html += '<div class="attach-item"><img src="' + exposeAttachs[i] + '" alt="Photo ' + (i + 1) + '">' +
        '<button class="attach-remove" type="button" data-remove-expose-attach="' + i + '" aria-label="Retirer la photo ' + (i + 1) + '">\u2715</button></div>';
    }
    html += '<span class="attach-count">' + exposeAttachs.length + ' / ' + EXPOSE_PHOTOS_MAX + '</span>';
    strip.innerHTML = html;
  }

  function addExposePhotos(files) {
    var list = pickImageFiles(files, 999, '');
    if (!list.length) { toast('Choisis des images (JPG, PNG, WebP).'); return; }
    var room = Math.max(0, EXPOSE_PHOTOS_MAX - exposeAttachs.length);
    if (!room) { toast(EXPOSE_PHOTOS_MAX + ' photos maximum pour un expos\u00e9.'); return; }
    var total = Math.min(list.length, room);
    if (list.length > room) toast(EXPOSE_PHOTOS_MAX + ' photos maximum \u2014 seules les ' + room + ' premi\u00e8res ont \u00e9t\u00e9 ajout\u00e9es.');
    var added = 0;
    var processed = 0;
    for (var ai = 0; ai < total; ai++) {
      (function (file) {
        downscaleImage(file, function (dataUrl) {
          processed++;
          if (dataUrl) { exposeAttachs.push(dataUrl); added++; renderExposeAttachs(); }
          if (processed === total) {
            if (!added) { toast('⚠️ Impossible de lire ces images — réessaie avec d’autres photos (JPG ou PNG).'); return; }
            if (added < total) toast(added + ' photo' + (added > 1 ? 's' : '') + ' ajoutée(s) sur ' + total + ' — les autres étaient illisibles.');
            toast('\ud83d\udcf7 ' + added + ' photo' + (added > 1 ? 's' : '') + ' ajout\u00e9e' + (added > 1 ? 's' : '') + ' \u2014 Prism b\u00e2tira l\u2019expos\u00e9 dessus.');
          }
        }, 800, 0.72);
      })(list[ai]);
    }
  }


  async function generateExpose() {
    if (exposeBusy) return;
    if (!SL || typeof SL.parseDeck !== 'function') { toast('⚠️ Module exposé indisponible — recharge la page.'); return; }
    var topicEl = $('expose-topic');
    var topic = topicEl ? topicEl.value.trim() : '';
    if (!topic && !exposeAttachs.length) { toast('\u00c9cris le sujet de ton expos\u00e9 ou ajoute des photos de ton cours.'); return; }
    var level = currentExposeLevel();
    var count = currentExposeCount();
    exposeBusy = true;
    var btn = $('btn-expose-generate');
    if (btn) btn.disabled = true;
    var status = $('expose-status');
    if (status) { status.classList.remove('hidden'); status.textContent = exposeAttachs.length ? '\ud83c\udfa4 Prism pr\u00e9pare ton expos\u00e9 \u00e0 partir de ' + (exposeAttachs.length > 1 ? 'tes ' + exposeAttachs.length + ' photos' : 'ta photo') + '\u2026 (30 \u00e0 90 s)' : '\ud83c\udfa4 Prism pr\u00e9pare ton expos\u00e9 de ' + count + ' diapositives\u2026 (30 \u00e0 90 s)'; }
    var imgs = exposeAttachs.slice();
    var deck = await runExposeGeneration(topic, level, count, status, imgs);
    exposeBusy = false;
    if (btn) btn.disabled = false;
    if (status) status.classList.add('hidden');
    if (!SL.isValidDeck(deck)) { toast('⚠️ Exposé illisible — réessaie, Prism va reformuler.'); return; }
    var entry = { id: 'e' + Date.now().toString(36), subject: topic || 'Expos\u00e9 d\u2019apr\u00e8s mes photos', level: level, deck: deck, createdAt: Date.now() };
    var list = loadExposes();
    list.unshift(entry);
    saveExposes(list);
    exposeAttachs = [];
    renderExposeAttachs();
    if (topicEl) topicEl.value = '';
    renderExposeList();
    openExposeViewer(entry.id);
    toast('✅ Exposé prêt — télécharge-le en .pptx !');
  }

  async function runExposeGeneration(topic, level, count, status, images) {
    var out = '';
    try {
    var userText = 'Cr\u00e9e un expos\u00e9 de ' + count + ' diapositives sur : ' + topic + '. Niveau scolaire : ' + level + '. La premi\u00e8re diapositive pr\u00e9sente le sujet et le plan, la derni\u00e8re conclut et invite la classe \u00e0 poser des questions.';
    if (images && images.length) {
      userText = 'Voici ' + (images.length > 1 ? images.length + ' photos' : 'une photo') + ' de mon cours' + (topic ? ' (sujet : ' + topic + ')' : '') + '. Base l\u2019expos\u00e9 sur CE contenu : lis les photos (m\u00eame manuscrit), extrais les informations essentielles, puis cr\u00e9e un expos\u00e9 de ' + count + ' diapositives. Niveau scolaire : ' + level + '. La premi\u00e8re diapositive pr\u00e9sente le sujet et le plan, la derni\u00e8re conclut et invite la classe \u00e0 poser des questions.';
    }
    var userContent = userText;
    if (images && images.length) {
      userContent = [{ type: 'text', text: userText }];
      for (var ii = 0; ii < images.length; ii++) userContent.push({ type: 'image_url', image_url: { url: images[ii] } });
    }
      await F.streamFree({
        messages: [
          { role: 'system', content: EXPOSE_SYSTEM },
          { role: 'user', content: userContent }
        ],
        temperature: 0.5,
        signal: null,
        onDelta: function (chunk) {
          out += chunk;
          if (status) status.textContent = '🎤 Rédaction des diapositives… ' + out.length + ' caractères';
        }
      });
    } catch (eGen) {
      return null;
    }
    return SL.parseDeck(out);
  }

  async function regenerateExpose(id) {
    var list = loadExposes();
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    if (!confirm('Régénérer cet exposé ? La version actuelle sera remplacée.')) return;
    var status = $('expose-status');
    if (status) {
      status.textContent = '🔄 Prism régénère ton exposé… (30 à 90 s)';
      status.classList.remove('hidden');
      if (status.scrollIntoView) status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    var deck = await runExposeGeneration(e.subject, e.level || 'College', e.deck.slides.length, status);
    if (status) status.classList.add('hidden');
    if (!SL.isValidDeck(deck)) { toast('⚠️ Régénération ratée — réessaie dans ~30 secondes.'); return; }
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) list[i].deck = deck;
    }
    saveExposes(list);
    if (exposeViewer.id === id) { exposeViewer.deck = deck; exposeViewer.idx = 0; }
    renderExposeViewer();
    renderExposeList();
    toast('✅ Exposé régénéré !');
  }

  var present = { deck: null, idx: 0, open: false };

  function openPresent() {
    var d = exposeViewer && exposeViewer.deck;
    if (!d || !SL.isValidDeck(d)) return;
    present.deck = d;
    present.idx = exposeViewer.idx || 0;
    present.open = true;
    renderPresent();
    var ov = $('expose-present');
    if (!ov) return;
    ov.classList.remove('hidden');
    if (ov.requestFullscreen) {
      try { ov.requestFullscreen().catch(function () {}); } catch (eFs) {}
    }
    document.addEventListener('keydown', presentKeydown);
  }

  function presentKeydown(ev) {
    if (!present.open) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); stepPresent(1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); stepPresent(-1); }
    else if (ev.key === 'Escape') { closePresent(); }
  }

  function stepPresent(delta) {
    if (!present.deck) return;
    stopOralSpeech();
    var n = present.deck.slides.length;
    present.idx = Math.max(0, Math.min(n - 1, present.idx + delta));
    renderPresent();
  }

  function oralSeconds(notes) {
    var words = String(notes || '').trim().split(/\s+/).filter(Boolean).length;
    if (!words) return 0;
    return Math.max(20, Math.round(words / 140 * 60 / 5) * 5);
  }

  function oralTotalSeconds(deck) {
    var total = 0;
    if (deck && deck.slides) {
      for (var i = 0; i < deck.slides.length; i++) total += oralSeconds(deck.slides[i].notes);
    }
    return total;
  }

  function oralDurationLabel(notes) {
    var sec = oralSeconds(notes);
    if (!sec) return '';
    var min = Math.floor(sec / 60);
    var rest = sec % 60;
    if (min) return '\u2248 ' + min + ' min' + (rest ? ' ' + rest + ' s' : '');
    return '\u2248 ' + sec + ' s';
  }

  function oralTotalLabel(deck) {
    var sec = oralTotalSeconds(deck);
    if (!sec) return '';
    return '\u2248 ' + Math.max(1, Math.round(sec / 60)) + ' min au total';
  }

  var oralTimer = { running: false, base: 0, acc: 0, int: null };

  function oralTimerLabel(ms) {
    var s = Math.floor(ms / 1000);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function oralTimerPaint() {
    var el = $('expose-timer');
    if (!el) return;
    var ms = oralTimer.acc + (oralTimer.running ? Date.now() - oralTimer.base : 0);
    el.textContent = (oralTimer.running ? '\u23f8 ' : '\u25b6 ') + oralTimerLabel(ms);
    var deck = present.deck;
    var limit = oralTotalSeconds(deck) * 1000;
    el.classList.toggle('expose-timer--over', limit > 0 && ms > limit);
  }

  function oralTimerToggle() {
    if (oralTimer.running) {
      oralTimer.acc += Date.now() - oralTimer.base;
      oralTimer.running = false;
      if (oralTimer.int) { clearInterval(oralTimer.int); oralTimer.int = null; }
    } else {
      oralTimer.base = Date.now();
      oralTimer.running = true;
      if (oralTimer.int) clearInterval(oralTimer.int);
      oralTimer.int = setInterval(oralTimerPaint, 500);
    }
    oralTimerPaint();
  }

  function oralTimerStop() {
    oralTimer.running = false;
    oralTimer.acc = 0;
    if (oralTimer.int) { clearInterval(oralTimer.int); oralTimer.int = null; }
  }

  var oralSpeech = { on: false };

  function stopOralSpeech() {
    oralSpeech.on = false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (eCancel) {}
    var live = document.querySelectorAll('.expose-speak--on');
    for (var i = 0; i < live.length; i++) live[i].classList.remove('expose-speak--on');
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && !voiceMode.on) stopOralSpeech();
  });

  function speakOralNotes(text, btn) {
    if (!window.speechSynthesis) { toast('\ud83d\udd0a La lecture \u00e0 voix haute n\u2019est pas disponible sur cet appareil.'); return; }
    if (oralSpeech.on) { stopOralSpeech(); return; }
    try { window.speechSynthesis.cancel(); } catch (eCancel) {}
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    var utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'fr-FR';
    utter.rate = 1;
    oralSpeech.on = true;
    if (btn) btn.classList.add('expose-speak--on');
    utter.onend = function () { stopOralSpeech(); };
    utter.onerror = function () { stopOralSpeech(); };
    try { window.speechSynthesis.speak(utter); } catch (eSpeak) { stopOralSpeech(); }
  }

  function renderPresent() {
    var ov = $('expose-present');
    if (!ov || !present.deck || !SL.isValidDeck(present.deck)) return;
    var d = present.deck;
    var i = Math.max(0, Math.min(present.idx, d.slides.length - 1));
    present.idx = i;
    var s = d.slides[i];
    var bullets = '';
    for (var b = 0; b < s.bullets.length; b++) bullets += '<li>' + H.escapeHtml(s.bullets[b]) + '</li>';
    ov.innerHTML =
      '<div class="expose-present-stage">' +
      '<div class="expose-present-slide">' +
      '<h4>' + (s.icon ? '<span class="expose-ico">' + H.escapeHtml(s.icon) + '</span>' : '') + H.escapeHtml(s.title || d.title) + '</h4>' +
      (bullets ? '<ul>' + bullets + '</ul>' : '') +
      '</div>' +
      '<div class="expose-present-tools">' +
      '<button class="chip expose-timer" type="button" id="expose-timer" data-pact="timer" aria-label="D\u00e9marrer ou mettre en pause le minuteur de l\u2019oral">▶ 00:00</button>' +
      (s.notes ? '<span class="expose-time">⏱️ ' + H.escapeHtml(oralDurationLabel(s.notes)) + '</span>' : '') +
      (s.notes ? '<button class="chip expose-speak" type="button" data-pact="speak" aria-label="Écouter les notes à voix haute">🔊 Écouter</button>' : '') +
      '</div>' +
      '<div class="expose-nav expose-present-nav">' +
      '<button class="chip" type="button" data-pact="prev"' + (i === 0 ? ' disabled' : '') + '>◀</button>' +
      '<span class="expose-pos">' + (i + 1) + ' / ' + d.slides.length + '</span>' +
      '<button class="chip" type="button" data-pact="next"' + (i === d.slides.length - 1 ? ' disabled' : '') + '>▶</button>' +
      '<button class="chip" type="button" data-pact="close">✕</button>' +
      '</div>' +
      '</div>';
  }

  function closePresent() {
    if (!present.open) return;
    stopOralSpeech();
    oralTimerStop();
    present.open = false;
    present.deck = null;
    var ov = $('expose-present');
    if (ov) { ov.classList.add('hidden'); ov.innerHTML = ''; }
    document.removeEventListener('keydown', presentKeydown);
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    } catch (eExit) {}
  }

  function bindPresent() {
    var ov = $('expose-present');
    if (!ov) return;
    ov.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-pact]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-pact');
      if (act === 'prev') stepPresent(-1);
      else if (act === 'next') stepPresent(1);
      else if (act === 'speak') { var cs = present.deck && present.deck.slides ? present.deck.slides[present.idx] : null; speakOralNotes(cs ? cs.notes : '', btn); }
      else if (act === 'timer') oralTimerToggle();
      else if (act === 'close') closePresent();
    });
    var tX = 0;
    ov.addEventListener('touchstart', function (ev) {
      tX = ev.changedTouches && ev.changedTouches[0] ? ev.changedTouches[0].clientX : 0;
    }, { passive: true });
    ov.addEventListener('touchend', function (ev) {
      var x = ev.changedTouches && ev.changedTouches[0] ? ev.changedTouches[0].clientX : 0;
      if (Math.abs(x - tX) > 40) stepPresent(x < tX ? 1 : -1);
    }, { passive: true });
    document.addEventListener('fullscreenchange', function () {
      if (present.open && !document.fullscreenElement) closePresent();
    });
  }

  function resetGuideSearch() {
    var input = $('guide-search');
    var noRes = $('guide-noresult');
    if (input) input.value = '';
    if (noRes) noRes.classList.add('hidden');
    var cards = document.querySelectorAll('#view-help .settings-card');
    for (var i = 0; i < cards.length; i++) cards[i].classList.remove('hidden');
  }

  function bindGuideSearch() {
    var input = $('guide-search');
    if (!input) return;
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var cards = document.querySelectorAll('#view-help .settings-card');
      var visible = 0;
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (card.contains(input)) continue;
        var show = !q || (card.textContent || '').toLowerCase().indexOf(q) !== -1;
        card.classList.toggle('hidden', !show);
        if (show) visible++;
      }
      var noRes = $('guide-noresult');
      if (noRes) noRes.classList.toggle('hidden', visible > 0);
    });
  }

  function openExposeViewer(id) {
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    exposeViewer = { deck: e.deck, idx: 0, id: id };
    renderExposeViewer();
    var box = $('expose-viewer');
    if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderExposeViewer() {
    var box = $('expose-viewer');
    if (!box) return;
    var d = exposeViewer.deck;
    if (!d || !SL || !SL.isValidDeck(d)) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var i = Math.max(0, Math.min(exposeViewer.idx, d.slides.length - 1));
    exposeViewer.idx = i;
    var s = d.slides[i];
    var bullets = '';
    for (var b = 0; b < s.bullets.length; b++) bullets += '<li>' + H.escapeHtml(s.bullets[b]) + '</li>';
    var dots = '';
    for (var k = 0; k < d.slides.length; k++) dots += '<span class="expose-dot' + (k === i ? ' expose-dot--on' : '') + '" data-eact="go" data-go="' + k + '"></span>';
    box.innerHTML =
      '<div class="expose-slide">' +
      '<h4>' + (s.icon ? '<span class="expose-ico">' + H.escapeHtml(s.icon) + '</span>' : '') + H.escapeHtml(s.title || d.title) + '</h4>' +
      (bullets ? '<ul>' + bullets + '</ul>' : '') +
      '</div>' +
      (s.notes ? '<div class="expose-oral"><div class="expose-oral-head"><span>🗒️ Notes pour l’oral</span><span class="expose-oral-tools"><span class="expose-time">⏱️ ' + H.escapeHtml(oralDurationLabel(s.notes)) + '</span><button class="chip expose-speak" type="button" data-eact="speak" aria-label="Écouter les notes à voix haute">🔊 Écouter</button></span></div><p>' + H.escapeHtml(s.notes) + '</p></div>' : '') +
      (oralTotalSeconds(d) ? '<div class="expose-total">⏱️ Oral : ' + H.escapeHtml(oralTotalLabel(d)) + '</div>' : '') +
      exposeEvalLine(exposeViewer.id) +
      trainingStatsLine('expo-' + exposeViewer.id) +
      '<div class="expose-nav">' +
      '<button class="chip" type="button" data-eact="prev"' + (i === 0 ? ' disabled' : '') + '>◀</button>' +
      '<span class="expose-pos">' + (i + 1) + ' / ' + d.slides.length + '</span>' +
      '<button class="chip" type="button" data-eact="next"' + (i === d.slides.length - 1 ? ' disabled' : '') + '>▶</button>' +
      '</div>' +
      '<div class="expose-dots">' + dots + '</div>' +
      '<div class="fiche-card-actions">' +
      '<button class="chip" type="button" data-eact="pptx">⬇️ PowerPoint (.pptx)</button>' +
      '<button class="chip" type="button" data-eact="present">🖥️ Présenter</button>' +
      '<button class="chip" type="button" data-eact="regen">🔄 Régénérer</button>' +
      '<button class="chip" type="button" data-eact="train">\ud83c\udf93 S\u2019entra\u00eener</button>' +
      '<button class="chip" type="button" data-eact="summary">\u26a1 \u00c0 retenir</button>' +
      '<button class="chip" type="button" data-eact="fiche" aria-label="Transformer cet expos\u00e9 en fiche de r\u00e9vision">\ud83d\udcda En faire une fiche</button>' +
      '<button class="chip" type="button" data-eact="print" aria-label="Imprimer cet expos\u00e9 en PDF">\ud83d\udda8\ufe0f Imprimer</button>' +
      '<button class="chip" type="button" data-eact="share" aria-label="Partager cet expos\u00e9">\ud83d\udce4 Partager</button>' +
      '<button class="chip" type="button" data-eact="eval" aria-label="\u00c9valuer mon oral">\ud83d\udcca \u00c9valuer</button>' +
      '<button class="chip" type="button" data-eact="more" aria-label="Ajouter 3 diapositives">➕ Ajouter 3 diapos</button>' +
      '<button class="chip" type="button" data-eact="evals" aria-label="Voir l historique des évaluations">📜 Historique</button>' +
      '<button class="chip" type="button" data-eact="html">🌐 Diaporama</button>' +
      '<button class="chip" type="button" data-eact="md">📄 Texte (.md)</button>' +
      '<button class="chip" type="button" data-eact="del">🗑️ Supprimer</button>' +
      '</div>';
    box.classList.remove('hidden');
  }

  function renderExposeList() {
    var list = loadExposes();
    var badge = $('exposes-count');
    if (badge) badge.textContent = list.length + (list.length > 1 ? ' exposés' : ' exposé');
    var box = $('exposes-list');
    if (!box) return;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      html += '<div class="fiche-card" data-expose-id="' + H.escapeHtml(e.id) + '">' +
        '<strong>' + H.escapeHtml(e.subject) + '</strong>' +
        '<small>' + ((e.deck && e.deck.slides) ? e.deck.slides.length : '?') + ' diapos · ' + H.escapeHtml(e.level || '') + '</small>' +
        '<div class="fiche-card-actions">' +
        '<button class="chip" type="button" data-eact="open">▶️ Ouvrir</button>' +
        '<button class="chip" type="button" data-eact="pptx">⬇️ .pptx</button>' +
        '<button class="chip" type="button" data-eact="del">🗑️</button>' +
        '</div></div>';
    }
    box.innerHTML = html;
  }

  function triggerDownload(blob, name, message) {
    try {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast(message);
    } catch (eDl) { toast('⚠️ Téléchargement impossible sur cet appareil.'); }
  }

  function downloadExposePptx(id) {
    var e = exposeById(id);
    if (!e || !SL || !SL.isValidDeck(e.deck)) return;
    try {
      var bytes = SL.buildPptx(e.deck);
      triggerDownload(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'expose-' + exposeSlug(e.subject) + '.pptx', '✅ PowerPoint téléchargé — ouvre-le dans l’app !');
    } catch (ePx) { toast('⚠️ Export .pptx impossible — réessaie.'); }
  }

  function downloadExposeHtml(id) {
    var e = exposeById(id);
    if (!e || !SL) return;
    triggerDownload(new Blob([SL.buildHtmlDeck(e.deck)], { type: 'text/html;charset=utf-8' }), 'expose-' + exposeSlug(e.subject) + '.html', '✅ Diaporama téléchargé — ouvre-le et présente !');
  }

  function downloadExposeMd(id) {
    var e = exposeById(id);
    if (!e || !SL) return;
    triggerDownload(new Blob([SL.deckToMarkdown(e.deck)], { type: 'text/markdown;charset=utf-8' }), 'expose-' + exposeSlug(e.subject) + '.md', '✅ Texte de l’exposé téléchargé.');
  }

  function deleteExpose(id) {
    if (!confirm('Supprimer cet exposé ?')) return;
    var list = loadExposes();
    var next = [];
    for (var i = 0; i < list.length; i++) { if (list[i].id !== id) next.push(list[i]); }
    saveExposes(next);
    if (exposeViewer.id === id) { exposeViewer = { deck: null, idx: 0, id: null }; }
    renderExposeList();
    renderExposeViewer();
    toast('🗑️ Exposé supprimé.');
  }

  function bindExposeActions() {
    var zones = [$('expose-viewer'), $('exposes-list')];
    for (var z = 0; z < zones.length; z++) {
      if (!zones[z]) continue;
      zones[z].addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-eact]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-eact');
        var card = btn.closest('[data-expose-id]');
        var id = card ? card.getAttribute('data-expose-id') : exposeViewer.id;
        if (act === 'prev') { stopOralSpeech(); exposeViewer.idx = Math.max(0, exposeViewer.idx - 1); renderExposeViewer(); }
        else if (act === 'next') { stopOralSpeech(); exposeViewer.idx = Math.min((exposeViewer.deck ? exposeViewer.deck.slides.length : 1) - 1, exposeViewer.idx + 1); renderExposeViewer(); }
        else if (act === 'go') { stopOralSpeech(); exposeViewer.idx = parseInt(btn.getAttribute('data-go'), 10) || 0; renderExposeViewer(); }
        else if (act === 'speak') { var os = exposeViewer.deck && exposeViewer.deck.slides ? exposeViewer.deck.slides[exposeViewer.idx] : null; speakOralNotes(os ? os.notes : '', btn); }
        else if (act === 'open') { openExposeViewer(id); }
        else if (act === 'present') { openPresent(); }
        else if (act === 'train') { startExposeTraining(id); }
        else if (act === 'summary') { generateSummarySlide(id); }
        else if (act === 'fiche') { exposeToFiche(id); }
        else if (act === 'print') { printExpose(id); }
        else if (act === 'share') { shareExpose(id); }
        else if (act === 'eval') { evaluateOral(id); }
        else if (act === 'more') { extendExpose(id); }
        else if (act === 'evals') { showEvalHistory(id); }
        else if (act === 'regen') { regenerateExpose(id); }
        else if (act === 'pptx') { downloadExposePptx(id); }
        else if (act === 'html') { downloadExposeHtml(id); }
        else if (act === 'md') { downloadExposeMd(id); }
        else if (act === 'del') { deleteExpose(id); }
      });
    }
  }

  function downloadFicheMd(id) {
    var f = ficheById(id);
    if (!f) return;
    try {
      var blob = new Blob([ficheMarkdown(f)], { type: 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      var slug = String(f.topic || 'fiche').toLowerCase().replace(/[^a-z0-9À-ÿ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'fiche';
      a.download = 'fiche-' + slug + '.md';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('✅ Fiche exportée en .md !');
    } catch (eMd) { copyFicheText(ficheMarkdown(f)); }
  }

  function startTraining(id) {
    var f = ficheById(id);
    if (!f) return;
    training.fiche = f;
    training.question = '';
    training.quiz = null;
    var panel = $('training-panel');
    if (!panel) return;
    panel.classList.remove('hidden');
    var sub = $('training-sub');
    if (sub) sub.textContent = 'Fiche : ' + f.topic + ' · ' + f.level + '. Prism pose une question, tu réponds, il corrige.';
    var q = $('training-question');
    var ans = $('training-answer');
    var fb = $('training-feedback');
    var check = $('btn-training-check');
    if (q) { q.classList.add('hidden'); q.innerHTML = ''; }
    if (ans) { ans.classList.add('hidden'); ans.value = ''; }
    if (fb) { fb.classList.add('hidden'); fb.innerHTML = ''; }
    if (check) check.classList.add('hidden');
    try { panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScroll) {}
    askTrainingQuestion();
  }

  function startTrainingQuiz(len) {
    var f = training.fiche;
    if (!f) { toast('Ouvre d’abord une fiche puis lance le quiz.'); return; }
    if (training.busy) return;
    var total = (len === 10 || len === 15) ? len : 5;
    training.quiz = { total: total, done: 0, ok: 0 };
    var sub = $('training-sub');
    if (sub) sub.textContent = '🏁 Quiz de ' + total + ' questions sur « ' + f.topic + ' » — réponds à chaque question, le bilan arrive à la fin.';
    askTrainingQuestion();
  }

  function startExposeTraining(id) {
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    training.fiche = { id: 'expo-' + id, topic: e.subject, level: e.level || 'College', content: SL.deckToMarkdown(e.deck) };
    training.question = '';
    training.quiz = null;
    var panel = $('training-panel');
    if (!panel) return;
    panel.classList.remove('hidden');
    var sub = $('training-sub');
    if (sub) sub.textContent = '\ud83c\udf93\u00c0 toi de jouer : \u00ab ' + e.subject + ' \u00bb. Prism joue le jury et questionne ton expos\u00e9 \u2014 r\u00e9ponds avec tes mots, il corrige.';
    var q = $('training-question');
    var ans = $('training-answer');
    var fb = $('training-feedback');
    var check = $('btn-training-check');
    if (q) { q.classList.add('hidden'); q.innerHTML = ''; }
    if (ans) { ans.classList.add('hidden'); ans.value = ''; }
    if (fb) { fb.classList.add('hidden'); fb.innerHTML = ''; }
    if (check) check.classList.add('hidden');
    try { panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScroll) {}
    askTrainingQuestion();
  }

  var summaryBusy = false;

  async function generateSummarySlide(id) {
    if (summaryBusy) return;
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    summaryBusy = true;
    var status = $('expose-status');
    if (status) {
      status.textContent = '\u26a1 Prism pr\u00e9pare la diapo \u00ab \u00c0 retenir \u00bb\u2026';
      status.classList.remove('hidden');
      if (status.scrollIntoView) status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: SUMMARY_SYSTEM },
          { role: 'user', content: 'Voici mon expos\u00e9 :\n\n' + SL.deckToMarkdown(e.deck) + '\n\nRenvoie la diapositive \u00ab \u00c0 retenir \u00bb qui r\u00e9sume l\u2019essentiel \u00e0 conna\u00eetre par c\u0153ur.' }
        ],
        temperature: 0.4,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eSum) {
      summaryBusy = false;
      if (status) status.classList.add('hidden');
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    summaryBusy = false;
    if (status) status.classList.add('hidden');
    var parsed = SL.parseDeck(out);
    if (!SL.isValidDeck(parsed) || !parsed.slides.length) { toast('\u26a0\ufe0f Diapo rat\u00e9e \u2014 r\u00e9essaie.'); return; }
    var slide = parsed.slides[0];
    var list = loadExposes();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        var slides = list[i].deck.slides;
        if (slides.length && slides[slides.length - 1].title === '\u00c0 retenir') slides[slides.length - 1] = slide;
        else slides.push(slide);
      }
    }
    saveExposes(list);
    if (exposeViewer.id === id) {
      var fresh = exposeById(id);
      if (fresh && SL.isValidDeck(fresh.deck)) { exposeViewer.deck = fresh.deck; exposeViewer.idx = fresh.deck.slides.length - 1; }
    }
    renderExposeViewer();
    renderExposeList();
    toast('\u2705 Diapo \u00ab \u00c0 retenir \u00bb ajout\u00e9e \u00e0 la fin !');
  }

  function shareExpose(id) {
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    var payload = { title: 'Expos\u00e9 : ' + e.subject, text: SL.deckToMarkdown(e.deck) };
    if (navigator.share) {
      navigator.share(payload).then(function () {}, function () { /* annule */ });
      return;
    }
    copyFicheText(payload.text);
  }

  function exposeToFiche(id) {
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    var list = loadFiches();
    for (var i = 0; i < list.length; i++) {
      if (list[i].fromExpose && list[i].topic === e.subject) { toast('\ud83d\udcda La fiche de cet expos\u00e9 existe d\u00e9j\u00e0.'); return; }
    }
    var fiche = { id: 'f' + Date.now().toString(36), topic: e.subject, level: e.level || 'College', cat: detectFicheCat(e.subject), content: SL.deckToMarkdown(e.deck), createdAt: Date.now(), fromExpose: true };
    list.unshift(fiche);
    saveFiches(list);
    toast('\ud83d\udcda Fiche cr\u00e9\u00e9e depuis l\u2019expos\u00e9 ! Retrouve-la dans Fiches.');
  }

  function printExpose(id) {
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    var area = $('print-area');
    if (!area) return;
    var slides = e.deck.slides;
    var body = '';
    for (var i = 0; i < slides.length; i++) {
      var s = slides[i];
      var lis = '';
      for (var b = 0; b < s.bullets.length; b++) lis += '<li>' + H.escapeHtml(s.bullets[b]) + '</li>';
      body += '<h2>' + (s.icon ? H.escapeHtml(s.icon) + ' ' : '') + H.escapeHtml(s.title || ('Diapo ' + (i + 1))) + '</h2><ul>' + lis + '</ul>' +
        (s.notes ? '<p class="print-meta">\ud83d\udde3\ufe0f \u00c0 dire : ' + H.escapeHtml(s.notes) + '</p>' : '');
    }
    area.innerHTML = '<h1>' + H.escapeHtml(e.subject) + '</h1>' +
      '<p class="print-meta">Expos\u00e9 \u00b7 ' + H.escapeHtml(e.level || '') + ' \u00b7 ' + slides.length + ' diapos \u00b7 Prism AI</p>' + body;
    var bd = document.body;
    bd.classList.add('printing-fiche');
    var cleanup = function () {
      bd.classList.remove('printing-fiche');
      area.innerHTML = '';
      try { window.removeEventListener('afterprint', cleanup); } catch (eRm) {}
    };
    try { window.addEventListener('afterprint', cleanup); } catch (eAdd) {}
    try {
      window.print();
      setTimeout(cleanup, 1500);
    } catch (ePrint) { cleanup(); toast('Impression indisponible ici.'); }
  }

  var EVAL_SYSTEM = 'Tu es un professeur bienveillant qui \u00e9value l\u2019oral d\u2019un \u00e9l\u00e8ve \u00e0 partir de son expos\u00e9. R\u00e9ponds en fran\u00e7ais simple, sans titres Markdown, au format exact : NOTE : X/20, puis POINTS FORTS : une phrase, puis \u00c0 AM\u00c9LIORER : 3 conseils courts num\u00e9rot\u00e9s.';

  function exposeEvalLine(id) {
    var e = exposeById(id);
    if (!e || !e.lastEval || !e.lastEval.text) return '';
    var first = String(e.lastEval.text).split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, 80);
    return '<div class="expose-total">\ud83d\udcca ' + H.escapeHtml(first) + '</div>';
  }

  var evalBusy = false;

  async function evaluateOral(id) {
    if (evalBusy) return;
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    evalBusy = true;
    var status = $('expose-status');
    if (status) {
      status.textContent = '\ud83d\udcca Prism \u00e9value ton oral\u2026';
      status.classList.remove('hidden');
      if (status.scrollIntoView) status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: EVAL_SYSTEM },
          { role: 'user', content: 'Voici mon expos\u00e9 (diapositives et notes orales) :\n\n' + SL.deckToMarkdown(e.deck) + '\n\n\u00c9value cet oral comme un professeur.' }
        ],
        temperature: 0.4,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eEval) {
      evalBusy = false;
      if (status) status.classList.add('hidden');
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    evalBusy = false;
    out = String(out || '').trim();
    if (!out) { toast('\u26a0\ufe0f \u00c9valuation vide \u2014 r\u00e9essaie.'); return; }
    var list = loadExposes();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        if (!list[i].evals) list[i].evals = [];
        if (list[i].lastEval && list[i].lastEval.text) list[i].evals.push(list[i].lastEval);
        list[i].evals.push({ text: out, ts: Date.now() });
        if (list[i].evals.length > 10) list[i].evals = list[i].evals.slice(-10);
        list[i].lastEval = { text: out, ts: Date.now() };
      }
    }
    saveExposes(list);
    if (status) { status.innerHTML = prismRaysHtml(out, false); status.classList.remove('hidden'); }
    renderExposeViewer();
    toast('\ud83d\udcca Oral \u00e9valu\u00e9 !');
  }

  var EXTEND_SYSTEM = 'Tu enrichis un exposé scolaire existant avec du contenu nouveau, jamais répété. Renvoie UNIQUEMENT le JSON des nouvelles diapositives, sans texte autour ni bloc de code. Format exact : {"slides":[{"title":"titre court","icon":"UN SEUL émoji en lien avec le contenu","bullets":["3 à 5 points concrets avec dates, chiffres ou noms propres"],"notes":"3 à 5 phrases naturelles, prêtes à dire à l oral"}]}';

  var extendBusy = false;

  async function extendExpose(id) {
    if (extendBusy) return;
    var e = exposeById(id);
    if (!e || !SL.isValidDeck(e.deck)) return;
    extendBusy = true;
    var status = $('expose-status');
    if (status) {
      status.textContent = '➕ Prism écrit 3 diapos en plus…';
      status.classList.remove('hidden');
      if (status.scrollIntoView) status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: EXTEND_SYSTEM },
          { role: 'user', content: 'Voici mon exposé :\n\n' + SL.deckToMarkdown(e.deck) + '\n\nAjoute exactement 3 diapositives SUPPLÉMENTAIRES qui approfondissent le sujet (détails, exemples, dates, anecdotes, ce qui va plus loin). Ne répète rien de ce qui existe déjà.' }
        ],
        temperature: 0.6,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eExt) {
      extendBusy = false;
      if (status) status.classList.add('hidden');
      toast('⚠️ Le moteur gratuit n\u2019a pas répondu — réessaie dans ~30 secondes.');
      return;
    }
    extendBusy = false;
    if (status) status.classList.add('hidden');
    var parsed = SL.parseDeck(out);
    if (!SL.isValidDeck(parsed) || !parsed.slides.length) { toast('⚠️ Ajout raté — réessaie.'); return; }
    var added = parsed.slides.slice(0, 3);
    var list = loadExposes();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        var slides = list[i].deck.slides;
        var last = slides.length ? slides[slides.length - 1] : null;
        var insertAt = (last && last.title === 'À retenir') ? slides.length - 1 : slides.length;
        for (var k = 0; k < added.length; k++) slides.splice(insertAt + k, 0, added[k]);
      }
    }
    saveExposes(list);
    if (exposeViewer.id === id) {
      var fresh = exposeById(id);
      if (fresh && SL.isValidDeck(fresh.deck)) { exposeViewer.deck = fresh.deck; exposeViewer.idx = Math.max(0, fresh.deck.slides.length - 4); }
    }
    renderExposeViewer();
    renderExposeList();
    toast('✅ ' + added.length + ' nouvelles diapos ajoutées !');
  }

  var FLASH_SYSTEM = 'Tu crées des flashcards de révision à partir d une fiche. Renvoie UNIQUEMENT le JSON, sans texte autour ni bloc de code. Format exact : {"cards":[{"q":"question courte et précise","a":"réponse claire en une ou deux phrases"}]} — exactement 8 cartes qui couvrent l essentiel (définitions, dates, chiffres, causes et conséquences).';

  var flashBusy = false;
  var flash = { ficheId: '', cards: [], idx: 0, back: false };

  async function generateFlashcards(id) {
    if (flashBusy) return;
    var f = ficheById(id);
    if (!f) return;
    flashBusy = true;
    var panel = $('flashcards-panel');
    var sub = $('flashcards-sub');
    var cardEl = $('flashcards-card');
    if (panel) panel.classList.remove('hidden');
    if (sub) sub.textContent = '🃏 Prism prépare tes flashcards…';
    if (cardEl) cardEl.textContent = '⏳ Génération en cours…';
    try { if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (eScr) {}
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: FLASH_SYSTEM },
          { role: 'user', content: 'Matière : ' + (f.level || '') + '\nSujet : ' + f.topic + '\n\nContenu de référence :\n' + f.content + '\n\nCrée 8 flashcards questions/réponses.' }
        ],
        temperature: 0.4,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eFl) {
      flashBusy = false;
      closeFlashcards();
      toast('⚠️ Le moteur gratuit n\u2019a pas répondu — réessaie dans ~30 secondes.');
      return;
    }
    flashBusy = false;
    var cards = null;
    try {
      var s = out.indexOf('{');
      var t = out.lastIndexOf('}');
      if (s !== -1 && t > s) cards = JSON.parse(out.slice(s, t + 1));
    } catch (eJson) { cards = null; }
    var clean = [];
    if (cards && cards.cards && cards.cards.length) {
      for (var i = 0; i < cards.cards.length && clean.length < 12; i++) {
        var c = cards.cards[i];
        var q = String(c && c.q ? c.q : '').trim();
        var a = String(c && c.a ? c.a : '').trim();
        if (q && a) clean.push({ q: q, a: a });
      }
    }
    if (!clean.length) { closeFlashcards(); toast('⚠️ Flashcards ratées — réessaie.'); return; }
    var list = loadFiches();
    for (var j = 0; j < list.length; j++) {
      if (list[j].id === id) list[j].flashcards = clean;
    }
    saveFiches(list);
    openFlashcardsView(id, clean);
    toast('🃏 ' + clean.length + ' flashcards prêtes !');
  }

  function openFlashcards(id) {
    var f = ficheById(id);
    if (!f) return;
    if (f.flashcards && f.flashcards.length) { openFlashcardsView(id, f.flashcards); return; }
    generateFlashcards(id);
  }

  function openFlashcardsView(id, cards) {
    flash.ficheId = id;
    flash.cards = cards || [];
    flash.idx = 0;
    flash.back = false;
    var f = ficheById(id);
    var panel = $('flashcards-panel');
    if (panel) panel.classList.remove('hidden');
    var sub = $('flashcards-sub');
    if (sub) sub.textContent = '🃏 Flashcards : ' + (f ? f.topic : '') + ' — touche la carte pour voir la réponse.';
    renderFlashcards();
    try { if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (eScr2) {}
  }

  function renderFlashcards() {
    var cardEl = $('flashcards-card');
    var pos = $('flashcards-pos');
    if (!cardEl || !flash.cards.length) return;
    var c = flash.cards[flash.idx];
    cardEl.className = 'flashcard' + (flash.back ? ' flashcard--back' : '');
    cardEl.innerHTML = flash.back
      ? '<div class="flashcard-a">' + H.escapeHtml(c.a) + '</div>'
      : '<div class="flashcard-q">' + H.escapeHtml(c.q) + '</div>';
    if (pos) pos.textContent = (flash.idx + 1) + ' / ' + flash.cards.length;
  }

  function closeFlashcards() {
    flash.ficheId = '';
    flash.cards = [];
    flash.idx = 0;
    flash.back = false;
    var panel = $('flashcards-panel');
    if (panel) panel.classList.add('hidden');
  }

  function bindFlashcards() {
    var panel = $('flashcards-panel');
    if (!panel || panel.getAttribute('data-flash-bound')) return;
    panel.setAttribute('data-flash-bound', '1');
    panel.addEventListener('click', function (ev) {
      var prev = ev.target.closest('#btn-flash-prev');
      if (prev) { flash.back = false; flash.idx = (flash.idx - 1 + flash.cards.length) % Math.max(1, flash.cards.length); renderFlashcards(); return; }
      var next = ev.target.closest('#btn-flash-next');
      if (next) { flash.back = false; flash.idx = (flash.idx + 1) % Math.max(1, flash.cards.length); renderFlashcards(); return; }
      var close = ev.target.closest('#btn-flash-close');
      if (close) { closeFlashcards(); return; }
      if (ev.target.closest('.flashcard')) { flash.back = !flash.back; renderFlashcards(); }
    });
  }

  function showEvalHistory(id) {
    var e = exposeById(id);
    if (!e) return;
    var status = $('expose-status');
    if (!status) return;
    var evals = e.evals || (e.lastEval && e.lastEval.text ? [{ text: e.lastEval.text, ts: e.lastEval.ts }] : []);
    if (!evals.length) {
      status.textContent = '📜 Aucune évaluation pour le moment — appuie d\u2019abord sur 📊 Évaluer.';
      status.classList.remove('hidden');
      return;
    }
    var html = '';
    for (var i = evals.length - 1; i >= 0; i--) {
      var d = evals[i].ts ? new Date(evals[i].ts) : null;
      var when = d ? d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
      html += '<div class="expose-eval-item"><div class="expose-eval-when">' + H.escapeHtml(when) + '</div>' + prismRaysHtml(String(evals[i].text || ''), false) + '</div>';
    }
    status.innerHTML = '<div class="expose-eval-list">' + html + '</div>';
    status.classList.remove('hidden');
  }

  /* ---------- Vidéos TikTok ---------- */

  var VIDEOS_KEY = 'prismVideos';
  var VIDEO_STYLES = {
    histoire: 'une histoire à suspense à la première personne (je…) qui se vit comme le début d une série virale',
    top: 'un compte à rebours Top 3 de faits vérifiables et surprenants sur le sujet, avec un classement clair',
    astuce: 'une astuce qui change tout, gardée secrète jusqu à la fin pour que tout le monde regarde jusqu au bout',
    mythe: 'tout le monde croit une chose, mais la réalité est choquante : la révélation tombe à la fin',
    frisson: 'une histoire de frisson immersive à la première personne, avec une tension qui monte jusqu à une révélation glaçante',
    science: 'une découverte scientifique surprenante expliquée simplement, avec une expérience, une preuve et une conclusion claire',
    serial: 'un micro-drama sériel original avec des personnages récurrents, un secret, une trahison, un cliffhanger et un vote des spectateurs'
  };
  var VIDEO_PREMISES = [
    { t: "Je me suis réveillé 500 ans dans le futur", s: "histoire" },
    { t: "Le jour où tout le monde a disparu… sauf moi", s: "histoire" },
    { t: "À 3 h du matin, mon téléphone a sonné. C était moi.", s: "histoire" },
    { t: "Mon reflet a arrêté de me copier", s: "histoire" },
    { t: "J ai trouvé une porte au fond de ma cave", s: "histoire" },
    { t: "Le dernier humain sur Terre n est pas seul", s: "histoire" },
    { t: "Mon prof m a humilié devant tous. J ai eu ma revanche.", s: "histoire" },
    { t: "On m a payé 10 000 € pour ne rien dire pendant 24 h", s: "histoire" },
    { t: "J ai gagné à la loterie… et tout a basculé", s: "histoire" },
    { t: "L élève le plus pauvre de l école est devenu milliardaire", s: "histoire" },
    { t: "Je me suis réveillé avec un billet de un million dans ma poche", s: "histoire" },
    { t: "Le train de 23 h 47 n existait pas hier", s: "histoire" },
    { t: "Top 3 des endroits interdits au public", s: "top" },
    { t: "Top 3 des animaux qui ont survécu à l impossible", s: "top" },
    { t: "Top 3 des sommes d argent les plus folles de l histoire", s: "top" },
    { t: "Top 3 des coïncidences impossibles à expliquer", s: "top" },
    { t: "Top 3 des inventions restées secrètes", s: "top" },
    { t: "Cette astuce de mémoire choque les profs", s: "astuce" },
    { t: "L astuce que les gens riches ne disent jamais", s: "astuce" },
    { t: "Retenir n importe quoi en 10 secondes", s: "astuce" },
    { t: "Tout le monde croit que les piranhas dévorent tout", s: "mythe" },
    { t: "Tout le monde croit qu on utilise 10 % de son cerveau", s: "mythe" },
    { t: "Tout le monde croit que Napoléon était petit", s: "mythe" },
    { t: "Tout le monde croit que la Grande Muraille se voit de l espace", s: "mythe" },
    { t: "Le voisin du 3e étage n'existe pas. Tout le monde l'a pourtant vu", s: "histoire" },
    { t: "Toute la ville a oublié qui je suis en une seule nuit", s: "histoire" },
    { t: "J'ai pris l'ascenseur interdit du 13e étage", s: "histoire" },
    { t: "La même seconde de ma journée se répète depuis 3 jours", s: "histoire" },
    { t: "Le gagnant du concours est mort il y a 10 ans", s: "histoire" },
    { t: "On m'a offert 1 million d'euros pour oublier une soirée", s: "histoire" },
    { t: "Top 3 des messages laissés par des naufrages", s: "top" },
    { t: "Top 3 des objets interdits en avion (le 1er choque)", s: "top" },
    { t: "Top 3 des tests que ton cerveau rate à tous les coups", s: "top" },
    { t: "Top 3 des phares maudits de l'histoire", s: "top" },
    { t: "Top 3 des tableaux les plus chers du monde", s: "top" },
    { t: "Top 3 des records du monde battus par des enfants", s: "top" },
    { t: "L'astuce pour lire 2 fois plus vite (prouvée)", s: "astuce" },
    { t: "Comment mémoriser un cours pendant ton sommeil", s: "astuce" },
    { t: "L'astuce des orateurs pour ne plus jamais trembler", s: "astuce" },
    { t: "Tricher avec ton cerveau pour te lever à 6 h sans fatigue", s: "astuce" },
    { t: "La méthode des profs particuliers pour tout comprendre", s: "astuce" },
    { t: "Tout le monde croit que les taupes sont aveugles", s: "mythe" },
    { t: "Tout le monde croit que le sucre rend hyperactif", s: "mythe" },
    { t: "Tout le monde croit qu'une grenouille reste dans l'eau qui chauffe", s: "mythe" },
    { t: "Tout le monde croit que la carotte améliore la vue la nuit", s: "mythe" },
    { t: "Tout le monde croit que le verre est un liquide très lent", s: "mythe" },
    { t: "Le gardien de nuit a filmé ce couloir à 3 h 13", s: "frisson" },
    { t: "Ce que les plongeurs voient au fond des grottes bleues", s: "frisson" },
    { t: "L'hôtel refuse de louer la chambre 422 depuis 1987", s: "frisson" },
    { t: "Les appels venaient de l'intérieur de la maison", s: "frisson" },
    { t: "Le village où personne ne dort depuis 3 semaines", s: "frisson" },
    { t: "Ce que la caméra a capté dans la forêt sans oiseaux", s: "frisson" },
    { t: "Ton corps contient vraiment des traces d'or", s: "science" },
    { t: "Les tardigrades survivent dans le vide de l'espace", s: "science" },
    { t: "Il pleut des diamants sur Neptune et Uranus", s: "science" },
    { t: "Ton cerveau brûle 20 % de toute ton énergie", s: "science" },
    { t: "L'eau que tu bois est plus vieille que le Soleil", s: "science" },
    { t: "Sur Vénus, un jour dure plus qu'une année entière", s: "science" },
    { t: "Il existe un lac qui pétrifie ce qui y touche", s: "science" }
  ];

  function surpriseVideo() {
    setVideoCastManual(false);
    var pick = VIDEO_PREMISES[Math.floor(Math.random() * VIDEO_PREMISES.length)];
    var topicEl = $('video-topic');
    if (topicEl) topicEl.value = pick.t;
    var stylesEl = $('video-styles');
    if (stylesEl) {
      var chips = stylesEl.querySelectorAll('.fiche-level');
      for (var c = 0; c < chips.length; c++) {
        chips[c].classList.toggle('fiche-level--on', chips[c].getAttribute('data-video-style') === pick.s);
      }
    }
    generateVideoProject();
  }

  function parseVideoJson(out) {
    var s = String(out || '').replace(/```(?:json)?/gi, '');
    var pi = s.indexOf('{');
    var pj = s.lastIndexOf('}');
    if (pi === -1 || pj <= pi) return null;
    var raw = s.slice(pi, pj + 1);
    var tries = [raw, raw.replace(/,\s*([}\]])/g, '$1')];
    for (var i = 0; i < tries.length; i++) {
      try {
        var v = JSON.parse(tries[i]);
        if (v && typeof v === 'object') return v;
      } catch (eP) { /* on retente */ }
    }
    return null;
  }

  function countVideoScenes(parsed) {
    var ok = 0;
    if (parsed && parsed.scenes && parsed.scenes.length) {
      for (var i = 0; i < parsed.scenes.length; i++) {
        var s = parsed.scenes[i] || {};
        if (String(s.text || '').trim() && String(s.say || '').trim()) ok++;
      }
    }
    return ok;
  }

  var LOCAL_VIDEO_BEATS = {
    histoire: [
      { t: 'Mais *tout* a basculé', s: 'Et là, tout a basculé en une seconde.' },
      { t: 'Le détail que *personne* ne voit', s: 'Il y avait un détail que personne ne remarquait.' },
      { t: 'C est devenu *énorme*', s: 'Très vite, c est devenu énorme.' },
      { t: 'Je ne devais *rien* dire', s: 'On m a interdit d en parler.' },
      { t: 'Ils ont découvert *la vérité*', s: 'Puis ils ont découvert la vérité.' },
      { t: 'Tout s accélère *maintenant*', s: 'Et maintenant, tout s accélère.' },
      { t: 'Le twist que *personne* n attendait', s: 'Puis le twist que personne n attendait est arrivé.' },
      { t: 'Il avait tout *prévu* depuis le début', s: 'Il avait tout prévu depuis le tout début.' },
      { t: 'Le choix le plus *dur* de ma vie', s: 'Et là, il a fallu faire le choix le plus dur.' },
      { t: 'Ce que j ai trouvé dans la *boîte*', s: 'Et dans la boîte, il y avait quelque chose d inattendu.' }
    ],
    top: [
      { t: 'Le numéro *3* va te choquer', s: 'Commençons par le numéro trois.' },
      { t: 'Ce chiffre est *incroyable*', s: 'Le chiffre est incroyable.' },
      { t: 'Encore plus *fou*', s: 'Et le suivant est encore plus fou.' },
      { t: 'Quasi *impossible* à croire', s: 'C est quasi impossible à croire.' },
      { t: 'Le record est *battu*', s: 'Le record est largement battu.' },
      { t: 'Et ce n est *pas fini*', s: 'Et ce n est pas fini.' }
    ],
    astuce: [
      { t: 'L astuce que *personne* n utilise', s: 'Voici l astuce que presque personne n utilise.' },
      { t: 'Ça prend *10 secondes*', s: 'Ça prend dix secondes maximum.' },
      { t: 'Le résultat est *immédiat*', s: 'Et le résultat est immédiat.' },
      { t: 'Testé et *approuvé*', s: 'Je l ai testé, ça marche vraiment.' },
      { t: 'Le secret est *dans le détail*', s: 'Le secret est dans le détail.' },
      { t: 'Tu vas *adorer* la suite', s: 'Tu vas adorer la suite.' }
    ],
    mythe: [
      { t: 'Ce que tu crois est *faux*', s: 'Ce que tout le monde croit est faux.' },
      { t: 'Le mythe est *partout*', s: 'Ce mythe est partout.' },
      { t: 'La réalité est *autre*', s: 'Mais la réalité est tout autre.' },
      { t: 'Même les experts se *trompent*', s: 'Même les experts se sont trompés.' },
      { t: 'La preuve est *flagrante*', s: 'La preuve est flagrante.' },
      { t: 'La vérité fait le *buzz*', s: 'Et la vérité va faire le buzz.' }
    ],
    frisson: [
      { t: 'Il ne fallait *pas* regarder', s: 'Il ne fallait surtout pas regarder.' },
      { t: 'La porte s est *ouverte* toute seule', s: 'Et la porte s est ouverte toute seule.' },
      { t: 'Quelque chose *bouge* dans le noir', s: 'Quelque chose bouge dans le noir.' },
      { t: 'Le voisin ne répond *jamais*', s: 'Le voisin ne repond jamais depuis ce soir.' },
      { t: 'La vidéo de *3 h 13*', s: 'La vidéo de surveillance montre l impensable à 3 h 13.' },
      { t: 'Personne ne croit *la preuve*', s: 'Personne ne croit la preuve pourtant bien réelle.' },
      { t: 'Le dernier *message* du gardien', s: 'Le dernier message du gardien reste sans réponse.' },
      { t: 'La vérité fait *froid* dans le dos', s: 'Et la vérité donne froid dans le dos.' }
    ],
    science: [
      { t: 'Le chiffre que *personne* ne croit', s: 'Le chiffre que personne ne croit est prouvé.' },
      { t: 'Ton corps cache *de l or*', s: 'Ton corps cache des traces d or bien réelles.' },
      { t: 'Survivre dans *l espace* vide', s: 'Certains être survivent dans le vide de l espace.' },
      { t: 'Il pleut des *diamants* là-bas', s: 'Là-bas, il pleut littéralement des diamants.' },
      { t: '*20 %* de ton énergie', s: 'Ton cerveau consomme vingt pour cent de ton énergie.' },
      { t: 'L eau plus *vieille* que le soleil', s: 'L eau que tu bois est peut-être plus vieille que le soleil.' },
      { t: 'Un jour plus long qu une *année*', s: 'Là-bas, un jour dure plus qu une année entière.' },
      { t: 'La science vient de *confirmer*', s: 'Et la science vient de le confirmer.' }
    ]
  };
  var LOCAL_VIDEO_SUITE = [
    { t: 'Le cliffhanger se *confirme*', s: 'On reprend exactement où l histoire s est arrêtée.' },
    { t: 'Ça devient encore *plus fou*', s: 'Et ça devient encore plus fou.' },
    { t: 'Le piège se *referme*', s: 'Le piège se referme petit à petit.' },
    { t: 'Plus le droit à l *erreur*', s: 'Maintenant, il n y a plus le droit à l erreur.' },
    { t: 'Le vrai ennemi *apparaît*', s: 'Et le vrai ennemi apparaît enfin.' },
    { t: 'Tout est *réuni* pour la fin', s: 'Tout est réuni pour un final incroyable.' }
  ];

  function localHashtags(subject) {
    var words = String(subject || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(function (w) { return w.length > 3; });
    var tags = [];
    for (var i = 0; i < words.length && tags.length < 2; i++) {
      var tag = '#' + words[i];
      if (tags.indexOf(tag) === -1) tags.push(tag);
    }
    tags.push('#pourtoi');
    tags.push('#fyp');
    return tags;
  }

  function videoTargetScenes(seconds) {
    seconds = Number(seconds);
    return seconds === 15 ? 4 : (seconds === 60 ? 14 : 7);
  }
  function videoSceneDurations(seconds) {
    if (VS && typeof VS.sceneDurations === 'function') return VS.sceneDurations(seconds);
    var value = Number(seconds);
    var count = videoTargetScenes(seconds);
    var total = isFinite(value) && value > 0 ? Math.max(0, Math.round(value * 1000)) : 30000;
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
  function videoTitleOptions(parsed, topic, style) {
    var source = parsed && (Array.isArray(parsed.titles) ? parsed.titles : parsed.titleOptions);
    var out = [];
    if (Array.isArray(source)) {
      for (var i = 0; i < source.length && out.length < 3; i++) {
        var value = String(source[i] || '').trim();
        if (value && out.indexOf(value) === -1) out.push(value.slice(0, 90));
      }
    }
    if (VS && typeof VS.titleOptions === 'function') {
      var fallback = VS.titleOptions(topic, style, parsed && parsed.title);
      for (var f = 0; f < fallback.length && out.length < 3; f++) {
        if (out.indexOf(fallback[f]) === -1) out.push(fallback[f]);
      }
    }
    if (!out.length) out.push(String((parsed && parsed.title) || topic || 'Histoire Prism').slice(0, 90));
    return out.slice(0, 3);
  }
  function buildVideoScenes(parsed, topic, style, seconds, isSuite, continuity) {
    if (VS && typeof VS.completeScenes === 'function') {
      return VS.completeScenes(parsed, {
        topic: topic,
        style: style,
        seconds: seconds,
        isSuite: isSuite,
        continuity: continuity || null
      });
    }
    var target = videoTargetScenes(seconds);
    var scenes = [];
    if (parsed && parsed.scenes && parsed.scenes.length) {
      for (var i = 0; i < parsed.scenes.length && scenes.length < target; i++) {
        var sc = parsed.scenes[i] || {};
        var text = String(sc.text || '').trim();
        var say = String(sc.say || '').trim();
        var imgD = String(sc.img || '').trim();
        if (text && say) scenes.push({ text: text, say: say, img: imgD });
      }
    }
    if (scenes.length < target) {
      var subject = String(topic || 'une histoire incroyable').trim().slice(0, 90) || 'une histoire incroyable';
      var pool = [];
      var pools = [LOCAL_VIDEO_BEATS[style], LOCAL_VIDEO_BEATS.histoire, LOCAL_VIDEO_BEATS.top, LOCAL_VIDEO_BEATS.astuce, LOCAL_VIDEO_BEATS.mythe, LOCAL_VIDEO_BEATS.frisson, LOCAL_VIDEO_BEATS.science, LOCAL_VIDEO_SUITE];
      for (var p2 = 0; p2 < pools.length; p2++) {
        if (pools[p2]) { for (var b2 = 0; b2 < pools[p2].length; b2++) pool.push(pools[p2][b2]); }
      }
      var offset = Math.floor(Math.random() * Math.max(1, pool.length));
      var k2 = 0;
      while (scenes.length < target && pool.length) {
        var beat = pool[(offset + k2) % pool.length];
        k2++;
        if (k2 > pool.length * 2) break;
        scenes.push({ text: beat.t, say: beat.s + ' ' + subject + '.', img: subject + ', ' + beat.s });
      }
    }
    return scenes;
  }

  function localVideoStory(topic, style, seconds, isSuite, previous) {
    if (VS && typeof VS.localStory === 'function') {
      return VS.localStory({
        topic: topic,
        style: style,
        seconds: seconds,
        isSuite: isSuite,
        previous: previous || null,
        character: previous && previous.character ? previous.character : VIDEO_HEROES[currentVideoHero()].desc,
        hero: previous && previous.hero ? previous.hero : currentVideoHero(),
        art: previous && previous.art ? previous.art : currentVideoArt()
      });
    }
    var target = videoTargetScenes(seconds);
    var pool = isSuite ? LOCAL_VIDEO_SUITE : (LOCAL_VIDEO_BEATS[style] || LOCAL_VIDEO_BEATS.histoire);
    var subject = String(topic || 'une histoire incroyable').trim().slice(0, 90) || 'une histoire incroyable';
    var scenes = [];
    if (isSuite) {
      scenes.push({ text: LOCAL_VIDEO_SUITE[0].t, say: LOCAL_VIDEO_SUITE[0].s, img: subject });
    } else {
      var matching = [];
      for (var m = 0; m < VIDEO_PREMISES.length; m++) {
        if (VIDEO_PREMISES[m].s === style) matching.push(VIDEO_PREMISES[m]);
      }
      var src = matching.length ? matching : VIDEO_PREMISES;
      var prem = src[Math.floor(Math.random() * src.length)];
      scenes.push({ text: prem.t, say: prem.t + '. Sujet : ' + subject + '.', img: subject });
    }
    for (var j = 1; j < target - 1; j++) {
      var b = pool[(j - 1) % pool.length];
      scenes.push({ text: b.t, say: b.s + ' ' + subject + '.', img: subject + ', ' + b.s });
    }
    scenes.push({ text: 'La suite est encore plus *fou*', say: 'La suite est encore plus folle — abonne toi pour la partie suivante.', img: subject });
    return {
      title: subject.slice(0, 60),
      character: VIDEO_HEROES[currentVideoHero()].desc,
      hero: currentVideoHero(),
      scenes: scenes,
      caption: subject + ' 👀 La suite en partie 2 ?',
      hashtags: localHashtags(subject),
      local: true
    };
  }

  async function askVideoStory(userContent, status, localFallback) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof localFallback === 'function') {
      var offlineStory = localFallback();
      if (offlineStory && countVideoScenes(offlineStory) >= 3) return offlineStory;
    }
    var attempts = 2;
    for (var a = 0; a < attempts; a++) {
      var out = '';
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var attemptTimer = null;
      if (controller) {
        attemptTimer = setTimeout(function () { try { controller.abort(); } catch (eAbort) {} }, 10000);
      }
      if (a > 0 && status) {
        status.classList.remove('hidden');
        status.textContent = '🎬 Le moteur rame — nouvelle tentative ' + (a + 1) + ' sur 2\u2026';
      }
      try {
        await videoExportTimeout(F.streamFree({
          messages: [
            { role: 'system', content: VIDEO_SYSTEM + VIDEO_CONTINUITY_SYSTEM + VIDEO_STORY_SYSTEM + VIDEO_DIALOGUE_SYSTEM + VIDEO_NARRATIVE_SYSTEM },
            { role: 'user', content: userContent }
          ],
          temperature: 0.8,
          signal: controller ? controller.signal : null,
          onDelta: function (chunk) { out += chunk; }
        }), 10000);
      } catch (eVid) {}
      if (attemptTimer) clearTimeout(attemptTimer);
      var parsed = parseVideoJson(out);
      if (countVideoScenes(parsed) >= 3) return parsed;
      if (a < attempts - 1) await new Promise(function (r) { setTimeout(r, 300 + a * 300); });
    }
    if (typeof localFallback === 'function') {
      var local = localFallback();
      if (local && countVideoScenes(local) >= 3) {
        if (status) {
          status.classList.remove('hidden');
          status.textContent = '\u26a1 Moteur IA en panne — Prism a \u00e9crit l histoire en mode secours.';
        }
        return local;
      }
    }
    return null;
  }

  var VIDEO_JOB_KEY = 'prismVideoJob';
  function saveVideoJob(job) {
    try { localStorage.setItem(VIDEO_JOB_KEY, JSON.stringify(job)); } catch (eJob) {}
  }
  function clearVideoJob() {
    try { localStorage.removeItem(VIDEO_JOB_KEY); } catch (eJob) {}
  }
  function loadVideoJob() {
    try {
      var raw = localStorage.getItem(VIDEO_JOB_KEY);
      var job = raw ? JSON.parse(raw) : null;
      return (job && job.ts && Date.now() - job.ts < 30 * 60000) ? job : null;
    } catch (eJob) { return null; }
  }
  function videoWakeSync() {
    if (videoBusy || videoImgsBusy || videoViewer.exporting || videoViewer.playing) requestWakeLock();
    else releaseWakeLock();
  }
  function seedVideoUrls(p) {
    var n = p && p.scenes ? p.scenes.length : 0;
    var out = [];
    for (var i = 0; i < n; i++) out.push(null);
    if (p && Array.isArray(p.imageUrls)) {
      var seenUrls = {};
      for (var j = 0; j < n && j < p.imageUrls.length; j++) {
        var url = p.imageUrls[j];
        if (!url) continue;
        if (seenUrls[url]) continue;
        seenUrls[url] = true;
        out[j] = url;
      }
    }
    return out;
  }
  function persistVideoImages(id, urls, remoteUrl, idx) {
    try {
      var all = loadVideos();
      for (var i2 = 0; i2 < all.length; i2++) {
        if (all[i2].id === id) {
          if (!Array.isArray(all[i2].imageUrls)) all[i2].imageUrls = [];
          if (typeof idx === 'number' && remoteUrl) all[i2].imageUrls[idx] = remoteUrl;
          else if (Array.isArray(urls)) all[i2].imageUrls = urls.slice();
          break;
        }
      }
      saveVideos(all);
    } catch (ePersist) { /* non bloquant */ }
  }
  function seedMotionUrls(p) {
    var n = p && p.scenes ? p.scenes.length : 0;
    var out = [];
    for (var i = 0; i < n; i++) out.push((p.motionUrls && p.motionUrls[i]) || null);
    return out;
  }
  function persistVideoMotion(id, remoteUrl, idx) {
    try {
      var all = loadVideos();
      for (var i2 = 0; i2 < all.length; i2++) {
        if (all[i2].id === id) {
          if (!Array.isArray(all[i2].motionUrls)) all[i2].motionUrls = [];
          if (typeof idx === 'number' && remoteUrl) all[i2].motionUrls[idx] = remoteUrl;
          break;
        }
      }
      saveVideos(all);
    } catch (ePersist2) { /* non bloquant */ }
  }
  function seedMotion2Urls(p) {
    var n = p && p.scenes ? p.scenes.length : 0;
    var out = [];
    for (var i = 0; i < n; i++) out.push((p.motion2Urls && p.motion2Urls[i]) || null);
    return out;
  }
  function persistVideoMotion2(id, remoteUrl, idx) {
    try {
      var all = loadVideos();
      for (var i2 = 0; i2 < all.length; i2++) {
        if (all[i2].id === id) {
          if (!Array.isArray(all[i2].motion2Urls)) all[i2].motion2Urls = [];
          if (typeof idx === 'number' && remoteUrl) all[i2].motion2Urls[idx] = remoteUrl;
          break;
        }
      }
      saveVideos(all);
    } catch (ePersist3) { /* non bloquant */ }
  }
  function seedActorSpriteUrls(p, companion) {
    var key = companion ? 'companionSpriteUrls' : 'spriteUrls';
    var out = [];
    for (var i = 0; i < VIDEO_SPRITE_COUNT; i++) out.push((p && p[key] && p[key][i]) || null);
    return out;
  }
  function seedSpriteUrls(p) { return seedActorSpriteUrls(p, false); }
  function seedCompanionSpriteUrls(p) { return seedActorSpriteUrls(p, true); }
  function videoSpriteIndexes(p) {
    if (p && p.art === 'salade2fruit') return [0, 1, 3, 5];
    return [0, 1, 2, 3, 4, 5, 6];
  }
  function videoSpritesMissing(urls, p, companion) {
    if (companion && (!p || p.art !== 'salade2fruit')) return false;
    if (!Array.isArray(urls)) return true;
    var indexes = videoSpriteIndexes(p);
    for (var i = 0; i < indexes.length; i++) {
      if (!urls[indexes[i]]) return true;
    }
    return false;
  }
  function persistActorSprite(id, remoteUrl, idx, companion) {
    try {
      var all = loadVideos();
      var key = companion ? 'companionSpriteUrls' : 'spriteUrls';
      for (var i2 = 0; i2 < all.length; i2++) {
        if (all[i2].id === id) {
          if (!Array.isArray(all[i2][key])) all[i2][key] = [];
          if (typeof idx === 'number' && remoteUrl) all[i2][key][idx] = remoteUrl;
          break;
        }
      }
      saveVideos(all);
    } catch (ePersistS) { /* non bloquant */ }
  }
  function persistVideoSprite(id, remoteUrl, idx) { persistActorSprite(id, remoteUrl, idx, false); }
  function persistCompanionVideoSprite(id, remoteUrl, idx) { persistActorSprite(id, remoteUrl, idx, true); }
  function setVideoFormState(style, seconds) {
    var stylesEl = $('video-styles');
    if (stylesEl) {
      var chips = stylesEl.querySelectorAll('.fiche-level');
      for (var c = 0; c < chips.length; c++) chips[c].classList.toggle('fiche-level--on', chips[c].getAttribute('data-video-style') === style);
    }
    var durationsEl = $('video-durations');
    if (durationsEl) {
      var chips2 = durationsEl.querySelectorAll('.fiche-level');
      for (var d = 0; d < chips2.length; d++) chips2[d].classList.toggle('fiche-level--on', parseInt(chips2[d].getAttribute('data-video-duration'), 10) === seconds);
    }
  }
  function resumeVideoImages() {
    var list = loadVideos();
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!v.scenes || !v.scenes.length) continue;
      if (Date.now() - (v.createdAt || 0) > 12 * 3600 * 1000) continue;
      if (!videoCache[v.id]) videoCache[v.id] = seedVideoUrls(v);
      if (!motionCache[v.id]) motionCache[v.id] = seedMotionUrls(v);
      if (!motion2Cache[v.id]) motion2Cache[v.id] = seedMotion2Urls(v);
      if (!spriteCache[v.id]) spriteCache[v.id] = seedSpriteUrls(v);
      if (!companionSpriteCache[v.id]) companionSpriteCache[v.id] = seedCompanionSpriteUrls(v);
      var missing = false;
      for (var k = 0; k < videoCache[v.id].length; k++) { if (!videoCache[v.id][k]) { missing = true; break; } }
      var motionMissing = false;
      for (var k2 = 0; k2 < motionCache[v.id].length; k2++) { if (!motionCache[v.id][k2] && videoCache[v.id][k2]) { motionMissing = true; break; } }
      var motion2Missing = false;
      for (var k3 = 0; k3 < motion2Cache[v.id].length; k3++) { if (!motion2Cache[v.id][k3] && videoCache[v.id][k3]) { motion2Missing = true; break; } }
      var spriteMissing = videoSpritesMissing(spriteCache[v.id], v, false);
      var companionMissing = videoSpritesMissing(companionSpriteCache[v.id], v, true);
      var withAnimation = v.animationIA === true || (v.art !== 'salade2fruit' && currentVideoAnimation());
      if (v.aiBackgrounds && (missing || (withAnimation && (motionMissing || motion2Missing || spriteMissing || companionMissing)))) {
        generateVideoImages(v.id);
        break;
      }
    }
  }
  function resumePendingVideoJob() {
    if (videoBusy || videoImgsBusy) return;
    var job = loadVideoJob();
    if (!job) return;
    clearVideoJob();
    if (job.type === 'continue') {
      if (videoById(job.id)) {
        toast('\u23f5 On reprend la partie en cours\u2026');
        continueVideoSeries(job.id);
      }
      return;
    }
    var topicEl = $('video-topic');
    if (topicEl && job.topic) {
      topicEl.value = job.topic;
      setVideoFormState(job.style || 'histoire', job.seconds || 30);
      toast('\u23f5 On reprend ta vid\u00e9o en cours\u2026');
      generateVideoProject();
    }
  }
  function resumeAllVideoWork() { resumePendingVideoJob(); resumeVideoImages(); }

  var videoBusy = false;
  var videoImgsBusy = false;
  var videoImgsOn = false;
  var videoVoiceOn = true;
  var videoCastManual = false;
  var videoViewer = { project: null, images: [], playing: false, exporting: false, stopFn: null, spriteImages: [], companionSpriteImages: [], dialogueToken: 0, dialogueTimer: null };
  var videoCache = {};
  var motionCache = {};
  var motion2Cache = {};
  var spriteCache = {};
  var companionSpriteCache = {};

  function videoApi() {
    if (typeof window === 'undefined') return null;
    return window.PrismVideos || window.PrismVideoEngine || null;
  }

  function loadVideos() {
    var list = readStoredRecords(VIDEOS_KEY).filter(function (item) {
      return Array.isArray(item.scenes);
    });
    if (VS && typeof VS.repairProject === 'function') {
      for (var i = 0; i < list.length; i++) {
        try { list[i] = VS.repairProject(list[i]) || list[i]; } catch (eRepairVideo) {}
      }
    }
    return list;
  }
  function saveVideos(list) {
    var safe = Array.isArray(list) ? list.slice() : [];
    var V = videoApi();
    if (V && typeof V.normalizeSceneDurations === 'function') {
      for (var i = 0; i < safe.length; i++) {
        if (safe[i]) safe[i].sceneDurations = V.normalizeSceneDurations(safe[i]);
      }
    }
    while (safe.length) {
      try { localStorage.setItem(VIDEOS_KEY, JSON.stringify(safe)); return; } catch (eSave) { safe.shift(); }
    }
  }
  function videoById(id) {
    var list = loadVideos();
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }
  function currentVideoStyle() {
    var on = document.querySelector('#video-styles .fiche-level--on');
    var s = on ? on.getAttribute('data-video-style') : 'histoire';
    return VIDEO_STYLES[s] ? s : 'histoire';
  }
  function currentVideoSeconds() {
    var on = document.querySelector('#video-durations .fiche-level--on');
    var n = on ? parseInt(on.getAttribute('data-video-duration'), 10) : 30;
    return (n === 15 || n === 60) ? n : 30;
  }

  var VIDEO_SYSTEM = 'Tu es un scénariste de vidéos TikTok drama à des millions de vues (style « Drama Primeur » : histoires chocs + images 3D animées). Renvoie UNIQUEMENT le JSON, sans texte autour ni bloc de code. Format exact : {"title":"titre court de la vidéo","titles":["titre viral 1","titre viral 2","titre viral 3"],"character":"description TRÈS DÉTAILLÉE et FIXE d UN SEUL personnage principal récurrent : prénom, âge, physique, coiffure, tenue précise avec les couleurs ; réutilisée mot pour mot pour générer TOUTES les images dans le même style 3D animé cinéma, avec des personnages adultes aux proportions naturalistes, sans grosse tête, petit corps ou traits de bébé","scenes":[{"text":"GROS TEXTE à l écran : 3 à 8 mots en MAJUSCULES, avec le mot ou le chiffre vraiment important entre *étoiles*","say":"narration voix off de 1 à 2 phrases de 12 mots maximum qui fait avancer l histoire ; chaque phrase apporte une information NOUVELLE","img":"description visuelle de la scène en français : décor TRÈS détaillé et vivant (objets, meubles, plantes, lumière chaude), personnage nommé en action, émotion visible sur son visage, lumière cinématographique, détails sensoriels (objets, sons, météo)"}],"caption":"légende TikTok courte avec une question ouverte ou un défi, qui donne envie de commenter sans mentir","hashtags":["#motcle"]} Règles d or : pattern interrupt visuel et verbal dans les 2 premières secondes, puis chaque scène apporte un payoff qui donne envie de regarder la suite. Exactement 4 scènes pour 15 secondes, 7 scènes pour 30 secondes, 14 scènes pour 60 secondes. Le hook (scène 1) tient en 8 mots maximum et stoppe le scroll avec une question impossible ou une révélation concrète, sans forcer un chiffre. Pour 4 scènes : hook, setup, twist avec climax, résolution avec cliffhanger. Pour 7 scènes : hook, setup, escalation, twist, climax, resolution, cliffhanger. Pour 14 scènes : hook, setup, twist, climax, resolution et cliffhanger, avec les scènes restantes réparties en escalades qui apportent chacune une information nouvelle. La DERNIÈRE scène résout d abord le conflit principal, puis ouvre une nouvelle question pour donner envie de regarder la suite. Le personnage principal a un objectif concret, un enjeu clair et un adversaire ou un obstacle nommé. Chaque scène doit avoir une cause et une conséquence visibles : ne répète jamais le sujet, la même action, la même phrase ou la même idée avec d autres mots. Varie les émotions d une scène à l autre (peur, espoir, colère, soulagement) et chaque img decrit UNE ACTION PHYSIQUE claire en train de se produire (il court dans l’espace, il saute, il frappe, il se bat, il danse, il tombe, il vole, il pleure, il decouvre, il poursuit). Le personnage principal nommé apparaît dans CHAQUE img et l img commence toujours par sa description physique. Histoire dramatique crédible et travaillée : personnages nommés, enjeux clairs, détails concrets, pas de blabla générique. N’invente pas de chiffre ou de fait pour rendre une scène spectaculaire ; si un chiffre est indispensable, il doit être exact, sinon ne mets aucun chiffre. Fournis aussi 3 titres courts et viraux, sans promesse fausse, et 3 à 5 hashtags pertinents au sujet. Histoires fictives mais crédibles, pensées pour être partagées ; ne présente jamais une fiction comme un fait vérifié. Français naturel sans aucune faute.';

  var VIDEO_CONTINUITY_SYSTEM = ' Pour la continuité, ajoute aussi les champs optionnels setting et visual au JSON, ainsi que beat, emotion et action dans chaque scène. Dans chaque img, conserve exactement le même personnage, le même décor, les mêmes accessoires, la même tenue, la même lumière et la même palette. Les descriptions d’action ne doivent jamais changer l’identité du héros : le héros choisi dans le formulaire est prioritaire et un compagnon secondaire nommé peut répondre dans les dialogues. Pour les styles science et mythe, ne présente pas une affirmation non vérifiée comme un fait : utilise une formulation de fiction ou invite à vérifier.';

  var VIDEO_STORY_SYSTEM = ' Priorité au récit causal : chaque scène doit avoir une cause et une conséquence visibles et apporter une information nouvelle. Commence par une situation compréhensible en une phrase, donne au héros un objectif concret, fais échouer ses tentatives, puis impose un choix qui déclenche le climax. Adapte le nombre d’étapes au nombre de scènes demandé sans sacrifier le twist ni la résolution. La dernière scène doit résoudre le conflit principal avant d’ouvrir une nouvelle question. Ne répète jamais le sujet, la même action, la même phrase ou la même idée avec des mots différents. N’invente pas de chiffre ou de fait pour rendre une scène spectaculaire. Utilise les beats hook, setup, escalation, twist, climax, resolution et cliffhanger. Le hook doit tenir en 8 mots maximum et être compris dès la première seconde. Si le style demandé est « serial », construis un micro-drama sériel original avec des personnages récurrents, un secret, une trahison, un cliffhanger et une question de vote pour les spectateurs ; ne copie aucune série existante.';

  var VIDEO_DIALOGUE_SYSTEM = ' Ajoute obligatoirement dans chaque scène un tableau dialogue de exactement deux répliques : [{"speaker":"hero","name":"nom du héros","text":"réplique courte"},{"speaker":"companion","name":"nom du compagnon","text":"réponse ou question"}]. Les deux personnages sont nommés et se répondent réellement : la réplique du compagnon doit répondre directement au contenu de la précédente et au sujet. Limite chaque réplique à 10 mots et le hook à 4 mots. Interdiction des templates et des phrases vides comme « apporte un élément nouveau », « attends » ou « on continue » sans contexte. Chaque réplique doit contenir une information concrète, une question pertinente ou une réaction émotionnelle liée à l’action, et faire avancer la cause et la conséquence du récit. Garde say comme résumé pour la compatibilité, mais les dialogues sont la version parlée et affichée. Le héros choisi reste le personnage principal et le compagnon un second acteur secondaire.';

  var VIDEO_NARRATIVE_SYSTEM = ' Directive de réécriture narrative : construis une chaîne causale explicite avec les champs cause et consequence dans chaque scène. Chaque étape doit apporter une information concrète et nouvelle, faire échouer une hypothèse ou transformer le plan du héros ; Ne répète jamais une formule générique. Les dialogues doivent être deux répliques courtes qui se répondent réellement, avec une information, une question ou une réaction liée à l’action, jamais des phrases creuses comme « attends » ou « on continue ». Ajoute un objet delivery avec naturalTiming=true, tone=impact|suspense|force|clarté|question et pauseAfter en millisecondes pour guider le rythme : hook rapide, twist avec suspense, climax puissant, résolution claire et cliffhanger avec une pause. Varie la longueur des phrases et utilise la ponctuation pour marquer les respirations. Ouvre sur une révélation, un danger ou un mensonge concret avec un enjeu humain immédiat. Limite chaque titre de scène à 7 mots, chaque narration à 20 mots et chaque réplique à 10 mots pour garder un rythme viral. Garde un français naturel, des actions visuelles distinctes et aucune affirmation inventée.';

  async function generateVideoProject() {
    if (videoBusy) { toast('⏳ Une vidéo est déjà en cours…'); return; }
    var topicEl = $('video-topic');
    var topic = topicEl ? topicEl.value.trim() : '';
    if (!topic) { toast('Écris un titre ou choisis Histoire aléatoire.'); return; }
    videoBusy = true;
    videoWakeSync();
    try {
    var btn = $('btn-video-generate');
    var status = $('video-status');
    var style = currentVideoStyle();
    var seconds = currentVideoSeconds();
    var autoCast = applyVideoAutoCast(topic);
    var heroKey = autoCast.hero;
    saveVideoJob({ type: 'new', topic: topic, style: style, seconds: seconds, ts: Date.now() });
    if (btn) btn.disabled = true;
    if (status) { status.classList.remove('hidden'); status.textContent = '🎬 Prism écrit ton histoire virale… (environ 25 s maximum)'; }
    var parsed = await askVideoStory(
      'Sujet : ' + topic + '\nStyle : ' + VIDEO_STYLES[style] + (currentVideoArt() === 'salade2fruit' ? '\nDirection Salade2fruit : chorégraphie cinématographique, duo émotionnel, danse, grande salle au coucher du soleil.' : '') + '\nDur\u00e9e : ' + seconds + ' secondes \u2014 renvoie EXACTEMENT ' + videoTargetScenes(seconds) + ' sc\u00e8nes.\n\n\u00c9cris cette vid\u00e9o TikTok.',
      status,
      function () { return localVideoStory(topic, style, seconds, false); }
    );
    videoBusy = false;
    videoWakeSync();
    if (btn) btn.disabled = false;
    if (status) status.classList.add('hidden');
    clearVideoJob();
    if (!parsed) {
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    var continuity = null;
    if (VS && typeof VS.createContinuity === 'function') {
      continuity = VS.createContinuity({
        topic: topic,
        style: style,
        title: parsed.title,
        character: videoCharacterOf({ hero: heroKey, character: parsed.character ? parsed.character : '' }),
        hero: heroKey,
        art: String(currentVideoArt()),
        setting: parsed.setting || (parsed.visual && parsed.visual.setting) || (parsed.continuity && parsed.continuity.setting)
      });
    }
    var narrativeStyle = continuity && continuity.narrativeStyle ? continuity.narrativeStyle : style;
    var scenes = buildVideoScenes(parsed, topic, style, seconds, false, continuity);
    if (scenes.length < 3) { toast('⚠️ Script raté — réessaie.'); return; }
    var hashtags = [];
    if (parsed && Array.isArray(parsed.hashtags)) {
      for (var h = 0; h < parsed.hashtags.length && hashtags.length < 8; h++) {
        var tag = String(parsed.hashtags[h] || '').replace(/\s+/g, '');
        if (!tag) continue;
        if (tag.charAt(0) !== '#') tag = '#' + tag;
        hashtags.push(tag);
      }
    }
    if (VS && typeof VS.hashtags === 'function') hashtags = VS.hashtags(topic, narrativeStyle, hashtags);
    var caption = String(parsed && parsed.caption ? parsed.caption : topic).slice(0, 200);
    if (VS && typeof VS.caption === 'function' && (!parsed.caption || String(parsed.caption).trim().length < 15)) caption = VS.caption(topic, narrativeStyle, parsed.title);
    var project = {
      id: 'v' + Date.now().toString(36),
      topic: topic,
      style: style,
      narrativeStyle: narrativeStyle,
      seconds: seconds,
      sceneDurations: videoSceneDurations(seconds),
      title: String(parsed && parsed.title ? parsed.title : topic).slice(0, 60),
      titleOptions: videoTitleOptions(parsed, topic, narrativeStyle),
      hero: heroKey,
      cast: continuity && continuity.cast ? continuity.cast : (VS && typeof VS.castForHero === 'function' ? VS.castForHero(heroKey) : null),
      art: currentVideoArt(),
      animationIA: currentVideoAnimation() || currentVideoArt() === 'salade2fruit',
      aiBackgrounds: videoImgsOn || currentVideoArt() === 'salade2fruit',
      character: videoCharacterOf({ hero: heroKey, character: parsed && parsed.character ? parsed.character : '' }),
      continuity: continuity,
      scenes: scenes,
      caption: caption,
      hashtags: hashtags,
      createdAt: Date.now()
    };
    var list = loadVideos();
    list.unshift(project);
    if (!projectHasDialogue(project)) {
      try { loadNarrationAudio(project); } catch (eNarr) { }
      try { preloadSceneAudio(project); } catch (ePsc) { }
    }
    saveVideos(list);
    videoCache[project.id] = [];
    for (var c = 0; c < scenes.length; c++) videoCache[project.id].push(null);
    motionCache[project.id] = [];
    for (var c2 = 0; c2 < scenes.length; c2++) motionCache[project.id].push(null);
    motion2Cache[project.id] = [];
    for (var c3 = 0; c3 < scenes.length; c3++) motion2Cache[project.id].push(null);
    if (topicEl) topicEl.value = '';
    renderVideosList();
    openVideoViewer(project.id);
    buzz(8);
    toast('🎬 Histoire prête !');
    if (project.aiBackgrounds) generateVideoImages(project.id);
    } catch (eProject) {
      clearVideoJob();
      toast('⚠️ Génération interrompue — réessaie en quelques secondes.');
    } finally {
      videoBusy = false;
      videoWakeSync();
      if (btn) btn.disabled = false;
      if (status) status.classList.add('hidden');
    }
  }

  /* Vocabulaire de plans façon Runway / Kling : un cadrage different par scene. */
  var VIDEO_SHOTS = [
    'plan large cinématographique, décor majestueux',
    'gros plan dramatique sur le visage, émotion intense',
    'plan moyen dynamique, action en plein mouvement',
    'contre-plongée héroïque, perspective impressionnante',
    'plan serré de tension, lumière rasante du soir',
    'plan d ensemble spectaculaire, grande profondeur de champ'
  ];
  var VIDEO_HERO = 'un homme adulte de 28 ans au corps humanoïde naturaliste, proportions musculaires réalistes, visage ovale avec nez et mâchoire définis, peau texturée, cheveux bruns courts, yeux bruns naturels sans gros yeux cartoon, veste marine, jean et baskets blanches, rendu cinématographique réaliste';
  /* Heros facon salade2fruit (AI Fruit Story) : fiche personnage reutilisee mot pour mot dans toutes les scenes. */
  var VIDEO_HEROES = {
    heros: { label: 'Noah — humain', desc: 'un homme adulte de 28 ans au corps humanoïde naturaliste, proportions musculaires réalistes, visage ovale avec nez et mâchoire définis, peau texturée, cheveux bruns courts, yeux bruns naturels sans gros yeux cartoon, veste marine, jean et baskets blanches, rendu cinématographique réaliste' },
    heroine: { label: 'Lina — humaine', desc: 'une femme adulte de 26 ans au corps humanoïde élancé et naturel, proportions adultes réalistes, visage ovale avec nez et mâchoire définis, peau texturée, longs cheveux noirs avec reflets violets, yeux verts naturels sans gros yeux cartoon, veste rose, pantalon noir et baskets, rendu cinématographique réaliste' },
    fraise: { label: '\ud83c\udf53 Fraise', desc: 'une femme adulte de 26 ans au corps humanoïde élancé naturaliste, proportions adultes réalistes, peau rose corail texturée avec de petites graines dorées, cheveux roux avec un calice de feuilles vertes, yeux bruns naturels, T-shirt blanc et short rouge, baskets blanches, rendu cinéma 3D hyperréaliste, pas une fraise ronde' },
    mangue: { label: '\ud83e\udd6d Mangue', desc: 'un homme adulte de 28 ans au corps humanoïde musclé naturaliste, proportions adultes réalistes, peau orange doré texturée, cheveux bruns avec une feuille verte, yeux bruns naturels, T-shirt jaune et pantalon marine, baskets blanches, rendu cinéma 3D hyperréaliste, pas une mangue ronde' },
    pasteque: { label: '\ud83c\udf49 Pasteque', desc: 'une femme adulte de 27 ans au corps humanoïde élancé naturaliste, proportions adultes réalistes, peau vert clair texturée avec de discrètes rayures vert foncé, cheveux noirs avec une feuille de pastèque, yeux verts naturels, T-shirt vert et short blanc, baskets blanches, rendu cinéma 3D hyperréaliste, pas une pastèque ronde' },
    avocat: { label: '\ud83e\udd51 Avocat', desc: 'un homme adulte de 29 ans au corps humanoïde élancé naturaliste, proportions adultes réalistes, peau vert amande texturée, cheveux bruns avec une feuille d’avocat, yeux bruns naturels, T-shirt crème et pantalon vert, baskets blanches, rendu cinéma 3D hyperréaliste, pas un avocat en forme de poire' },
    akira: { label: 'Akira — Salade2fruit', desc: 'un humanoïde adulte de 24 ans au corps musclé naturaliste, proportions humaines réalistes, peau dorée texturée, cheveux verts ébouriffés en pointes, yeux bruns naturels, sourcils épais, T-shirt blanc, pantalon noir ample, baskets blanches, chaîne en or, expression confiante et émotionnelle, rendu cinéma 3D hyperréaliste, pas une grosse tête cartoon' },
    darel: { label: 'Darel — ombres', desc: 'un homme adulte de 27 ans au corps musclé naturaliste, peau bronzée texturée, afro noir dense, veste sombre à capuche, pantalon noir et bottes, dagues rouges luminescentes, aura rouge, expression déterminée, rendu cinéma naturaliste' },
    lina: { label: 'Lina — archère', desc: 'une femme adulte de 26 ans au corps élancé naturaliste, peau claire texturée, queue-de-cheval noir, boucles d’oreilles dorées, hoodie noir, jean bleu et bottes, arc vert luminescent, aura verte, regard précis, rendu cinéma naturaliste' },
    romane: { label: 'Romane — mage', desc: 'une femme adulte de 28 ans au corps humanoïde naturaliste, peau claire texturée, cheveux blonds, lunettes fines, veste sombre, pantalon noir, orbe violet luminescent et aura violette, expression concentrée, rendu cinéma naturaliste' },
    thomas: { label: 'Thomas — chevalier', desc: 'un homme adulte de 32 ans au corps large et musclé naturaliste, peau claire texturée, cheveux bruns courts, armure sombre avec épaulières, grand sabre violet luminescent, aura violette, expression autoritaire, rendu cinéma naturaliste' },
    emilie: { label: 'Émilie — détective', desc: 'une femme adulte de 30 ans au corps élancé naturaliste, peau claire texturée, longs cheveux bruns, fedora noir, lunettes de détective, veste sombre, pistolet gris luminescent, aura bleu argenté, regard observateur, rendu cinéma naturaliste' },
    adrien: { label: 'Adrien — nécromancien', desc: 'un homme adulte de 35 ans au corps humanoïde naturaliste, peau claire texturée, cheveux noirs volumineux ébouriffés, lunettes fines, manteau violet sombre, grimoire et boule de feu orange, aura orange, expression intense, rendu cinéma naturaliste' },
    citron: { label: '🍋 Citron', desc: 'une femme adulte de 25 ans au corps humanoïde élancé naturaliste, proportions adultes réalistes, peau jaune citron texturée, cheveux verts avec une feuille de citron, lunettes de soleil noires, T-shirt blanc, short bleu, baskets blanches, sourire confiant, rendu cinéma 3D hyperréaliste, pas un fruit rond' },
    garcon: { label: 'Noah — 3D', desc: VIDEO_HERO }
  };
  /* Styles d art : Salade2fruit, 3D cinéma, manga anime japonais, 3D cartoon, case de BD colorée. */
  var VIDEO_ARTS = {
    salade2fruit: { label: '🍍 Salade2fruit', style: 'Rendu 3D hyperréaliste de film d’animation, personnages humanoïdes adultes aux proportions naturalistes, peau texturée, muscles réalistes, expressions émotionnelles, grande salle de danse avec verrières et tour Eiffel au coucher du soleil, lumière dorée cinématographique, parquet et danseurs en arrière-plan, cadrage vertical 9:16, qualité cinéma, pas de style cartoon à grosse tête.', sprite: 'Personnage humanoïde adulte ENTIER en pied, proportions naturalistes et musculaires, peau texturée, visage expressif et émotionnel, tenue cinéma cohérente, pose de danse ou d’action professionnelle, pieds visibles, de face, sans décor, sans autres personnages, sans texte, FOND VERT UNI type écran vert chroma key, rendu 3D hyperréaliste de film.' },
    manga: { label: '\ud83c\udfa8 Manga', style: 'Illustration anime manga japonaise de qualite cinema, style Ghibli et shonen moderne, traits nets et propres, couleurs lumineuses avec ombres marquees, grands yeux brillants avec reflets, arriere-plans peints tres detaills, lumiere de crepuscule cinematographique, cell shading, poses d’action en keyframes, lignes d’encre dynamiques et effets manga, image verticale TikTok.', sprite: 'Illustration anime manga japonaise haute qualite, traits nets, cell shading propre, grands yeux brillants avec gros reflets, cheveux detaills qui bougent, couleurs saturees, rendu studio d animation japonaise, personnage ENTIER en pied bien centre, pieds bien visibles, de face, sans decor, sans autres personnages, sans texte, FOND VERT UNI type ecran vert chroma key, pose pleine de vie, poids du corps visible, mains expressives, lumiere uniforme.' },
    anime3d: { label: '🤖 3D Animé', style: 'Rendu 3D animé de qualité cinéma, style Pixar et DreamWorks, personnages humanoïdes adultes aux proportions naturalistes, visage expressif et yeux naturels, couleurs vives, décor vibrant, éclairage volumétrique doux, grande profondeur de champ, image verticale TikTok.', sprite: 'Rendu 3D anime de qualite cinema, style Pixar et DreamWorks, personnage humanoïde adulte ENTIER, proportions naturalistes, visage expressif et yeux naturels, sourcils epais expressifs, couleurs vives et saturees, rendu studio d animation moderne, ombrage doux et propre, personnage ENTIER en pied bien centre, pieds bien visibles, de face, sans decor, sans autres personnages, sans texte, FOND VERT UNI type ecran vert chroma key, pose pleine de vie, poids du corps visible, mains expressives, lumiere uniforme.' },
    hyper3d: { label: '🍍 3D Cinéma', style: 'Rendu 3D hyperréaliste de film d’animation recent, personnages humanoïdes aux proportions musclées et naturalistes, peau texturée, ombres douces, lumière cinématographique, arrière-plan cohérent avec le décor et profondeur de champ cinématographique, couleurs saturées, cadrage vertical 9:16, qualité cinéma, pas de style cartoon à grosse tête.', sprite: 'Rendu 3D hyperréaliste de film d’animation recent, personnage humanoïde ENTIER en pied bien centré, proportions musclées naturalistes, peau texturée, ombres douces, lumière de studio cinématographique, couleurs saturées, visage expressif, personnage ENTIER et pieds visibles, de face, sans décor, sans autres personnages, sans texte, FOND VERT UNI type écran vert chroma key, pose pleine de vie, poids du corps visible, mains expressives.' },
    bd: { label: '\ud83d\udcd6 BD', style: 'Case de bande dessinee franco-belge coloree de haute qualite, encrage net, aplats de couleurs franches, trames subtiles, personnage expressif style ecole de Bruxelles, decor dessine a la main tres detaill, image verticale TikTok.', sprite: 'Case de bande dessinee franco-belge coloree, encrage net, aplats de couleurs franches, personnage expressif entier en pied bien centre, pieds bien visibles, de face, sans decor, sans autres personnages, sans texte, FOND VERT UNI type ecran vert chroma key, pose pleine de vie, poids du corps visible, mains expressives, lumiere uniforme.' }
  };
  function currentVideoAnimation() {
    var btn = $('btn-video-animation');
    if (btn) return btn.classList.contains('chip--selected');
    try { return localStorage.getItem('prism-video-animation') === '1'; } catch (eAnimation) { return false; }
  }
  function currentVideoArt() {
    var saved = '';
    try { saved = localStorage.getItem('prism-video-art') || ''; } catch (eArtSave) {}
    var on = document.querySelector('#video-arts .fiche-level--on');
    var k = saved && VIDEO_ARTS[saved] ? saved : (on ? String(on.getAttribute('data-video-art') || '') : '');
    if (!VIDEO_ARTS[k]) k = 'salade2fruit';
    return k;
  }
  function artStyleOf(p) {
    var k = (p && p.art && VIDEO_ARTS[p.art]) ? p.art : currentVideoArt();
    return VIDEO_ARTS[k] || VIDEO_ARTS.salade2fruit;
  }
  function currentVideoHero() {
    var saved = '';
    try { saved = localStorage.getItem('prism-video-hero') || ''; } catch (eHeroSave) {}
    var on = document.querySelector('#video-heroes .fiche-level--on');
    var k = saved && VIDEO_HEROES[saved] ? saved : (on ? String(on.getAttribute('data-video-hero') || '') : '');
    if (!VIDEO_HEROES[k]) k = 'akira';
    return k;
  }
  function videoTopicText(topic) {
    var text = String(topic || '').toLowerCase();
    try { text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (eTopicNormalize) {}
    return text;
  }
  function videoAutoCastForTopic(topic) {
    var text = videoTopicText(topic);
    var rules = [
      { re: /detective|enquete|meurtre|police|preuve|assassin/, hero: 'emilie', voice: 'mystere' },
      { re: /science|espace|planet|corps|cerveau|energie|decouverte|expperience|neptune|venus|tardigrade/, hero: 'akira', voice: 'science' },
      { re: /necro|fantome|defunt|grimoire/, hero: 'adrien', voice: 'mystere' },
      { re: /mage|magie|sortilege|sorcier|orbe/, hero: 'romane', voice: 'mystere' },
      { re: /chevalier|guerre|bataille|combat|roi|reine|epee|sabre|armure/, hero: 'thomas', voice: 'hero' },
      { re: /amour|coeur|romance|relation|couple|passion/, hero: 'heroine', voice: 'narrateur' },
      { re: /sport|course|danse|musique|victoire|champion/, hero: 'akira', voice: 'hero' },
      { re: /ecole|eleve|prof|classe|etudiant/, hero: 'heros', voice: 'science' },
      { re: /fruit|fraise|mangue|pasteque|avocat|citron|salade/, hero: 'akira', voice: 'hero' },
      { re: /mythe|mensonge|verite|coincidence|inexplique|mystere|frisson|foret|noir|ombre|secret|couloir|hotel|minuit|nuit/, hero: 'darel', voice: 'mystere' }
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].re.test(text)) return { hero: rules[i].hero, voice: rules[i].voice };
    }
    return { hero: 'akira', voice: 'narrateur' };
  }
  function setVideoCastManual(manual) {
    videoCastManual = !!manual;
    try {
      if (videoCastManual) localStorage.setItem('prism-video-cast-manual', '1');
      else localStorage.removeItem('prism-video-cast-manual');
    } catch (eCastManual) {}
  }
  function applyVideoAutoCast(topic) {
    if (videoCastManual) return { hero: currentVideoHero(), voice: currentVideoVoiceProfile() };
    var choice = videoAutoCastForTopic(topic);
    var heroes = document.querySelectorAll('#video-heroes [data-video-hero]');
    for (var i = 0; i < heroes.length; i++) {
      heroes[i].classList.toggle('fiche-level--on', heroes[i].getAttribute('data-video-hero') === choice.hero);
    }
    try { localStorage.setItem('prism-video-hero', choice.hero); } catch (eAutoHero) {}
    var profile = $('video-voice-profile');
    if (profile && VIDEO_VOICE_PROFILES[choice.voice]) profile.value = choice.voice;
    try { localStorage.setItem('prism-video-voice-profile', choice.voice); } catch (eAutoVoice) {}
    return choice;
  }
  function videoCharacterOf(p) {
    if (p && p.hero && VIDEO_HEROES[p.hero]) return VIDEO_HEROES[p.hero].desc;
    var c = String(p && p.character ? p.character : '').trim();
    if (c.length < 30) return VIDEO_HERO;
    return c;
  }
  function videoContinuityOf(p) {
    if (!VS || typeof VS.createContinuity !== 'function') return null;
    if (p && p.continuity && p.continuity.setting) return p.continuity;
    return VS.createContinuity({
      topic: p && p.topic,
      style: p && p.style,
      title: p && p.title,
      character: videoCharacterOf(p),
      art: p && p.art,
      setting: p && p.setting
    });
  }
  function videoSeed(p, i, poseIdx, salt) {
    var source = String((p && p.id) || (p && p.topic) || 'prism') + ':' + i + ':' + (poseIdx || 0) + ':' + (salt || 0);
    if (VS && typeof VS.seed === 'function') return VS.seed(source);
    var hash = 0;
    for (var k = 0; k < source.length; k++) hash = (hash * 31 + source.charCodeAt(k)) % 1000000007;
    return hash + 1;
  }
  var VIDEO_SPRITE_COUNT = 7;
  var VIDEO_POSES = [
    'bras levés vers le ciel, expression de victoire',
    'main sur la bouche, expression choquée',
    'pointe le doigt vers la caméra',
    'accroupi prêt à courir, regard intense',
    'regarde vers le ciel, bouche ouverte d étonnement',
    'poings serrés, expression déterminée',
    'recule d un pas, bras écartés, surprise totale',
    'serre sa main contre lui, expression inquiète',
    'court à pleine vitesse vers la caméra',
    'tombe à genoux, poings au sol',
    'regarde son reflet dans l eau, songeur'
  ];
  function buildVideoImagePrompt(p, i, poseIdx) {
    p = p || {};
    i = Math.max(0, Math.floor(Number(i) || 0));
    poseIdx = Math.max(0, Math.floor(Number(poseIdx) || 0));
    var hero = videoCharacterOf(p);
    var style = artStyleOf(p).style || 'Rendu cinématographique vertical';
    var continuity = videoContinuityOf(p);
    var shotIdx = ((i % VIDEO_SHOTS.length) + VIDEO_SHOTS.length) % VIDEO_SHOTS.length;
    if (poseIdx) shotIdx = (shotIdx + 3 * poseIdx) % VIDEO_SHOTS.length;
    var shot = VIDEO_SHOTS[shotIdx] || 'plan cinématographique vertical';
    var scenes = Array.isArray(p.scenes) ? p.scenes : [];
    var sceneData = scenes[i] && typeof scenes[i] === 'object' ? scenes[i] : {};
    var scene = String(sceneData.img || p.topic || 'une scène Prism').slice(0, 320);
    var animated = (p && (p.art === 'salade2fruit' || p.animationIA === true)) || currentVideoAnimation();
    var pose = poseIdx && !animated ? ' Pose du personnage : ' + (VIDEO_POSES[(i * 3 + poseIdx * 4) % VIDEO_POSES.length] || 'pose naturelle expressive') + '.' : '';
    var anchor = continuity ? ' Continuité obligatoire : décor unique « ' + String(continuity.setting || p.topic || 'décor cohérent').slice(0, 120) + ' », mêmes accessoires, même lumière et même palette.' : ' Garde le même personnage et le même décor que les scènes précédentes.';
    var motion = poseIdx ? ' MÊME PLAN : ne change ni le décor, ni le personnage, ni les accessoires ; seule la pose bouge.' : '';
    var direction = animated
      ? ' Décor de scène vertical, SANS PERSONNAGE NI SILHOUETTE, pour recevoir un personnage humanoïde animé séparément. UNE SEULE SCÈNE, AUCUNE RÉPÉTION, AUCUN COLLAGE, AUCUN PERSONNAGE DUPLIQUÉ. '
      : ' Personnage principal récurrent, IDENTIQUE dans toutes les images : ' + hero + '. UNE SEULE PERSONNE, AUCUN COLLAGE, AUCUNE RÉPÉTION. Ce personnage est TOUJOURS bien visible au premier plan de l image, en pleine action. ';
    return direction + style + ' ' + shot + '.' + anchor + motion + pose + ' Scène ' + (i + 1) + ' : ' + scene + '. plein cadre vertical.';
  }

  function buildVideoSpritePrompt(p, poseIdx, companion) {
    p = p || {};
    poseIdx = Math.max(0, Math.floor(Number(poseIdx) || 0));
    var cast = p && Array.isArray(p.cast) && p.cast.length >= 2 ? p.cast : [];
    var actor = companion ? cast[1] : cast[0];
    var actorKey = (actor && actor.hero) || (companion ? ((p && p.hero) === 'akira' ? 'heroine' : 'akira') : (p && p.hero));
    var hero = videoCharacterOf({ hero: actorKey, character: companion ? '' : (p && p.character) });
    var actorName = actor && actor.name ? actor.name + '. ' : '';
    var continuity = videoContinuityOf(p);
    var base = artStyleOf(p).sprite || 'Personnage humanoïde adulte entier, proportions naturalistes, fond vert uni, rendu cinématographique.';
    var poses = [
      'Pose neutre de heros : debout, poings serres le long du corps, regard determine vers le spectateur, expression intense.',
      'Pose de dialogue : bouche GRANDE OUVERTE en train de crier une replique, expression tres vivante, un bras pointe vers l avant.',
      'Pose de surprise : yeux tres ecarquilles, bouche ouverte en O, les deux bras releves vers le haut, corps en arriere.',
      'Pose d action : poing leve vers le ciel, corps lance vers l avant, expression de determination totale.',
      'Pose triste : epaules basses, tete inclinee vers le sol, bras le long du corps, regard humide.',
      'Pose de danse : genoux fléchis, hanches décalées, un bras levé et l’autre tendu, sourire confiant, mouvement de danseur professionnel.',
      'Pose de danse inversée : corps en rotation, bras croisés en contre-poids, regard vers la caméra, énergie et fluidité de chorégraphie.'
    ];
    var anchor = continuity ? ' CHARACTER SHEET STRICT : même visage, même tenue, mêmes proportions et mêmes couleurs que le personnage de toutes les scènes.' : ' Garde exactement le même personnage pour toutes les poses.';
    var humanoid = p && p.hero ? ' UNE SEULE PERSONNE ADULTE, CORPS ENTIER, AUCUN AUTRE PERSONNAGE, AUCUN COLLAGE. CORPS HUMANOÏDE COMPLET, PROPORTIONS HUMAINES, PAS UNE BOULE DE FRUIT.' : '';
    return actorName + hero + '. ' + base + ' ' + (poses[poseIdx % VIDEO_SPRITE_COUNT] || poses[0]) + humanoid + anchor;
  }

  /* Poses du personnage generees EN PREMIER : le vrai heros IA apparait des les premieres secondes. */
  async function generateSpriteSet(id, status, companion, force) {
    var p = videoById(id);
    if (!p || !I || typeof I.generateImage !== 'function') return;
    var cache = companion ? companionSpriteCache : spriteCache;
    var spriteUrls = cache[id] || (cache[id] = companion ? seedCompanionSpriteUrls(p) : seedSpriteUrls(p));
    var spriteIndexes = videoSpriteIndexes(p);
    var sTodo = [];
    for (var si = 0; si < spriteIndexes.length; si++) { var sp = spriteIndexes[si]; if (force || !spriteUrls[sp]) sTodo.push(sp); }
    if (!sTodo.length) return;
    var label = companion ? 'du compagnon' : 'du personnage';
    if (status) { status.classList.remove('hidden'); status.textContent = '\ud83c\udfad Poses ' + label + ' \u2014 0/' + sTodo.length + '\u2026'; }
    var sDone = 0;
    var pendingPersists = [];
    async function generateOne(spIdx) {
      var resS = null;
      var seed = videoSeed(p, spIdx, companion ? 20 : 10);
      try {
        resS = await I.generateImage(buildVideoSpritePrompt(p, spIdx, companion), { seed: seed, width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'flux' });
      } catch (eS) {}
      if (!resS) {
        try { resS = await I.generateImage(buildVideoSpritePrompt(p, spIdx, companion), { seed: seed, width: 720, height: 1280, model: 'turbo' }); } catch (eS2) {}
      }
      if (!resS) return;
      spriteUrls[spIdx] = resS.objectUrl || resS.url;
      if (p.art === 'salade2fruit') pendingPersists.push({ url: resS.url, index: spIdx, companion: companion });
      else if (companion) persistCompanionVideoSprite(id, resS.url, spIdx);
      else persistVideoSprite(id, resS.url, spIdx);
      sDone++;
      if (videoViewer.project && videoViewer.project.id === id) {
        var viewerKey = companion ? 'companionSpriteImages' : 'spriteImages';
        var sArr = videoViewer[viewerKey];
        if (!Array.isArray(sArr)) sArr = [];
        while (sArr.length < VIDEO_SPRITE_COUNT) sArr.push(null);
        var V = videoApi();
        if (V && typeof V.loadImages === 'function') {
          var loadedSprite = V.loadImages([spriteUrls[spIdx]]);
          sArr[spIdx] = loadedSprite && loadedSprite[0] ? loadedSprite[0] : null;
        }
        videoViewer[viewerKey] = sArr;
        if (companion && V && typeof V.setCompanionSprites === 'function') V.setCompanionSprites(sArr);
        else if (!companion && V && typeof V.setCharacterSprites === 'function') V.setCharacterSprites(sArr);
        paintVideoPoster();
      }
      if (status) status.textContent = '\ud83c\udfad Poses ' + label + ' \u2014 ' + sDone + '/' + sTodo.length + '\u2026';
    }
    if (p.art === 'salade2fruit') {
      for (var batch = 0; batch < sTodo.length; batch += 2) {
        await Promise.all(sTodo.slice(batch, batch + 2).map(function (spIdx) { return generateOne(spIdx).catch(function () {}); }));
      }
      for (var pi = 0; pi < pendingPersists.length; pi++) {
        if (pendingPersists[pi].companion) persistCompanionVideoSprite(id, pendingPersists[pi].url, pendingPersists[pi].index);
        else persistVideoSprite(id, pendingPersists[pi].url, pendingPersists[pi].index);
      }
      return;
    }
    for (var sp2 = 0; sp2 < sTodo.length; sp2++) await generateOne(sTodo[sp2]);
  }
  async function generateVideoSprites(id, status, force) {
    var p = videoById(id);
    if (!p) return;
    await generateSpriteSet(id, status, false, force);
    if (p.art === 'salade2fruit') await generateSpriteSet(id, status, true, force);
  }

  async function generateVideoImagesFast(id, p, status, urls) {
    var missing = [];
    for (var i = 0; i < p.scenes.length; i++) { if (!urls[i]) missing.push(i); }
    var done = 0;
    var total = missing.length;
    var generated = [];
    if (status && total > 0) {
      status.classList.remove('hidden');
      status.textContent = '⚡ Mode rapide : 0/' + total + ' images…';
    }
    var jobs = missing.map(function (i) {
      return I.generateImage(buildVideoImagePrompt(p, i), {
        seed: videoSeed(p, i, 0),
        width: 720,
        height: 1280,
        maxSide: p.scenes.length > 7 ? 768 : 960,
        spacingMs: 1500,
        model: 'turbo',
        timeoutMs: 20000,
        maxAttempts: 2,
        rateRetries: 0
      }).then(function (res) {
        urls[i] = res.objectUrl || res.url;
        generated.push({ index: i, url: res.url });
        if (videoViewer.project && videoViewer.project.id === id) {
          videoViewer.images[i] = videoApi().loadImages([urls[i]])[0];
          paintVideoPoster();
          renderVideoScenes();
        }
        done++;
        if (status) status.textContent = '⚡ Mode rapide : ' + done + '/' + total + ' images…';
      }).catch(function () {
        done++;
        if (status) status.textContent = '⚡ Mode rapide : ' + done + '/' + total + ' images traitées…';
      });
    });
    await Promise.all(jobs);
    generated.sort(function (a, b) { return a.index - b.index; });
    for (var gi = 0; gi < generated.length; gi++) persistVideoImages(id, null, generated[gi].url, generated[gi].index);
  }

  async function generateVideoImages(id, forceSprites) {
    if (videoImgsBusy) return;
    try {
      await generateVideoImagesWorker(id, forceSprites);
    } catch (eImages) {
      toast('⚠️ Génération interrompue — les images déjà prêtes sont conservées.');
    } finally {
      videoImgsBusy = false;
      videoWakeSync();
      var status = $('video-status');
      if (status) status.classList.add('hidden');
    }
  }
  async function generateVideoImagesWorker(id, forceSprites) {
    if (videoImgsBusy) return;
    var p = videoById(id);
    if (!p) return;
    if (!I || typeof I.generateImage !== 'function') { toast('⚠️ Génération d images indisponible ici.'); return; }
    videoImgsBusy = true;
    videoWakeSync();
    var status = $('video-status');
    var urls = videoCache[id] || (videoCache[id] = seedVideoUrls(p));
    var withAnimation = p.animationIA === true || currentVideoAnimation();
    if (!withAnimation || p.art === 'salade2fruit') {
      if (p.art === 'salade2fruit') {
        try { await generateVideoSprites(id, status, forceSprites); } catch (eReferenceSprites) {}
      }
      try { await generateVideoImagesFast(id, p, status, urls); }
      catch (eFast) { if (status) status.textContent = '⚠️ Quelques images sont indisponibles.'; }
      videoImgsBusy = false;
      videoWakeSync();
      if (status) status.classList.add('hidden');
      if (videoViewer.project && videoViewer.project.id === id) {
        paintVideoPoster();
        renderVideoScenes();
      }
      var fastMade = 0;
      for (var fm = 0; fm < p.scenes.length; fm++) { if (urls[fm]) fastMade++; }
      toast(fastMade >= p.scenes.length ? '⚡ Images rapides prêtes !' : '⚡ ' + fastMade + '/' + p.scenes.length + ' images rapides — les autres pourront être régénérées.');
      return;
    }
    /* le personnage d abord : c est lui qui donne le ton de la video */
    await generateVideoSprites(id, status, forceSprites);
    var missing = [];
    for (var i = 0; i < p.scenes.length; i++) { if (!urls[i]) missing.push(i); }
    var done = 0;
    var total = missing.length;
    if (status && total > 0) { status.classList.remove('hidden'); status.textContent = '🎨 0/' + total + ' images prêtes… (garde l app ouverte \u2014 chaque image apparait des qu elle est prete)'; }
    var jobs = missing.map(function (i) {
      return I.generateImage(buildVideoImagePrompt(p, i), { seed: videoSeed(p, i, 0), width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'turbo' }).then(function (res) {
        done++;
        urls[i] = res.objectUrl || res.url;
        persistVideoImages(id, null, res.url, i);
        if (videoViewer.project && videoViewer.project.id === id) {
          videoViewer.images[i] = videoApi().loadImages([urls[i]])[0];
          paintVideoPoster();
          renderVideoScenes();
        }
        if (status) status.textContent = '🎨 ' + done + '/' + total + ' images prêtes…';
      }).catch(function (eImg) { done++; /* scène sans image : fond coloré élégant */ });
    });
    await Promise.all(jobs);
    var stillMissing = [];
    for (var m2 = 0; m2 < p.scenes.length; m2++) { if (!urls[m2]) stillMissing.push(m2); }
    if (stillMissing.length) {
      if (status) status.textContent = '🎨 Deuxième passe pour ' + stillMissing.length + ' image(s)…';
      for (var m3 = 0; m3 < stillMissing.length; m3++) {
        var i2 = stillMissing[m3];
        try {
          var res2 = await I.generateImage(buildVideoImagePrompt(p, i2), { seed: videoSeed(p, i2, 0), width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'turbo' });
          urls[i2] = res2.objectUrl || res2.url;
          persistVideoImages(id, null, res2.url, i2);
          if (videoViewer.project && videoViewer.project.id === id) {
            videoViewer.images[i2] = videoApi().loadImages([urls[i2]])[0];
            paintVideoPoster();
            renderVideoScenes();
          }
        } catch (eImg2) { /* scène sans image : décor dessiné */ }
      }
    }
    var stillMissing3 = [];
    for (var m5 = 0; m5 < p.scenes.length; m5++) { if (!urls[m5]) stillMissing3.push(m5); }
    if (stillMissing3.length) {
      await new Promise(function (r3) { setTimeout(r3, 20000); });
      if (status) { status.classList.remove('hidden'); status.textContent = '🎨 Dernière passe pour ' + stillMissing3.length + ' image(s)…'; }
      for (var m6 = 0; m6 < stillMissing3.length; m6++) {
        var i3 = stillMissing3[m6];
        try {
          var res3 = await I.generateImage(buildVideoImagePrompt(p, i3), { seed: videoSeed(p, i3, 0), width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'flux' });
          urls[i3] = res3.objectUrl || res3.url;
          persistVideoImages(id, null, res3.url, i3);
          if (videoViewer.project && videoViewer.project.id === id) {
            videoViewer.images[i3] = videoApi().loadImages([urls[i3]])[0];
            paintVideoPoster();
            renderVideoScenes();
          }
        } catch (eImg3) { /* scène sans image : décor dessiné */ }
      }
    }
    var motionUrls = motionCache[id] || (motionCache[id] = seedMotionUrls(p));
    var motion2Urls = motion2Cache[id] || (motion2Cache[id] = seedMotion2Urls(p));
    for (var mp = 1; mp <= 2; mp++) {
      var mUrls = mp === 1 ? motionUrls : motion2Urls;
      var mTodo = [];
      for (var m7 = 0; m7 < p.scenes.length; m7++) { if (!mUrls[m7] && urls[m7]) mTodo.push(m7); }
      if (!mTodo.length) continue;
      if (status) { status.classList.remove('hidden'); status.textContent = '🎞️ Animation ' + mp + '/2 — ' + mTodo.length + ' plan(s)…'; }
      for (var m8 = 0; m8 < mTodo.length; m8++) {
        var i4 = mTodo[m8];
        try {
          var res4 = await I.generateImage(buildVideoImagePrompt(p, i4, mp), { seed: videoSeed(p, i4, mp), width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'flux' });
          mUrls[i4] = res4.objectUrl || res4.url;
          if (mp === 1) persistVideoMotion(id, res4.url, i4); else persistVideoMotion2(id, res4.url, i4);
          if (videoViewer.project && videoViewer.project.id === id) {
            var mArr = mp === 1 ? videoViewer.motionImages : videoViewer.motion2Images;
            if (!Array.isArray(mArr)) mArr = [];
            while (mArr.length < p.scenes.length) mArr.push(null);
            mArr[i4] = videoApi().loadImages([mUrls[i4]])[0];
            if (mp === 1) videoViewer.motionImages = mArr; else videoViewer.motion2Images = mArr;
            if (videoApi() && typeof videoApi().setMotionImages === 'function') videoApi().setMotionImages(videoViewer.motionImages || []);
            if (videoApi() && typeof videoApi().setMotionImages2 === 'function') videoApi().setMotionImages2(videoViewer.motion2Images || []);
            paintVideoPoster();
            renderVideoScenes();
          }
        } catch (eImg4) { /* plan manquant : le plan precedent reste en place */ }
      }
    }
    videoImgsBusy = false;
    videoWakeSync();
    if (status) status.classList.add('hidden');
    if (videoViewer.project && videoViewer.project.id === id) {
      paintVideoPoster();
      renderVideoScenes();
    }
    var made2 = 0;
    for (var m4 = 0; m4 < p.scenes.length; m4++) { if (urls[m4]) made2++; }
    if (made2 >= p.scenes.length) toast('🎨 Images prêtes !');
    else toast('🎨 ' + made2 + '/' + p.scenes.length + ' images prêtes — relance une fois pour les manquantes.');
  }

  async function regenerateVideoSceneImage(sceneIdx) {
    var p = videoViewer.project;
    if (!p) return;
    if (!I || typeof I.generateImage !== 'function') { toast('⚠️ Génération d images indisponible ici.'); return; }
    if (videoImgsBusy) { toast('⏳ Des images sont déjà en cours — patiente un instant.'); return; }
    videoImgsBusy = true;
    videoWakeSync();
    try {
    var status = $('video-status');
    if (status) { status.classList.remove('hidden'); status.textContent = '🎨 Nouvelle image pour la scène ' + (sceneIdx + 1) + '… (~15 s)'; }
    var urls = videoCache[p.id] || (videoCache[p.id] = p.scenes.map(function () { return null; }));
    try {
      var res = await I.generateImage(buildVideoImagePrompt(p, sceneIdx), { seed: videoSeed(p, sceneIdx, 0, 1), width: 720, height: 1280, maxSide: 1280, spacingMs: 6000, model: 'turbo' });
      urls[sceneIdx] = res.objectUrl || res.url;
      persistVideoImages(p.id, null, res.url, sceneIdx);
      if (videoViewer.project && videoViewer.project.id === p.id) {
        videoViewer.images[sceneIdx] = videoApi().loadImages([urls[sceneIdx]])[0];
        paintVideoPoster();
        renderVideoScenes();
      }
      toast('🎨 Image régénérée !');
    } catch (eImg) { toast('⚠️ Image ratée — réessaie dans ~15 s.'); }
    } catch (eRegen) {
      toast('⚠️ Régénération interrompue — réessaie dans ~15 s.');
    } finally {
      videoImgsBusy = false;
      videoWakeSync();
      if (status) status.classList.add('hidden');
    }
  }

  function openVideoViewer(id) {
    var p = videoById(id);
    if (!p) return;
    stopVideoPlay();
    videoViewer.project = p;
    videoImgsOn = p.aiBackgrounds === true;
    var imgsToggle = $('btn-video-imgs');
    if (imgsToggle) {
      imgsToggle.classList.toggle('chip--selected', videoImgsOn);
      imgsToggle.textContent = videoImgsOn ? '🎨 Décors IA : activés' : '🎨 Décors IA : optionnels';
    }
    var animationToggle = $('btn-video-animation');
    if (animationToggle) {
      var animationOn = p.animationIA === true;
      animationToggle.classList.toggle('chip--selected', animationOn);
      animationToggle.textContent = animationOn ? '🎞️ Mouvements IA : activés' : '🎞️ Mouvements IA : désactivés';
    }
    var urls = videoCache[id] || (videoCache[id] = seedVideoUrls(p));
    var V = videoApi();
    videoViewer.images = V ? V.loadImages(urls) : [];
    videoViewer.motionImages = V ? V.loadImages(motionCache[id] || (motionCache[id] = seedMotionUrls(p))) : [];
    if (V && typeof V.setMotionImages === 'function') V.setMotionImages(videoViewer.motionImages);
    videoViewer.motion2Images = V ? V.loadImages(motion2Cache[id] || (motion2Cache[id] = seedMotion2Urls(p))) : [];
    videoViewer.spriteImages = V ? V.loadImages(spriteCache[id] || (spriteCache[id] = seedSpriteUrls(p))) : [];
    videoViewer.companionSpriteImages = V ? V.loadImages(companionSpriteCache[id] || (companionSpriteCache[id] = seedCompanionSpriteUrls(p))) : [];
    if (V && typeof V.setHeroKey === 'function') V.setHeroKey((p && p.hero) || 'garcon');
    if (V && typeof V.setArtKey === 'function') V.setArtKey((p && p.art) || 'manga');
    if (V && typeof V.setCharacterSprites === 'function') V.setCharacterSprites(videoViewer.spriteImages);
    if (V && typeof V.setCompanionSprites === 'function') V.setCompanionSprites(videoViewer.companionSpriteImages);
    if (V && typeof V.setMotionImages2 === 'function') V.setMotionImages2(videoViewer.motion2Images);
    if (!projectHasDialogue(p)) { try { preloadSceneAudio(p); } catch (ePsa) { } }
    if (V && typeof V.whenLoaded === 'function') V.whenLoaded(videoViewer.images).then(function () { paintVideoPoster(); });
    if (p.aiBackgrounds && !videoImgsBusy) {
      var missKick = false;
      for (var kk = 0; kk < urls.length; kk++) { if (!urls[kk]) { missKick = true; break; } }
      if (!missKick && p.art === 'salade2fruit') {
        missKick = videoSpritesMissing(videoViewer.spriteImages, p, false) || videoSpritesMissing(videoViewer.companionSpriteImages, p, true);
      }
      if (missKick) generateVideoImages(id);
    }
    renderVideoViewer();
    var box = $('video-viewer');
    try { if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (eScr) {}
  }

  function videoTitleOptionsOf(p) {
    if (p && Array.isArray(p.titleOptions) && p.titleOptions.length) return p.titleOptions;
    return [String((p && (p.title || p.topic)) || 'Histoire Prism')];
  }
  function videoPublishKit(p) {
    var options = videoTitleOptionsOf(p);
    var html = '<div class="video-publish-kit"><div class="video-kit-head"><strong>📣 Kit de publication</strong><span>Vérifie les faits avant de publier</span></div>';
    html += '<div class="video-kit-label">Titres — clique pour les utiliser</div><div class="video-title-options">';
    for (var i = 0; i < options.length; i++) {
      html += '<button type="button" class="video-title-option' + (options[i] === p.title ? ' video-title-option--on' : '') + '" data-vact="use-title" data-title-index="' + i + '">' + H.escapeHtml(options[i]) + '</button>';
    }
    html += '</div><div class="video-kit-label">Légende</div><div class="video-caption">' + H.escapeHtml(p.caption || '') + '</div>';
    html += '<div class="video-kit-label">Hashtags</div><div class="video-tags">' + H.escapeHtml((p.hashtags || []).join(' ')) + '</div>';
    html += '<div class="video-kit-checklist">✅ Hook immédiat · ✓ Sous-titres karaoké · ✓ Appel à l’action · ✓ Hashtags pertinents · ✓ Export CapCut</div>';
    html += '<div class="video-capcut-guide"><strong>Export CapCut direct :</strong> télécharge la vidéo MP4 ou WebM, puis importe-la dans CapCut. Les titres, la légende et les hashtags sont prêts ci-dessus.</div>';
    html += '<div class="video-kit-actions"><button class="chip" type="button" data-vact="copy">📋 Copier le kit</button><button class="chip" type="button" data-vact="copy-tags"># Copier les hashtags</button></div></div>';
    return html;
  }
  function renderVideoViewer() {
    var box = $('video-viewer');
    var p = videoViewer.project;
    if (!box || !p) return;
    box.classList.remove('hidden');
    box.innerHTML =
      '<div class="video-stage"><canvas id="video-canvas" width="720" height="1280" role="img" aria-label="Aperçu de la vidéo"></canvas></div>' +
      '<div class="fiche-card-actions">' +
      '<button class="chip" type="button" data-vact="play" id="btn-video-play">▶️ Aperçu</button>' +
      '<button class="btn-primary video-capcut-export" type="button" data-vact="export-capcut">🎬 Exporter pour CapCut</button>' +
      '<button class="chip" type="button" data-vact="export">⬇️ Enregistrer / Partager</button>' +
      '<button class="chip" type="button" data-vact="remix-salade">✨ Refaire en Salade2fruit</button>' +
      '<button class="chip" type="button" data-vact="next-part">➡️ Partie suivante</button>' +
      '<button class="chip" type="button" data-vact="copy">📋 Légende + hashtags</button>' +
      '<button class="chip" type="button" data-vact="close">✖ Fermer</button>' +
      '</div>' +
      '<div id="video-scenes" class="video-scenes"></div>' +
      videoPublishKit(p);
    renderVideoScenes();
    paintVideoPoster();
  }

  function renderVideoScenes() {
    var box = $('video-scenes');
    var p = videoViewer.project;
    if (!box || !p) return;
    var urls = videoCache[p.id] || [];
    var html = '';
    for (var i = 0; i < p.scenes.length; i++) {
      var mUrlsA = motionCache[p.id] || [];
      var mUrlsB = motion2Cache[p.id] || [];
      var has = p.aiBackgrounds && urls[i] ? ((mUrlsA[i] || mUrlsB[i]) ? '🎞️ scène animée · décor IA' : '✅ décor IA') : '🎭 dialogue animé';
      var dialogueHtml = '';
      var sceneDialogue = Array.isArray(p.scenes[i].dialogue) ? p.scenes[i].dialogue : [];
      for (var di = 0; di < sceneDialogue.length; di++) {
        var line = sceneDialogue[di] || {};
        dialogueHtml += '<div class="video-scene-say"><strong>' + H.escapeHtml(line.name || (line.speaker === 'companion' ? 'Compagnon' : 'Héros')) + '</strong> ' + H.escapeHtml(line.text || line.say || '') + '</div>';
      }
      if (!dialogueHtml) dialogueHtml = '<div class="video-scene-say">' + H.escapeHtml(p.scenes[i].say) + '</div>';
      html += '<div class="video-scene"><div class="video-scene-head"><span class="video-scene-num">Scène ' + (i + 1) + '</span><span class="video-scene-img">' + has + '</span>' +
        (p.aiBackgrounds && !urls[i] ? '<button class="chip video-scene-regen" type="button" data-vact="regen-img" data-scene="' + i + '" aria-label="Régénérer le décor de cette scène">🎨</button>' : '') + '</div>' +
        '<div class="video-scene-text">' + H.escapeHtml(p.scenes[i].text) + '</div>' + dialogueHtml + '</div>';
    }
    box.innerHTML = html;
  }

  function paintVideoPoster() {
    var V = videoApi();
    var canvas = $('video-canvas');
    var p = videoViewer.project;
    if (!V || !canvas || !p || videoViewer.playing) return;
    var ctx = canvas.getContext('2d');
    if (typeof V.setMotionImages === 'function') V.setMotionImages(videoViewer.motionImages || []);
    if (typeof V.setMotionImages2 === 'function') V.setMotionImages2(videoViewer.motion2Images || []);
    if (typeof V.setCharacterSprites === 'function') V.setCharacterSprites(videoViewer.spriteImages || []);
    if (typeof V.setCompanionSprites === 'function') V.setCompanionSprites(videoViewer.companionSpriteImages || []);
    if (typeof V.setHeroKey === 'function') V.setHeroKey((videoViewer.project && videoViewer.project.hero) || 'garcon');
    if (typeof V.setArtKey === 'function') V.setArtKey((videoViewer.project && videoViewer.project.art) || 'manga');
    V.drawFrame(ctx, p, 1, videoViewer.images);
  }

  function paintPlayBtn() {
    var btn = $('btn-video-play');
    if (btn) btn.textContent = videoViewer.playing ? '⏸ Stop' : '▶️ Aperçu';
  }

  function stopVideoPlay() {
    stopDialogueVoice();
    videoViewer.voiceToken = (videoViewer.voiceToken || 0) + 1;
    videoViewer.sceneVoiceToken = (videoViewer.sceneVoiceToken || 0) + 1;
    if (videoViewer.voiceTimer) { clearTimeout(videoViewer.voiceTimer); videoViewer.voiceTimer = null; }
    if (videoViewer.stopFn) { try { videoViewer.stopFn(); } catch (eStop) {} }
    videoViewer.stopFn = null;
    videoViewer.playing = false;
    videoViewer.audioReady = false;
    if (videoViewer.audio) { try { videoViewer.audio.pause(); } catch (eAu2) {} videoViewer.audio = null; }
    if (videoViewer.sceneAudio) { try { videoViewer.sceneAudio.pause(); } catch (eSa) {} videoViewer.sceneAudio = null; }
    stopSoundtrack();
    videoWakeSync();
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eSp) {}
    paintPlayBtn();
  }

  var VIDEO_VOICE_PROFILES = {
    narrateur: { ai: 'fable', instruction: 'narrateur français chaleureux, naturel et expressif', googleSpeed: 1.0, googlePitch: 1.0, rate: 0.98, pitch: 1.0, volume: 1 },
    hero: { ai: 'onyx', instruction: 'voix masculine française dynamique et captivante', googleSpeed: 1.02, googlePitch: 1.02, rate: 1.02, pitch: 1.03, volume: 1 },
    mystere: { ai: 'echo', instruction: 'voix française profonde, retenue et mystérieuse', googleSpeed: 0.96, googlePitch: 0.96, rate: 0.94, pitch: 0.96, volume: 0.95 },
    science: { ai: 'shimmer', instruction: 'voix française claire, pédagogique et naturelle', googleSpeed: 1.0, googlePitch: 1.0, rate: 1.0, pitch: 1.0, volume: 1 }
  };
  function currentVideoVoiceProfile() {
    var key = 'narrateur';
    try {
      var sel = document.getElementById('video-voice-profile');
      if (sel && VIDEO_VOICE_PROFILES[sel.value]) key = sel.value;
      else {
        var saved = localStorage.getItem('prism-video-voice-profile');
        if (VIDEO_VOICE_PROFILES[saved]) key = saved;
      }
    } catch (eProfile) {}
    return key;
  }
  function videoVoiceProfile() { return VIDEO_VOICE_PROFILES[currentVideoVoiceProfile()] || VIDEO_VOICE_PROFILES.narrateur; }
  var VIDEO_SPEAKER_PROFILES = {
    hero: { ai: 'onyx', instruction: 'voix masculine française dynamique et captivante', googleSpeed: 1.02, googlePitch: 1.03, rate: 1.02, pitch: 1.04, volume: 1 },
    companion: { ai: 'nova', instruction: 'voix française douce, naturelle et émotionnelle', googleSpeed: 0.98, googlePitch: 0.96, rate: 0.96, pitch: 0.96, volume: 0.96 }
  };
  function videoCastForProfile(project) {
    if (project && Array.isArray(project.cast) && project.cast.length >= 2) return project.cast;
    if (project && project.hero && typeof VS !== 'undefined' && VS && typeof VS.castForHero === 'function') return VS.castForHero(project.hero);
    return null;
  }
  function videoInferGender(value) {
    var text = String(value || '').toLowerCase();
    if (/une femme|femme adulte|f[ée]minin/.test(text)) return 'feminin';
    if (/un homme|homme adulte|masculin/.test(text)) return 'masculin';
    return '';
  }
  function videoActorGender(item, actor, heroKey, speaker, project) {
    if (item && item.gender && item.gender !== 'neutre') return item.gender;
    if (actor && actor.gender && actor.gender !== 'neutre') return actor.gender;
    if (heroKey && typeof VS !== 'undefined' && VS && typeof VS.genderForCharacter === 'function') {
      var known = VS.genderForCharacter(heroKey);
      if (known && known !== 'neutre') return known;
    }
    var description = (item && (item.character || item.description)) || (actor && actor.character) || (speaker === 'hero' && project && project.character);
    return videoInferGender(description);
  }
  function videoLineGender(line, speaker, project) {
    var cast = videoCastForProfile(project);
    var actor = cast && cast[speaker === 'companion' ? 1 : 0];
    if (line && line.name && cast) {
      for (var i = 0; i < cast.length; i++) if (cast[i] && cast[i].name === line.name) actor = cast[i];
    }
    var key = (line && (line.hero || line.characterKey)) || (actor && actor.hero) || (speaker === 'hero' && project && project.hero);
    return videoActorGender(line, actor, key, speaker, project);
  }
  function videoSpeakerProfile(speaker, line, project) {
    var base = videoVoiceProfile();
    var gender = videoLineGender(line, speaker, project) || (speaker === 'companion' ? 'feminin' : 'masculin');
    var feminine = String(gender).toLowerCase().indexOf('fem') === 0 || gender === 'female' || gender === 'woman';
    var preset = VIDEO_SPEAKER_PROFILES[speaker] || VIDEO_SPEAKER_PROFILES.hero;
    var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
    var ai = voiceApi && typeof voiceApi.voiceForCharacter === 'function'
      ? voiceApi.voiceForCharacter(gender, speaker)
      : (gender === 'neutre' ? preset.ai : (feminine ? (speaker === 'companion' ? 'shimmer' : 'nova') : (speaker === 'companion' ? 'echo' : 'onyx')));
    return {
      ai: ai,
      instruction: (feminine ? 'voix féminine' : 'voix masculine') + ' française naturelle, expressive et adaptée au personnage',
      googleSpeed: (base.googleSpeed || 1) + (speaker === 'companion' ? -0.02 : 0),
      googlePitch: (base.googlePitch || 1) + (feminine ? 0.02 : -0.02) + (speaker === 'companion' ? 0.01 : 0),
      rate: (base.rate || 1) + (speaker === 'companion' ? -0.01 : 0),
      pitch: (base.pitch || 1) + (feminine ? 0.02 : -0.02),
      volume: base.volume || 1
    };
  }
  function videoNarrationProfile(project) {
    var base = videoVoiceProfile();
    var gender = videoLineGender({ hero: project && project.hero }, 'hero', project);
    if (!gender || gender === 'neutre') return base;
    var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
    var feminine = String(gender).toLowerCase().indexOf('fem') === 0 || gender === 'female' || gender === 'woman';
    return Object.assign({}, base, {
      ai: voiceApi && typeof voiceApi.voiceForCharacter === 'function' ? voiceApi.voiceForCharacter(gender, 'hero') : (feminine ? 'nova' : 'onyx'),
      instruction: (feminine ? 'voix féminine' : 'voix masculine') + ' française naturelle et expressive'
    });
  }
  function videoDialogueLines(s, project) {
    var source = s && Array.isArray(s.dialogue) ? s.dialogue : [];
    var cast = videoCastForProfile(project);
    var out = [];
    for (var i = 0; i < source.length && out.length < 3; i++) {
      var item = typeof source[i] === 'string' ? { text: source[i] } : (source[i] || {});
      var text = String(item.text || item.say || item.line || '').trim();
      if (!text) continue;
      var speaker = item.speaker === 'companion' || item.speaker === 'second' ? 'companion' : 'hero';
      var actor = cast && cast[speaker === 'companion' ? 1 : 0];
      if (item.name && cast) {
        for (var c = 0; c < cast.length; c++) if (cast[c] && cast[c].name === item.name) actor = cast[c];
      }
      var heroKey = item.hero || item.characterKey || (actor && actor.hero) || (speaker === 'hero' && project && project.hero) || '';
      var gender = videoActorGender(item, actor, heroKey, speaker, project);
      out.push({ speaker: speaker, name: item.name || (actor && actor.name) || (speaker === 'companion' ? 'Compagnon' : 'Héros'), text: text, delivery: item.delivery || (s && s.delivery) || null, hero: heroKey, gender: gender });
    }
    if (!out.length && s && s.say) {
      var heroActor = cast && cast[0];
      out.push({ speaker: 'hero', name: (heroActor && heroActor.name) || 'Héros', text: String(s.say), delivery: (s && s.delivery) || null, hero: (heroActor && heroActor.hero) || (project && project.hero) || '', gender: videoActorGender({}, heroActor, (heroActor && heroActor.hero) || (project && project.hero), 'hero', project) });
    }
    return out;
  }
  function projectHasDialogue(p) {
    if (!p || !Array.isArray(p.scenes)) return false;
    for (var i = 0; i < p.scenes.length; i++) if (videoDialogueLines(p.scenes[i], p).length > 1) return true;
    return false;
  }
  function videoSceneProsody(s) {
    var text = String((s && s.say) || '');
    var beat = String((s && s.beat) || '').toLowerCase();
    var delivery = (s && s.delivery) || {};
    var speed = 0;
    var pitch = 0;
    var pauseAfter = Number(delivery.pauseAfter) || 0;
    if (beat === 'hook') { speed += 0.04; pitch += 0.01; }
    else if (beat === 'twist' || beat === 'reversal') { speed -= 0.02; pitch += 0.03; }
    else if (beat === 'climax') { speed += 0.02; pitch += 0.02; }
    else if (beat === 'resolution' || beat === 'verification') { speed -= 0.01; pitch -= 0.01; }
    else if (beat === 'cliffhanger') { speed -= 0.02; pitch += 0.03; }
    else if (beat === 'choix') { speed -= 0.01; pitch += 0.02; }
    if (/!|incroyable|record|victoire|danse|musique/i.test(text)) { speed += 0.02; pitch += 0.02; }
    if (/\?|pourquoi|comment/i.test(text)) pitch += 0.03;
    if (/peur|noir|ombre|danger|monstre|silence/i.test(text)) { speed -= 0.02; pitch -= 0.02; }
    return { speed: speed, pitch: pitch, pauseAfter: pauseAfter };
  }
  function videoDialogueProsody(line) {
    var text = String((line && line.text) || '');
    var speed = 0;
    var pitch = 0;
    if (/\?/.test(text)) pitch += 0.03;
    if (/!/.test(text)) { speed += 0.02; pitch += 0.02; }
    if (/[…]/.test(text) || /\.\.\./.test(text)) speed -= 0.03;
    if (/[,;:—]/.test(text)) speed -= 0.01;
    if (line && line.speaker === 'companion') speed -= 0.01;
    if (/vérité|mensonge|trahison|amour|peur|colère|victoire|danse|passion/i.test(text)) { speed += 0.02; pitch += 0.025; }
    if (/ne dis rien|tu m’as menti|la vérité/i.test(text)) { speed -= 0.025; pitch += 0.02; }
    var tone = String((line && line.delivery && line.delivery.tone) || '').toLowerCase();
    if (tone === 'force') { speed += 0.03; pitch += 0.02; }
    else if (tone === 'suspense' || tone === 'question') { speed -= 0.02; pitch += 0.02; }
    else if (tone === 'clarté') { speed -= 0.01; pitch -= 0.01; }
    return { speed: speed, pitch: pitch };
  }
  function fillVideoVoiceProfile() {
    var sel = document.getElementById('video-voice-profile');
    if (!sel) return;
    var key = 'narrateur';
    try {
      var saved = localStorage.getItem('prism-video-voice-profile');
      if (VIDEO_VOICE_PROFILES[saved]) key = saved;
    } catch (eProfileFill) {}
    sel.value = key;
  }

  /* Voix naturelle : on note chaque voix fr et on garde la meilleure (Nature, Online, Premium, Google...). */
  var VIDEO_VOICE_BONUS = [['Natural', 7], ['Nature', 7], ['Neural', 6], ['Microsoft', 3], ['Online', 6], ['Premium', 5], ['Enhanced', 4], ['Google', 3], ['Denise', 3], ['Thomas', 3], ['Audrey', 3], ['Am\u00e9lie', 3], ['Amelie', 3], ['Hortense', 3], ['Marie', 2], ['Paul', 2], ['Siri', 2], ['Charline', 4], ['Henri', 4], ['Eloise', 4], ['Vivienne', 4], ['Remy', 4], ['J\u00e9r\u00f4me', 3], ['Claude', 3], ['Google fran\u00e7ais', 5], ['Sage', 3], ['Coral', 3], ['Ash', 2]];
  function scoreVideoVoice(v) {
    var name = String(v && v.name ? v.name : '');
    var score = 0;
    for (var i = 0; i < VIDEO_VOICE_BONUS.length; i++) { if (name.indexOf(VIDEO_VOICE_BONUS[i][0]) !== -1) score += VIDEO_VOICE_BONUS[i][1]; }
    if (v && v.lang && String(v.lang).toLowerCase() === 'fr-fr') score += 2;
    if (v && v.localService) score -= 2; else score += 2;
    return score;
  }
  function videoVoiceGenderScore(v, gender) {
    if (!gender) return 0;
    var value = String((v && (v.gender || v.name)) || '').toLowerCase();
    var feminine = value.indexOf('fem') !== -1 || value.indexOf('female') !== -1 || /denise|audrey|amelie|amélie|hortense|marie|charline|eloise|élodie|vivienne|camille|sophie|laure|claire|stephanie|nora|nova|shimmer/.test(value);
    var masculine = value.indexOf('masc') !== -1 || (value.indexOf('male') !== -1 && value.indexOf('female') === -1) || /paul|henri|thomas|jerome|jérôme|remy|rémy|david|marc|antoine|pierre|louis|onyx|echo|fable/.test(value);
    if (String(gender).toLowerCase().indexOf('fem') === 0 || gender === 'female' || gender === 'woman') return feminine ? 12 : 0;
    if (String(gender).toLowerCase().indexOf('masc') === 0 || gender === 'male' || gender === 'man') return masculine ? 12 : 0;
    return 0;
  }
  function pickVideoVoice(gender) {
    var savedName = '';
    try { savedName = localStorage.getItem('prism-video-voice') || ''; } catch (eLs) {}
    var vs = [];
    try { vs = speechSynthesis.getVoices() || []; } catch (eGv) {}
    if (savedName) {
      for (var s = 0; s < vs.length; s++) {
        if (vs[s] && vs[s].name === savedName && (!gender || videoVoiceGenderScore(vs[s], gender) > 0)) return vs[s];
      }
    }
    var best = null;
    var bestScore = -1;
    for (var k = 0; k < vs.length; k++) {
      var v = vs[k];
      if (!v || !v.lang || String(v.lang).slice(0, 2) !== 'fr') continue;
      var sc = scoreVideoVoice(v) + videoVoiceGenderScore(v, gender);
      if (sc > bestScore) { best = v; bestScore = sc; }
    }
    if (best) return best;
    for (var m = 0; m < vs.length; m++) { if (vs[m] && vs[m].lang && String(vs[m].lang).slice(0, 2) === 'fr') return vs[m]; }
    return null;
  }
  function bestVideoVoice() { return pickVideoVoice(); }
  function fillVideoVoiceSelect() {
    var sel = document.getElementById('video-voice');
    if (!sel) return;
    var vs = [];
    try { vs = speechSynthesis.getVoices() || []; } catch (eGv2) {}
    var fr = [];
    var other = [];
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (!v || !v.name) continue;
      if (v.lang && String(v.lang).slice(0, 2) === 'fr') fr.push(v); else other.push(v);
    }
    var html = '<option value="">Voix IA automatiques selon le personnage (recommandée)</option>';
    for (var f = 0; f < fr.length; f++) html += '<option value="' + fr[f].name.replace(/"/g, '') + '">' + fr[f].name + ' \u2605</option>';
    if (!fr.length) { for (var o = 0; o < other.length; o++) html += '<option value="' + other[o].name.replace(/"/g, '') + '">' + other[o].name + '</option>'; }
    sel.innerHTML = html;
    var savedName2 = '';
    try { savedName2 = localStorage.getItem('prism-video-voice') || ''; } catch (eLs2) {}
    if (savedName2) {
      for (var s2 = 0; s2 < sel.options.length; s2++) { if (sel.options[s2].value === savedName2) { sel.selectedIndex = s2; break; } }
    }
  }
  if (typeof window !== 'undefined' && window.speechSynthesis && speechSynthesis.addEventListener) {
    try { speechSynthesis.addEventListener('voiceschanged', function () { fillVideoVoiceSelect(); }); } catch (eVC) {}
  }

  /* Prosodie : chaque phrase est dite avec son rythme et sa hauteur (questions plus aigues, exclamations plus vives). */
  function speakVideoLines(text) {
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
      var token = (videoViewer.voiceToken || 0) + 1;
      videoViewer.voiceToken = token;
      if (videoViewer.voiceTimer) { clearTimeout(videoViewer.voiceTimer); videoViewer.voiceTimer = null; }
      try { speechSynthesis.cancel(); } catch (eCancelLines) {}
      var narrationProject = videoViewer.project;
      var narrationGender = videoLineGender({ hero: narrationProject && narrationProject.hero }, 'hero', narrationProject);
      var v = pickVideoVoice(narrationGender);
      var profile = videoNarrationProfile(narrationProject);
      var prosody = videoSceneProsody({ say: text });
      var basePitch = profile.pitch + prosody.pitch;
      var chunks = String(text).match(/[^.!?\u2026]+[.!?\u2026]*/g) || [String(text)];
      var index = 0;
      function nextChunk() {
        if (token !== videoViewer.voiceToken) return;
        while (index < chunks.length && !chunks[index].trim()) index++;
        if (index >= chunks.length) { videoViewer.voiceTimer = null; return; }
        var k = index++;
        var txt = chunks[k].trim();
        var u = new SpeechSynthesisUtterance(txt);
        u.lang = 'fr-FR';
        var question = /\?\s*$/.test(txt);
        var shout = txt.indexOf('!') !== -1;
        var rate = profile.rate + prosody.speed + (shout ? 0.02 : 0) - (question ? 0.02 : 0);
        var pitch = question ? basePitch + 0.03 : (shout ? basePitch + 0.02 : basePitch);
        u.rate = Math.max(0.75, Math.min(1.35, Math.round(rate * 100) / 100));
        u.pitch = Math.max(0.5, Math.min(1.5, pitch));
        u.volume = profile.volume;
        if (v) u.voice = v;
        function afterChunk() {
          if (token !== videoViewer.voiceToken) return;
          var pause = /[.!?\u2026]/.test(txt) ? 160 : 70;
          pause += Math.min(180, (Number(prosody.pauseAfter) || 0) / 2);
          videoViewer.voiceTimer = setTimeout(nextChunk, pause);
        }
        u.onend = afterChunk;
        u.onerror = afterChunk;
        try { speechSynthesis.speak(u); } catch (eSpeakChunk) { afterChunk(); }
      }
      nextChunk();
    } catch (eLines) {}
  }
  function testVideoVoice() {
    var text = 'Salut, c est Prism ! Bienvenue dans une nouvelle histoire incroyable. Tu es pret ? Alors c est parti !';
    var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
    var testBtn = $('btn-video-voice-test');
    var restoreButton = function () {
      if (!testBtn) return;
      testBtn.disabled = false;
      testBtn.textContent = '🎧 Écouter un exemple';
    };
    if (testBtn) { testBtn.disabled = true; testBtn.textContent = '🎧 Lecture…'; }
    if (!voiceApi || typeof Audio === 'undefined') {
      speakVideoLines(text);
      restoreButton();
      return;
    }
    var profile = videoNarrationProfile(videoViewer.project);
    try {
      if (videoViewer.sceneAudio) videoViewer.sceneAudio.pause();
      var source = videoVoiceAudioSource(voiceApi, text, profile, {});
      var au = new Audio(source.url);
      au.playbackRate = source.rate;
      videoViewer.sceneAudio = au;
      au.onended = function () {
        if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null;
        restoreButton();
      };
      au.onerror = function () {
        if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null;
        restoreButton();
        speakVideoLines(text);
      };
      au.play().catch(function () { restoreButton(); speakVideoLines(text); });
    } catch (eTestVoice) {
      restoreButton();
      speakVideoLines(text);
    }
  }
  function speakSystemVideoScene(s) {
    if (!s || !window.speechSynthesis) return;
    try { speechSynthesis.cancel(); } catch (eCx) {}
    speakVideoLines(s.say);
  }
  function videoVoiceAudioSource(voiceApi, text, profile, prosody) {
    voiceApi = voiceApi || (typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null);
    if (!voiceApi) return null;
    var value = String(text || '').trim();
    if (!value) return null;
    profile = profile || {};
    var speed = Math.max(0.85, Math.min(1.2, (profile.googleSpeed || 1.04) + ((prosody && prosody.speed) || 0)));
    if (value.length <= 700 && typeof voiceApi.buildPollinationsAudioUrl === 'function') {
      return { url: voiceApi.buildPollinationsAudioUrl(value, { voice: profile.ai }), rate: speed };
    }
    if (value.length <= 200 && typeof voiceApi.buildDirectGoogleUrl === 'function') {
      return { url: voiceApi.buildDirectGoogleUrl(value, { lang: 'fr' }), rate: speed };
    }
    if (typeof voiceApi.buildGoogleUrl !== 'function') return null;
    return {
      url: voiceApi.buildGoogleUrl(value, {
        lang: 'fr',
        speed: speed,
        pitch: (profile.googlePitch || 0.96) + ((prosody && prosody.pitch) || 0)
      }),
      rate: 1
    };
  }
  function speakVideoSceneFallback(s) {
    if (!s || !videoVoiceOn) return;
    var sceneToken = videoViewer.sceneVoiceToken || 0;
    var project = videoViewer.project;
    var nativeStarted = false;
    var fallbackTimer = null;
    function clearFallbackTimer() {
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    }
    function isCurrentScene() {
      return sceneToken === (videoViewer.sceneVoiceToken || 0) && videoViewer.playing && videoViewer.project === project;
    }
    function systemFallback() {
      if (nativeStarted) return;
      nativeStarted = true;
      clearFallbackTimer();
      if (isCurrentScene()) speakSystemVideoScene(s);
    }
    if (typeof Audio !== 'function' || typeof fetch !== 'function') { systemFallback(); return; }
    fallbackTimer = setTimeout(systemFallback, 1800);
    fetchAudioForText(s.say, 1200, videoSceneProsody(s), videoNarrationProfile(project)).then(function (blob) {
      if (nativeStarted || !isCurrentScene()) return;
      clearFallbackTimer();
      if (!blob) { systemFallback(); return; }
      var url;
      try { url = URL.createObjectURL(blob); } catch (eFallbackUrl) { systemFallback(); return; }
      var au = new Audio(url);
      videoViewer.sceneAudio = au;
      videoViewer.audioReady = false;
      function cleanup() { try { URL.revokeObjectURL(url); } catch (eRevoke) {} }
      function audioFailed() {
        if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null;
        videoViewer.audioReady = false;
        cleanup();
        systemFallback();
      }
      au.onplaying = function () { if (videoViewer.sceneAudio === au) videoViewer.audioReady = true; };
      au.onended = function () { cleanup(); if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null; };
      au.onerror = audioFailed;
      au.play().catch(audioFailed);
    }).catch(function () { clearFallbackTimer(); systemFallback(); });
  }
  function playGoogleSceneAudio(i) {
    var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
    var p = videoViewer.project;
    var s = p && p.scenes ? p.scenes[i] : null;
    if (!voiceApi || !s || !s.say || typeof Audio === 'undefined') return false;
    var profile = videoNarrationProfile(p);
    var prosody = videoSceneProsody(s);
    try {
      if (videoViewer.sceneAudio) videoViewer.sceneAudio.pause();
      var source = videoVoiceAudioSource(voiceApi, s.say, profile, prosody);
      var au = new Audio(source.url);
      au.playbackRate = source.rate;
      videoViewer.sceneAudio = au;
      videoViewer.audioReady = false;
      au.onplaying = function () { videoViewer.audioReady = true; };
      au.onended = function () { if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null; };
      au.onerror = function () {
        if (videoViewer.sceneAudio === au) {
          videoViewer.sceneAudio = null;
          videoViewer.audioReady = false;
          speakVideoSceneFallback(s);
        }
      };
      au.play().catch(function () {
        if (videoViewer.sceneAudio === au) {
          videoViewer.sceneAudio = null;
          videoViewer.audioReady = false;
          speakVideoSceneFallback(s);
        }
      });
      return true;
    } catch (eGoogle) {
      return false;
    }
  }
  function stopDialogueVoice() {
    videoViewer.dialogueToken = (videoViewer.dialogueToken || 0) + 1;
    if (videoViewer.dialogueTimer) {
      clearTimeout(videoViewer.dialogueTimer);
      videoViewer.dialogueTimer = null;
    }
  }
  function speakDialogueLine(line, done, token) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { done(); return; }
    var profile = videoSpeakerProfile(line.speaker, line, videoViewer.project);
    var prosody = videoDialogueProsody(line);
    var utterance = new SpeechSynthesisUtterance(line.text);
    var voice = pickVideoVoice(line.gender || videoLineGender(line, line.speaker, videoViewer.project));
    utterance.lang = 'fr-FR';
    utterance.rate = Math.max(0.75, Math.min(1.35, profile.rate + prosody.speed));
    utterance.pitch = Math.max(0.5, Math.min(1.5, profile.pitch + prosody.pitch));
    utterance.volume = profile.volume;
    if (voice) utterance.voice = voice;
    utterance.onend = function () { if (token === videoViewer.dialogueToken) done(); };
    utterance.onerror = function () { if (token === videoViewer.dialogueToken) done(); };
    try { speechSynthesis.speak(utterance); } catch (eDialogueVoice) { done(); }
  }
  function playDialogueScene(i) {
    var p = videoViewer.project;
    var s = p && p.scenes ? p.scenes[i] : null;
    var lines = videoDialogueLines(s, p);
    if (lines.length < 2 || !videoVoiceOn) return false;
    var V = videoApi();
    var sceneMs = V && typeof V.sceneDuration === 'function' ? V.sceneDuration(p, i) : 4200;
    var timing = V && typeof V.dialogueTiming === 'function' ? V.dialogueTiming(p, s, 0, sceneMs) : null;
    var token = (videoViewer.dialogueToken || 0) + 1;
    videoViewer.dialogueToken = token;
    var index = 0;
    function next() {
      if (token !== videoViewer.dialogueToken || !videoViewer.playing) return;
      if (index >= lines.length) return;
      if (videoViewer.sceneAudio) { try { videoViewer.sceneAudio.pause(); } catch (ePauseDialogue) {} }
      try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eCancelDialogue) {}
      var line = lines[index++];
      var lineDuration = timing && timing.durations ? timing.durations[index - 1] : sceneMs / lines.length;
      var lineStartedAt = Date.now();
      var profile = videoSpeakerProfile(line.speaker, line, p);
      var lineProsody = videoDialogueProsody(line);
      var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
      var completed = false;
      var fallbackStarted = false;
      function done() {
        if (completed) return;
        completed = true;
        if (token === videoViewer.dialogueToken && videoViewer.playing) {
          var remaining = Math.max(90, lineDuration - (Date.now() - lineStartedAt));
          videoViewer.dialogueTimer = setTimeout(next, remaining);
        }
      }
      function fallback() {
        if (completed || fallbackStarted) return;
        fallbackStarted = true;
        var nativeStarted = false;
        var fallbackTimer = null;
        function clearFallbackTimer() {
          if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
        }
        function nativeFallback() {
          if (nativeStarted) return;
          nativeStarted = true;
          clearFallbackTimer();
          if (!completed && token === videoViewer.dialogueToken && videoViewer.playing) speakDialogueLine(line, done, token);
        }
        if (!voiceApi || typeof Audio !== 'function' || typeof fetch !== 'function') { nativeFallback(); return; }
        fallbackTimer = setTimeout(nativeFallback, Math.max(1200, Math.min(4000, lineDuration * 0.7)));
        fetchDialogueLineAudioBlob(line, p).then(function (blob) {
          if (completed || token !== videoViewer.dialogueToken || !videoViewer.playing || nativeStarted) return;
          clearFallbackTimer();
          if (!blob) { nativeFallback(); return; }
          var url;
          try { url = URL.createObjectURL(blob); } catch (eFallbackUrl) { nativeFallback(); return; }
          var audio = new Audio(url);
          videoViewer.sceneAudio = audio;
          function cleanup() { try { URL.revokeObjectURL(url); } catch (eRevoke) {} }
          audio.onended = function () { cleanup(); done(); };
          audio.onerror = function () { cleanup(); nativeFallback(); };
          audio.play().catch(function () { cleanup(); nativeFallback(); });
        }).catch(function () { clearFallbackTimer(); nativeFallback(); });
      }
      if (voiceApi && typeof Audio === 'function') {
        try {
          var source = videoVoiceAudioSource(voiceApi, line.text, profile, lineProsody);
          var audio = new Audio(source.url);
          videoViewer.sceneAudio = audio;
          audio.playbackRate = source.rate;
          audio.onended = done;
          audio.onerror = fallback;
          audio.play().catch(fallback);
        } catch (eDialogueAudio) { fallback(); }
      } else fallback();
    }
    next();
    return true;
  }
  function speakVideoScene(i) {
    videoViewer.sceneVoiceToken = (videoViewer.sceneVoiceToken || 0) + 1;
    if (videoViewer.sceneAudio) { try { videoViewer.sceneAudio.pause(); } catch (eScenePause) {} videoViewer.sceneAudio = null; }
    try {
      if (!videoVoiceOn) return;
      if (videoViewer.audio && videoViewer.audioReady) return;
      var p = videoViewer.project;
      var s = p && p.scenes ? p.scenes[i] : null;
      if (!s) return;
      if (videoDialogueLines(s, p).length > 1 && playDialogueScene(i)) return;
      if (!s.say) return;
      if (playGoogleSceneAudio(i)) return;
      if (playSceneAudio(i)) return;
      speakVideoSceneFallback(s);
    } catch (eSpeak) {}
  }

  function highlightVideoScene(i) {
    var box = $('video-scenes');
    if (!box) return;
    var items = box.querySelectorAll('.video-scene');
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('video-scene--on', k === i);
  }

  function narrationText(p) {
    var parts = [];
    if (p && p.scenes) { for (var i = 0; i < p.scenes.length; i++) { if (p.scenes[i] && p.scenes[i].say) parts.push(p.scenes[i].say); } }
    return parts.join(' ');
  }
  var narrCache = {};
  async function loadNarrationAudio(p) {
    if (!p) return '';
    try {
      if (narrCache[p.id] && Date.now() - narrCache[p.id].ts < 600000) return narrCache[p.id].url;
      var blob = await fetchNarrationBlob(p);
      if (!blob) return '';
      var ou = URL.createObjectURL(blob);
      narrCache[p.id] = { url: ou, ts: Date.now() };
      return ou;
    } catch (eNarr) { return ''; }
  }
  async function fetchAudioForText(t, minSize, prosody, profileOverride, budgetMs) {
    if (!t || typeof fetch !== 'function') return null;
    var min = minSize || 2000;
    var voiceApi = typeof PrismVideoVoice !== 'undefined' ? PrismVideoVoice : null;
    var selectedProfile = profileOverride || videoVoiceProfile();
    var prosodyAdjust = prosody || {};
    var profileVoice = selectedProfile.ai;
    var startedAt = Date.now();
    var budget = Math.max(250, Number(budgetMs) || 10000);
    function remaining(max) {
      var left = budget - (Date.now() - startedAt);
      return left > 0 ? Math.max(1, Math.min(max, left)) : 0;
    }
    function within(task, max) {
      var left = remaining(max);
      if (!left) return Promise.resolve(null);
      return videoExportTimeout(Promise.resolve().then(task), left).catch(function () { return null; });
    }
    if (voiceApi && typeof voiceApi.fetchPollinationsAudio === 'function') {
      var aiTimeout = remaining(Math.min(4500, Math.max(1, Math.floor(budget * 0.45))));
      var aiBlob = aiTimeout ? await within(function () {
        return voiceApi.fetchPollinationsAudio(t, {
          voice: profileVoice,
          instruction: selectedProfile.instruction || '',
          prosody: prosodyAdjust,
          minSize: min,
          timeoutMs: 10000
        });
      }, aiTimeout) : null;
      if (aiBlob) return aiBlob;
    }
    if (profileOverride && voiceApi && typeof voiceApi.fetchDirectGoogleAudio === 'function' && String(t).trim().length <= 200) {
      var directTimeout = remaining(Math.min(2500, Math.max(1, Math.floor(budget * 0.25))));
      var directBlob = directTimeout ? await within(function () {
        return voiceApi.fetchDirectGoogleAudio(t, {
          lang: 'fr',
          minSize: Math.min(min, 800),
          timeoutMs: 3500
        });
      }, directTimeout) : null;
      if (directBlob) return directBlob;
    }
    if (voiceApi && typeof voiceApi.fetchGoogleAudio === 'function') {
      var googleTimeout = remaining(12000);
      var googleBlob = googleTimeout ? await within(function () {
        return voiceApi.fetchGoogleAudio(t, {
          lang: 'fr',
          speed: (selectedProfile.googleSpeed || 1.04) + (prosodyAdjust.speed || 0),
          pitch: (selectedProfile.googlePitch || 0.96) + (prosodyAdjust.pitch || 0),
          minSize: min,
          timeoutMs: 12000
        });
      }, googleTimeout) : null;
      if (googleBlob) return googleBlob;
    }
    return null;
  }
  async function fetchNarrationBlob(p) { return fetchAudioForText(narrationText(p), 2000, {}, videoNarrationProfile(p)); }
  async function fetchSceneAudioBlob(p, i) {
    var s = (p && p.scenes && p.scenes[i]) ? p.scenes[i] : null;
    return fetchAudioForText(s && s.say ? s.say : '', 1200, videoSceneProsody(s), videoNarrationProfile(p));
  }
  async function fetchDialogueLineAudioBlob(line, project) {
    if (!line || !line.text) return null;
    return fetchAudioForText(line.text, 1200, videoDialogueProsody(line), videoSpeakerProfile(line.speaker, line, project || videoViewer.project));
  }
  /* Voix PAR SCENE : chaque phrase est prechargee et jouee au bon moment, parfaitement synchro. */
  var sceneAudioCache = {};
  var sceneAudioPending = {};
  function resetVideoVoiceAudio() {
    var key;
    for (key in narrCache) {
      try { if (narrCache[key] && narrCache[key].url) URL.revokeObjectURL(narrCache[key].url); } catch (eRevoke) {}
    }
    for (key in sceneAudioCache) {
      var arr = sceneAudioCache[key] || [];
      for (var i = 0; i < arr.length; i++) {
        try { if (arr[i] && arr[i].url) URL.revokeObjectURL(arr[i].url); } catch (eRevoke2) {}
      }
    }
    narrCache = {};
    sceneAudioCache = {};
    sceneAudioPending = {};
  }
  async function preloadSceneAudio(p) {
    if (!p || !p.scenes || typeof fetch !== 'function') return;
    var arr = sceneAudioCache[p.id] || (sceneAudioCache[p.id] = []);
    var limit = Math.min(p.scenes.length, 2);
    var jobs = [];
    for (var i = 0; i < limit; i++) {
      (function (idx) {
        var pendingKey = p.id + ':' + idx;
        if ((arr[idx] && Date.now() - arr[idx].ts < 3600000) || sceneAudioPending[pendingKey]) return;
        var job = fetchSceneAudioBlob(p, idx).then(function (blob) {
          if (blob && blob.size > 1200) arr[idx] = { url: URL.createObjectURL(blob), blob: blob, ts: Date.now() };
        }).catch(function () {}).then(function () {
          delete sceneAudioPending[pendingKey];
        });
        sceneAudioPending[pendingKey] = job;
        jobs.push(job);
      })(i);
    }
    await Promise.all(jobs);
  }
  function playSceneAudio(i) {
    var p = videoViewer.project;
    var arr = p ? sceneAudioCache[p.id] : null;
    if (!arr || !arr[i] || !arr[i].url) return false;
    try { if (videoViewer.sceneAudio) videoViewer.sceneAudio.pause(); } catch (ePs) { }
    try {
      var au = new Audio(arr[i].url);
      videoViewer.sceneAudio = au;
      videoViewer.audioReady = false;
      au.onplaying = function () { videoViewer.audioReady = true; };
      au.onended = function () { if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null; };
      try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eCx2) { }
      au.play().catch(function () {
        if (videoViewer.sceneAudio === au) videoViewer.sceneAudio = null;
        videoViewer.audioReady = false;
      });
      return true;
    } catch (eAu3) { return false; }
  }

  async function buildSoundtrack(p) {
    var Vv = videoApi();
    var OAC = (typeof window !== 'undefined') ? (window.OfflineAudioContext || window.webkitOfflineAudioContext) : null;
    if (!Vv || !OAC || !p || !p.scenes || !p.scenes.length) return null;
    var sceneSec = (Vv.SCENE_MS || 4200) / 1000;
    var totalSec = typeof Vv.totalDuration === 'function' ? Vv.totalDuration(p) / 1000 : p.scenes.length * sceneSec;
    if (totalSec <= 0) return null;
    var sr = 44100;
    try {
      var off = new OAC(2, Math.ceil(totalSec * sr), sr);
      var master = off.createGain();
      var dialogueMix = projectHasDialogue(p);
      master.gain.value = dialogueMix ? 0.38 : 1;
      master.connect(off.destination);
      var o1 = off.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = 55;
      var o2 = off.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = 82.5;
      var df = off.createBiquadFilter();
      df.type = 'lowpass';
      df.frequency.value = 220;
      var dg = off.createGain();
      dg.gain.value = dialogueMix ? 0.025 : 0.05;
      o1.connect(df);
      o2.connect(df);
      df.connect(dg);
      dg.connect(master);
      o1.start(0);
      o2.start(0);
      o1.stop(totalSec);
      o2.stop(totalSec);
      var noise = off.createBuffer(1, Math.ceil(0.3 * sr), sr);
      var nd = noise.getChannelData(0);
      for (var n = 0; n < nd.length; n++) nd[n] = (Math.random() * 2 - 1) * Math.pow(1 - n / nd.length, 2);
      for (var s2 = 1; s2 < p.scenes.length; s2++) {
        var at = typeof Vv.sceneStart === 'function' ? Vv.sceneStart(p, s2) / 1000 : s2 * sceneSec;
        var src = off.createBufferSource();
        src.buffer = noise;
        var bf = off.createBiquadFilter();
        bf.type = 'bandpass';
        bf.frequency.setValueAtTime(900, at);
        bf.frequency.exponentialRampToValueAtTime(180, at + 0.28);
        var g2 = off.createGain();
        g2.gain.setValueAtTime(dialogueMix ? 0.10 : 0.30, at);
        g2.gain.exponentialRampToValueAtTime(0.001, at + 0.30);
        src.connect(bf);
        bf.connect(g2);
        g2.connect(master);
        src.start(at);
      }
      for (var k3 = 0; k3 * 2.1 < totalSec; k3++) {
        var at2 = k3 * 2.1;
        var ko = off.createOscillator();
        ko.type = 'sine';
        ko.frequency.setValueAtTime(72, at2);
        ko.frequency.exponentialRampToValueAtTime(40, at2 + 0.12);
        var kg = off.createGain();
        kg.gain.setValueAtTime(dialogueMix ? 0.045 : 0.12, at2);
        kg.gain.exponentialRampToValueAtTime(0.001, at2 + 0.16);
        ko.connect(kg);
        kg.connect(master);
        ko.start(at2);
        ko.stop(at2 + 0.2);
      }
      var rendered = await off.startRendering();
      return rendered || null;
    } catch (eSnd) { return null; }
  }
  var soundCtx = null;
  function playSoundtrack(p) {
    stopSoundtrack();
    var ACx2 = window.AudioContext || window.webkitAudioContext;
    if (!ACx2) return;
    try {
      if (!soundCtx) soundCtx = new ACx2();
      if (soundCtx.state === 'suspended' && soundCtx.resume) soundCtx.resume().catch(function () {});
      buildSoundtrack(p).then(function (buf) {
        if (!buf || !videoViewer.playing || !videoViewer.project || videoViewer.project.id !== p.id) return;
        try {
          var src = soundCtx.createBufferSource();
          src.buffer = buf;
          src.connect(soundCtx.destination);
          src.start(0);
          videoViewer.soundSrc = src;
        } catch (eSnd2) {}
      });
    } catch (eSnd3) {}
  }
  function stopSoundtrack() {
    if (videoViewer.soundSrc) { try { videoViewer.soundSrc.stop(); } catch (eSt) {} videoViewer.soundSrc = null; }
  }

  function playVideoProject() {
    var V = videoApi();
    var canvas = $('video-canvas');
    var p = videoViewer.project;
    if (!V || !canvas || !p) return;
    if (videoViewer.playing) { stopVideoPlay(); return; }
    if (videoViewer.exporting) { toast('⏳ Export en cours — patiente…'); return; }
    videoViewer.playing = true;
    var anyImg = false;
    for (var ai = 0; ai < videoViewer.images.length; ai++) { if (videoViewer.images[ai]) { anyImg = true; break; } }
    if (p.aiBackgrounds && !anyImg) toast('\ud83c\udfa8 Images IA en cours de g\u00e9n\u00e9ration \u2014 relance l aper\u00e7u dans ~1 min pour la version compl\u00e8te.');
    videoWakeSync();
    paintPlayBtn();
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eSp) {}
    videoViewer.audioReady = false;
    if (typeof Audio === 'function') {
      var sceneReady = false;
      try { sceneReady = !!(sceneAudioCache[p.id] && sceneAudioCache[p.id][0]); } catch (eSc2) { }
      if (!sceneReady && !projectHasDialogue(p) && (!p.sceneDurations || !p.sceneDurations.length)) loadNarrationAudio(p).then(function (aUrl) {
        if (!aUrl || !videoViewer.playing || !videoViewer.project || videoViewer.project.id !== p.id || videoViewer.audio || videoViewer.sceneAudio) return;
        try {
          var au = new Audio(aUrl);
          au.onplaying = function () { videoViewer.audioReady = true; try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eCa) {} };
          videoViewer.audio = au;
          au.play().catch(function () { videoViewer.audio = null; });
        } catch (eAu) { videoViewer.audio = null; }
      });
    }
    playSoundtrack(p);
    if (typeof V.setMotionImages === 'function') V.setMotionImages(videoViewer.motionImages || []);
    if (typeof V.setMotionImages2 === 'function') V.setMotionImages2(videoViewer.motion2Images || []);
    if (typeof V.setCharacterSprites === 'function') V.setCharacterSprites(videoViewer.spriteImages || []);
    if (typeof V.setCompanionSprites === 'function') V.setCompanionSprites(videoViewer.companionSpriteImages || []);
    if (typeof V.setHeroKey === 'function') V.setHeroKey((videoViewer.project && videoViewer.project.hero) || 'garcon');
    if (typeof V.setArtKey === 'function') V.setArtKey((videoViewer.project && videoViewer.project.art) || 'manga');
    try {
      videoViewer.stopFn = V.play(canvas, p, videoViewer.images, {
        onScene: function (i) { speakVideoScene(i); highlightVideoScene(i); },
        onDone: function () { stopDialogueVoice(); if (videoViewer.sceneAudio) { try { videoViewer.sceneAudio.pause(); } catch (eDoneAudio) {} } videoViewer.playing = false; videoViewer.stopFn = null; paintPlayBtn(); videoWakeSync(); }
      });
    } catch (ePlay) {
      stopVideoPlay();
      toast('⚠️ Aperçu impossible — réessaie dans un instant.');
    }
  }

  function videoExportTimeout(promise, timeoutMs) {
    if (VE && typeof VE.withTimeout === 'function') return VE.withTimeout(promise, timeoutMs);
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('timeout'));
      }, Math.max(0, Number(timeoutMs) || 0));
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
  function videoExportAudioTask(task, deadline) {
    var remaining = Math.max(0, deadline - Date.now());
    if (!remaining) return Promise.resolve(null);
    var promise = typeof task === 'function' ? Promise.resolve().then(task) : Promise.resolve(task);
    return videoExportTimeout(promise, remaining).catch(function () { return null; });
  }
  function finishVideoExport() {
    videoViewer.exporting = false;
    videoWakeSync();
    var status = $('video-status');
    if (status) status.classList.add('hidden');
  }
  function videoExportErrorMessage(error) {
    if (error && error.message === 'sprites-not-ready') return '⏳ Les personnages IA ne sont pas encore prêts — attends la génération puis réessaie.';
    return error && error.message === 'timeout' ? '⚠️ Export trop long — réessaie dans Chrome ou Edge.' : '⚠️ Export impossible sur ce navigateur — essaie depuis Chrome.';
  }
  function handleVideoExportFailure(error) {
    finishVideoExport();
    toast(videoExportErrorMessage(error));
  }

  async function exportVideoProject(options) {
    options = options || {};
    var capcut = options.capcut === true;
    var V = videoApi();
    var p = videoViewer.project;
    if (!p) { toast('⚠️ Ouvre une vidéo avant de l’exporter.'); return; }
    if (!V) { toast('⚠️ Moteur vidéo indisponible — recharge l’application.'); return; }
    if (typeof V.normalizeSceneDurations === 'function') p.sceneDurations = V.normalizeSceneDurations(p);
    if (videoViewer.exporting) { toast('⏳ Export déjà en cours…'); return; }
    if (videoViewer.playing) stopVideoPlay();
    videoViewer.exporting = true;
    videoWakeSync();
    var status = $('video-status');
    var slug = String(p.title || p.topic).toLowerCase().replace(/[^a-z0-9\u00c0-\u017f]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'video';
    if (status) { status.classList.remove('hidden'); status.textContent = '🎬 Préparation de l export…'; }
    toast('🎬 Préparation de l export…');
    try {
      var preparationDeadline = Date.now() + 2500;
      var canvas = document.createElement('canvas');
      canvas.width = V.WIDTH;
      canvas.height = V.HEIGHT;
      if (p.aiBackgrounds && typeof V.whenLoaded === 'function') await videoExportAudioTask(function () { return V.whenLoaded(videoViewer.images, 6000); }, preparationDeadline);
      if (typeof V.setMotionImages === 'function') V.setMotionImages(videoViewer.motionImages || []);
      if (p.aiBackgrounds && typeof V.whenLoaded === 'function') await videoExportAudioTask(function () { return V.whenLoaded(videoViewer.motionImages, 3000); }, preparationDeadline);
      if (typeof V.setMotionImages2 === 'function') V.setMotionImages2(videoViewer.motion2Images || []);
    if (typeof V.setCharacterSprites === 'function') V.setCharacterSprites(videoViewer.spriteImages || []);
    if (typeof V.setCompanionSprites === 'function') V.setCompanionSprites(videoViewer.companionSpriteImages || []);
    if (typeof V.setHeroKey === 'function') V.setHeroKey((videoViewer.project && videoViewer.project.hero) || 'garcon');
    if (typeof V.setArtKey === 'function') V.setArtKey((videoViewer.project && videoViewer.project.art) || 'manga');
      if (p.aiBackgrounds && typeof V.whenLoaded === 'function') await videoExportAudioTask(function () { return V.whenLoaded(videoViewer.motion2Images, 2000); }, preparationDeadline);
      if (p.art === 'salade2fruit' && typeof V.spritesReady === 'function' && (!V.spritesReady(false) || !V.spritesReady(true)) && !videoImgsBusy) {
        if (status) status.textContent = '🎭 Régénération des personnages IA…';
        generateVideoImages(p.id, true);
      }
      if (p.art === 'salade2fruit' && typeof V.spritesReady === 'function') {
        var spriteDeadline = Date.now() + 4000;
        await videoExportAudioTask(function () {
          return new Promise(function (resolve) {
            function checkSprites() {
              if (V.spritesReady(false) && V.spritesReady(true)) { resolve(true); return; }
              if (Date.now() >= spriteDeadline) { resolve(false); return; }
              setTimeout(checkSprites, 500);
            }
            checkSprites();
          });
        }, spriteDeadline);
      } else if (p.art !== 'salade2fruit' && p.aiBackgrounds && typeof V.whenLoaded === 'function') {
        await videoExportAudioTask(function () {
          return Promise.all([
            V.whenLoaded(videoViewer.spriteImages, 2000),
            V.whenLoaded(videoViewer.companionSpriteImages, 2000)
          ]);
        }, preparationDeadline);
      }
      if (p.art === 'salade2fruit' && (typeof V.spritesReady !== 'function' || !V.spritesReady(false) || !V.spritesReady(true))) {
        if (status) status.textContent = '🎭 Export avec le rendu natif des personnages…';
        toast('🎭 Sprites IA indisponibles — export avec le rendu natif.');
      }
      var audioTrack = null;
      var srcNode = null;
      var sndNode = null;
      var narrSceneNodes = [];
      var ACx = window.AudioContext || window.webkitAudioContext;
      var dest = null;
      var acx = null;
      var audioDeadline = Date.now() + 5000;
      var audioBudgetDeadline = Date.now() + 20000;
      if (typeof ACx === 'function') {
        try {
          acx = new ACx();
          dest = acx.createMediaStreamDestination();
        } catch (eAc2) { dest = null; }
      }
      if (dest) {
        try {
          if ((p.sceneDurations && p.sceneDurations.length) || projectHasDialogue(p)) {
            var sceneArr = sceneAudioCache[p.id] || [];
            async function addNarrationBlob(blob, at, maxDurationMs, fitRate, prosody) {
              if (!blob) return;
              var buffer = await videoExportAudioTask(function () { return blob.arrayBuffer(); }, audioDeadline);
              if (!buffer) return;
              var decoded = await videoExportAudioTask(function () {
                return new Promise(function (resolve, reject) {
                  try { var pr = acx.decodeAudioData(buffer, resolve, reject); if (pr && pr.then) pr.then(resolve, reject); } catch (eDecodeNarration) { reject(eDecodeNarration); }
                });
              }, audioDeadline);
              if (!decoded) return;
              var node = acx.createBufferSource();
              node.buffer = decoded;
              var rate = 1;
              if (fitRate && maxDurationMs && decoded.duration > maxDurationMs / 1000) rate = Math.min(1.8, decoded.duration / (maxDurationMs / 1000));
              if (prosody && Number(prosody.speed)) rate *= 1 + Number(prosody.speed);
              node.playbackRate.value = Math.max(0.75, Math.min(1.8, rate));
              if (node.detune && prosody && Number(prosody.pitch)) node.detune.value = Math.max(-200, Math.min(200, Number(prosody.pitch) * 100));
              node.connect(dest);
              node.connect(acx.destination);
              narrSceneNodes.push({ node: node, at: at });
            }
            for (var narrIdx = 0; narrIdx < p.scenes.length; narrIdx++) {
              audioDeadline = Math.min(Date.now() + 5000, audioBudgetDeadline);
              try {
                var sceneStartMs = typeof V.sceneStart === 'function' ? V.sceneStart(p, narrIdx) : narrIdx * V.SCENE_MS;
                var dialogueLines = videoDialogueLines(p.scenes[narrIdx], p);
                if (dialogueLines.length > 1) {
                  var lineBlobs = await videoExportAudioTask(function () {
                    return Promise.all(dialogueLines.map(function (line) { return fetchDialogueLineAudioBlob(line, p); }));
                  }, audioDeadline) || [];
                  var sceneDurationMs = typeof V.sceneDuration === 'function' ? V.sceneDuration(p, narrIdx) : V.SCENE_MS;
                  var dialogueTiming = typeof V.dialogueTiming === 'function' ? V.dialogueTiming(p, p.scenes[narrIdx], 0, sceneDurationMs) : null;
                  for (var lineIdx = 0; lineIdx < dialogueLines.length; lineIdx++) {
                    var lineDurationMs = dialogueTiming ? dialogueTiming.durations[lineIdx] : sceneDurationMs / dialogueLines.length;
                    var lineStartMs = dialogueTiming ? dialogueTiming.starts[lineIdx] : lineIdx * sceneDurationMs / dialogueLines.length;
                    await addNarrationBlob(lineBlobs[lineIdx], (sceneStartMs + lineStartMs) / 1000, lineDurationMs * 0.92, false, videoDialogueProsody(dialogueLines[lineIdx]));
                  }
                } else {
                  var sceneBlob = sceneArr[narrIdx] && sceneArr[narrIdx].blob;
                  if (!sceneBlob) sceneBlob = await videoExportAudioTask(function () { return fetchSceneAudioBlob(p, narrIdx); }, audioDeadline);
                  await addNarrationBlob(sceneBlob, sceneStartMs / 1000, 0, false, videoSceneProsody(p.scenes[narrIdx]));
                }
              } catch (eSceneMix) {}
            }
          } else {
            var narrBlob = await videoExportAudioTask(function () { return fetchNarrationBlob(p); }, audioDeadline);
            if (narrBlob) {
              var narrBuf = await videoExportAudioTask(function () { return narrBlob.arrayBuffer(); }, audioDeadline);
              var narrDecoded = narrBuf ? await videoExportAudioTask(function () {
                return new Promise(function (resolve, reject) {
                  try { var pr = acx.decodeAudioData(narrBuf, resolve, reject); if (pr && pr.then) pr.then(resolve, reject); } catch (eDec) { reject(eDec); }
                });
              }, audioDeadline) : null;
              if (narrDecoded) {
                srcNode = acx.createBufferSource();
                srcNode.buffer = narrDecoded;
                srcNode.connect(dest);
                srcNode.connect(acx.destination);
              }
            }
          }
        } catch (eMix) { srcNode = null; narrSceneNodes = []; }
        try {
          var soundBuf = await videoExportAudioTask(function () { return buildSoundtrack(p); }, Date.now() + 1200);
          if (soundBuf) {
            sndNode = acx.createBufferSource();
            sndNode.buffer = soundBuf;
            sndNode.connect(dest);
            sndNode.connect(acx.destination);
          }
        } catch (eSnd4) { sndNode = null; }
        if (dest.stream.getAudioTracks && dest.stream.getAudioTracks().length) audioTrack = dest.stream.getAudioTracks()[0];
      }
      var recordPromise = V.record(canvas, p, videoViewer.images, {
        audioTrack: audioTrack,
        preferMp4: capcut,
        onStart: function () {
          if (acx && acx.state === 'suspended' && acx.resume) {
            try { acx.resume().catch(function () {}); } catch (eAcResume) {}
          }
          if (srcNode) { try { srcNode.start(0); } catch (eAud) {} }
          for (var narrStart = 0; narrStart < narrSceneNodes.length; narrStart++) {
            try { narrSceneNodes[narrStart].node.start(narrSceneNodes[narrStart].at); } catch (eSceneStart) {}
          }
          if (sndNode) { try { sndNode.start(0); } catch (eSnd5) {} }
        },
        onProgress: function (pc) { if (status) status.textContent = '🎬 Enregistrement… ' + pc + '%'; }
      });
      var recordTimeout = (typeof V.totalDuration === 'function' ? V.totalDuration(p) : 5000) + 5000;
      var blob = await videoExportTimeout(recordPromise, Math.max(5000, recordTimeout));
      if (!blob || !blob.size) throw new Error('empty-video');
      var ext = (blob.type && blob.type.indexOf('mp4') !== -1) ? 'mp4' : 'webm';
      if (capcut) {
        await downloadCapcutPackage(p, blob, slug, canvas, V);
        finishVideoExport();
        return;
      }
      var file = null;
      try { file = new File([blob], 'prism-' + slug + '.' + ext, { type: blob.type || 'video/webm' }); } catch (eFile) { file = null; }
      var shared = false;
      if (file && navigator.share && navigator.canShare) {
        try {
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: p.title || 'Ma vidéo Prism' });
            shared = true;
            toast('📤 Vidéo partagée ! Publie-la sur TikTok, Shorts ou CapCut.');
          }
        } catch (eShare) { shared = false; }
      }
      if (!shared) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'prism-' + slug + '.' + ext;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 8000);
        toast('🎬 Vidéo enregistrée ! Importe-la dans CapCut, TikTok ou Shorts.');
      }
    } catch (eExp) {
      toast(videoExportErrorMessage(eExp));
    }
    finishVideoExport();
  }

  function downloadVideoBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 8000);
  }

  function videoBlobBytes(blob) {
    if (blob && typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer().then(function (buffer) { return new Uint8Array(buffer); });
    }
    return new Promise(function (resolve, reject) {
      try {
        var reader = new FileReader();
        reader.onload = function () { resolve(new Uint8Array(reader.result)); };
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
      } catch (eReader) { reject(eReader); }
    });
  }

  async function downloadCapcutPackage(p, blob, slug) {
    var ext = blob.type && blob.type.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
    downloadVideoBlob(blob, 'prism-' + slug + '.' + ext);
    toast(ext === 'mp4' ? '🎬 Vidéo MP4 téléchargée — importe-la directement dans CapCut.' : '🎬 Vidéo WebM téléchargée — importe-la directement dans CapCut.');
  }

  function exportCapcutProject() {
    return exportVideoProject({ capcut: true });
  }

  function videoPublishText(p) {
    if (VE && typeof VE.publicationText === 'function') return VE.publicationText(p);
    var options = videoTitleOptionsOf(p).slice();
    if (p.title && options.indexOf(p.title) === -1) options.unshift(p.title);
    var lines = ['TITRES :'];
    for (var i = 0; i < options.length; i++) lines.push((i + 1) + '. ' + options[i]);
    lines.push('', 'LÉGENDE :', p.caption || '', '', 'HASHTAGS :', (p.hashtags || []).join(' '));
    return lines.join('\n');
  }
  function copyVideoTags() {
    var p = videoViewer.project;
    if (!p) return;
    copyFicheText((p.hashtags || []).join(' '));
    toast('# Hashtags copiés !');
  }
  function useVideoTitle(index) {
    var p = videoViewer.project;
    if (!p) return;
    var title = videoTitleOptionsOf(p)[index];
    if (!title) return;
    var list = loadVideos();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === p.id) {
        list[i].title = title;
        videoViewer.project = list[i];
        found = true;
        break;
      }
    }
    if (found) saveVideos(list);
    else p.title = title;
    renderVideosList();
    renderVideoViewer();
    toast('✅ Titre appliqué à ta vidéo !');
  }
  function copyVideoCaption() {
    var p = videoViewer.project;
    if (!p) return;
    copyFicheText(videoPublishText(p));
    toast('📋 Kit de publication copié !');
  }

  function renderVideosList() {
    var list = loadVideos();
    var badge = $('videos-count');
    if (badge) badge.textContent = list.length + (list.length > 1 ? ' vidéos' : ' vidéo');
    var box = $('videos-list');
    if (!box) return;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      html += '<div class="fiche-card" data-video-id="' + H.escapeHtml(v.id) + '">' +
        '<strong>🎬 ' + H.escapeHtml(v.title || v.topic) + '</strong>' +
        '<small>' + (v.scenes ? v.scenes.length : '?') + ' scènes · ' + (v.seconds || 30) + ' s' + (v.part > 1 ? ' · Partie ' + v.part : '') + '</small>' +
        '<div class="fiche-card-actions">' +
        '<button class="chip" type="button" data-vact="open">▶️ Ouvrir</button>' +
        '<button class="chip" type="button" data-vact="del">🗑️</button>' +
        '</div></div>';
    }
    box.innerHTML = html;
  }

  function deleteVideo(id) {
    var list = loadVideos();
    var next = [];
    for (var i = 0; i < list.length; i++) { if (list[i].id !== id) next.push(list[i]); }
    saveVideos(next);
    delete videoCache[id];
    delete motionCache[id];
    delete motion2Cache[id];
    delete spriteCache[id];
    delete companionSpriteCache[id];
    if (videoViewer.project && videoViewer.project.id === id) {
      stopVideoPlay();
      videoViewer.project = null;
      var box = $('video-viewer');
      if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    }
    renderVideosList();
    toast('🗑️ Vidéo supprimée.');
  }

  async function continueVideoSeries(prevId) {
    if (videoBusy) return;
    var prev = videoById(prevId);
    if (!prev || !prev.scenes || !prev.scenes.length) return;
    videoBusy = true;
    videoWakeSync();
    try {
    saveVideoJob({ type: 'continue', id: prevId, ts: Date.now() });
    var btn = $('btn-video-generate');
    var status = $('video-status');
    var part = (prev.part || 1) + 1;
    if (btn) btn.disabled = true;
    if (status) { status.classList.remove('hidden'); status.textContent = '🎬 Prism écrit la partie ' + part + '… (15 à 40 s)'; }
    var recap = '';
    for (var r = 0; r < prev.scenes.length; r++) {
      recap += '- ' + prev.scenes[r].text + ' (' + prev.scenes[r].say + ')\n';
    }
    var parsed = await askVideoStory(
      'Suite directe de cette s\u00e9rie TikTok (partie ' + part + '), m\u00eames personnages, m\u00eame style. Titre : \u00ab ' + (prev.title || prev.topic) + ' \u00bb.\nR\u00e9sum\u00e9 des parties pr\u00e9c\u00e9dentes :\n' + recap + '\nReprends l histoire exactement o\u00f9 elle s est arr\u00eat\u00e9e, r\u00e9ponds au cliffhanger, garde la tension du d\u00e9but \u00e0 la fin et termine par un NOUVEAU cliffhanger. Dur\u00e9e : ' + (prev.seconds || 30) + ' secondes \u2014 renvoie EXACTEMENT ' + videoTargetScenes(prev.seconds || 30) + ' sc\u00e8nes.',
      status,
      function () { return localVideoStory(prev.topic, prev.style || 'histoire', prev.seconds || 30, true, prev); }
    );
    videoBusy = false;
    videoWakeSync();
    if (btn) btn.disabled = false;
    if (status) status.classList.add('hidden');
    clearVideoJob();
    if (!parsed) {
      toast('\u26a0\ufe0f Le moteur gratuit n\u2019a pas r\u00e9pondu \u2014 r\u00e9essaie dans ~30 secondes.');
      return;
    }
    var continuity = null;
    if (VS && typeof VS.createContinuity === 'function') {
      continuity = VS.createContinuity({
        topic: prev.topic,
        style: prev.style || 'histoire',
        title: prev.title,
        character: (prev.continuity && prev.continuity.character) || videoCharacterOf({ hero: prev.hero || currentVideoHero(), character: String(prev.character || '') }),
        art: String(prev.art || currentVideoArt()),
        setting: (prev.continuity && prev.continuity.setting) || parsed.setting || (parsed.visual && parsed.visual.setting),
        previous: prev
      });
    }
    var narrativeStyle = continuity && continuity.narrativeStyle ? continuity.narrativeStyle : (prev.narrativeStyle || prev.style || 'histoire');
    var scenes = buildVideoScenes(parsed, prev.topic, prev.style || 'histoire', prev.seconds || 30, true, continuity);
    if (scenes.length < 3) { toast('⚠️ Suite ratée — réessaie.'); return; }
    var hashtags = [];
    if (parsed && Array.isArray(parsed.hashtags)) {
      for (var h = 0; h < parsed.hashtags.length && hashtags.length < 8; h++) {
        var tag = String(parsed.hashtags[h] || '').replace(/\s+/g, '');
        if (!tag) continue;
        if (tag.charAt(0) !== '#') tag = '#' + tag;
        hashtags.push(tag);
      }
    }
    var baseTitle = String(prev.title || prev.topic || '').replace(/\s*[—-]\s*Partie \d+$/i, '');
    if (VS && typeof VS.hashtags === 'function') hashtags = VS.hashtags(prev.topic, narrativeStyle, hashtags.length ? hashtags : (prev.hashtags || []));
    var caption = String(parsed && parsed.caption ? parsed.caption : baseTitle).slice(0, 200);
    if (VS && typeof VS.caption === 'function' && (!parsed.caption || String(parsed.caption).trim().length < 15)) caption = VS.caption(prev.topic, narrativeStyle, baseTitle);
    var project = {
      id: 'v' + Date.now().toString(36),
      topic: prev.topic,
      style: prev.style || 'histoire',
      narrativeStyle: narrativeStyle,
      seconds: prev.seconds || 30,
      sceneDurations: videoSceneDurations(prev.seconds || 30),
      title: (baseTitle + ' — Partie ' + part).slice(0, 60),
      titleOptions: videoTitleOptions(parsed, prev.topic, narrativeStyle),
      hero: prev.hero || currentVideoHero(),
      cast: (prev.continuity && prev.continuity.cast) || prev.cast || (continuity && continuity.cast) || (VS && typeof VS.castForHero === 'function' ? VS.castForHero(prev.hero || currentVideoHero()) : null),
      art: prev.art || currentVideoArt(),
      animationIA: prev.animationIA === true || (prev.art == null && (currentVideoAnimation() || currentVideoArt() === 'salade2fruit')),
      aiBackgrounds: prev.aiBackgrounds === true || videoImgsOn || (prev.art == null && currentVideoArt() === 'salade2fruit'),
      character: (prev.continuity && prev.continuity.character) || videoCharacterOf({ hero: prev.hero || currentVideoHero(), character: String(prev.character || '') }),
      continuity: continuity,
      scenes: scenes,
      caption: caption,
      hashtags: hashtags,
      createdAt: Date.now(),
      part: part,
      seriesId: prev.seriesId || prev.id
    };
    var list = loadVideos();
    list.unshift(project);
    if (!projectHasDialogue(project)) {
      try { loadNarrationAudio(project); } catch (eNarr) { }
      try { preloadSceneAudio(project); } catch (ePsc) { }
    }
    saveVideos(list);
    videoCache[project.id] = [];
    for (var c = 0; c < scenes.length; c++) videoCache[project.id].push(null);
    motionCache[project.id] = [];
    for (var c2 = 0; c2 < scenes.length; c2++) motionCache[project.id].push(null);
    motion2Cache[project.id] = [];
    for (var c3 = 0; c3 < scenes.length; c3++) motion2Cache[project.id].push(null);
    renderVideosList();
    openVideoViewer(project.id);
    buzz(8);
    toast('🎬 Partie ' + part + ' prête !');
    if (project.aiBackgrounds) generateVideoImages(project.id);
    } catch (eSeries) {
      clearVideoJob();
      toast('⚠️ Suite interrompue — réessaie en quelques secondes.');
    } finally {
      videoBusy = false;
      videoWakeSync();
      if (btn) btn.disabled = false;
      if (status) status.classList.add('hidden');
    }
  }

  function remixVideoSalade(id) {
    if (videoImgsBusy) { toast('⏳ Une génération est déjà en cours…'); return; }
    var source = videoById(id);
    if (!source) return;
    var copy = JSON.parse(JSON.stringify(source));
    copy.id = 'v' + Date.now().toString(36) + 'r';
    copy.createdAt = Date.now();
    copy.art = 'salade2fruit';
    copy.aiBackgrounds = true;
    copy.animationIA = true;
    copy.title = (String(copy.title || copy.topic || 'Vidéo Prism') + ' — Salade2fruit').slice(0, 60);
    copy.imageUrls = [];
    copy.motionUrls = [];
    copy.motion2Urls = [];
    copy.spriteUrls = [];
    copy.companionSpriteUrls = [];
    if (copy.continuity) copy.continuity.art = 'salade2fruit';
    var list = loadVideos();
    list.unshift(copy);
    saveVideos(list);
    videoCache[copy.id] = seedVideoUrls(copy);
    motionCache[copy.id] = seedMotionUrls(copy);
    motion2Cache[copy.id] = seedMotion2Urls(copy);
    spriteCache[copy.id] = seedSpriteUrls(copy);
    companionSpriteCache[copy.id] = seedCompanionSpriteUrls(copy);
    renderVideosList();
    openVideoViewer(copy.id);
    generateVideoImages(copy.id);
    toast('✨ Copie Salade2fruit créée — l’original est conservé.');
  }

  function bindVideoActions() {
    var zones = [$('video-viewer'), $('videos-list')];
    for (var z = 0; z < zones.length; z++) {
      if (!zones[z]) continue;
      zones[z].addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-vact]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-vact');
        var card = btn.closest('[data-video-id]');
        var id = card ? card.getAttribute('data-video-id') : (videoViewer.project ? videoViewer.project.id : null);
        if (act === 'open') { openVideoViewer(id); }
        else if (act === 'del') { deleteVideo(id); }
        else if (act === 'play') { playVideoProject(); }
        else if (act === 'export') {
          if (id && (!videoViewer.project || videoViewer.project.id !== id)) openVideoViewer(id);
          exportVideoProject().catch(handleVideoExportFailure);
        }
        else if (act === 'export-capcut') {
          if (id && (!videoViewer.project || videoViewer.project.id !== id)) openVideoViewer(id);
          exportCapcutProject().catch(handleVideoExportFailure);
        }
        else if (act === 'remix-salade') { remixVideoSalade(id); }
        else if (act === 'next-part') { continueVideoSeries(id); }
        else if (act === 'use-title') { useVideoTitle(parseInt(btn.getAttribute('data-title-index'), 10)); }
        else if (act === 'copy-tags') { copyVideoTags(); }
        else if (act === 'copy') { copyVideoCaption(); }
        else if (act === 'regen-img') { var scn = parseInt(btn.getAttribute('data-scene'), 10); if (!isNaN(scn)) regenerateVideoSceneImage(scn); }
        else if (act === 'close') {
          stopVideoPlay();
          videoViewer.project = null;
          var viewerBox = $('video-viewer');
          if (viewerBox) { viewerBox.classList.add('hidden'); viewerBox.innerHTML = ''; }
        }
      });
    }
  }

  function bindVideoForm() {
    var videoGenBtn = $('btn-video-generate');
    if (videoGenBtn) videoGenBtn.addEventListener('click', generateVideoProject);
    var videoSurpriseBtn = $('btn-video-surprise');
    if (videoSurpriseBtn) videoSurpriseBtn.addEventListener('click', surpriseVideo);
    var videoTopicEl = $('video-topic');
    if (videoTopicEl) videoTopicEl.addEventListener('input', function () {
      if (videoCastManual) setVideoCastManual(false);
    });
    var videoStyles = $('video-styles');
    if (videoStyles) videoStyles.addEventListener('click', function (e) {
      var b = e.target.closest('[data-video-style]');
      if (!b) return;
      var chips = videoStyles.querySelectorAll('.fiche-level');
      for (var c = 0; c < chips.length; c++) chips[c].classList.remove('fiche-level--on');
      b.classList.add('fiche-level--on');
    });
    var videoDurations = $('video-durations');
    if (videoDurations) videoDurations.addEventListener('click', function (e) {
      var b = e.target.closest('[data-video-duration]');
      if (!b) return;
      var chips = videoDurations.querySelectorAll('.fiche-level');
      for (var c2 = 0; c2 < chips.length; c2++) chips[c2].classList.remove('fiche-level--on');
      b.classList.add('fiche-level--on');
    });
    var videoImgsBtn = $('btn-video-imgs');
    if (videoImgsBtn) videoImgsBtn.addEventListener('click', function () {
      videoImgsOn = !videoImgsOn;
      videoImgsBtn.classList.toggle('chip--selected', videoImgsOn);
      videoImgsBtn.textContent = videoImgsOn ? '🎨 Décors IA : activés' : '🎨 Décors IA : optionnels';
      var current = videoViewer.project;
      if (current) {
        current.aiBackgrounds = videoImgsOn;
        var all = loadVideos();
        for (var vi = 0; vi < all.length; vi++) if (all[vi].id === current.id) all[vi].aiBackgrounds = videoImgsOn;
        saveVideos(all);
        paintVideoPoster();
        renderVideoScenes();
      }
      if (videoImgsOn) generateVideoImages(current ? current.id : (loadVideos()[0] && loadVideos()[0].id));
    });
    var videoAnimationBtn = $('btn-video-animation');
    if (videoAnimationBtn) {
      var animationSaved = false;
      try { animationSaved = localStorage.getItem('prism-video-animation') === '1'; } catch (eAnimationSave) {}
      videoAnimationBtn.classList.toggle('chip--selected', animationSaved);
      videoAnimationBtn.textContent = animationSaved ? '🎞️ Mouvements IA : activés' : '🎞️ Mouvements IA : désactivés';
      videoAnimationBtn.addEventListener('click', function () {
        var on = !videoAnimationBtn.classList.contains('chip--selected');
        videoAnimationBtn.classList.toggle('chip--selected', on);
        videoAnimationBtn.textContent = on ? '🎞️ Mouvements IA : activés' : '🎞️ Mouvements IA : désactivés';
        try { localStorage.setItem('prism-video-animation', on ? '1' : '0'); } catch (eAnimationStore) {}
        toast(on ? '🎞️ Mouvements IA activés ; les dialogues restent animés.' : '⚡ Mode rapide ; les dialogues restent animés.');
      });
    }
    var videoVoiceBtn = $('btn-video-voice');
    if (videoVoiceBtn) videoVoiceBtn.addEventListener('click', function () {
      videoVoiceOn = !videoVoiceOn;
      videoVoiceBtn.classList.toggle('chip--selected', videoVoiceOn);
      videoVoiceBtn.textContent = videoVoiceOn ? '🔊 Voix : activée' : '🔊 Voix : désactivée';
      if (!videoVoiceOn) { try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eVsp) {} }
    });
    var savedVideoHero = '';
    var savedVideoArt = '';
    try {
      savedVideoHero = localStorage.getItem('prism-video-hero') || '';
      savedVideoArt = localStorage.getItem('prism-video-art') || '';
      videoCastManual = localStorage.getItem('prism-video-cast-manual') === '1';
    } catch (eVideoPref) {}
    if (savedVideoHero && VIDEO_HEROES[savedVideoHero]) {
      var heroPrefChips = document.querySelectorAll('#video-heroes [data-video-hero]');
      for (var hp = 0; hp < heroPrefChips.length; hp++) heroPrefChips[hp].classList.toggle('fiche-level--on', heroPrefChips[hp].getAttribute('data-video-hero') === savedVideoHero);
    }
    if (savedVideoArt && VIDEO_ARTS[savedVideoArt]) {
      var artPrefChips = document.querySelectorAll('#video-arts [data-video-art]');
      for (var ap = 0; ap < artPrefChips.length; ap++) artPrefChips[ap].classList.toggle('fiche-level--on', artPrefChips[ap].getAttribute('data-video-art') === savedVideoArt);
    }
    var videoArtsEl = $('video-arts');
    if (videoArtsEl) videoArtsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-video-art]');
      if (!b) return;
      var chipsA = videoArtsEl.querySelectorAll('.fiche-level');
      for (var ca = 0; ca < chipsA.length; ca++) chipsA[ca].classList.remove('fiche-level--on');
      b.classList.add('fiche-level--on');
      try { localStorage.setItem('prism-video-art', b.getAttribute('data-video-art')); } catch (eArtStore) {}
    });
    var videoHeroesEl = $('video-heroes');
    if (videoHeroesEl) videoHeroesEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-video-hero]');
      if (!b) return;
      var chipsH = videoHeroesEl.querySelectorAll('.fiche-level');
      for (var ch = 0; ch < chipsH.length; ch++) chipsH[ch].classList.remove('fiche-level--on');
      b.classList.add('fiche-level--on');
      setVideoCastManual(true);
      try { localStorage.setItem('prism-video-hero', b.getAttribute('data-video-hero')); } catch (eLh2) {}
    });
    var videoVoiceProfileSel = $('video-voice-profile');
    if (videoVoiceProfileSel) {
      fillVideoVoiceProfile();
      videoVoiceProfileSel.addEventListener('change', function () {
        setVideoCastManual(true);
        try { localStorage.setItem('prism-video-voice-profile', videoVoiceProfileSel.value); } catch (eProfileSave) {}
        if (videoViewer.playing) stopVideoPlay();
        resetVideoVoiceAudio();
        if (videoVoiceOn && videoViewer.project) preloadSceneAudio(videoViewer.project);
        toast('🎧 Profil de voix appliqué à la prochaine narration.');
      });
    }
    var videoVoiceSel = $('video-voice');
    if (videoVoiceSel) {
      fillVideoVoiceSelect();
      videoVoiceSel.addEventListener('change', function () {
        try { localStorage.setItem('prism-video-voice', videoVoiceSel.value); } catch (eLv) {}
      });
    }
    var videoVoiceTestBtn = $('btn-video-voice-test');
    if (videoVoiceTestBtn) videoVoiceTestBtn.addEventListener('click', function () {
      try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (eVt) {}
      testVideoVoice();
    });
    bindVideoActions();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && videoViewer.playing) stopVideoPlay();
      if (!document.hidden) videoWakeSync();
    });
  }

  function exportAllFichesMd() {
    var list = loadFiches();
    if (!list.length) { toast('Génère d’abord une fiche à exporter.'); return; }
    try {
      var md = '# Mes fiches de révision — Prism AI\n\n';
      for (var i = 0; i < list.length; i++) {
        md += '---\n\n' + ficheMarkdown(list[i]) + '\n';
      }
      var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      var d = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      a.download = 'prism-fiches-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.md';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('✅ ' + list.length + ' fiche' + (list.length > 1 ? 's' : '') + ' exportée' + (list.length > 1 ? 's' : '') + ' en .md !');
    } catch (eExp) { toast('⚠️ Export impossible — réessaie.'); }
  }

  async function askTrainingQuestion() {
    if (training.busy) return;
    var f = training.fiche;
    if (!f) { toast('Ouvre une fiche puis appuie sur S’entraîner.'); return; }
    training.busy = true;
    var ask = $('btn-training-ask');
    if (ask) ask.disabled = true;
    var q = $('training-question');
    if (q) { q.classList.remove('hidden'); q.textContent = '✍️ Prism prépare une question…'; }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: 'Tu es un professeur qui entraîne un élève. Pose UNE seule question d’entraînement claire et précise sur le sujet donné, adaptée au niveau. Ne donne JAMAIS la réponse, aucun indice de correction. Réponds uniquement par la question, en français, 40 mots maximum.' },
          { role: 'user', content: 'Sujet : ' + f.topic + '\nNiveau : ' + f.level + (f.content ? '\nContenu de r\u00e9f\u00e9rence :\n' + String(f.content).slice(0, 1200) : '') }
        ],
        temperature: 0.8,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eAsk) {
      training.busy = false;
      if (ask) ask.disabled = false;
      if (q) q.classList.add('hidden');
      toast('⚠️ Le moteur gratuit n’a pas répondu — réessaie dans ~30 secondes.');
      return;
    }
    training.busy = false;
    if (ask) ask.disabled = false;
    training.question = String(out || '').replace(/\s+/g, ' ').trim();
    if (!training.question) {
      if (q) q.classList.add('hidden');
      toast('⚠️ Question vide — réessaie.');
      return;
    }
    if (q) q.textContent = '❓ ' + training.question;
    speakTrainingQuestion();
    var replayBtn = $('btn-training-replay');
    if (replayBtn) replayBtn.classList.remove('hidden');
    var ans = $('training-answer');
    var check = $('btn-training-check');
    if (ans) { ans.classList.remove('hidden'); ans.value = ''; }
    try { ans.focus(); } catch (eFocus) {}
    if (check) check.classList.remove('hidden');
    var voiceBtn = $('btn-training-voice');
    if (voiceBtn && (window.SpeechRecognition || window.webkitSpeechRecognition)) voiceBtn.classList.remove('hidden');
  }

  async function checkTrainingAnswer() {
    if (training.busy) return;
    var f = training.fiche;
    var ansEl = $('training-answer');
    var answer = ansEl ? ansEl.value.trim() : '';
    if (!f || !training.question) { toast('Pose d’abord une question d’entraînement.'); return; }
    if (!answer) { toast('Écris ta réponse avant de demander la correction.'); return; }
    training.busy = true;
    var check = $('btn-training-check');
    if (check) check.disabled = true;
    var fb = $('training-feedback');
    if (fb) { fb.classList.remove('hidden'); fb.textContent = '✍️ Prism corrige ta réponse…'; }
    var out = '';
    try {
      await F.streamFree({
        messages: [
          { role: 'system', content: 'Tu es un professeur bienveillant qui corrige la réponse d’un élève. Commence par « ✅ Correct », « 🟡 Presque » ou « ❌ Incorrect », puis explique en 3 phrases maximum, puis donne la bonne réponse en une phrase. Français simple adapté au niveau, sans titres Markdown.' },
          { role: 'user', content: 'Sujet : ' + f.topic + '\nNiveau : ' + f.level + (f.content ? '\nContenu de référence :\n' + String(f.content).slice(0, 1200) + '\n' : '') + '\nQuestion : ' + training.question + '\nRéponse de l’élève : ' + answer }
        ],
        temperature: 0.3,
        signal: null,
        onDelta: function (chunk) { out += chunk; }
      });
    } catch (eCheck) {
      training.busy = false;
      if (check) check.disabled = false;
      if (fb) fb.classList.add('hidden');
      toast('⚠️ Le moteur gratuit n’a pas répondu — réessaie dans ~30 secondes.');
      return;
    }
    training.busy = false;
    if (check) check.disabled = false;
    out = String(out || '').trim();
    if (!out) {
      if (fb) fb.classList.add('hidden');
      toast('⚠️ Correction vide — réessaie.');
      return;
    }
    var verdict = 'ko';
    if (out.indexOf('✅') === 0) verdict = 'ok';
    else if (out.indexOf('🟡') === 0) verdict = 'near';
    saveTrainingScore(f.id, verdict);
    updateTrainingStreak();
    if (fb) fb.innerHTML = prismRaysHtml(out, false) + trainingStatsLine(f.id);
    if (training.quiz) {
      var quiz = training.quiz;
      quiz.done++;
      if (verdict === 'ok') quiz.ok++;
      if (quiz.done >= quiz.total) {
        var finalScore = quiz.ok;
        var praise = finalScore >= 4 ? 'Excellent ! 🏆' : (finalScore >= 2 ? 'Bien joué ! 👍' : 'Continue, ça rentre ! 💪');
        if (fb) fb.innerHTML += '<div class="training-quiz-done">🏁 Quiz terminé : <strong>' + finalScore + '/' + quiz.total + '</strong> correctes — ' + praise + '</div>';
        training.quiz = null;
        var sub = $('training-sub');
        if (sub) sub.textContent = 'Quiz terminé — relance « Poser une question » ou un nouveau quiz quand tu veux.';
        toast('🏁 Quiz terminé : ' + finalScore + '/' + quiz.total + '.');
      } else {
        if (fb) fb.innerHTML += '<div class="training-quiz-progress">🏁 Question ' + (quiz.done + 1) + ' sur ' + quiz.total + '</div>';
        setTimeout(function () { askTrainingQuestion(); }, 2500);
      }
    }
  }

  function bindVoiceMode() {
    var btn = $('btn-voice-mode');
    if (!btn) return;
    if (!voiceSupported()) {
      btn.addEventListener('click', function () {
        toast('🎙️ Conversation vocale non disponible sur ce navigateur \u2014 essaie Chrome ou Edge.');
      });
      return;
    }
    btn.addEventListener('click', function () {
      if (voiceMode.on) { stopVoiceMode(); return; }
      if (state.streaming) { toast('Attends la fin de la r\u00e9ponse avant de lancer le mode vocal.'); return; }
      if (!state.activeId) { toast('Ouvre une conversation pour parler \u00e0 Prism.'); return; }
      voiceMode.on = true;
      voiceMode.wantingRestart = true;
      voiceMode.recognition = createVoiceRecognition();
      voiceSetButton('listening');
      toast('🎤 Mode vocal : parle, Prism r\u00e9pond \u00e0 voix haute. Retouche le casque pour arr\u00eater.');
      startVoiceListening();
    });
  }

  function bindTrainingVoice() {
    var btn = $('btn-training-voice');
    var ans = $('training-answer');
    if (!btn || !ans) return;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    var recognition = null;
    var active = false;
    btn.addEventListener('click', function () {
      if (active) { try { recognition.stop(); } catch (eStopV) {} return; }
      recognition = new SR();
      recognition.lang = 'fr-FR';
      recognition.interimResults = true;
      recognition.continuous = false;
      var base = ans.value;
      recognition.onresult = function (event) {
        var transcript = '';
        for (var i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
        ans.value = (base ? base + ' ' : '') + transcript;
      };
      recognition.onend = function () { active = false; btn.classList.remove('voice-active'); };
      recognition.onerror = function (event) {
        active = false; btn.classList.remove('voice-active');
        var why = event && event.error ? event.error : '';
        if (why === 'not-allowed' || why === 'service-not-allowed') toast('\ud83c\udf99\ufe0f Micro bloqu\u00e9 : autorise le microphone pour dicter.');
        else if (why === 'no-speech') toast('\ud83c\udf99\ufe0f Je n\u2019ai rien entendu \u2014 r\u00e9essaie.');
        else toast('Dict\u00e9e indisponible \u2014 \u00e9cris ta r\u00e9ponse.');
      };
      try {
        recognition.start();
        active = true;
        btn.classList.add('voice-active');
        toast('\ud83c\udf99\ufe0f R\u00e9ponds \u00e0 voix haute\u2026');
      } catch (eStartV) { toast('Dict\u00e9e indisponible.'); }
    });
  }

  function bindVoice() {
    var btn = $('btn-voice');
    if (!btn) return;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { btn.classList.add('hidden'); return; }
    var recognition = null;
    var active = false;
    btn.addEventListener('click', function () {
      if (active) { try { recognition.stop(); } catch (e) {} return; }
      recognition = new SR();
      recognition.lang = 'fr-FR';
      recognition.interimResults = true;
      recognition.continuous = false;
      var base = $('message-input').value;
      recognition.onresult = function (event) {
        var transcript = '';
        for (var i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
        $('message-input').value = (base ? base + ' ' : '') + transcript;
        autoResizeInput();
        updateSendButtonState();
      };
      recognition.onend = function () { active = false; btn.classList.remove('voice-active'); };
      recognition.onerror = function (event) {
        active = false; btn.classList.remove('voice-active');
        var why = event && event.error ? event.error : '';
        if (why === 'not-allowed' || why === 'service-not-allowed') toast('🎙️ Micro bloqué : touche le cadenas près de l’adresse, puis Autorise le microphone.');
        else if (why === 'no-speech') toast('🎙️ Je n’ai rien entendu — réessaie un peu plus fort.');
        else if (why === 'network') toast('🎙️ La dictée a besoin d’Internet.');
        else toast('Dictée indisponible — réessaie.');
      };
      try {
        recognition.start();
        active = true;
        btn.classList.add('voice-active');
        toast('🎙️ Je t’écoute…');
      } catch (e) {
        toast('Dictée indisponible.');
      }
    });
  }

  function speakMessage(index) {
    if (!window.speechSynthesis) { toast('Lecture vocale non disponible ici.'); return; }
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      return;
    }
    var msg = index >= 0 ? state.messages[index] : null;
    if (!msg || !msg.content) { toast('Rien à lire dans cette réponse.'); return; }
    var segs = P.parseMessage(msg.content, {});
    var text = '';
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].text !== undefined && segs[i].text !== null) text += segs[i].text + ' ';
    }
    text = text.replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!text) { toast('Rien à lire — cette réponse ne contient que du code.'); return; }
    var utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }

  function modeById(id) {
    for (var i = 0; i < MODES.length; i++) {
      if (MODES[i].id === id) return MODES[i];
    }
    return null;
  }

  function currentMode() {
    var s;
    try { s = S.loadSettings(); } catch (eSettings) { s = {}; }
    if (s.mode && modeById(s.mode)) return s.mode;
    if (s.squad) return 'escouade';
    if (s.personaId === 'teacher') return 'devoirs';
    if (s.prismMode !== false) return 'prisme';
    return 'simple';
  }

  function applyMode(id) {
    var mode = modeById(id);
    if (!mode) return;
    var patch = { mode: mode.id, prismMode: mode.id === 'prisme', squad: mode.id === 'escouade' };
    if (mode.id === 'devoirs') patch.personaId = 'teacher';
    else patch.personaId = 'developer';
    updateSetting(patch);
    var conversation = S.getConversation(state.activeId);
    if (conversation) S.touchConversation(conversation.id, { personaId: patch.personaId });
    syncModeChip();
    renderMessages();
    toast('Mode ' + mode.name + ' activ\u00e9 \u2014 ' + mode.desc);
  }

  function syncModeChip() {
    var chip = $('btn-mode');
    if (!chip) return;
    var mode = modeById(currentMode()) || MODES[0];
    var label = chip.querySelector('.chip-mode-label');
    if (label) { label.textContent = mode.name; }
    else { chip.textContent = mode.name; }
    chip.title = 'Mode ' + mode.name + ' : ' + mode.desc;
    chip.classList.toggle('chip-mode--on', mode.id !== 'simple');
  }

  var REPORT_EMAIL = '';
  function copyReportText(text) {
    var ok = function () { toast('Signalement copi\u00e9 \u2014 colle-le dans un email \u00e0 l\u2019\u00e9diteur de l\u2019application.'); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok, function () { fallbackCopy(text, ok); });
        return;
      }
    } catch (eClip) { /* repli */ }
    fallbackCopy(text, ok);
  }
  function downloadImage(dlUrl) {
    var url = String(dlUrl || '');
    if (!url) return;
    buzz(8);
    if (I && typeof I.toObjectUrl === 'function') {
      I.toObjectUrl(url).then(function (objUrl) {
        if (!objUrl) { window.open(url, '_blank', 'noopener'); return; }
        var a = document.createElement('a');
        a.href = objUrl;
        a.download = 'prism-image-' + Date.now() + '.jpg';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(objUrl); }, 4000);
        toast('\u2705 Image t\u00e9l\u00e9charg\u00e9e !');
      });
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }

  function openImageLightbox(src) {
    var url = String(src || '');
    if (!url) return;
    var existing = document.getElementById('img-lightbox');
    if (existing) existing.remove();
    var overlay = document.createElement('div');
    overlay.id = 'img-lightbox';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1250;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;background:rgba(4,4,8,0.9);';
    overlay.innerHTML = '<img src="' + H.escapeHtml(url) + '" alt="Image en grand" style="max-width:100%;max-height:78vh;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,0.6);object-fit:contain;">' +
      '<div style="display:flex;gap:10px;margin-top:14px;">' +
      '<button type="button" data-lb-dl="' + H.escapeHtml(url) + '" style="padding:10px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:var(--surface,#161624);color:var(--text,#f1f1f7);font:inherit;font-weight:700;cursor:pointer;">\u2b07 T\u00e9l\u00e9charger</button>' +
      '<button type="button" data-lb-close="1" style="padding:10px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:var(--text,#f1f1f7);font:inherit;font-weight:700;cursor:pointer;">Fermer</button>' +
      '</div>';
    document.body.appendChild(overlay);
    function closeLightbox() {
      document.removeEventListener('keydown', onLbKey);
      overlay.remove();
    }
    function onLbKey(event) { if (event.key === 'Escape') closeLightbox(); }
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay || event.target.closest('[data-lb-close]')) { closeLightbox(); return; }
      var dl = event.target.closest('[data-lb-dl]');
      if (dl) downloadImage(dl.getAttribute('data-lb-dl'));
    });
    document.addEventListener('keydown', onLbKey);
  }

  function openReportDialog(content) {
    var existing = document.getElementById('report-overlay');
    if (existing) existing.remove();
    closeAllMenus();
    var overlay = document.createElement('div');
    overlay.id = 'report-overlay';
    overlay.className = 'mode-overlay';
    var reasons = [['inapproprie', 'Contenu inappropri\u00e9'], ['inexact', 'Information fausse'], ['dangereux', 'Contenu dangereux'], ['autre', 'Autre']];
    var opts = '';
    for (var ri = 0; ri < reasons.length; ri++) {
      opts += '<label class="report-reason"><input type="radio" name="report-reason" value="' + reasons[ri][0] + '"' + (ri === 0 ? ' checked' : '') + '> ' + H.escapeHtml(reasons[ri][1]) + '</label>';
    }
    overlay.innerHTML = '<div class="mode-panel" role="dialog" aria-label="Signaler une r\u00e9ponse">' +
      '<h3>\u26a0\ufe0f Signaler cette r\u00e9ponse</h3>' +
      '<div class="report-reasons">' + opts + '</div>' +
      '<textarea id="report-detail" rows="3" placeholder="D\u00e9tail (facultatif)\u2026" aria-label="D\u00e9tail du signalement"></textarea>' +
      '<div class="report-row"><button class="mode-close" type="button" data-report-cancel="1">Annuler</button>' +
      '<button class="btn-primary" type="button" data-report-send="1">Envoyer le signalement</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    function closeReport() {
      document.removeEventListener('keydown', onReportKey);
      overlay.remove();
    }
    function onReportKey(event) { if (event.key === 'Escape') closeReport(); }
    document.addEventListener('keydown', onReportKey);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay || event.target.closest('[data-report-cancel]')) { closeReport(); return; }
      if (event.target.closest('[data-report-send]')) {
        var reason = overlay.querySelector('input[name="report-reason"]:checked');
        var detail = overlay.querySelector('#report-detail');
        var body = 'Signalement Prism AI\nRaison : ' + (reason ? reason.value : 'autre') +
          '\nD\u00e9tail : ' + ((detail && detail.value) || '').slice(0, 800) +
          '\n\n--- R\u00e9ponse signal\u00e9e ---\n' + String(content || '').slice(0, 2000);
        closeReport();
        if (REPORT_EMAIL) {
          location.href = 'mailto:' + REPORT_EMAIL + '?subject=' + encodeURIComponent('Signalement Prism AI') + '&body=' + encodeURIComponent(body);
          toast('Ton signalement est pr\u00eat \u2014 envoie l\u2019email qui vient de s\u2019ouvrir.');
        } else {
          copyReportText(body);
        }
      }
    });
  }

  function openModeOverlay() {
    try {
      openModeOverlayInner();
    } catch (eMode) {
      try {
        var idx = -1;
        var cur = currentMode();
        for (var i = 0; i < MODES.length; i++) { if (MODES[i].id === cur) idx = i; }
        applyMode(MODES[(idx + 1) % MODES.length].id);
      } catch (eFallback) { /* ignore */ }
    }
  }

  function openModeOverlayInner() {
    var existing = document.getElementById('mode-overlay');
    if (existing) existing.remove();
    closeAllMenus();
    var active = currentMode();
    var overlay = document.createElement('div');
    overlay.id = 'mode-overlay';
    var cards = '';
    for (var i = 0; i < MODES.length; i++) {
      var m = MODES[i];
      cards += '<button class="mode-card' + (m.id === active ? ' mode-card--on' : '') + '" type="button" data-mode="' + m.id + '">' +
        '<span class="mode-card-icon">' + m.icon + '</span>' +
        '<span class="mode-card-name">' + m.name + '</span>' +
        '<span class="mode-card-desc">' + m.desc + '</span>' +
        (m.id === active ? '<span class="mode-card-check">\u2713</span>' : '') +
        '</button>';
    }
    overlay.innerHTML = '<div class="mode-panel" role="dialog" aria-label="Choisir un mode">' +
      '<h3>Choisis ton mode</h3>' +
      '<div class="mode-grid">' + cards + '</div>' +
      '<button class="mode-close" type="button">Fermer</button>' +
      '</div>';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,5,10,0.72);';
    var panel = overlay.querySelector('.mode-panel');
    if (panel) panel.style.cssText = 'width:100%;max-width:400px;max-height:86vh;overflow-y:auto;background:var(--surface,#161624);color:var(--text,#f1f1f7);border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:18px 16px 14px;box-shadow:0 24px 60px rgba(0,0,0,0.55);box-sizing:border-box;';
    var head = overlay.querySelector('.mode-panel h3');
    if (head) head.style.cssText = 'margin:0 0 12px;font-size:17px;';
    var grid = overlay.querySelector('.mode-grid');
    if (grid) grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:10px;';
    var builtCards = overlay.querySelectorAll('.mode-card');
    for (var b = 0; b < builtCards.length; b++) {
      var on = builtCards[b].className.indexOf('mode-card--on') !== -1;
      builtCards[b].style.cssText = 'position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;padding:12px;border-radius:14px;border:1px solid ' + (on ? 'var(--ember,#ff6b35)' : 'rgba(255,255,255,0.14)') + ';background:var(--surface-2,rgba(255,255,255,0.05));color:inherit;cursor:pointer;font:inherit;';
    }
    var closeBtn = overlay.querySelector('.mode-close');
    if (closeBtn) closeBtn.style.cssText = 'margin-top:12px;width:100%;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,0.18);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;';
    document.body.appendChild(overlay);
    function closeOverlay() {
      document.removeEventListener('keydown', onModeKey);
      overlay.remove();
    }
    function onModeKey(event) { if (event.key === 'Escape') closeOverlay(); }
    var modeCards = overlay.querySelectorAll('.mode-card');
    for (var c = 0; c < modeCards.length; c++) {
      modeCards[c].addEventListener('click', function (event) {
        var id = event.currentTarget.getAttribute('data-mode');
        closeOverlay();
        applyMode(id);
      });
    }
    overlay.querySelector('.mode-close').addEventListener('click', closeOverlay);
    overlay.addEventListener('click', function (event) { if (event.target === overlay) closeOverlay(); });
    document.addEventListener('keydown', onModeKey);
  }

  function bindModeSelector() {
    var chip = $('btn-mode');
    if (!chip) return;
    syncModeChip();
    chip.addEventListener('click', openModeOverlay);
  }

  function exportMessageZip(index) {
    var msg = index >= 0 ? state.messages[index] : null;
    if (!msg || !msg.content) { toast('Rien à exporter.'); return; }
    var segs = P.parseMessage(msg.content, {});
    var blocks = [];
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].code !== undefined && segs[i].code !== null && String(segs[i].code).trim()) {
        blocks.push({ lang: String(segs[i].language || 'txt').toLowerCase(), code: segs[i].code });
      }
    }
    if (!blocks.length) { toast('Aucun code à exporter dans cette réponse.'); return; }
    var extMap = { javascript: '.js', js: '.js', python: '.py', html: '.html', css: '.css', json: '.json', markdown: '.md', bash: '.sh', java: '.java', c: '.c', cpp: '.cpp', typescript: '.ts', xml: '.xml', yaml: '.yml' };
    var baseMap = { html: 'index', css: 'style', javascript: 'app', js: 'app' };
    var used = {}, counters = {};
    var files = {};
    for (var j = 0; j < blocks.length; j++) {
      var b = blocks[j];
      var ext = extMap[b.lang] || '.' + (b.lang || 'txt');
      var base = baseMap[b.lang] || ('fichier-' + (b.lang || 'txt'));
      var name = base + ext;
      if (used[name]) {
        counters[base] = (counters[base] || 1) + 1;
        name = base + '-' + counters[base] + ext;
      }
      used[name] = true;
      files[name] = b.code;
    }
    var Z = window.PrismZip;
    if (!Z) { toast('Module ZIP indisponible.'); return; }
    var data = Z.zip(files);
    var blob = new Blob([data], { type: 'application/zip' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'prism-projet.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('💾 ' + Object.keys(files).length + ' fichier(s) exporté(s) en ZIP !');
  }

  /* ---------- v67 : Mode Livraison ---------- */

  function conversationHasSite() {
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (m.role !== 'assistant' || !m.content) continue;
      var segs;
      try { segs = P.parseMessage(m.content, {}); } catch (eParse) { continue; }
      for (var j = 0; j < segs.length; j++) {
        if (segs[j].code !== undefined && segs[j].code !== null &&
            String(segs[j].language || '').toLowerCase().indexOf('html') !== -1) return true;
      }
    }
    return false;
  }

  function latestDeliveredHtml() {
    for (var i = state.messages.length - 1; i >= 0; i--) {
      var m = state.messages[i];
      if (m.role !== 'assistant' || !m.content) continue;
      var html = extractHtmlCreation(m.content);
      if (html) return html;
    }
    return '';
  }

  function deliveredHtmlIncomplete() {
    var html = latestDeliveredHtml();
    return !!(html && !/<\/html>/i.test(html));
  }

  function updateDeliveryBar() {
    var bar = $('delivery-bar');
    if (!bar) return;
    var has = conversationHasSite();
    bar.classList.toggle('hidden', !has);
    var stitchBusy = !!(state.stitch || stitchArmed);
    bar.classList.toggle('delivery-busy', has && stitchBusy);
    var btn = $('btn-delivery');
    if (!btn) return;
    var incomplete = has && !state.streaming &&
      (deliveredHtmlIncomplete() || state.lastTruncated || state.lastSyntaxError);
    btn.textContent = stitchBusy
      ? '\ud83e\udde9 Je termine le code automatiquement\u2026'
      : (incomplete
        ? '\u26A0\uFE0F Terminer le code avant de t\u00e9l\u00e9charger'
        : '\uD83D\uDCE6 T\u00e9l\u00e9charger mon site');
  }

  function exportConversationZip() {
    if (state.streaming) { toast('\u23F3 Attends la fin de la g\u00e9n\u00e9ration avant de t\u00e9l\u00e9charger.'); return; }
    if (state.stitch || stitchArmed) { toast('\ud83e\udde9 Je termine d\u00e9j\u00e0 le code automatiquement \u2014 patiente un instant.'); return; }
    if (state.lastSyntaxError || deliveredHtmlIncomplete() || state.lastTruncated) {
      if (deliveredHtmlIncomplete()) state.lastTruncated = true;
      toast('\u26A0\uFE0F Code incomplet \u2014 je demande la suite avant de t\u00e9l\u00e9charger.');
      buzz(20);
      if (state.lastSyntaxError) repairDeliveredCode(); else finishTruncatedCode();
      updateDeliveryBar();
      return;
    }
    var extMap = { javascript: '.js', js: '.js', python: '.py', html: '.html', css: '.css', json: '.json', markdown: '.md', bash: '.sh', java: '.java', c: '.c', cpp: '.cpp', typescript: '.ts', xml: '.xml', yaml: '.yml' };
    var baseMap = { html: 'index', css: 'style', javascript: 'app', js: 'app' };
    var files = {}, used = {}, counters = {}, total = 0;
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (m.role !== 'assistant' || !m.content) continue;
      var segs;
      try { segs = P.parseMessage(m.content, {}); } catch (eParse) { continue; }
      for (var j = 0; j < segs.length; j++) {
        if (segs[j].code === undefined || segs[j].code === null || !String(segs[j].code).trim()) continue;
        var lang = String(segs[j].language || 'txt').toLowerCase();
        var ext = extMap[lang] || '.' + (lang || 'txt');
        var base = baseMap[lang] || ('fichier-' + (lang || 'txt'));
        var name = base + ext;
        if (used[name]) {
          counters[base] = (counters[base] || 1) + 1;
          name = base + '-' + counters[base] + ext;
        }
        used[name] = true;
        files[name] = segs[j].code;
        total++;
      }
    }
    if (!total) { toast('Aucun code détecté dans cette conversation.'); return; }
    for (var fname in files) {
      if (/\.html?$/i.test(fname) && /<html[\s>]|<!doctype/i.test(files[fname]) && !/<\/html>/i.test(files[fname])) {
        if (state.stitch || stitchArmed) { toast('\ud83e\udde9 Je termine d\u00e9j\u00e0 le code automatiquement \u2014 patiente un instant.'); return; }
        state.lastTruncated = true;
        toast('\u26A0\uFE0F Un fichier HTML est incomplet \u2014 je termine le code avant de t\u00e9l\u00e9charger.');
        buzz(20);
        if (state.lastSyntaxError) repairDeliveredCode(); else finishTruncatedCode();
        updateDeliveryBar();
        return;
      }
    }
    var Z = window.PrismZip;
    if (!Z) { toast('Module ZIP indisponible.'); return; }
    var data = Z.zip(files);
    var blob = new Blob([data], { type: 'application/zip' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'prism-livraison.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('🚀 Livraison prête : ' + Object.keys(files).length + ' fichier(s) téléchargé(s) !');
  }

  function bindCreditsChip() {
    var chip = $('credits-chip');
    if (!chip) return;
    chip.addEventListener('click', function () { location.href = 'jeu.html'; });
  }

  function watchColorScheme() {
    if (!window.matchMedia) return;
    var mq = window.matchMedia('(prefers-color-scheme: light)');
    var onChange = function () {
      if (S.loadSettings().theme === 'auto') applyTheme('auto');
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  /* ---------- Démarrage ---------- */

  function init() {
    var bootSettings = S.loadSettings();
    applyTheme(bootSettings.theme);
    applyFontSize(bootSettings.fontSize);
    bindEvents();
    bindShortcuts();
    bindImport();
    bindCreditsChip();
    bindCreations();
    bindVoice();
    bindVoiceMode();
    bindModeSelector();
    bindChatSearch();
    bindTutorial();
    watchColorScheme();
    window.addEventListener('offline', function () {
      toast('\ud83d\udce1 Connexion Internet perdue \u2014 les r\u00e9ponses reprendront d\u00e8s son retour.');
    });
    window.addEventListener('online', function () {
      toast('\u2705 Connexion r\u00e9tablie !');
    });
    route();
    maybeShowTutorial();
    if ('serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        if (reg && typeof reg.update === 'function') {
          try { reg.update(); } catch (e) { /* ignore */ }
        }
        function checkSWUpdate() {
          if (!reg || typeof reg.update !== 'function') return;
          if (state.streaming || swPendingReload) return;
          try { reg.update(); } catch (eUpdate) { /* ignore */ }
        }
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') checkSWUpdate();
        });
        window.addEventListener('online', checkSWUpdate);
        setInterval(checkSWUpdate, 30 * 60 * 1000);
      }).catch(function () {});
      var swReloaded = false;
      var hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (swReloaded) return;
        if (!hadController) { hadController = true; return; }
        if (state.streaming) {
          swPendingReload = true;
          toast('\u21bb\ufe0f Nouvelle version de Prism pr\u00eate \u2014 elle s\u2019appliquera d\u00e8s la fin de la r\u00e9ponse en cours.');
          return;
        }
        swReloaded = true;
        location.reload();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
