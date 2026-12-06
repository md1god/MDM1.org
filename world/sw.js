/* Core Code World gateway — minimal offline shell. Only same-origin, public, static files are cached.
   Third-party sites are shown in the in-app browser view and are never intercepted or cached. */
(function () {
  'use strict';
  var VERSION = '20261206inappbrowser1';
  var CACHE = 'mdm1-world-' + VERSION;
  var SHELL = ['/world/', '/world/index.html', '/world/pwa.js', '/world/browser.js', '/world/manifest.webmanifest',
    '/world/icon-192.png', '/world/icon-512.png', '/world/logo.svg', '/world/apple-touch-icon.png', '/css/global.css'];

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all(SHELL.map(function (u) { return cache.add(new Request(u, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); }));
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('mdm1-world-') === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
  });

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET') return;
    var url = new URL(req.url);
    if (url.origin !== self.location.origin) return;               // never touch third-party content
    var isShell = req.mode === 'navigate' || SHELL.indexOf(url.pathname) !== -1;
    if (!isShell) return;
    /* Network first so a deploy is picked up immediately; cache is only the offline fallback. */
    event.respondWith(fetch(req).then(function (res) {
      if (res && res.ok && url.pathname.indexOf('/world/') === 0) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || caches.match('/world/'); });
    }));
  });
})();
