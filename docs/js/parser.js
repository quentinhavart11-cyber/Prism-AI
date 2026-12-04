/*
 * Prism AI — parsing pur (testable sous Node comme dans le navigateur).
 * - parseMessage   : contenu Markdown → segments texte / blocs de code
 * - parseSseLine   : ligne SSE Mistral → delta / done / ignorée
 * - deriveTitle    : titre de conversation depuis le premier message
 */
(function (global) {
  'use strict';

  var FENCE = '```';
  var FENCED_BLOCK_RE = /```(\w+)?[ \t]*\n?([\s\S]*?)```/g;

  function parseMessage(content, options) {
    var streaming = !!(options && options.streaming);
    if (!content || !content.trim()) return [];

    var normalized = content;
    var fenceCount = content.split(FENCE).length - 1;
    if (fenceCount % 2 === 1) {
      normalized = content + '\n' + FENCE;
    }

    var segments = [];
    var index = 0;
    var match;
    FENCED_BLOCK_RE.lastIndex = 0;
    while ((match = FENCED_BLOCK_RE.exec(normalized)) !== null) {
      if (match.index > index) {
        segments.push({ text: normalized.slice(index, match.index) });
      }
      segments.push({
        code: match[2].replace(/\n+$/, ''),
        language: match[1] || 'text',
        streaming: streaming && match.index + match[0].length === normalized.length,
      });
      index = match.index + match[0].length;
    }
    if (index < normalized.length) {
      segments.push({ text: normalized.slice(index) });
    }
    return segments.filter(function (s) {
      return (s.text && s.text.trim()) || (s.code && s.code.trim());
    });
  }

  function parseSseLine(rawLine) {
    var line = String(rawLine || '').trim();
    if (line.indexOf('data:') !== 0) return { type: 'ignored' };
    var payload = line.slice(5).trim();
    if (!payload) return { type: 'ignored' };
    if (payload === '[DONE]') return { type: 'done' };
    try {
      var chunk = JSON.parse(payload);
      var choice = chunk && chunk.choices && chunk.choices[0];
      var delta = choice && choice.delta;
      var content = delta && typeof delta.content === 'string' ? delta.content : '';
      return content ? { type: 'delta', content: content } : { type: 'ignored' };
    } catch (e) {
      return { type: 'ignored' };
    }
  }

  function deriveTitle(text) {
    var t = String(text || '').trim().replace(/\s+/g, ' ');
    if (!t) return 'Nouvelle conversation';
    return t.length > 48 ? t.slice(0, 48) + '…' : t;
  }

  var api = { parseMessage: parseMessage, parseSseLine: parseSseLine, deriveTitle: deriveTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
