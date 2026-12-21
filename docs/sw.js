/*
 * Prism AI — service worker (PWA).
 * Stratégie : réseau d'abord pour l'app (HTML/JS/CSS/manifest) → les mises à
 * jour arrivent TOUT SEUL à l'ouverture, sans action de l'utilisateur.
 * Cache en repli (hors-ligne). Les appels API ne sont JAMAIS mis en cache.
 */
'use strict';

var CACHE_NAME = 'prism-ai-v231';
var SHELL = [
  './',
  './index.html',
  './jeu.html',
  './memo.html',
  './css/style.css?v=231',
  './js/parser.js?v=231',
  './js/highlight.js?v=231',
  './js/store.js?v=231',
  './js/mistral.js?v=231',
  './js/runner.js?v=231',
  './js/agent.js?v=231',
  './js/local.js?v=231',
  './js/free.js?v=231',
  './js/imagegen.js?v=231',
  './js/slides.js?v=231',
  './js/search.js?v=231',
  './js/zip.js?v=231',
  './js/video-voice.js?v=231',
  './js/video-story.js?v=231',
  './js/video-export.js?v=231',
  './js/videos.js?v=231',
  './js/video-engine.js?v=231',
  './js/app.js?v=231',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/logo-alpha.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/maskable-512.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) { return key !== CACHE_NAME; })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isStaticAsset(url) {
  return url.pathname.indexOf('/icons/') !== -1 || url.pathname.indexOf('/fonts/') !== -1;
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        return cached || fetch(request);
      })
    );
    return;
  }

  event.respondWith(
    fetch(request, { cache: 'no-cache' }).then(function (response) {
      if (response && response.status === 200 && response.type === 'basic') {
        var clone = response.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(request, clone);
        });
      }
      return response;
    }).catch(function () {
      return caches.match(request).then(function (cached) {
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
