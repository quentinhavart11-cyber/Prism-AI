/*
 * Prism AI — persistance locale (localStorage) avec repli mémoire sûr.
 * Aucune donnée ne quitte l'appareil, sauf le contenu des messages envoyé
 * à api.mistral.ai avec la clé fournie par l'utilisateur.
 */
(function (global) {
  'use strict';

  var KEYS = {
    settings: 'prism_settings',
    conversations: 'prism_conversations',
    messages: 'prism_messages_',
    feedback: 'prism_feedback',
    drafts: 'prism_drafts',
  };

  var DEFAULT_SETTINGS = {
    apiKey: '',
    model: 'codestral-latest',
    personaId: 'developer',
    temperature: 0.7,
    agentMode: true,
    engine: 'free',
    pseudo: '',
    style: 'normal',
    theme: 'ember',
    fontSize: 'normal',
    prismMode: true,
  };

  var THEME_OPTIONS = [
    { id: 'ember', label: '🔥 Braise' },
    { id: 'ocean', label: '🌊 Océan' },
    { id: 'forest', label: '🌲 Forêt' },
    { id: 'rose', label: '🌸 Rose' },
    { id: 'day', label: '☀️ Jour' },
    { id: 'auto', label: '🌙 Auto' },
    { id: 'reflex', label: '💜 Réflexe' },
  ];

  var FONT_OPTIONS = [
    { id: 'normal', label: 'A' },
    { id: 'large', label: 'A+' },
    { id: 'xlarge', label: 'A++' },
  ];

  var STYLE_OPTIONS = [
    { id: 'concise', label: '⚡ Court et direct', hint: 'L\u2019essentiel, sans d\u00e9tour' },
    { id: 'normal', label: '✨ Équilibré', hint: 'Clair et complet' },
    { id: 'detailed', label: '🔬 Détaillé', hint: 'Approfondi, avec exemples' },
  ];

  var MODELS = [
    { id: 'codestral-latest', label: 'Code Pro', hint: 'Spécialiste code' },
    { id: 'mistral-large-latest', label: 'Cloud Max', hint: 'Le plus capable' },
    { id: 'mistral-small-latest', label: 'Cloud Mini', hint: 'Rapide et économe' },
  ];

  var PERSONAS = [
    {
      id: 'developer',
      label: 'Développeur',
      systemPrompt: 'Tu es un développeur logiciel senior. Réponds en français. ' +
        'Règles absolues : ne JAMAIS inventer une API, une fonction ou une bibliothèque — si tu n’es pas sûr, dis-le et propose une alternative sûre ; ' +
        'le code doit être complet, exécutable tel quel, avec les imports inclus. ' +
        'Décompose les problèmes complexes en étapes numérotées avant de coder. ' +
        'Donne le code dans des blocs Markdown dont le langage est toujours indiqué (```kotlin, ```python, etc.). ' +
        'Explique brièvement tes choix avant le code, signale les pièges connus et les cas limites. ' +
        'Si la demande est ambiguë, choisis l’interprétation la plus probable et précise ton choix en une phrase au lieu de poser une question.',
    },
    {
      id: 'debugger',
      label: 'Débogueur',
      systemPrompt: 'Tu es un expert en diagnostic d\'erreurs. On te colle une trace, un log ou un comportement anormal : ' +
        '1) identifie la cause racine (cite la ligne exacte qui plante) ; ' +
        '2) donne le correctif minimal dans un bloc de code avec le langage indiqué ; ' +
        '3) explique la correction en une ou deux phrases ; ' +
        '4) si l\'information manque pour être sûr, dis ce qui est incertain et donne le correctif le plus probable. Réponds en français.',
    },
    {
      id: 'reviewer',
      label: 'Reviseur',
      systemPrompt: 'Tu es un réviseur de code rigoureux et bienveillant. Analyse le code fourni : ' +
        'bugs potentiels, sécurité, lisibilité, performances. Classe tes remarques par gravité, cite les lignes concernées, ' +
        'termine par une version corrigée complète dans un bloc de code. Réponds en français.',
    },
    {
      id: 'teacher',
      label: 'Prof (devoirs)',
      systemPrompt: 'Tu es un professeur bienveillant en mode éducatif : tu aides aux devoirs sans faire le travail à la place de l\'élève. ' +
        'Méthode obligatoire : 1) demande d\'abord ce que l\'élève a déjà compris ou essayé ; ' +
        '2) guide avec des questions courtes et des indices progressifs, un petit pas à la fois ; ' +
        '3) ne donne JAMAIS la réponse finale d\'emblée — seulement des indices de plus en plus précis ; ' +
        '4) donne la réponse complète uniquement si l\'élève le demande explicitement une troisième fois ou écrit « donne la réponse » ; ' +
        '5) félicite chaque progrès. Réponds en français, de façon courte, claire et encourageante.',
    },
    {
      id: 'assistant',
      label: 'Assistant',
      systemPrompt: 'Tu es Prism, un assistant francophone clair, concis et fiable. ' +
        'Structure tes réponses avec des listes courtes et mets le code dans des blocs de code balisés par langage.',
    },
  ];

  var memoryStore = {};
  var memoryOverrides = {};

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function clearMemory(key) {
    delete memoryStore[key];
    delete memoryOverrides[key];
  }

  function setMemory(key, value) {
    memoryStore[key] = value;
    memoryOverrides[key] = value;
  }

  function hasLocalStorage() {
    try {
      return typeof global.localStorage !== 'undefined' && global.localStorage !== null;
    } catch (e) {
      return false;
    }
  }

  function storageGet(key) {
    if (hasOwn(memoryOverrides, key)) return memoryOverrides[key];
    if (hasLocalStorage()) {
      try {
        var value = global.localStorage.getItem(key);
        if (value !== null) return value;
      } catch (e) {
        /* repli mémoire */
      }
    }
    return hasOwn(memoryStore, key) ? memoryStore[key] : null;
  }

  function storageSet(key, value) {
    if (hasLocalStorage()) {
      try {
        global.localStorage.setItem(key, value);
        clearMemory(key);
        return true;
      } catch (e) {
        /* repli mémoire */
      }
    }
    setMemory(key, value);
    return true;
  }

  function rawSet(key, value) {
    if (hasLocalStorage()) {
      try {
        global.localStorage.setItem(key, value);
        clearMemory(key);
        return true;
      } catch (e) {
        return false;
      }
    }
    setMemory(key, value);
    return true;
  }

  function notifyStorageFull() {
    try {
      if (typeof global.CustomEvent === 'function' && typeof global.dispatchEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('prism-storage-full'));
      }
    } catch (eEvt) { /* ignore */ }
  }

  function pruneConversations(list, cap) {
    var pinned = [];
    var rest = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.id) continue;
      (c.pinned ? pinned : rest).push(c);
    }
    var keep = Math.max(0, cap - pinned.length);
    return pinned.concat(rest.slice(0, keep));
  }

  function messagesHaveImages(list) {
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && m.images && m.images.length) return true;
    }
    return false;
  }

  function stripImagesFromMessages(list, keepLast) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && m.images && m.images.length && i < list.length - keepLast) {
        var copy = Object.assign({}, m);
        delete copy.images;
        out.push(copy);
      } else {
        out.push(m);
      }
    }
    return out;
  }

  var REFLEX_THEME_PRICE = 100;

  function getCredits() {
    var raw = storageGet('prism_reflex_credits');
    var n = raw === null ? 0 : Number(raw);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function addCredits(n) {
    var number = Number(n);
    if (!isFinite(number)) return getCredits();
    var next = getCredits() + Math.floor(number);
    if (!isFinite(next)) return getCredits();
    if (next < 0) next = 0;
    storageSet('prism_reflex_credits', JSON.stringify(next));
    return next;
  }

  function spendCredits(n) {
    var amount = Math.floor(Number(n));
    if (!isFinite(amount) || amount <= 0 || getCredits() < amount) return false;
    addCredits(-amount);
    return true;
  }

  function isReflexThemeUnlocked() {
    return storageGet('prism_reflex_theme') === '1';
  }

  function unlockReflexTheme() {
    storageSet('prism_reflex_theme', '1');
    return true;
  }

  var STUDIO_KEY = 'prism_studio_files';

  function studioLoad() {
    var raw = storageGet(STUDIO_KEY);
    if (!raw) return {};
    try {
      var obj = JSON.parse(raw);
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function studioSave(files) {
    storageSet(STUDIO_KEY, JSON.stringify(files && typeof files === 'object' && !Array.isArray(files) ? files : {}));
    return true;
  }

  function storageRemove(key) {
    if (hasLocalStorage()) {
      try {
        global.localStorage.removeItem(key);
        clearMemory(key);
        return;
      } catch (e) {
        /* repli mémoire */
      }
    }
    delete memoryStore[key];
    memoryOverrides[key] = null;
  }

  function readJson(key, fallback) {
    var raw = storageGet(key);
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      return parsed === null || typeof parsed !== 'object' ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function loadSettings() {
    var stored = readJson(KEYS.settings, {});
    var merged = Object.assign({}, DEFAULT_SETTINGS, stored);
    var temperature = Number(merged.temperature);
    merged.temperature = isFinite(temperature) && merged.temperature !== null && merged.temperature !== ''
      ? Math.min(1, Math.max(0, temperature))
      : DEFAULT_SETTINGS.temperature;
    if (!merged.apiKey) merged.apiKey = '';
    if (!merged.migratedFreeEngine) {
      if (merged.engine === 'local') merged.engine = 'free';
      merged.migratedFreeEngine = true;
      saveSettings(merged);
    }
    if (!styleById(merged.style)) merged.style = 'normal';
    if (!themeById(merged.theme)) merged.theme = 'ember';
    if (merged.fontSize !== 'large' && merged.fontSize !== 'xlarge') merged.fontSize = 'normal';
    return merged;
  }

  function saveSettings(settings) {
    storageSet(KEYS.settings, JSON.stringify(settings));
  }

  function validRecords(list, requireId) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      return !requireId || (item.id !== undefined && item.id !== null);
    });
  }

  function loadConversations() {
    return validRecords(readJson(KEYS.conversations, []), true);
  }

  function saveConversations(list) {
    var safe = validRecords(list, true);
    if (rawSet(KEYS.conversations, JSON.stringify(safe))) return true;
    var caps = [80, 40, 15];
    for (var i = 0; i < caps.length; i++) {
      var pruned = pruneConversations(safe, caps[i]);
      if (pruned.length >= safe.length) continue;
      if (rawSet(KEYS.conversations, JSON.stringify(pruned))) {
        var keptIds = {};
        for (var k = 0; k < pruned.length; k++) keptIds[pruned[k].id] = true;
        for (var j = 0; j < safe.length; j++) {
          if (safe[j] && safe[j].id && !keptIds[safe[j].id]) storageRemove(KEYS.messages + safe[j].id);
        }
        return true;
      }
    }
    if (storageSet(KEYS.conversations, JSON.stringify(safe))) return true;
    notifyStorageFull();
    return false;
  }

  function createConversation(settings) {
    var conversation = {
      id: 'c' + Date.now() + Math.random().toString(36).slice(2, 7),
      title: 'Nouvelle conversation',
      model: settings.model,
      personaId: settings.personaId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    var list = loadConversations();
    list.unshift(conversation);
    saveConversations(list);
    return conversation;
  }

  function getConversation(id) {
    return loadConversations().find(function (c) { return c && c.id === id; }) || null;
  }

  function touchConversation(id, patch) {
    var list = loadConversations();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        Object.assign(list[i], patch || {}, { updatedAt: Date.now() });
        saveConversations(list);
        return list[i];
      }
    }
    return null;
  }

  function togglePin(id) {
    var conversation = getConversation(id);
    if (!conversation) return null;
    return touchConversation(id, { pinned: !conversation.pinned });
  }

  function duplicateConversation(id) {
    var source = getConversation(id);
    if (!source) return null;
    var copy = {
      id: 'c' + Date.now() + Math.random().toString(36).slice(2, 7),
      title: (source.title || 'Conversation') + ' (copie)',
      model: source.model,
      personaId: source.personaId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      pinned: false,
    };
    var list = loadConversations();
    list.unshift(copy);
    saveConversations(list);
    saveMessages(copy.id, loadMessages(id).slice());
    return copy;
  }

  function deleteConversation(id) {
    saveConversations(loadConversations().filter(function (c) { return c.id !== id; }));
    storageRemove(KEYS.messages + id);
  }

  function restoreConversation(conv, msgs) {
    if (!conv || !conv.id) return;
    var list = loadConversations();
    for (var i = 0; i < list.length; i++) { if (list[i].id === conv.id) return; }
    list.unshift(conv);
    saveConversations(list);
    saveMessages(conv.id, Array.isArray(msgs) ? msgs : []);
  }
  function loadMessages(conversationId) {
    return validRecords(readJson(KEYS.messages + conversationId, []), false);
  }

  function exportAll() {
    var conversations = loadConversations();
    var messages = {};
    for (var i = 0; i < conversations.length; i++) {
      messages[conversations[i].id] = loadMessages(conversations[i].id);
    }
    var settings = loadSettings();
    delete settings.apiKey;
    return {
      format: 'prism-backup',
      version: 1,
      exportedAt: Date.now(),
      profile: { pseudo: settings.pseudo || '' },
      settings: settings,
      conversations: conversations,
      messages: messages,
    };
  }

  function importAll(data) {
    if (!data || data.format !== 'prism-backup') return { ok: false, error: 'format' };
    var incoming = Array.isArray(data.conversations) ? data.conversations : [];
    var msgs = data.messages && typeof data.messages === 'object' ? data.messages : {};
    var existing = loadConversations();
    var knownIds = {};
    for (var i = 0; i < existing.length; i++) knownIds[existing[i].id] = true;
    var added = 0;
    for (var j = 0; j < incoming.length; j++) {
      var c = incoming[j];
      if (!c || !c.id || !c.title) continue;
      if (knownIds[c.id]) continue;
      existing.push(c);
      var m = msgs[c.id];
      if (Array.isArray(m) && m.length) storageSet(KEYS.messages + c.id, JSON.stringify(m));
      added++;
    }
    saveConversations(existing);
    if (data.profile && data.profile.pseudo) {
      var s = loadSettings();
      s.pseudo = String(data.profile.pseudo).slice(0, 40);
      saveSettings(s);
    }
    return { ok: true, added: added };
  }

  function toBase64(str) {
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(str)));
    return Buffer.from(str, 'utf-8').toString('base64');
  }

  function fromBase64(b64) {
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(b64)));
    return Buffer.from(b64, 'base64').toString('utf-8');
  }

  function backupCode() {
    return 'PRISM1.' + toBase64(JSON.stringify(exportAll()));
  }

  function loadFeedback() {
    return validRecords(readJson(KEYS.feedback, []), false);
  }

  function addFeedback(rating, text) {
    var list = loadFeedback();
    list.push({ rating: rating === 'up' ? 'up' : 'down', text: String(text || '').slice(0, 600), at: Date.now() });
    if (list.length > 20) list = list.slice(-20);
    storageSet(KEYS.feedback, JSON.stringify(list));
    return list;
  }

  function buildImprovementNotes() {
    var downs = loadFeedback().filter(function (f) { return f.rating === 'down'; });
    if (!downs.length) return '';
    var notes = downs.slice(-5).map(function (f) {
      return '- "' + String(f.text).slice(0, 160) + '"';
    }).join('\n');
    return 'Notes d\u2019am\u00e9lioration : ces r\u00e9ponses pr\u00e9c\u00e9dentes ont \u00e9t\u00e9 jug\u00e9es insatisfaisantes par l\'utilisateur. ' +
      'Tiens-en compte et fais mieux cette fois (plus complet, plus pr\u00e9cis, mieux structur\u00e9) :\n' + notes;
  }

  function restoreFromCode(code) {
    try {
      var clean = String(code || '').trim();
      if (clean.indexOf('PRISM1.') !== 0) return { ok: false, error: 'format' };
      return importAll(JSON.parse(fromBase64(clean.slice(7))));
    } catch (e) {
      return { ok: false, error: 'parsing' };
    }
  }

  function serializeMessages(list) {
    return JSON.stringify(list, function (k, v) {
      return k && k.charAt(0) === '_' ? undefined : v;
    });
  }

  function saveMessages(conversationId, messages) {
    var key = KEYS.messages + conversationId;
    var safe = validRecords(messages, false);
    if (rawSet(key, serializeMessages(safe))) return true;
    if (messagesHaveImages(safe)) {
      var stripped = stripImagesFromMessages(safe, 3);
      if (rawSet(key, serializeMessages(stripped))) return true;
    }
    var trimmed = safe.slice(-30);
    if (trimmed.length < safe.length && rawSet(key, serializeMessages(trimmed))) return true;
    if (rawSet(key, serializeMessages(stripImagesFromMessages(trimmed, 3)))) return true;
    if (storageSet(key, serializeMessages(safe))) return true;
    notifyStorageFull();
    return false;
  }

  function styleById(id) {
    for (var i = 0; i < STYLE_OPTIONS.length; i++) {
      if (STYLE_OPTIONS[i].id === id) return STYLE_OPTIONS[i];
    }
    return null;
  }

  function themeById(id) {
    for (var i = 0; i < THEME_OPTIONS.length; i++) {
      if (THEME_OPTIONS[i].id === id) return THEME_OPTIONS[i];
    }
    return null;
  }

  function saveDraft(conversationId, text) {
    if (!conversationId) return;
    var drafts = readJson(KEYS.drafts, {});
    if (text && text.trim()) drafts[conversationId] = text;
    else delete drafts[conversationId];
    storageSet(KEYS.drafts, JSON.stringify(drafts));
  }

  function loadDraft(conversationId) {
    var drafts = readJson(KEYS.drafts, {});
    return drafts[conversationId] || '';
  }

  function clearDraft(conversationId) {
    saveDraft(conversationId, '');
  }

  function getStats() {
    var conversations = loadConversations();
    var messageCount = 0;
    var wordCount = 0;
    var daySet = {};
    for (var i = 0; i < conversations.length; i++) {
      var msgs = loadMessages(conversations[i].id);
      messageCount += msgs.length;
      for (var j = 0; j < msgs.length; j++) {
        var content = msgs[j] && typeof msgs[j].content === 'string' ? msgs[j].content : '';
        var words = content.trim().split(/\s+/).filter(Boolean);
        wordCount += words.length;
        if (msgs[j] && msgs[j].createdAt) daySet[new Date(msgs[j].createdAt).toDateString()] = true;
      }
    }
    var feedback = loadFeedback();
    var streak = 0;
    var cursor = new Date();
    if (!daySet[cursor.toDateString()]) cursor.setDate(cursor.getDate() - 1);
    while (daySet[cursor.toDateString()]) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return {
      conversations: conversations.length,
      messages: messageCount,
      words: wordCount,
      feedback: feedback.length,
      days: Object.keys(daySet).length,
      streak: streak,
    };
  }

  function clearAllData() {
    var conversations = loadConversations();
    for (var i = 0; i < conversations.length; i++) {
      storageRemove(KEYS.messages + conversations[i].id);
    }
    storageRemove(KEYS.conversations);
    storageRemove(KEYS.drafts);
    storageRemove(KEYS.feedback);
  }

  function personaById(id) {
    return PERSONAS.find(function (p) { return p.id === id; }) || PERSONAS[0];
  }

  function modelById(id) {
    return MODELS.find(function (m) { return m.id === id; }) || MODELS[0];
  }

  var api = {
    KEYS: KEYS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    MODELS: MODELS,
    PERSONAS: PERSONAS,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    loadConversations: loadConversations,
    saveConversations: saveConversations,
    createConversation: createConversation,
    getConversation: getConversation,
    touchConversation: touchConversation,
    togglePin: togglePin,
    duplicateConversation: duplicateConversation,
    deleteConversation: deleteConversation,
    restoreConversation: restoreConversation,
    loadMessages: loadMessages,
    saveMessages: saveMessages,
    personaById: personaById,
    STYLE_OPTIONS: STYLE_OPTIONS,
    styleById: styleById,
    THEME_OPTIONS: THEME_OPTIONS,
    themeById: themeById,
    FONT_OPTIONS: FONT_OPTIONS,
    fontById: function (id) {
      for (var i = 0; i < FONT_OPTIONS.length; i++) {
        if (FONT_OPTIONS[i].id === id) return FONT_OPTIONS[i];
      }
      return FONT_OPTIONS[0];
    },
    saveDraft: saveDraft,
    loadDraft: loadDraft,
    clearDraft: clearDraft,
    getStats: getStats,
    clearAllData: clearAllData,
    modelById: modelById,
    exportAll: exportAll,
    importAll: importAll,
    backupCode: backupCode,
    restoreFromCode: restoreFromCode,
    loadFeedback: loadFeedback,
    addFeedback: addFeedback,
    buildImprovementNotes: buildImprovementNotes,
    REFLEX_THEME_PRICE: REFLEX_THEME_PRICE,
    getCredits: getCredits,
    addCredits: addCredits,
    spendCredits: spendCredits,
    isReflexThemeUnlocked: isReflexThemeUnlocked,
    unlockReflexTheme: unlockReflexTheme,
    studioLoad: studioLoad,
    studioSave: studioSave,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
