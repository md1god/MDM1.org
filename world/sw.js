/* Core Code World gateway — minimal offline shell.
   Cache only this app's public shell assets. Never cache third-party pages,
   user-specific navigations, authentication responses, or form submissions. */
(function () {
  'use strict';
  var VERSION = '20261212worldicon2';
  var CACHE = 'mdm1-world-' + VERSION;
  var CORE = ['/world/', '/world/pwa.js', '/world/manifest.webmanifest'];
  var OPTIONAL = [
    '/world/index.html', '/world/icon-192.png', '/world/icon-512.png',
    '/world/icon-maskable-192.png', '/world/icon-maskable-512.png', '/world/favicon-32.png',
    '/world/logo.svg', '/world/apple-touch-icon.png', '/css/global.css',
    '/world/google-auth.js'
  ];
  var SHELL = CORE.concat(OPTIONAL);

  function isShellRequest(url, request) {
    return SHELL.indexOf(url.pathname) !== -1 ||
      (request.mode === 'navigate' &&
       (url.pathname === '/world/' || url.pathname === '/world/index.html'));
  }

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all([
        Promise.all(CORE.map(function (path) {
          return cache.add(new Request(path, { cache: 'reload' }));
        })),
        Promise.all(OPTIONAL.map(function (path) {
          return cache.add(new Request(path, { cache: 'reload' })).catch(function () { return null; });
        }))
      ]);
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
      if (response && response.ok && !url.search) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(request, copy); }).catch(function () {});
      }
      return response;
    }).catch(function () {
      return caches.match(request).then(function (cached) {
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return caches.match('/world/').then(function (shell) {
            return shell || new Response('World is unavailable offline.', {
              status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
            });
          });
        }
        return new Response('This World app asset is unavailable offline.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      });
    }));
  });
})();
