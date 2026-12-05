/*
 * Prism AI — boucle agent : le modèle écrit du ```run-js```,
 * l'app exécute le code, réinjecte le résultat, jusqu'à la réponse finale.
 * Pure et injectable → testable sans réseau ni DOM.
 */
(function (global) {
  'use strict';

  var TOOL_LANG = 'run-js';

  var SEARCH_LANG = 'search-web';

  var TOOL_INSTRUCTIONS = [
    '',
    'Tu es un agent autonome qui s\'informe et se v\u00e9rifie avant de r\u00e9pondre. Protocole :',
    '1. R\u00e9fl\u00e9chis au probl\u00e8me et d\u00e9compose-le en \u00e9tapes avant de r\u00e9pondre.',
    '2. Pour tout calcul, traitement de donn\u00e9es, simulation ou v\u00e9rification, \u00e9cris un bloc :',
    '```run-js',
    '// ton code \u2014 d\u00e9finit une variable `result` et/ou utilise console.log()',
    '```',
    'Le code sera ex\u00e9cut\u00e9 pour de vrai et tu recevras le r\u00e9sultat. N\'invente JAMAIS un r\u00e9sultat : ex\u00e9cute-le.',
    '3. Pour tout fait pr\u00e9cis, dat\u00e9, chiffr\u00e9 ou que tu n\'es pas certain de conna\u00eetre, INFORME-TOI',
    '   avant de r\u00e9pondre en \u00e9crivant un bloc :',
    '```search-web',
    'ta requ\u00eate de recherche',
    '```',
    'Tu recevras des r\u00e9sultats de recherche r\u00e9els. Cite ce que tu as trouv\u00e9 au lieu de deviner.',
    '4. Si une ex\u00e9cution renvoie une erreur, corrige ton code et relance-le au lieu de deviner.',
    '5. Avant ta r\u00e9ponse finale, relis-toi : chaque affirmation est-elle v\u00e9rifi\u00e9e (ex\u00e9cution) ou',
    '   document\u00e9e (recherche) ? Utilise les outils autant de fois que n\u00e9cessaire, puis r\u00e9ponds',
    '   en fran\u00e7ais en t\'appuyant uniquement sur ce que tu as r\u00e9ellement obtenu.',
  ].join('\n');

  function extractToolCall(text) {
    if (!text) return null;
    var langs = [TOOL_LANG, SEARCH_LANG];
    var best = null;
    for (var i = 0; i < langs.length; i++) {
      var re = new RegExp('```' + langs[i] + '\\s*\\n([\\s\\S]*?)```', 'g');
      var match;
      while ((match = re.exec(text)) !== null) {
        if (!best || match.index > best.index) {
          best = { lang: langs[i], code: match[1].trim(), full: match[0], index: match.index };
        }
      }
    }
    return best;
  }

  function stringifyValue(value) {
    if (value === undefined) return 'undefined';
    try {
      var json = JSON.stringify(value, null, 2);
      return json === undefined ? String(value) : json;
    } catch (e) {
      return String(value);
    }
  }

  function formatToolResult(result) {
    if (!result) return 'Aucun résultat.';
    var parts = [];
    if (result.logs && result.logs.length) {
      parts.push('Logs:\n' + result.logs.join('\n'));
    }
    if (result.ok) {
      parts.push('Résultat: ' + stringifyValue(result.result));
    } else {
      parts.push('Erreur: ' + (result.error || 'inconnue'));
    }
    return parts.join('\n') || 'Exécution terminée.';
  }

  function buildToolFeedback(result) {
    return 'Résultat de l\'exécution de ton code :\n' + formatToolResult(result) +
      '\n\nDonne maintenant ta réponse finale en français (ou écris un nouveau bloc ```' + TOOL_LANG +
      '``` si un autre calcul est nécessaire).';
  }

  async function runAgentLoop(options) {
    var apiMessages = options.apiMessages;
    var streamFn = options.streamFn;
    var runJavaScript = options.runJavaScript;
    var searchWeb = options.searchWeb;
    var onDelta = options.onDelta || function () {};
    var onToolStart = options.onToolStart || function () {};
    var onToolEnd = options.onToolEnd || function () {};
    var maxRounds = options.maxRounds || 4;
    var toolTimeoutMs = options.toolTimeoutMs || 5000;

    if (!runJavaScript) {
      var runner = global.PrismRunner || (typeof require !== 'undefined' ? require('./runner.js') : null);
      if (!runner) throw new Error('Runner indisponible');
      runJavaScript = runner.runJavaScript;
    }

    var text = '';
    var rounds = 0;
    var toolRuns = 0;

    for (var round = 0; round < maxRounds; round++) {
      rounds = round + 1;
      text = '';
      await streamFn(apiMessages, function (chunk) {
        text += (chunk || '');
        onDelta(chunk || '');
      });

      var tool = extractToolCall(text);
      if (!tool) break;

      apiMessages.push({ role: 'assistant', content: text });
      onToolStart(tool);
      var result;
      if (tool.lang === SEARCH_LANG) {
        result = typeof searchWeb === 'function'
          ? await searchWeb(tool.code, toolTimeoutMs)
          : { ok: false, error: 'recherche indisponible' };
      } else {
        result = await runJavaScript(tool.code, toolTimeoutMs);
      }
      toolRuns++;
      onToolEnd(tool, result);
      apiMessages.push({ role: 'user', content: buildToolFeedback(result) });
      text = '';
    }

    return { text: text, rounds: rounds, toolRuns: toolRuns };
  }

  var api = {
    TOOL_LANG: TOOL_LANG,
    SEARCH_LANG: SEARCH_LANG,
    TOOL_INSTRUCTIONS: TOOL_INSTRUCTIONS,
    extractToolCall: extractToolCall,
    formatToolResult: formatToolResult,
    buildToolFeedback: buildToolFeedback,
    runAgentLoop: runAgentLoop,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismAgent = api;
})(typeof window !== 'undefined' ? window : globalThis);
