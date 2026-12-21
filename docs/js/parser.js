/*
 * Prism AI — parsing pur (testable sous Node comme dans le navigateur).
 * - parseMessage   : contenu Markdown → segments texte / blocs de code
 * - parseSseLine   : ligne SSE Mistral → delta / done / ignorée
 * - deriveTitle    : titre de conversation depuis le premier message
 */
(function (global) {
  'use strict';

  var FENCE = '```';
  var FENCED_BLOCK_RE = /```([^\s`]+)?[ \t]*\r?\n?([\s\S]*?)```/g;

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
        code: match[2].replace(/(?:\r?\n)+$/, ''),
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
      var finishReason = choice && typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
      if (content) return { type: 'delta', content: content, finishReason: finishReason };
      if (finishReason) return { type: 'finish', finishReason: finishReason };
      return { type: 'ignored' };
    } catch (e) {
      return { type: 'ignored' };
    }
  }

  function deriveTitle(text) {
    var t = String(text || '').trim().replace(/\s+/g, ' ');
    if (!t) return 'Nouvelle conversation';
    return t.length > 48 ? t.slice(0, 48) + '…' : t;
  }

  /* ---------- Rendu Markdown (texte brut -> HTML sûr) ---------- */

  var INLINE_CODE_RE = /`([^`\n]+)`/g;
  var LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  var BARE_URL_RE = /(^|[\s(])((?:https?:\/\/)[^\s<)\]]+)/g;
  var BOLD_RE = /\*\*([^*\n]+)\*\*/g;
  var ITALIC_RE = /(^|[\s(])\*([^\s*][^*\n]*?)\*(?=$|[\s).,!?;:])/g;

  function escapeHtmlText(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderInline(text) {
    var escaped = escapeHtmlText(text);
    var codes = [];
    escaped = escaped.replace(INLINE_CODE_RE, function (m, code) {
      codes.push('<code class="inline-code">' + code + '</code>');
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    escaped = escaped.replace(LINK_RE, function (m, label, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
    escaped = escaped.replace(BARE_URL_RE, function (m, pre, url) {
      var trail = '';
      var clean = url.replace(/[.,;:!?…]+$/, function (t) { trail = t; return ''; });
      return pre + '<a href="' + clean + '" target="_blank" rel="noopener noreferrer">' + clean + '</a>' + trail;
    });
    escaped = escaped.replace(BOLD_RE, '<strong>$1</strong>');
    escaped = escaped.replace(ITALIC_RE, '$1<em>$2</em>');
    escaped = escaped.replace(/\u0000(\d+)\u0000/g, function (m, i) { return codes[Number(i)]; });
    return escaped;
  }

  function formatText(text) {
    var lines = String(text || '').split('\n');
    var html = '';
    var listType = null;
    var paragraph = [];

    function flushParagraph() {
      if (!paragraph.length) return;
      html += '<div class="seg-text">' + renderInline(paragraph.join('\n')) + '</div>';
      paragraph = [];
    }
    function flushList() {
      if (!listType) return;
      html += listType === 'ul' ? '</ul>' : '</ol>';
      listType = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var trimmed = line.trim();
      var heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      var ul = trimmed.match(/^[-*]\s+(.*)$/);
      var ol = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (heading) {
        flushParagraph(); flushList();
        html += '<div class="md-heading md-h' + heading[1].length + '">' + renderInline(heading[2]) + '</div>';
      } else if (ul) {
        flushParagraph();
        if (listType !== 'ul') { flushList(); html += '<ul class="md-list">'; listType = 'ul'; }
        html += '<li>' + renderInline(ul[1]) + '</li>';
      } else if (ol) {
        flushParagraph();
        if (listType !== 'ol') { flushList(); html += '<ol class="md-list">'; listType = 'ol'; }
        html += '<li>' + renderInline(ol[1]) + '</li>';
      } else if (!trimmed) {
        flushParagraph(); flushList();
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph(); flushList();
    return html;
  }

  var api = {
    parseMessage: parseMessage,
    parseSseLine: parseSseLine,
    deriveTitle: deriveTitle,
    renderInline: renderInline,
    formatText: formatText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
