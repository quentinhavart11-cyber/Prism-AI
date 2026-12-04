/*
 * Prism AI — coloration syntaxique sans dépendance.
 * Tokeniseur unique : commentaires, chaînes, annotations, nombres, mots-clés.
 * Sortie HTML échappée (sûre contre l'injection via le contenu du modèle).
 */
(function (global) {
  'use strict';

  var KEYWORDS = [
    'if', 'else', 'for', 'while', 'return', 'break', 'continue', 'try', 'catch',
    'finally', 'throw', 'true', 'false', 'null', 'this', 'super', 'new', 'in',
    'is', 'as', 'not', 'and', 'or', 'import', 'package', 'class', 'interface',
    'enum', 'extends', 'implements', 'public', 'private', 'protected', 'static',
    'final', 'void', 'int', 'long', 'float', 'double', 'boolean', 'char', 'byte',
    'short', 'const', 'let', 'var', 'function', 'async', 'await', 'yield', 'of',
    'elif', 'def', 'lambda', 'pass', 'None', 'True', 'False', 'self', 'from',
    'fun', 'val', 'when', 'object', 'suspend', 'override', 'data', 'sealed',
    'companion', 'internal', 'init', 'typealias', 'abstract', 'open', 'operator',
  ];

  var kwPattern = KEYWORDS.map(function (k) {
    return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('|');

  var TOKEN_RE = new RegExp(
    '(?<comment>//[^\\n\\r]*|#[^\\n\\r]*|/\\*[\\s\\S]*?\\*/)' +
    '|(?<string>"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)' +
    '|(?<annotation>@\\w+)' +
    '|(?<number>\\b0x[0-9A-Fa-f]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[fFlLdDuU])?\\b)' +
    '|(?<keyword>\\b(?:' + kwPattern + ')\\b)',
    'g'
  );

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function classFor(groups) {
    if (groups.comment) return 'tok-com';
    if (groups.string) return 'tok-str';
    if (groups.annotation) return 'tok-ann';
    if (groups.number) return 'tok-num';
    return 'tok-kw';
  }

  function highlight(code) {
    var html = '';
    var last = 0;
    var match;
    TOKEN_RE.lastIndex = 0;
    while ((match = TOKEN_RE.exec(code)) !== null) {
      if (match[0].length === 0) {
        TOKEN_RE.lastIndex += 1;
        continue;
      }
      if (match.index > last) html += escapeHtml(code.slice(last, match.index));
      html += '<span class="' + classFor(match.groups) + '">' + escapeHtml(match[0]) + '</span>';
      last = match.index + match[0].length;
    }
    html += escapeHtml(code.slice(last));
    return html;
  }

  var api = { highlight: highlight, escapeHtml: escapeHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismHighlighter = api;
})(typeof window !== 'undefined' ? window : globalThis);
