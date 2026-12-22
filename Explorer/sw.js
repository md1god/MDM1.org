/* مستكشف Explorer — offline service worker. App-specific caches; public API only; versioned. */
(function () {
  'use strict';
  var VERSION = '20261222pwa305';
  var CACHE = 'mufassir-pwa-' + VERSION;          // app-specific, NOT shared with other apps
  var API_CACHE = 'mufassir-api-public-v1';       // public Quranpedia GET responses only
  var API_LIMIT = 60;
  var SHELL = [
    './', './index.html', './research/mufassir.css', './office-sanitize.js', './office-config.js', './office-auth.js',
    './vendor/jszip.min.js', './vendor/qrcode.min.js', './pwa.js', './manifest.webmanifest', './connectors.json', './data.json',
    './research/util.js', './research/notifier.js', './research/quran.js', './research/tafsir-rag.js', './research/understanding-layers.js', './research/resonance.js', './research/muqattaat.js', './research/inference-audit.js', './research/understanding-engine.js', './research/workspace-memory.js', './research/source-independence.js', './research/research-sources.js', './research/corpus-tools.js', './research/text-observatory.js', './research/text-observatory-ui.js', './research/text-observatory-experiments.js', './research/text-observatory-experiment-ui.js', './research/text-observatory-permutation.js', './research/text-observatory-structural-test.js', './research/letter-systems.js', './research/letter-traditions.js', './research/hadith-observatory.js', './research/hadith-observatory-ui.js', './research/quran-morphology.js', './research/constraint-matcher.js', './research/discovery-orchestrator.js', './research/discovery-report.js', './research/run-compare.js', './research/safepath.js',
    './research/i18n.js', './research/store.js', './research/nova-bridge.js', './research/nova-obs.js', './research/nova-runtime-client.js', './research/nova-verify.mjs', './research/projects.js', './research/extract.js', './research/chunk.js', './research/embed.js',
    './research/kb.js', './research/research.js', './research/tasks.js', './research/agents.js', './research/team.js', './research/secrets.js',
    './research/providers.js', './research/connectors.js', './research/mufassir-docx.js', './research/mufassir-pdf.js', './research/report.js',
    './research/fsaccess.js', './research/handles.js', './research/autosync.js', './research/cloud-sync.js', './research/mufassir.js',
    './icons/explorer-192.png', './icons/explorer-512.png', './icons/explorer-maskable-192.png', './icons/explorer-maskable-512.png',
    './fonts/cairo-arabic-400-normal.woff2', './fonts/cairo-arabic-600-normal.woff2', './fonts/cairo-arabic-700-normal.woff2', './fonts/cairo-arabic-800-normal.woff2', './VERSION'
  ].map(function (u) { return u + '?v=' + VERSION; });
  var CORE = [
    './', './index.html',
    './research/mufassir.css', './research/mufassir.js', './research/i18n.js',
    './research/util.js', './research/notifier.js', './research/tafsir-rag.js', './research/understanding-layers.js', './research/resonance.js', './research/muqattaat.js', './research/inference-audit.js', './research/understanding-engine.js', './research/workspace-memory.js', './research/source-independence.js', './research/research-sources.js', './research/corpus-tools.js', './research/text-observatory.js', './research/text-observatory-ui.js', './research/letter-systems.js', './research/letter-traditions.js', './research/hadith-observatory.js', './research/hadith-observatory-ui.js', './research/quran-morphology.js', './research/constraint-matcher.js', './research/discovery-orchestrator.js', './research/discovery-report.js', './research/run-compare.js', './research/safepath.js', './research/store.js', './research/nova-bridge.js', './research/nova-runtime-client.js', './research/projects.js',
    './research/extract.js', './research/chunk.js', './research/embed.js', './research/kb.js', './research/quran.js', './research/research.js',
    './research/tasks.js', './research/team.js', './research/autosync.js', './research/handles.js', './research/secrets.js', './research/providers.js', './research/connectors.js', './research/cloud-sync.js',
    './research/mufassir-docx.js', './research/mufassir-pdf.js', './research/report.js', './research/fsaccess.js', './research/agents.js',
    './office-sanitize.js', './pwa.js', './office-config.js', './office-auth.js',
    './vendor/jszip.min.js', './vendor/fontkit.umd.js', './vendor/qrcode.min.js',
    './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
    './manifest.webmanifest', './connectors.json', './data.json',
    // legacy advanced tools (preserved, re-branded; secondary, offline-cached assets)
    './styles.css', './app.js', './standalone.js', './standalone-bundle.js',
    './core-settings.js', './core-nav.js', './core-modules.js', './core-extras.css', './office-3d.js', './office-background.webp', './explorer-card.jpg', './security-auditor.js', './resilience.js',
    './decision-policy.js', './conversation-intelligence.js', './autopilot-engine.js', './vault-gate.js',
    './app-logo.webp', './icon-192.webp', './icon-512.webp', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './icon-maskable-192.png', './icon-maskable-512.png', './icon-explorer.png', './icon-explorer-192.png', './icon-explorer-512.png', './icon-explorer-192.webp', './icon-explorer-512.webp', './icon-explorer-maskable-192.png', './icon-explorer-maskable-512.png', './apple-touch-icon-explorer.png', './explorer-card.png', './explorer-card.jpg',
    './fonts/cairo-arabic-400-normal.woff2', './fonts/cairo-arabic-600-normal.woff2', './fonts/cairo-arabic-700-normal.woff2', './fonts/cairo-arabic-800-normal.woff2',
    './fonts/Cairo-Arabic.ttf', './VERSION',
    './icons/explorer-192.png', './icons/explorer-512.png', './icons/explorer-maskable-192.png', './icons/explorer-maskable-512.png', './icons/explorer-icon.svg'
  ].map(function (u) { return u + '?v=' + VERSION; });
  var STATIC = /\.(?:css|js|mjs|json|webmanifest|png|webp|jpe?g|svg|woff2|ttf|html)$/i;

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      // A partial app shell must not replace a working service worker.
      return Promise.all(SHELL.map(function (url) { return cache.add(new Request(url, { cache: 'reload' })); }));
    }).then(function () { return self.skipWaiting(); }).catch(function (error) {
      return caches.delete(CACHE).then(function () { throw error; });
    }));
  });
  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf(self.registration.scope) === 0 && 'focus' in list[i]) return list[i].focus(); }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    }));
  });
  self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('mufassir-pwa-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return k.indexOf('mufassir-api-public-') === 0 && k !== API_CACHE;
        }).map(function (k) { return caches.delete(k); }));
      });
    }).then(function () { return self.clients.claim(); }));
  });

  function isPublicApiRequest(req, url) {
    if (req.method !== 'GET' || url.origin !== 'https://api.quranpedia.net') return false;
    if (!/^\/v1\/(?:surah\/|book\/)/.test(url.pathname)) return false;
    if (/(?:^|[?&])(?:key|token|auth|secret|api[_-]?key)=/i.test(url.search)) return false;
    return !req.headers.get('authorization') && !req.headers.get('cookie');
  }

  function trimApiCache(cache) {
    return cache.keys().then(function (keys) {
      var excess = keys.length - API_LIMIT;
      if (excess <= 0) return;
      return Promise.all(keys.slice(0, excess).map(function (key) { return cache.delete(key); }));
    });
  }

  function fetchPublicApiWithTimeout(req) {
    if (typeof AbortController === 'undefined') return fetch(req);
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 8000);
    return fetch(req, { signal: controller.signal }).then(function (res) {
      clearTimeout(timer); return res;
    }, function (error) {
      clearTimeout(timer); throw error;
    });
  }

  // Content-Length is optional and may be inaccurate. Read public JSON in bounded
  // chunks before putting it in Cache Storage, so a chunked response cannot cause
  // unbounded buffering in the service worker.
  function boundedPublicResponse(res) {
    if (!res || !res.body || typeof res.body.getReader !== 'function') return Promise.resolve(null);
    var reader = res.body.getReader(), chunks = [], total = 0;
    function read() {
      return reader.read().then(function (part) {
        if (part.done) {
          var body = new Uint8Array(total), offset = 0;
          chunks.forEach(function (chunk) { body.set(chunk, offset); offset += chunk.length; });
          return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
        }
        var chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
        total += chunk.byteLength;
        if (total > 1048576) return reader.cancel().catch(function () {}).then(function () { return false; });
        chunks.push(chunk); return read();
      });
    }
    return read();
  }

  // Network-first for public, read-only Quranpedia data; stale data is used only offline.
  function cachePublicApi(req) {
    return caches.open(API_CACHE).then(function (cache) {
      return fetchPublicApiWithTimeout(req).then(function (res) {
        var type = res && res.headers && res.headers.get('content-type') || '';
        var length = Number(res && res.headers && res.headers.get('content-length') || 0);
        if (res && res.status === 200 && /application\/json/i.test(type)) {
          if (length > 1048576) return res;
          return boundedPublicResponse(res).then(function (bounded) {
            if (!bounded || bounded === false) return bounded === false ? new Response('الرد كبير جداً', { status: 413, headers: { 'content-type': 'text/plain; charset=utf-8' } }) : res;
            return cache.put(req, bounded.clone()).catch(function () {}).then(function () {
              return trimApiCache(cache).catch(function () {}).then(function () { return bounded; });
            });
          });
        }
        return res;
      }).catch(function () {
        return cache.match(req).then(function (hit) { return hit || Response.error(); });
      });
    });
  }

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET') return;
    var url;
    try { url = new URL(req.url); } catch (e) { return; }
    if (isPublicApiRequest(req, url)) {
      event.respondWith(cachePublicApi(req));
      return;
    }
    if (url.origin !== self.location.origin) return;
    if (url.pathname.indexOf('/mufassir-api/') !== -1 || url.pathname.indexOf('/api/') !== -1) return;
    if (url.pathname.indexOf('/bridge/') !== -1) return;

    if (req.mode === 'navigate') {
      // Network-first navigation: a newly deployed shell must win over the
      // cached copy. The cache stays as the offline fallback.
      // OAuth callbacks carry a one-time code/token in the URL: never cache them.
      var sensitiveNav = /(?:^|[?&])(?:code|error|error_description|access_token|refresh_token|token_hash)=/.test(url.search);
      event.respondWith(fetch(new Request(req, { cache: 'no-store' })).then(function (res) {
        if (res && res.status === 200 && !sensitiveNav) {
          var copy = res.clone();
          return caches.open(CACHE).then(function (cache) {
            return cache.put(req, copy).catch(function () {});
          }).then(function () { return res; });
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          return caches.match('./index.html?v=' + VERSION, { ignoreSearch: true }).then(function (fallback) { return fallback || Response.error(); });
        });
      }));
      return;
    }

    if (!STATIC.test(url.pathname)) return;
    event.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        return fetch(new Request(req, { cache: 'reload' })).then(function (res) {
          if (res && res.status === 200) {
            return cache.put(req, res.clone()).catch(function () {}).then(function () { return res; });
          }
          return res && res.status >= 500 && hit ? hit : res;
        }).catch(function () { return hit || Response.error(); });
      });
    }));
  });
  // local data preserved across updates: IndexedDB/localStorage untouched by SW.
})();
