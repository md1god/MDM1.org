/* MDM1.org site service worker (homepage PWA).
   Stores the app shell and only the pages/assets actually visited.
   Static assets (.css/.js/images/fonts) use stale-while-revalidate: the cached
   copy is served instantly and refreshed in the background, so a deploy never
   leaves a visitor stuck on an old file forever.
   office/, world/ and Explorer/ are intentionally bypassed: they keep their
   own runtimes and must not be affected by this worker. */
var VERSION = '20261214-1';
var SHELL_CACHE = 'mdm1-shell-' + VERSION;
var PAGE_CACHE = 'mdm1-pages-' + VERSION;
var SHELL = ['/', '/index.html', '/site.webmanifest', '/css/global.css', '/css/pages.css', '/js/global.js', '/js/pages.js', '/js/mdm1-menu.js'];
var BYPASS = [/^\/office(?:\/|$)/i, /^\/world(?:\/|$)/i, /^\/Explorer(?:\/|$)/i, /^\/extension-mv3(?:\/|$)/i, /^\/api(?:\/|$)/i];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(SHELL_CACHE).then(function (cache) {
    return Promise.all(SHELL.map(function (url) { return cache.add(url).catch(function () { return null; }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf('mdm1-') === 0 && k !== SHELL_CACHE && k !== PAGE_CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function isBypassed(pathname) {
  return BYPASS.some(function (rx) { return rx.test(pathname); });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (isBypassed(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(PAGE_CACHE).then(function (c) { return c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || caches.match('/index.html'); });
    }));
    return;
  }

  if (/\.(?:css|js|json|webp|png|jpe?g|svg|woff2?)$/i.test(url.pathname)) {
    /* stale-while-revalidate: show the cached asset immediately, then refresh
       it in the background so the next visit gets the new file. */
    event.respondWith(caches.open(PAGE_CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        var update = fetch(req).then(function (res) {
          if (res && res.ok) return cache.put(req, res.clone()).then(function () { return res; });
          return res;
        });
        if (hit) {
          event.waitUntil(update.catch(function () {}));
          return hit;
        }
        return update;
      });
    }));
  }
});
