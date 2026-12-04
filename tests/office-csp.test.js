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

test('Office CSP keeps WebAssembly, workers, WebLLM and Insights working', () => {
  assert.ok(has('script-src', "'wasm-unsafe-eval'"), 'wasm-unsafe-eval is required for ONNX/WASM');
  assert.ok(has('script-src', 'https://cdn.jsdelivr.net'), 'WebLLM loads from jsDelivr');
  assert.ok(has('script-src', 'https://static.cloudflareinsights.com'), 'Insights script origin');
  assert.ok(has('connect-src', 'https://cloudflareinsights.com'), 'Insights beacon origin');
  assert.ok(has('worker-src', "'self'") && has('worker-src', 'blob:'), 'worker-src self + blob');
});

test('Office CSP keeps provider and local-model origins explicit', () => {
  ['https://fksjltytevcmpjxzamhp.supabase.co', 'https://esm.run', 'https://huggingface.co',
    'https://*.hf.co', 'https://cdn-lfs.huggingface.co', 'https://raw.githubusercontent.com',
    'https://opencode.ai', 'https://api.groq.com', 'https://openrouter.ai']
    .forEach((origin) => assert.ok(has('connect-src', origin), 'connect-src missing ' + origin));
});

test('Office CSP does not grant unsafe-eval or a blanket scheme/host wildcard', () => {
  assert.ok(!(directives['script-src'] || []).includes("'unsafe-eval'"));
  ['script-src', 'connect-src', 'worker-src'].forEach((name) => {
    (directives[name] || []).forEach((value) => {
      assert.notEqual(value, 'https:', name + ' must not use the https: scheme wildcard');
      assert.notEqual(value, '*', name + ' must not use *');
      assert.ok(!/^\*\./.test(value), name + ' must not use a bare * host wildcard');
    });
  });
});
