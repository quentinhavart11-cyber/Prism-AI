/*
 * Prism AI — boucle agent : le modèle écrit du ```run-js```,
 * l'app exécute le code, réinjecte le résultat, jusqu'à la réponse finale.
 * Pure et injectable → testable sans réseau ni DOM.
 */
(function (global) {
  'use strict';

  var TOOL_LANG = 'run-js';

  var TOOL_INSTRUCTIONS = [
    '',
    'Tu es un agent autonome avec accès à un interpréteur JavaScript RÉEL. Protocole :',
    '1. Réfléchis au problème et décompose-le en étapes avant de répondre.',
    '2. Dès qu\'un calcul, un traitement de données, une simulation ou une vérification est utile,',
    '   écris un bloc :',
    '```run-js',
    '// ton code — définit une variable `result` et/ou utilise console.log()',
    '```',
    'Le code sera exécuté pour de vrai et tu recevras le résultat. N\'invente JAMAIS un résultat : exécute-le.',
    '3. Si l\'exécution renvoie une erreur, corrige ton code et relance-le au lieu de deviner.',
    '4. Utilise l\'outil autant de fois que nécessaire, puis donne ta réponse finale en français,',
    '   en t\'appuyant sur les résultats réellement obtenus.',
  ].join('\n');

  function extractToolCall(text) {
    if (!text) return null;
    var re = new RegExp('```' + TOOL_LANG + '\\s*\\n([\\s\\S]*?)```', 'g');
    var match;
    var last = null;
    while ((match = re.exec(text)) !== null) {
      last = match;
    }
    return last ? { code: last[1].trim(), full: last[0] } : null;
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
        text += chunk;
        onDelta(chunk);
      });

      var tool = extractToolCall(text);
      if (!tool) break;

      apiMessages.push({ role: 'assistant', content: text });
      onToolStart(tool);
      var result = await runJavaScript(tool.code, toolTimeoutMs);
      toolRuns++;
      onToolEnd(tool, result);
      apiMessages.push({ role: 'user', content: buildToolFeedback(result) });
      text = '';
    }

    return { text: text, rounds: rounds, toolRuns: toolRuns };
  }

  var api = {
    TOOL_LANG: TOOL_LANG,
    TOOL_INSTRUCTIONS: TOOL_INSTRUCTIONS,
    extractToolCall: extractToolCall,
    formatToolResult: formatToolResult,
    buildToolFeedback: buildToolFeedback,
    runAgentLoop: runAgentLoop,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismAgent = api;
})(typeof window !== 'undefined' ? window : globalThis);
