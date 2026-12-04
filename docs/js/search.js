/*
 * Prism AI — auto-information : recherche web sans clé (Wikipedia, CORS ouvert).
 * L'agent écrit un bloc ```search-web``` avec sa requête ; l'app interroge
 * l'API publique et réinjecte les résultats dans la boucle de raisonnement.
 */
(function (global) {
  'use strict';

  var TIMEOUT_MS = 8000;

  function prismError(type, extra) {
    var err = new Error(type);
    err.prismaError = Object.assign({ type: type }, extra || {});
    return err;
  }

  function buildSearchUrl(query, lang) {
    return 'https://' + lang + '.wikipedia.org/w/api.php' +
      '?action=query&list=search&srlimit=3&format=json&origin=*&srsearch=' +
      encodeURIComponent(query);
  }

  function buildExtractUrl(title, lang) {
    return 'https://' + lang + '.wikipedia.org/w/api.php' +
      '?action=query&prop=extracts&exintro=1&explaintext=1&format=json&origin=*&titles=' +
      encodeURIComponent(title);
  }

  function pickExtracts(data) {
    try {
      var pages = data && data.query && data.query.pages;
      if (!pages) return '';
      var out = [];
      for (var id in pages) {
        if (Object.prototype.hasOwnProperty.call(pages, id) && pages[id].extract) {
          var text = String(pages[id].extract).replace(/\s+/g, ' ').trim();
          if (text) out.push(text.slice(0, 600));
        }
      }
      return out.join('\n\n');
    } catch (e) {
      return '';
    }
  }

  function formatSearchResults(data) {
    try {
      var hits = data && data.query && data.query.search;
      if (!hits || !hits.length) return 'Aucun résultat.';
      return hits.map(function (h) { return h.title; }).join(' ; ');
    } catch (e) {
      return 'Aucun résultat.';
    }
  }

  function fetchWithTimeout(url, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, timeoutMs || TIMEOUT_MS);
    return fetch(url, controller ? { signal: controller.signal } : {})
      .then(function (response) {
        clearTimeout(timer);
        if (!response || !response.ok) throw prismError('network', { detail: 'HTTP ' + (response ? response.status : '?') });
        return response.json();
      })
      .catch(function (err) {
        clearTimeout(timer);
        throw err && err.prismaError ? err : prismError('network', { detail: String((err && err.message) || err) });
      });
  }

  function search(query, timeoutMs) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve('Aucun résultat.');
    var lang = /[\u00C0-\u024F]/.test(q) ? 'fr' : 'en';
    return fetchWithTimeout(buildSearchUrl(q, lang), timeoutMs)
      .then(function (data) {
        var titles = formatSearchResults(data);
        if (titles === 'Aucun résultat.') return titles;
        var first = String(data.query.search[0].title);
        return fetchWithTimeout(buildExtractUrl(first, lang), timeoutMs)
          .then(function (extractData) {
            var extracts = pickExtracts(extractData);
            return extracts
              ? 'Résultats pour « ' + q + ' » :\n' + titles + '\n\nExtrait (' + first + ') :\n' + extracts
              : 'Résultats pour « ' + q + ' » :\n' + titles;
          });
      });
  }

  var api = {
    search: search,
    buildSearchUrl: buildSearchUrl,
    buildExtractUrl: buildExtractUrl,
    pickExtracts: pickExtracts,
    formatSearchResults: formatSearchResults,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
