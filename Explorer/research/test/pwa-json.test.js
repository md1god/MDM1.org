'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

test('all JSON + webmanifest valid', () => {
  const files = ['manifest.webmanifest', 'connectors.json', 'data.json', 'package.json'];
  for (const f of files) { JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); }
});

test('PWA manifest: مستكشف identity, scope, icons exist, research categories', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.ok(/مستكشف/.test(m.name)); assert.ok(/Explorer/.test(m.name));
  assert.ok(/مستكشف/.test(m.short_name)); assert.equal(m.name_localized.ar, 'مستكشف Explorer'); assert.equal(m.name_localized.en, 'Explorer'); assert.equal(m.scope, './'); assert.equal(m.id, './'); assert.equal(m.lang, 'ar'); assert.equal(m.dir, 'rtl');
  assert.equal(m.background_color, '#050403'); assert.equal(m.theme_color, '#c9a84c');
  assert.ok(m.start_url); assert.ok(m.display); assert.ok(!/Core CEO|MD1usd|business/.test(m.name + m.description));
  assert.equal(m.icons.length, 4); assert.equal(m.icons.filter(icon => icon.purpose === 'maskable').length, 2);
  for (const icon of m.icons) { assert.ok(fs.existsSync(path.join(ROOT, icon.src.replace(/^\.\//, '').split('?')[0])), icon.src); }
});

test('service worker: app-specific cache, versioned, safe public API cache, cleanup old, offline, scope', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
  assert.ok(sw.includes("var CACHE = 'mufassir-pwa-' + VERSION")); assert.ok(!sw.includes('mdm1-office-pwa-'));
  assert.ok(sw.includes(version)); assert.ok(sw.includes('mufassir-pwa-'));            // app-specific prefix
  assert.ok(/mufassir-pwa-/.test(sw) && sw.includes("k !== CACHE"));                    // delete old caches
  assert.ok(sw.includes('req.method !== \'GET\'') || sw.includes("req.method !== 'GET'"));
  assert.ok(sw.includes("var API_CACHE = 'mufassir-api-public-v1'"));
  assert.ok(sw.includes('api.quranpedia.net') && sw.includes('application\\/json'));
  assert.ok(sw.includes('/mufassir-api/') && sw.includes('/api/') && sw.includes('/bridge/')); // private/local APIs bypass caching
  assert.ok(sw.includes('authorization') && sw.includes('cookie'));                    // no authenticated API caching
  assert.ok(sw.includes('API_LIMIT = 60') && sw.includes('1048576'));                  // bounded cache
  assert.ok(sw.includes('AbortController') && sw.includes('8000'));                     // bounded network wait before offline fallback
  assert.ok(sw.includes('getReader') && sw.includes('boundedPublicResponse'));           // chunked public responses are bounded before caching
  assert.ok(sw.includes('status: 413') && sw.includes('الرد كبير جداً'));               // oversized chunked response is not cached
  assert.ok(sw.includes('var SHELL = [') && sw.includes("fetch(new Request(req, { cache: 'no-store' }))")); // network-first navigation with offline fallback
  assert.ok(sw.includes('url.origin !== self.location.origin'));                        // same-origin only
  assert.ok(sw.includes("fetch(new Request(req, { cache: 'reload' }))"));               // bypass stale HTTP cache
  // offline fallback
  assert.ok(sw.includes("caches.match('./index.html"));
  // local data preserved
  assert.ok(!/indexedDB\.deleteDatabase/.test(sw)); assert.ok(!/localStorage\.clear/.test(sw));
});

test('pwa.js registers sw with correct scope + no shared storage + secure context', () => {
  const p = fs.readFileSync(path.join(ROOT, 'pwa.js'), 'utf8');
  assert.ok(p.includes("scope: './'")); assert.ok(p.includes('secureContext')); assert.ok(p.toLowerCase().includes('mufassir')); assert.ok(!p.includes('mdm1-office-pwa'));
  assert.ok(p.includes("closest('.install-app-btn')")); assert.ok(p.includes('new MutationObserver'));
  assert.ok(p.includes('controllerchange') && p.includes('tryAutoReload') && p.includes('hasUnsafeActivity'));
  assert.ok(p.includes('20\\d{6}pwa\\d+'), 'remote version validation must match numeric release identifiers');
  assert.ok(p.includes('setInterval(checkRemoteVersion, 30 * 1000)'));
  assert.ok(p.includes("updateViaCache: 'none'"), 'service worker updates must bypass the HTTP script cache');
  assert.ok(!p.includes('showUpdateNotice') && !p.includes('pwaUpdateNow') && !p.includes('pwaUpdateLater'));
  assert.ok(p.includes('data-update-lock') && p.includes('deferUpdate'));
  assert.ok(p.includes("document.addEventListener('pause', tryAutoReload, true)"));
});

test('index.html: مستكشف identity, rtl arabic default, CSP, no external CDN core, no secrets', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('lang="ar"') && html.includes('dir="rtl"')); assert.ok(/مستكشف/.test(html)); assert.ok(/Explorer/.test(html));
  assert.ok(!/Core CEO/.test(html)); assert.ok(!/MD1usd Company/.test(html)); assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('rel="manifest"')); assert.ok(!/api[_-]?key\s*=\s*["'][A-Za-z0-9]{12,}/i.test(html));
  assert.ok(html.includes('manifest.webmanifest'));
  assert.ok(html.includes('https://mdm1.org/explorer/explorer-share.jpg')); assert.ok(fs.existsSync(path.join(ROOT, 'explorer-share.jpg'))); assert.ok(fs.existsSync(path.join(ROOT, 'explorer-card.jpg')));
  assert.ok(html.includes('og:image:width" content="1200"') && html.includes('og:image:height" content="630"'), 'declared share-card size matches the file');
});

test('research app has no business-only sections', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'research', 'mufassir.js'), 'utf8');
  const bad = ['CRM', 'العملاء', 'الأرباح والخسائر', 'ماكينة الإيرادات', 'التصويت الديمقراطي', 'P&L', 'CRM'];
  for (const b of bad) { assert.ok(!html.includes(b), 'html:' + b); assert.ok(!app.includes(b), 'app:' + b); }
});
