/* Core Code World gateway — minimal offline shell.
   Cache only this app's public shell assets. Never cache third-party pages,
   user-specific navigations, authentication responses, or form submissions. */
(function () {
  'use strict';
  var VERSION = '20261207worldpwa1';
  var CACHE = 'mdm1-world-' + VERSION;
  var SHELL = [
    '/world/', '/world/index.html', '/world/browser.js', '/world/pwa.js',
    '/world/manifest.webmanifest', '/world/icon-192.png', '/world/icon-512.png',
    '/world/icon-maskable-192.png', '/world/icon-maskable-512.png',
    '/world/logo.svg', '/world/apple-touch-icon.png', '/css/global.css'
  ];

  function isShellRequest(url, request) {
    if (SHELL.indexOf(url.pathname) !== -1) return true;
    return request.mode === 'navigate' &&
      (url.pathname === '/world/' || url.pathname === '/world/index.html');
  }

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all(SHELL.map(function (path) {
        return cache.add(new Request(path, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); }));
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key.indexOf('mdm1-world-') === 0 && key !== CACHE;
      }).map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); }));
  });

  self.addEventListener('fetch', function (event) {
    var request = event.request;
    if (request.method !== 'GET') return;
    var url = new URL(request.url);
    if (url.origin !== self.location.origin || !isShellRequest(url, request)) return;

    event.respondWith(fetch(request).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(request, copy); }).catch(function () {});
      }
      return response;
    }).catch(function () {
      return caches.match(request).then(function (cached) {
        return cached || caches.match('/world/');
      });
    }));
  });
})();
