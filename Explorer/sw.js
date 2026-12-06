/* مستكشف Explorer — offline service worker. App-specific cache; no API/secret caching; versioned. */
(function () {
  'use strict';
  var VERSION = '20261206pwa169';
  var CACHE = 'mufassir-pwa-' + VERSION;          // app-specific, NOT shared with other apps
  var CORE = [
    './', './index.html',
    './research/mufassir.css', './research/mufassir.js', './research/i18n.js',
    './research/util.js', './research/tafsir-rag.js', './research/understanding-layers.js', './research/safepath.js', './research/store.js', './research/projects.js',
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
    './fonts/Cairo-Arabic.ttf', './VERSION'
  ].map(function (u) { return u + '?v=' + VERSION; });
  var STATIC = /\.(?:css|js|mjs|json|webmanifest|png|webp|jpe?g|svg|woff2|ttf|html)$/i;

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      // A partial app shell must not replace a working service worker.
      return Promise.all(CORE.map(function (url) { return cache.add(new Request(url, { cache: 'reload' })); }));
    }).then(function () { return self.skipWaiting(); }).catch(function (error) {
      return caches.delete(CACHE).then(function () { throw error; });
    }));
  });
  // local data preserved across updates: IndexedDB/localStorage untouched by SW.
})();
