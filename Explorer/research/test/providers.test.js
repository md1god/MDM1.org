'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../providers.js');

test('multiple providers + types; not locked to one model', () => {
  assert.ok(P.PROVIDER_TYPES.length >= 3);
  assert.ok(P.PROVIDER_TYPES.includes('openai-compatible')); assert.ok(P.PROVIDER_TYPES.includes('anthropic')); assert.ok(P.PROVIDER_TYPES.includes('local-openai')); assert.ok(P.PROVIDER_TYPES.includes('local-webllm'));
});

test('isLocal detects localhost + local types', () => {
  assert.equal(P.isLocal({ type: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1' }), true);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'http://x' }), true);
  assert.equal(P.isLocal({ type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1' }), false);
});

test('disclosure: local vs external; external requires consent; explains what is sent', () => {
  const local = P.disclosure({ type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1' });
  assert.equal(local.local, true); assert.ok(/لا يُرسل/.test(local.note));
  const ext = P.disclosure({ type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1' });
  assert.equal(ext.local, false); assert.ok(/تأكيدك/.test(ext.note)); assert.ok(/مقتطفات/.test(ext.note));
});

test('testConnection returns honest failure reason (no fake success)', async () => {
  // unreachable local endpoint
  const r = await P.testConnection({ type: 'local-openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'x', requiresKey: false });
  assert.equal(r.ok, false); assert.ok(r.error); assert.ok(typeof r.latencyMs === 'number');
  // missing baseUrl
  const r2 = await P.testConnection({ type: 'openai-compatible' }); assert.equal(r2.ok, false); assert.ok(r2.error);
  // external without key
  const r3 = await P.testConnection({ type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt' });
  assert.equal(r3.ok, false); assert.ok(/مفتاح/.test(r3.error));
});

test('fallback chain: tries in order; collects errors; no silent success', async () => {
  const calls = [];
  const origFetch = global.fetch;
  global.fetch = async (url, init) => { calls.push(url); if (String(url).includes('bad')) return { ok: false, status: 500, text: async () => 'err' }; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hi' } }] }), text: async () => '' }; };
  try {
    const providers = [{ id: 'bad', type: 'openai-compatible', baseUrl: 'http://x/bad', model: 'm', requiresKey: false, consentSendData: true }, { id: 'good', type: 'openai-compatible', baseUrl: 'http://x/good', model: 'm', requiresKey: false, consentSendData: true }];
    const out = await P.generateWithFallback(providers, { prompt: 'x' });
    assert.equal(out.text, 'hi'); assert.equal(out.usedProvider, 'good'); assert.ok(calls.length >= 1);
    // all fail
    global.fetch = async () => ({ ok: false, status: 500, text: async () => 'x' });
    await assert.rejects(() => P.generateWithFallback(providers, { prompt: 'x' }), { code: 'ALL_PROVIDERS_FAILED' });
  } finally { global.fetch = origFetch; }
});

test('key storage namespacing; never plaintext in repo (keyName only)', () => {
  assert.equal(P.keyName('prov1'), 'providerKey:prov1');
});

test('google: system goes in systemInstruction (not the user turn) and temperature is honored', async () => {
  const calls = []; const origFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), text: async () => '' };
  };
  try {
    const out = await P.generate({ type: 'google', baseUrl: 'https://g.example', model: '', apiKey: 'k', consentSendData: true }, { prompt: 'Q', system: 'SYS', temperature: 0.3 });
    assert.equal(out.text, 'ok');
    assert.equal(out.model, 'gemini-1.5-flash');
    const body = calls[0].body;
    assert.equal(body.contents[0].parts[0].text, 'Q');
    assert.equal(body.systemInstruction.parts[0].text, 'SYS');
    assert.equal(body.generationConfig.temperature, 0.3);
    assert.ok(calls[0].url.includes('gemini-1.5-flash'));
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'k');
  } finally { global.fetch = origFetch; }
});

test('local-webllm: honest failure when no engine, real call when an engine is injected', async () => {
  const r = await P.testConnection({ type: 'local-webllm', model: 'qwen' });
  assert.equal(r.ok, false);
  assert.ok(/WebLLM/.test(r.error));
  assert.ok(r.hint && /WebLLM/.test(r.hint));

  const engine = { chat: { completions: { create: async () => ({ choices: [{ message: { content: 'hi' } }], model: 'qwen' }) } } };
  const ok = await P.testConnection({ type: 'local-webllm', model: 'qwen', engine: engine });
  assert.equal(ok.ok, true);
  const out = await P.generate({ type: 'local-webllm', id: 'w', model: 'qwen', engine: engine }, { prompt: 'x' });
  assert.equal(out.text, 'hi');
  assert.equal(out.provider, 'local-webllm');
});
