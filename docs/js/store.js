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
  };

  var DEFAULT_SETTINGS = {
    apiKey: '',
    model: 'codestral-latest',
    personaId: 'developer',
    temperature: 0.7,
    agentMode: true,
    engine: 'local',
  };

  var MODELS = [
    { id: 'codestral-latest', label: 'Codestral', hint: 'Spécialiste code' },
    { id: 'mistral-large-latest', label: 'Mistral Large', hint: 'Le plus capable' },
    { id: 'mistral-small-latest', label: 'Mistral Small', hint: 'Rapide et économe' },
  ];

  var PERSONAS = [
    {
      id: 'developer',
      label: 'Développeur',
      systemPrompt: 'Tu es un développeur logiciel senior. Réponds en français. ' +
        'Décompose les problèmes complexes en étapes claires avant de coder. ' +
        'Fournis du code complet, idiomatique, exécutable et prêt à l\'emploi dans des blocs de code Markdown ' +
        'dont le langage est toujours indiqué (```kotlin, ```python, etc.). ' +
        'Explique brièvement tes choix avant le code, signale les pièges connus et les cas limites.',
    },
    {
      id: 'debugger',
      label: 'Débogueur',
      systemPrompt: 'Tu es un expert en diagnostic d\'erreurs. On te colle une trace, un log ou un comportement anormal : ' +
        '1) identifie la cause racine ; 2) donne le correctif minimal dans un bloc de code avec le langage indiqué ; ' +
        '3) explique la correction en une ou deux phrases. Réponds en français.',
    },
    {
      id: 'reviewer',
      label: 'Reviseur',
      systemPrompt: 'Tu es un réviseur de code rigoureux et bienveillant. Analyse le code fourni : ' +
        'bugs potentiels, sécurité, lisibilité, performances. Classe tes remarques par gravité, cite les lignes concernées, ' +
        'termine par une version corrigée complète dans un bloc de code. Réponds en français.',
    },
    {
      id: 'assistant',
      label: 'Assistant',
      systemPrompt: 'Tu es Prism, un assistant francophone clair, concis et fiable. ' +
        'Structure tes réponses avec des listes courtes et mets le code dans des blocs de code balisés par langage.',
    },
  ];

  function storageGet(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      global.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      global.localStorage.removeItem(key);
    } catch (e) {
      /* stockage indisponible : ignoré */
    }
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
    merged.temperature = Math.min(1, Math.max(0, Number(merged.temperature) || 0));
    if (!merged.apiKey) merged.apiKey = '';
    return merged;
  }

  function saveSettings(settings) {
    storageSet(KEYS.settings, JSON.stringify(settings));
  }

  function loadConversations() {
    var list = readJson(KEYS.conversations, []);
    return Array.isArray(list) ? list : [];
  }

  function saveConversations(list) {
    storageSet(KEYS.conversations, JSON.stringify(list));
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
    return loadConversations().find(function (c) { return c.id === id; }) || null;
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

  function deleteConversation(id) {
    saveConversations(loadConversations().filter(function (c) { return c.id !== id; }));
    storageRemove(KEYS.messages + id);
  }

  function loadMessages(conversationId) {
    var list = readJson(KEYS.messages + conversationId, []);
    return Array.isArray(list) ? list : [];
  }

  function saveMessages(conversationId, messages) {
    storageSet(KEYS.messages + conversationId, JSON.stringify(messages));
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
    createConversation: createConversation,
    getConversation: getConversation,
    touchConversation: touchConversation,
    deleteConversation: deleteConversation,
    loadMessages: loadMessages,
    saveMessages: saveMessages,
    personaById: personaById,
    modelById: modelById,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
