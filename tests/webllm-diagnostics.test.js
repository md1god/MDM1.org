'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

/* jsdom-free harness: the diagnostics script exports its pure helpers before
   touching the DOM, so a bare `window` is enough to load it in Node. */
global.window = global.window || {};
delete global.document;
require(path.join(__dirname, '..', 'office', 'webllm-diagnostics.js'));
const diag = global.window.MDM1WebllmDiagnostics;

test('the diagnostics helpers are exported without a DOM', () => {
  assert.equal(typeof diag, 'object');
  ['scrub', 'evaluateConstraints', 'displayMode', 'inIframe', 'collectSync', 'collectAsync', 'buildReport', 'runEngineTest']
    .forEach((k) => assert.equal(typeof diag[k], 'function', `${k} should be exported`));
});

test('CONSTRAINED_DEVICE reasons are reported separately', () => {
  const mobile = diag.evaluateConstraints({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' } });
  assert.equal(mobile.mobileUA, true);
  assert.equal(mobile.lowMemory, false);
  assert.equal(mobile.lowCores, false);
  assert.equal(mobile.active, true);

  const memory = diag.evaluateConstraints({ navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', deviceMemory: 4, hardwareConcurrency: 16 } });
  assert.equal(memory.mobileUA, false);
  assert.equal(memory.lowMemory, true);
  assert.equal(memory.lowCores, false);

  const cores = diag.evaluateConstraints({ navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', deviceMemory: 16, hardwareConcurrency: 4 } });
  assert.equal(cores.lowMemory, false);
  assert.equal(cores.lowCores, true);

  const ok = diag.evaluateConstraints({ navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', deviceMemory: 16, hardwareConcurrency: 16 } });
  assert.equal(ok.active, false);
});

test('display mode and iframe detection do not throw on partial environments', () => {
  assert.equal(diag.displayMode({ window: {}, navigator: {} }), 'browser');
  assert.equal(diag.displayMode({ window: { matchMedia: (q) => ({ matches: q.includes('standalone') }) }, navigator: {} }), 'standalone');
  assert.equal(diag.inIframe({ window: { self: {}, top: {} } }), true);
  assert.equal(diag.inIframe({ window: { self: 1, top: 1 } }), false);
});

test('scrub removes secrets, emails and opaque tokens from fixtures', () => {
  const fixture = [
    'sk_test_1234567890abcdef1234567890',
    'owner@example.com',
    'Bearer abcdefghijklmnopqrstuvwxyz123456',
    'apikey=supabase_public_but_long_opaque_value_1234567890',
    'https://evil.example/?token=SECRET_TOKEN_1234567890'
  ].join(' | ');
  const out = diag.scrub(fixture);
  assert.equal(out.includes('sk_test_1234567890abcdef1234567890'), false);
  assert.equal(out.includes('owner@example.com'), false);
  assert.equal(out.includes('abcdefghijklmnopqrstuvwxyz123456'), false);
  assert.equal(out.includes('supabase_public_but_long_opaque_value_1234567890'), false);
  assert.equal(out.includes('SECRET_TOKEN_1234567890'), false);
  assert.ok(out.includes('[email]'));
  assert.ok(out.includes('[redacted]'));
});

test('the copied report contains the required evidence and no secret fixture', () => {
  const data = {
    sync: {
      at: '2026-11-29T12:00:00.000Z', isSecureContext: true, origin: 'https://mdm1.org',
      protocol: 'https:', displayMode: 'standalone', inIframe: false, webgpu: true,
      constraints: { active: true, mobileUA: false, lowMemory: true, lowCores: false, deviceMemory: 4, hardwareConcurrency: 16, webviewUA: false },
      runtime: {
        moduleUrl: 'https://esm.run/@mlc-ai/web-llm',
        profiles: [{ key: 'multilingual', model: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' }],
        constraints: { active: true }, engine: { loaded: false, modelId: null }
      }
    },
    adapter: { ok: true, ms: 42, features: ['shader-f16'], shaderF16: true, limits: { maxBufferSize: 268435456 }, vendor: 'nvidia', architecture: 'ampere' },
    import: { ok: false, ms: 1300, error: { name: 'TypeError', message: 'Bearer sk_test_1234567890abcdef1234567890 failed at https://evil.example/?token=SECRET_TOKEN_1234567890' }, moduleLoaded: false, modelIds: [] },
    storage: { ok: true, usageMB: 12, quotaMB: 2048, persisted: false },
    csp: [{ directive: 'script-src', source: 'https://esm.run' }],
    profiles: [{ key: 'multilingual', model: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', present: false }],
    advice: ['غياب shader-f16: لا تستخدم معرّف q4f32 إلا إن وُجد في prebuiltAppConfig.']
  };
  const report = diag.buildReport(data);
  ['isSecureContext', 'location.origin', 'display-mode', 'داخل iframe', 'navigator.gpu',
    'CONSTRAINED_DEVICE', 'deviceMemory', 'hardwareConcurrency', 'requestAdapter',
    'features', 'shader-f16', 'limits', 'import()', 'prebuiltAppConfig.model_list',
    'storage.estimate', 'securitypolicyviolation', 'vendor', 'architecture'].forEach((needle) => {
    assert.ok(report.includes(needle), `report should include ${needle}`);
  });
  ['sk_test_1234567890abcdef1234567890', 'SECRET_TOKEN_1234567890', 'Bearer abcdefghijklmnopqrstuvwxyz123456']
    .forEach((secret) => assert.equal(report.includes(secret), false, `report leaked ${secret}`));
  assert.ok(report.includes('[redacted]'));
});

test('public WebLLM model IDs survive scrubbing while secrets do not', () => {
  const id = 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
  const out = diag.scrub(id + ' | sk_test_1234567890abcdef1234567890');
  assert.ok(out.includes(id), 'model ID must remain visible in the copied report');
  assert.equal(out.includes('sk_test_1234567890abcdef1234567890'), false);
});

test('collectSync reports the live environment without inventing adapter data', () => {
  const env = {
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), self: {}, top: {} },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', deviceMemory: 16, hardwareConcurrency: 16 },
    location: { origin: 'https://mdm1.org', protocol: 'https:', hostname: 'mdm1.org' }
  };
  const s = diag.collectSync(env);
  assert.equal(s.isSecureContext, true);
  assert.equal(s.origin, 'https://mdm1.org');
  assert.equal(s.inIframe, true);
  assert.equal(s.constraints.active, false);
  assert.equal(s.runtime, null);
});
