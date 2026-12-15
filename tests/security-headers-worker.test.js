'use strict';
/* Regression tests for the Explorer nonce flow in the edge security-headers
 * worker. Cloudflare JavaScript Detections injects a per-request inline
 * snippet that cannot be hashed; the worker must give that snippet (and the
 * served <meta> CSP) the same fresh nonce it sends in the CSP response
 * header, without ever adding 'unsafe-inline' to script-src. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');

const EXPLORER_HTML = [
  '<!DOCTYPE html><html><head>',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' https://cdn.jsdelivr.net \'wasm-unsafe-eval\'; style-src \'self\' \'unsafe-inline\'; frame-src \'none\'" />',
  '</head><body><div id="app"></div>',
  '<script>(function(){function c(){var b=a.contentDocument||(a.contentWindow&&a.contentWindow.document);if(b){b.getElementsByTagName(\'head\')[0].appendChild(d);}}})();</script>',
  '</body></html>',
].join('');

function loadWorker(fetchImpl) {
  const src = fs.readFileSync(path.join(ROOT, 'edge/security-headers-worker.js'), 'utf8')
    .replace('export default', 'module.exports =');
  const mod = { exports: null };
  new Function('module', 'fetch', 'Headers', 'Response', 'URL', src)(mod, fetchImpl, Headers, Response, URL);
  assert.ok(mod.exports && typeof mod.exports.fetch === 'function', 'worker default export loads');
  return mod.exports;
}

function htmlUpstream() {
  return async () => new Response(EXPLORER_HTML, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '9999', etag: '"stale"' },
  });
}

function nonceFromCsp(csp) {
  const match = (csp || '').match(/'nonce-([^']+)'/);
  return match ? match[1] : null;
}

test('Explorer shell: header, meta and detections snippet share one fresh nonce', async () => {
  const worker = loadWorker(htmlUpstream());
  const res = await worker.fetch(new Request('https://mdm1.org/explorer/'));
  const headerCsp = res.headers.get('content-security-policy');
  const nonce = nonceFromCsp(headerCsp);
  assert.ok(nonce, 'header CSP carries a nonce');
  assert.ok(headerCsp.includes("frame-ancestors 'self'"), 'frame-ancestors preserved in header');

  const scriptSrc = (headerCsp.split(';').map((p) => p.trim()).find((p) => /^script-src\b/.test(p)) || '');
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'header script-src must not grant unsafe-inline');

  const body = await res.text();
  const meta = body.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i);
  assert.ok(meta, 'served meta CSP present');
  assert.equal(nonceFromCsp(meta[1]), nonce, 'meta CSP nonce matches header nonce');
  const metaScriptSrc = (meta[1].split(';').map((p) => p.trim()).find((p) => /^script-src\b/.test(p)) || '');
  assert.ok(!metaScriptSrc.includes("'unsafe-inline'"), 'meta script-src must not grant unsafe-inline');
  assert.ok(meta[1].includes("default-src 'self'"), 'other meta directives preserved');
  assert.ok(meta[1].includes("frame-src 'none'"), 'other meta directives preserved');

  const snippet = body.match(/<script([^>]*)>\(function\(\)\{function c\(\)/);
  assert.ok(snippet, 'detections snippet present upstream');
  assert.ok(snippet[1].includes('nonce="' + nonce + '"'), 'detections snippet stamped with header nonce');

  assert.notEqual(res.headers.get('content-length'), '9999', 'stale content-length dropped after rewrite');
  assert.equal(res.headers.get('etag'), null, 'stale etag dropped after rewrite');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff', 'security headers still applied');
});

test('Explorer shell nonce is fresh per request', async () => {
  const worker = loadWorker(htmlUpstream());
  const first = nonceFromCsp((await worker.fetch(new Request('https://mdm1.org/explorer/'))).headers.get('content-security-policy'));
  const second = nonceFromCsp((await worker.fetch(new Request('https://mdm1.org/explorer/index.html'))).headers.get('content-security-policy'));
  assert.ok(first && second, 'both responses carry a nonce');
  assert.notEqual(first, second, 'nonce rotates per request');
});

test('Explorer shell: a stale nonce on an upstream snippet is replaced', async () => {
  const stamped = EXPLORER_HTML.replace('<script>(function()', '<script nonce="stale-nonce">(function()');
  const worker = loadWorker(async () => new Response(stamped, { headers: { 'content-type': 'text/html' } }));
  const res = await worker.fetch(new Request('https://mdm1.org/explorer/'));
  const nonce = nonceFromCsp(res.headers.get('content-security-policy'));
  const body = await res.text();
  assert.ok(!body.includes('stale-nonce'), 'stale nonce removed');
  assert.ok(body.includes('<script nonce="' + nonce + '">'), 'snippet restamped with fresh nonce');
});

test('homepage CSP lets the sign-in button reach Supabase', async () => {
  const worker = loadWorker(htmlUpstream());
  const res = await worker.fetch(new Request('https://mdm1.org/'));
  const csp = res.headers.get('content-security-policy') || '';
  const connect = csp.split(';').map((p) => p.trim()).find((p) => /^connect-src\b/.test(p)) || '';
  assert.ok(connect.split(/\s+/).includes('https://fksjltytevcmpjxzamhp.supabase.co'), 'Supabase auth host allowed on the homepage');
  assert.ok(!connect.includes('*'), 'connect-src stays an explicit allowlist');
});

test('Office HTML: the CF detections snippet is removed while its strict CSP stays', async () => {
  const worker = loadWorker(htmlUpstream());
  const res = await worker.fetch(new Request('https://mdm1.org/office/'));
  const body = await res.text();
  assert.ok(!body.includes('contentDocument') && !body.includes('__CF'), 'detections snippet removed');
  assert.ok(body.includes('<div id="app"></div>'), 'the rest of the page is preserved');
  const csp = res.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("default-src 'self'"), 'full Office CSP still served in the header');
  assert.ok(csp.includes("frame-ancestors 'self'"));
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), 'no unsafe-inline is granted');
  assert.equal(res.headers.get('etag'), null, 'stale etag dropped after rewrite');
  assert.equal(res.headers.get('content-length'), null, 'stale content-length dropped after rewrite');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff', 'security headers still applied');
});

test('Office non-HTML assets are streamed untouched', async () => {
  const worker = loadWorker(async () => new Response('console.log(2)', { headers: { 'content-type': 'text/javascript' } }));
  const res = await worker.fetch(new Request('https://mdm1.org/office/boot-loader.js'));
  assert.equal(await res.text(), 'console.log(2)');
  assert.ok((res.headers.get('content-security-policy') || '').includes("default-src 'self'"));
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('non-Explorer and non-HTML responses keep legacy header-only behaviour', async () => {
  const worker = loadWorker(htmlUpstream());
  const page = await worker.fetch(new Request('https://mdm1.org/games.html'));
  assert.equal(page.headers.get('content-security-policy'), "frame-ancestors 'self'");
  assert.equal(await page.text(), EXPLORER_HTML, 'body untouched outside the Explorer shell');

  const jsWorker = loadWorker(async () => new Response('console.log(1)', { headers: { 'content-type': 'text/javascript' } }));
  const asset = await jsWorker.fetch(new Request('https://mdm1.org/explorer/research/mufassir.js'));
  assert.equal(asset.headers.get('content-security-policy'), "frame-ancestors 'self'");
  assert.equal(await asset.text(), 'console.log(1)', 'Explorer subresources are not rewritten');
});
