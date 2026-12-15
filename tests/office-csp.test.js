'use strict';
/* Static regression tests for the CSP that is actually served with the Office
 * page. These do not prove the policy is enforced (the browser smoke test does
 * that); they stop a future edit from silently removing a required origin or
 * adding unsafe-eval / a scheme wildcard. */
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const html = fs.readFileSync('office/index.html', 'utf8');
const match = html.match(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]+content="([^"]+)"/i);
assert.ok(match, 'Office meta CSP found');

const csp = match[1];
const directives = {};
csp.split(';').forEach((part) => {
  const bits = part.trim().split(/\s+/);
  if (bits[0]) directives[bits[0]] = bits.slice(1);
});
const has = (name, value) => (directives[name] || []).indexOf(value) !== -1;

test('Office CSP keeps WebAssembly, workers, and WebLLM working', () => {
  assert.ok(has('script-src', "'wasm-unsafe-eval'"), 'wasm-unsafe-eval is required for ONNX/WASM');
  assert.ok(has('script-src', 'https://cdn.jsdelivr.net'), 'WebLLM loads from jsDelivr');
  assert.ok(has('worker-src', "'self'") && has('worker-src', 'blob:'), 'worker-src self + blob');
});

test('Office CSP keeps provider and local-model origins explicit', () => {
  ['https://fksjltytevcmpjxzamhp.supabase.co', 'https://esm.run', 'https://cdn.jsdelivr.net',
    'https://huggingface.co', 'https://*.hf.co', 'https://cdn-lfs.huggingface.co',
    'https://raw.githubusercontent.com', 'https://opencode.ai', 'https://api.groq.com',
    'https://openrouter.ai', 'https://md1usd.com', 'https://mdm1.org', 'https://office-relay.dido599999.workers.dev', 'https://r.jina.ai', 'https://api.duckduckgo.com']
    .forEach((origin) => assert.ok(has('connect-src', origin), 'connect-src missing ' + origin));
});

test('Office CSP does not grant unsafe-eval or a blanket scheme/host wildcard', () => {
  assert.ok(!(directives['script-src'] || []).includes("'unsafe-eval'"));
  assert.ok(!(directives['script-src'] || []).includes("'unsafe-inline'"), 'inline scripts and handlers must stay blocked');
  ['script-src', 'connect-src', 'worker-src'].forEach((name) => {
    (directives[name] || []).forEach((value) => {
      assert.notEqual(value, 'https:', name + ' must not use the https: scheme wildcard');
      assert.notEqual(value, '*', name + ' must not use *');
      assert.ok(!/^\*\./.test(value), name + ' must not use a bare * host wildcard');
    });
  });
});

async function edgeCsp(url) {
  const src = fs.readFileSync('edge/security-headers-worker.js', 'utf8').replace('export default', 'module.exports =');
  const mod = { exports: null };
  new Function('module', 'fetch', 'Headers', 'Response', 'URL', src)(mod, async () => new Response('ok'), Headers, Response, URL);
  const res = await mod.exports.fetch({ url });
  return res.headers.get('content-security-policy');
}

test('edge worker serves Office the same policy as its meta CSP, plus frame-ancestors', async () => {
  const expected = csp.split(';').map((d) => d.trim()).filter(Boolean)
    .map((d) => d.split(/\s+/).filter((v) => !/insights\./.test(v)).join(' '))
    .concat("frame-ancestors 'self'").join('; ');
  for (const p of ['/office/', '/office/index.html', '/office/cpu-engine-worker.js']) {
    assert.equal(await edgeCsp('https://mdm1.org' + p), expected, p);
  }
});

test('edge worker serves an audited resource CSP to the homepage', async () => {
  const home = await edgeCsp('https://mdm1.org/');
  const dirs = {};
  home.split(';').forEach((part) => {
    const bits = part.trim().split(/\s+/);
    if (bits[0]) dirs[bits[0]] = bits.slice(1);
  });
  assert.equal(await edgeCsp('https://mdm1.org/index.html'), home);
  assert.ok((dirs['default-src'] || []).includes("'self'"));
  assert.ok((dirs['script-src'] || []).includes("'self'"));
  assert.ok(!(dirs['script-src'] || []).includes("'unsafe-eval'"));
  assert.ok((dirs['object-src'] || []).includes("'none'"));
  assert.ok((dirs['frame-ancestors'] || []).includes("'self'"));
  assert.ok((dirs['connect-src'] || []).includes("'self'"));
  assert.deepEqual(dirs['frame-src'], ["'none'"]);
});

test('edge worker keeps legacy frame-ancestors-only CSP for unaudited non-office pages', async () => {
  assert.equal(await edgeCsp('https://mdm1.org/games.html'), "frame-ancestors 'self'");
});
