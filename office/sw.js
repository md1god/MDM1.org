/* MDM1usd Office — tiny offline service worker.
   Public static assets are cached; API responses and secrets are never cached.
*/
(function () {
  'use strict';
  var VERSION = '20261216pwa207';
  var CACHE = 'mdm1-office-pwa-' + VERSION;
  var CORE = [
    './?v=' + VERSION, './index.html?v=' + VERSION, './styles.css?v=' + VERSION,
    './app.js?v=' + VERSION, './office-3d.js?v=' + VERSION,
    './office-config.js?v=' + VERSION, './office-auth.js?v=' + VERSION,
    './standalone.js?v=' + VERSION, './standalone-bundle.js?v=' + VERSION,
    './nav-simple.js?v=' + VERSION, './boot-loader.js?v=' + VERSION, './portal.js?v=' + VERSION,
    './office-sanitize.js?v=' + VERSION, './resilience.js?v=' + VERSION,
    './decision-policy.js?v=' + VERSION, './conversation-intelligence.js?v=' + VERSION,
    './autopilot-engine.js?v=' + VERSION, './vault-gate.js?v=' + VERSION,
    './standalone-core.part.js?v=' + VERSION, './standalone-cpu.part.js?v=' + VERSION,
    './cpu-engine-worker.js?v=' + VERSION, './standalone-model.part.js?v=' + VERSION,
    './standalone-domain.part.js?v=' + VERSION, './standalone-api.part.js?v=' + VERSION,
    './standalone-autopilot.part.js?v=' + VERSION, './standalone-promo.part.js?v=' + VERSION,
    './standalone-shift.part.js?v=' + VERSION, './standalone-revenue.part.js?v=' + VERSION,
    './standalone-engine.part.js?v=' + VERSION, './engine-ui.js?v=' + VERSION,
    './browser-agents.js?v=' + VERSION, './standalone-ui.part.js?v=' + VERSION,
    './security-auditor.js?v=' + VERSION, './core-settings.js?v=' + VERSION,
    './core-nav.js?v=' + VERSION, './core-modules.js?v=' + VERSION,
    './core-extras.css?v=' + VERSION, './pwa.js?v=' + VERSION,
    './manifest.webmanifest?v=' + VERSION, './portal.html?v=' + VERSION,
    './data.json?v=' + VERSION, './app-logo.webp?v=' + VERSION,
    './icon-192.webp?v=' + VERSION, './icon-512.webp?v=' + VERSION,
    './office-background.webp?v=' + VERSION, './apple-touch-icon.png?v=' + VERSION,
    // Portal uses the site-wide self-hosted font sheet; cache it and the Cairo faces it needs.
    '../css/fonts.css?v=' + VERSION,
    '../fonts/cairo-arabic-400-normal.woff2', '../fonts/cairo-arabic-600-normal.woff2',
    '../fonts/cairo-arabic-700-normal.woff2', '../fonts/cairo-arabic-800-normal.woff2'
  ];
  var STATIC = /\.(?:css|js|json|webmanifest|png|webp|jfif|jpe?g|svg|html)$/i;

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all(CORE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); }));
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key.indexOf('mdm1-office-pwa-') === 0 && key !== CACHE;
      }).map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); }));
  });

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET') return;
    var url;
    try { url = new URL(req.url); } catch (e) { return; }
    if (url.origin !== self.location.origin) return;
    if (url.pathname.indexOf('/api/') !== -1) return;

    if (req.mode === 'navigate') {
      event.respondWith(fetch(req).then(function (res) {
        /* OAuth callbacks carry a one-time code/token in the URL: never keep
           them in Cache Storage, even though the body is only the app shell. */
        var sensitive = /(?:^|[?&])(?:code|error|error_description|access_token|refresh_token|token_hash)=/.test(url.search);
        if (res && res.status === 200 && !sensitive) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./index.html?v=' + VERSION);
        }).then(function (fallback) { return fallback || Response.error(); });
      }));
      return;
    }

    if (!STATIC.test(url.pathname)) return;
    /* Daily JSON reports (asset status, steward, auto-fix, promo packs) must
       stay fresh: never serve them stale from cache. */
    if (url.pathname.indexOf('/data/') !== -1) return;
    /* Stale-while-revalidate: a cached copy is returned immediately (this is
       what makes repeat opens on the phone fast) while a background fetch
       refreshes the cache for the next load. Versioned asset URLs (?v=)
       change on every deploy, so a new version still fetches fresh. */
    event.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        var network = fetch(req).then(function (res) {
          if (res && res.status === 200) cache.put(req, res.clone());
          return res;
        }).catch(function () { return hit || Response.error(); });
        if (hit) {
          event.waitUntil(network.catch(function () {}));
          return hit;
        }
        return network;
      });
    }));
  });

  /* Real Web Push (sent by the Office Web Push workflow). The payload is
     untrusted JSON: clamp every field and never evaluate it. */
  self.addEventListener('push', function (event) {
    var data = {};
    try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
    var title = String((data && data.title) || 'MDM1 Office').slice(0, 120);
    var body = String((data && data.body) || '').slice(0, 300);
    var tab = String((data && data.tab) || 'today').replace(/[^a-z0-9-]/gi, '') || 'today';
    event.waitUntil(self.registration.showNotification(title, {
      body: body,
      tag: String((data && data.tag) || 'mdm1-office'),
      data: { tab: tab, url: String((data && data.url) || ('/office/?tab=' + tab)) },
      icon: '/images/icon_512.png',
      badge: '/images/icon_small.png'
    }));
  });

  /* Tapping a device notification must open the office on the right section.
     Without this handler mobile notifications are dead ends. Prefer focusing
     the already-open window and switching its tab in place (no reload, no
     new vault unlock); open a fresh deep-linked window only when closed. */
  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var data = event.notification.data || {};
    var tab = String(data.tab || 'today').replace(/[^a-z0-9-]/gi, '') || 'today';
    var target = '/office/?tab=' + tab;
    try { target = new URL(String(data.url || target), self.location.origin).href; } catch (e) { /* keep default */ }
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        for (var i = 0; i < list.length; i++) {
          var client = list[i];
          if (!client || !client.url || typeof client.focus !== 'function') continue;
          var path = '';
          try { path = new URL(client.url).pathname; } catch (e) { continue; }
          if (path !== '/office/' && path !== '/office/index.html' && path !== '/office') continue;
          try {
            client.postMessage({ type: 'mdm1-office-open-tab', tab: tab });
          } catch (e) { /* focus alone still opens the app */ }
          return client.focus().catch(function () { return null; });
        }
        return clients.openWindow(target);
      }).catch(function () { return clients.openWindow(target); })
    );
  });
})();
