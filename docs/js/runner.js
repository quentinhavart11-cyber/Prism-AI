/*
 * Prism AI — interpréteur JavaScript pour le mode agent.
 * Navigateur : Web Worker jetable (timeout → termination). Node : module vm.
 * Ne JAMAIS exécuter sur le thread principal (une boucle infinie figerait l'UI).
 */
(function (global) {
  'use strict';

  var DEFAULT_TIMEOUT_MS = 5000;

  var WORKER_SOURCE = [
    'self.onmessage = function (event) {',
    '  var logs = [];',
    '  console.log = function () {',
    '    var parts = [];',
    '    for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));',
    '    logs.push(parts.join(" "));',
    '  };',
    '  function safeClone(value) {',
    '    if (value === undefined) return undefined;',
    '    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return String(value); }',
    '  }',
    '  try {',
    '    var fn = new Function(event.data.code + "\\n;return (typeof result !== \\"undefined\\") ? result : undefined;");',
    '    var value = fn();',
    '    self.postMessage({ ok: true, result: safeClone(value), logs: logs });',
    '  } catch (error) {',
    '    self.postMessage({ ok: false, error: String((error && error.message) || error), logs: logs });',
    '  }',
    '};',
  ].join('\n');

  function runInBrowser(code, timeoutMs) {
    return new Promise(function (resolve) {
      var blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
      var url = URL.createObjectURL(blob);
      var worker = new Worker(url);
      var finished = false;

      var timer = setTimeout(function () {
        if (finished) return;
        finished = true;
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve({ ok: false, error: 'Délai dépassé (' + timeoutMs + ' ms) — boucle infinie probable.', logs: [] });
      }, timeoutMs);

      worker.onmessage = function (event) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve(event.data);
      };
      worker.onerror = function (event) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve({ ok: false, error: (event && event.message) || 'Erreur dans le worker.', logs: [] });
      };
      worker.postMessage({ code: code });
    });
  }

  function runInNode(code, timeoutMs) {
    var vm = require('vm');
    var logs = [];
    var context = null;
    try {
      var sandbox = Object.create(null);
      context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
      new vm.Script([
        'var logs = [];',
        'var console = { log: function () {',
        '  var parts = [];',
        '  for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));',
        '  logs.push(parts.join(" "));',
        '} };'
      ].join('\n')).runInContext(context);
      var wrapper = '(function(){ ' + code +
        '\n;return (typeof result !== "undefined") ? result : undefined; })()';
      var value = new vm.Script(wrapper).runInContext(context, { timeout: timeoutMs });
      logs = JSON.parse(JSON.stringify(vm.runInContext('logs', context)));
      return { ok: true, result: value, logs: logs };
    } catch (error) {
      if (context) {
        try { logs = JSON.parse(JSON.stringify(vm.runInContext('logs', context))); } catch (eLogs) {}
      }
      var message = String((error && error.message) || error);
      if (/timed out/i.test(message)) message = 'Délai dépassé (' + timeoutMs + ' ms) — boucle infinie probable.';
      return { ok: false, error: message, logs: logs };
    }
  }

  function runJavaScript(code, timeoutMs) {
    var t = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
    if (!code || !String(code).trim()) {
      return Promise.resolve({ ok: false, error: 'Code vide.', logs: [] });
    }
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return runInBrowser(code, t);
    }
    return Promise.resolve(runInNode(code, t));
  }

  var api = { runJavaScript: runJavaScript, DEFAULT_TIMEOUT_MS: DEFAULT_TIMEOUT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismRunner = api;
})(typeof window !== 'undefined' ? window : globalThis);
