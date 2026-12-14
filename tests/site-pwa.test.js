'use strict';
/* Homepage PWA: shell + visited pages only, and never office/, world/ or Explorer/. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const swSrc = fs.readFileSync('sw.js', 'utf8');

function loadSw(opts) {
  const handlers = {};
  const puts = [];
  const fetched = [];
  const hits = (opts && opts.hits) || [];
  const cache = {
    add: () => Promise.resolve(),
    match: (r) => Promise.resolve(hits.includes(String(r.url || r)) ? { stale: true } : undefined),
    put: (req) => { puts.push(String(req.url || req)); return Promise.resolve(); }
  };
  const self = {
    location: { origin: 'https://mdm1.org' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() }
  };
  const caches = {
    open: () => Promise.resolve(cache),
    keys: () => Promise.resolve([]),
    delete: () => Promise.resolve(true),
    match: () => Promise.resolve(undefined)
  };
  const fetch = (req) => {
    fetched.push(String(req.url || req));
    return Promise.resolve({ ok: true, clone: () => ({ copied: true }) });
  };
  const ctx = { self, caches, fetch, URL, Promise, console };
  vm.createContext(ctx);
  vm.runInContext(swSrc, ctx);
  return { handlers, puts, fetched };
}

function eventFor(req) {
  return {
    request: req,
    responded: null,
    waited: null,
    respondWith(p) { this.responded = p; },
    waitUntil(p) { this.waited = p; }
  };
}

const req = (path, over) => Object.assign({ method: 'GET', mode: 'no-cors', url: 'https://mdm1.org' + path }, over || {});

test('office, world, Explorer, api, cross-origin and POST are bypassed', () => {
  const { handlers } = loadSw();
  for (const r of [
    req('/office/app.js'), req('/office/'), req('/world/index.html'), req('/Explorer/x.js'),
    req('/api/bootstrap'), req('/apps/x.html', { url: 'https://example.com/apps/x.html' }), req('/apps/x.html', { method: 'POST' })
  ]) {
    const e = eventFor(r);
    handlers.fetch(e);
    assert.equal(e.responded, null, 'must not intercept ' + r.url + ' ' + r.method);
  }
});

test('a visited page is served and cached', async () => {
  const { handlers, puts } = loadSw();
  const e = eventFor(req('/apps/visited.html', { mode: 'navigate' }));
  handlers.fetch(e);
  assert.ok(e.responded, 'navigation is handled');
  await e.responded;
  await new Promise((r) => setImmediate(r));
  assert.ok(puts.some((u) => u.includes('/apps/visited.html')), 'visited page cached');
});

test('a static asset is cached after the first fetch', async () => {
  const { handlers, puts, fetched } = loadSw();
  const e = eventFor(req('/css/global.css'));
  handlers.fetch(e);
  assert.ok(e.responded, 'asset is handled');
  await e.responded;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fetched, ['https://mdm1.org/css/global.css']);
  assert.ok(puts.some((u) => u.includes('/css/global.css')));
});

test('static assets are stale-while-revalidate, not cache-first', async () => {
  const { handlers, puts, fetched } = loadSw({ hits: ['https://mdm1.org/css/global.css'] });
  const e = eventFor(req('/css/global.css'));
  handlers.fetch(e);
  const response = await e.responded;
  assert.equal(response.stale, true, 'the cached copy is returned immediately');
  assert.ok(e.waited, 'a background revalidation is scheduled');
  await e.waited;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fetched, ['https://mdm1.org/css/global.css'], 'the network copy is still fetched');
  assert.ok(puts.includes('https://mdm1.org/css/global.css'), 'the fresh copy replaces the cache');
});

test('non-static same-origin requests are left to the network', () => {
  const { handlers } = loadSw();
  const e = eventFor(req('/some/unknown'));
  handlers.fetch(e);
  assert.equal(e.responded, null);
});

test('the homepage links the manifest and registers the worker', () => {
  const index = fs.readFileSync('index.html', 'utf8');
  const reg = fs.readFileSync('js/site-pwa.js', 'utf8');
  const manifest = JSON.parse(fs.readFileSync('site.webmanifest', 'utf8'));
  assert.match(index, /<link rel="manifest" href="\/site\.webmanifest"/);
  assert.match(index, /<script src="\/js\/site-pwa\.js" defer><\/script>/);
  assert.match(reg, /register\('\/sw\.js', \{ scope: '\/' \}\)/);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
});

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', file + ' is not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('every manifest icon exists and its real size matches the declared size', () => {
  const manifest = JSON.parse(fs.readFileSync('site.webmanifest', 'utf8'));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'manifest lists icons');
  for (const icon of manifest.icons) {
    const file = icon.src.replace(/^\//, '');
    assert.ok(fs.existsSync(file), 'missing icon file ' + icon.src);
    const actual = pngSize(file);
    const declared = String(icon.sizes || '').split(/\s+/).filter(Boolean);
    assert.deepEqual(declared, [actual.width + 'x' + actual.height], icon.src + ' declares ' + icon.sizes + ' but is ' + actual.width + 'x' + actual.height);
    assert.equal(icon.type, 'image/png', icon.src + ' must be served as image/png');
  }
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon is required for Android install');
});

test('both clipper apps parse cleanly (no "Unexpected identifier alt")', () => {
  for (const file of ['apps/miqass-local-clipper.html', 'apps/vertical-clip-forge.html']) {
    const html = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /<img alt=""/, file + ' must not contain the corrupted "<img alt=" sequence');
  }
});
