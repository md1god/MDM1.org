'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../providers.js');

test('multiple providers + types; not locked to one model', () => {
  assert.ok(P.PROVIDER_TYPES.length >= 3);
  assert.ok(P.PROVIDER_TYPES.includes('openai-compatible')); assert.ok(P.PROVIDER_TYPES.includes('anthropic')); assert.ok(P.PROVIDER_TYPES.includes('local-openai')); assert.ok(P.PROVIDER_TYPES.includes('local-webllm')); assert.ok(!P.UNAVAILABLE_PROVIDER_TYPES.includes('local-webllm'));
});

test('isLocal trusts the endpoint host, not the local-openai label', () => {
  assert.equal(P.isLocal({ type: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1' }), true);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'http://localhost:11434/v1' }), true);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'http://x' }), false);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'https://api.openai.com/v1' }), false);
  assert.equal(P.isLocal({ type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1' }), false);
  assert.equal(P.isLocal({ type: 'local-webllm' }), true);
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
  const r3 = await P.testConnection({ type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt', consentSendData: true });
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

test('WebLLM generates locally without external consent or an API endpoint', async () => {
  const calls = [];
  const engine = { chat: { completions: { create: async (request) => {
    calls.push(request);
    return { choices: [{ message: { content: 'استجابة محلية' } }] };
  } } } };
  const provider = { type: 'local-webllm', model: 'qwen-test', engine: engine };
  const result = await P.generate(provider, { system: 'تعليمات', prompt: 'اختبر', temperature: 0.3, maxTokens: 20 });
  assert.equal(result.text, 'استجابة محلية');
  assert.equal(result.provider, 'local-webllm');
  assert.deepEqual(await P.listModels(provider), ['qwen-test']);
  assert.equal(calls[0].model, 'qwen-test');
  assert.equal(calls[0].messages[0].role, 'system');
  assert.equal(calls[0].messages[1].content, 'اختبر');
  assert.equal(calls[0].temperature, 0.3);
  assert.equal(P.disclosure(provider).local, true);
  assert.equal(P.disclosure(provider).sendsSnippets, false);
  assert.equal(P.disclosure(provider).destination, 'local WebGPU');
});

test('WebLLM connection test does not require a remote base URL or API key', async () => {
  const engine = { chat: { completions: { create: async () => ({ choices: [{ message: { content: 'ok' } }] }) } } };
  const result = await P.testConnection({ type: 'local-webllm', model: 'qwen-test', engine: engine });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'qwen-test');
});

test('provider presets use current Groq default and OpenRouter metadata headers', async () => {
  const groq = P.getPreset('groq');
  assert.ok(groq.models.includes('openai/gpt-oss-20b'));
  const origFetch = global.fetch;
  let seen;
  global.fetch = async (url, init) => {
    seen = { url, headers: init.headers };
    return { ok: true, json: async () => ({ data: [{ id: 'model-a' }, { id: 'model-b' }] }) };
  };
  try {
    const models = await P.listModels({ id: 'or', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'test-key', consentSendData: true });
    assert.deepEqual(models, ['model-a', 'model-b']);
    assert.equal(seen.url, 'https://openrouter.ai/api/v1/models');
    assert.equal(seen.headers.Authorization, 'Bearer test-key');
    assert.equal(seen.headers['X-Title'], 'MDM1 Explorer');
    assert.equal(seen.headers['X-OpenRouter-Title'], 'MDM1 Explorer');
    assert.ok(seen.headers['HTTP-Referer']);
  } finally { global.fetch = origFetch; }
});


test('Groq uses max_completion_tokens for connection checks and generation', async () => {
  assert.equal(P.normalize({ apiKey: 'Bearer pasted-key ' }).apiKey, 'pasted-key');
  const origFetch = global.fetch;
  const bodies = [];
  let headersSeen;
  global.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    headersSeen = init.headers;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }), text: async () => '' };
  };
  try {
    const provider = { id: 'groq-test', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b', apiKey: 'Bearer test-key', consentSendData: true };
    const checked = await P.testConnection(provider);
    assert.equal(checked.ok, true);
    assert.equal(bodies[0].max_completion_tokens, 16);
    assert.equal(Object.prototype.hasOwnProperty.call(bodies[0], 'max_tokens'), false);
    assert.equal(headersSeen.Authorization, 'Bearer test-key');
    const generated = await P.generate(provider, { prompt: 'test', maxTokens: 7 });
    assert.equal(generated.text, 'ok');
    assert.equal(bodies[1].max_completion_tokens, 7);
    assert.equal(Object.prototype.hasOwnProperty.call(bodies[1], 'max_tokens'), false);
  } finally { global.fetch = origFetch; }
});


test('OpenCode Zen and Groq model catalogs use their provider endpoints and scoped API keys', async () => {
  const origFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    return { ok: true, status: 200, json: async () => ({ data: [{ id: 'big-pickle' }, { id: 'active-model' }] }) };
  };
  try {
    assert.deepEqual(P.getPreset('opencode').models, []);
    const openCode = await P.listModels({ id: 'opencode-test', type: 'opencode', baseUrl: 'https://opencode.ai/zen/v1', apiKey: 'oc-key', consentSendData: true });
    const groq = await P.listModels({ id: 'groq-test', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'groq-key', consentSendData: true });
    assert.deepEqual(openCode, ['active-model']);
    assert.deepEqual(groq, ['big-pickle', 'active-model']);
    assert.equal(calls[0].url, 'https://opencode.ai/zen/v1/models');
    assert.equal(calls[0].headers.Authorization, 'Bearer oc-key');
    assert.equal(calls[1].url, 'https://api.groq.com/openai/v1/models');
    assert.equal(calls[1].headers.Authorization, 'Bearer groq-key');
  } finally { global.fetch = origFetch; }
});

test('Anthropic and Google model catalogs use native endpoints and browser auth headers', async () => {
  const origFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    if (new URL(String(url)).hostname === 'generativelanguage.googleapis.com') {
      return { ok: true, status: 200, json: async () => ({ models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }
      ] }) };
    }
    return { ok: true, status: 200, json: async () => ({ data: [{ id: 'claude-sonnet-4-5' }, { id: 'claude-haiku-4-5' }] }) };
  };
  try {
    const anthropic = await P.listModels({ id: 'anthropic-test', type: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'anth-key', consentSendData: true });
    const google = await P.listModels({ id: 'google-test', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', apiKey: 'google-key', consentSendData: true });
    assert.deepEqual(anthropic, ['claude-sonnet-4-5', 'claude-haiku-4-5']);
    assert.deepEqual(google, ['gemini-2.5-flash']);
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/models?limit=1000');
    assert.equal(calls[0].headers['x-api-key'], 'anth-key');
    assert.equal(calls[0].headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[0].headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
    assert.equal(calls[1].headers['x-goog-api-key'], 'google-key');
    assert.equal(calls[1].headers.Authorization, undefined);
  } finally { global.fetch = origFetch; }
});

test('Anthropic browser connection checks and generation include the required browser-access header', async () => {
  const origFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ content: [{ text: 'ok' }] }), text: async () => '' };
  };
  try {
    const provider = { id: 'anthropic-browser-test', type: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5', apiKey: 'anth-key', consentSendData: true };
    assert.equal((await P.testConnection(provider)).ok, true);
    const generated = await P.generate(provider, { prompt: 'test', maxTokens: 5 });
    assert.equal(generated.text, 'ok');
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.headers['x-api-key'], 'anth-key');
      assert.equal(call.headers['anthropic-version'], '2023-06-01');
      assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true');
      assert.equal(call.headers.Authorization, undefined);
    }
  } finally { global.fetch = origFetch; }
});

test('external generation redacts secrets from prompt and system for Anthropic and Google', async () => {
  const origFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
      const payload = new URL(String(url)).hostname === 'api.anthropic.com'
      ? { content: [{ text: 'ok' }] }
      : { candidates: [{ content: { parts: [{ text: 'ok' }] } }] };
    return { ok: true, status: 200, json: async () => payload, text: async () => '' };
  };
  try {
    const secretText = 'sk-or-v1-' + 'abcdefghijklmnop' + '1234567890';
    const anthropic = { id: 'anthropic-redact-test', type: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5', apiKey: 'anth-key', consentSendData: true };
    await P.generate(anthropic, { system: 'sys ' + secretText, prompt: 'do ' + secretText, maxTokens: 5 });
    const google = { id: 'google-redact-test', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', apiKey: 'google-key', consentSendData: true };
    await P.generate(google, { system: 'sys ' + secretText, prompt: 'do ' + secretText, maxTokens: 5 });
    const sent = JSON.stringify(calls.map((c) => c.body));
    assert.ok(!sent.includes(secretText), 'secret must not reach Anthropic/Google request bodies');
    assert.ok(sent.includes('[سرّ محجوب]'), 'redaction marker expected in request bodies');
  } finally { global.fetch = origFetch; }
});

test('WebLLM reports its WebGPU requirement honestly when runtime is unavailable', async () => {
  const provider = { id: 'webllm-test', type: 'local-webllm', model: 'local-model', consentSendData: false };
  const checked = await P.testConnection(provider);
  assert.equal(checked.ok, false);
  assert.match(checked.error, /WebGPU/);
  await assert.rejects(() => P.generate(provider, { prompt: 'test' }), /WebGPU/);
});

test('remote endpoint cannot bypass external-data consent by selecting local-openai', async () => {
  const provider = { id: 'remote-local-label', type: 'local-openai', baseUrl: 'https://api.example.com/v1', model: 'remote-model', consentSendData: false };
  const disclosure = P.disclosure(provider);
  assert.equal(disclosure.local, false);
  assert.match(disclosure.note, /مزوّد خارجي/);
  await assert.rejects(() => P.generate(provider, { prompt: 'private project text' }), { code: 'CONSENT_REQUIRED' });
});

test('external model catalog and connection test require consent before making any request', async () => {
  const origFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('unexpected network request'); };
  try {
    const provider = { id: 'consent-gate-test', type: 'openai-compatible', baseUrl: 'https://api.example.com/v1', model: 'test-model', apiKey: 'test-key', consentSendData: false };
    const checked = await P.testConnection(provider);
    assert.equal(checked.ok, false);
    assert.equal(checked.code, 'CONSENT_REQUIRED');
    await assert.rejects(() => P.listModels(provider), { code: 'CONSENT_REQUIRED' });
    assert.equal(calls, 0);
  } finally { global.fetch = origFetch; }
});

test('retired model ids are replaced and pasted keys are cleaned', () => {
  assert.equal(P.normalize({ type: 'groq', model: 'llama-3.1-8b-instant' }).model, 'openai/gpt-oss-20b');
  assert.equal(P.normalize({ type: 'openrouter', model: 'deepseek/deepseek-r1:free' }).model, 'openrouter/free');
  assert.equal(P.normalize({ type: 'custom', model: 'llama-3.1-8b-instant' }).model, 'llama-3.1-8b-instant');
  assert.equal(P.normalize({ apiKey: '\u200f"gsk_abc\n123" ' }).apiKey, 'gsk_abc123');
});

test('model lists keep only chat-usable models for OpenRouter and Groq', async () => {
  const mk = (ids) => async () => ({ ok: true, json: async () => ({ data: ids.map((id) => ({ id })) }) });
  const real = global.fetch;
  try {
    global.fetch = mk(['openrouter/free', '~x/alias:free', 'a/b:free', 'openai/gpt-4o']);
    assert.deepEqual(await P.listModels({ type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', consentSendData: true }), ['openrouter/free', 'a/b:free']);
    global.fetch = mk(['openai/gpt-oss-20b', 'whisper-large-v3', 'meta-llama/llama-guard-4']);
    assert.deepEqual(await P.listModels({ type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'k', consentSendData: true }), ['openai/gpt-oss-20b']);
  } finally { global.fetch = real; }
});


test('OpenCode test connection validates the key through GET /models without needing big-pickle', async () => {
  const origFetch = global.fetch; const calls = [];
  global.fetch = async (url, init) => { calls.push({ url, method: init.method }); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'big-pickle' }, { id: 'free-model-free' }] }) }; };
  try {
    const r = await P.testConnection({ id: 'oc', type: 'opencode', baseUrl: 'https://opencode.ai/zen/v1', model: 'big-pickle', apiKey: 'k', consentSendData: true });
    assert.equal(r.ok, true); assert.equal(r.model, 'free-model-free');
    assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://opencode.ai/zen/v1/models'); assert.equal(calls[0].method, 'GET');
  } finally { global.fetch = origFetch; }
});

test('provider presets carry key links and external services are listed', () => {
  P.PROVIDER_PRESETS.filter(x => x.keyUrl).forEach(x => assert.match(x.keyUrl, /^https:\/\//));
  assert.ok(P.EXTERNAL_SERVICES.some(x => x.id === 'tavily'));
});

test('opencode-bridge preset: local OpenAI-style endpoint, no hard-coded model names', () => {
  const p = P.getPreset('opencode-bridge');
  assert.equal(p.type, 'local-openai');
  assert.deepEqual(p.models, []);
  assert.ok(P.isLocal(p));
  assert.ok(p.timeoutMs >= 60000);
});

test('keyUrlFor: key page per provider, none for local/bridge, host fallback for compatible endpoints', () => {
  assert.equal(P.keyUrlFor('groq', '', 'groq'), 'https://console.groq.com/keys');
  assert.equal(P.keyUrlFor('openrouter', '', ''), 'https://openrouter.ai/settings/keys');
  assert.equal(P.keyUrlFor('google', '', ''), 'https://aistudio.google.com/apikey');
  assert.equal(P.keyUrlFor('openai-compatible', 'https://api.openai.com/v1', ''), 'https://platform.openai.com/api-keys');
  assert.equal(P.keyUrlFor('openai-compatible', 'https://unknown.example/v1', ''), null);
  assert.equal(P.keyUrlFor('local-openai', 'http://127.0.0.1:8787/x', 'opencode-bridge'), null);
});

test('external generate requires provider consent and cannot be bypassed by a request flag', async () => {
  await assert.rejects(() => P.generate({ id: 'x', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'm', apiKey: 'k', consentSendData: false }, { prompt: 'hi', allowExternal: true }), /موافقة|إرسال/);
});

test('hintFor gives an actionable Arabic hint for quota, bad request, timeout and server errors', () => {
  const P = require('../providers.js');
  const prov = { type: 'openai-compatible', baseUrl: 'https://api.example.com/v1' };
  const cases = [['HTTP 402 payment required', /الرصيد/], ['HTTP 429 slow down', /rate limit/], ['HTTP 400 bad', /صيغة الطلب/], ['The operation was aborted', /مهلة/], ['HTTP 504 gateway', /مهلة/], ['HTTP 503 unavailable', /خادم/], ['HTTP 401 no', /المفتاح/], ['{"error":"insufficient_quota"}', /الرصيد/]];
  for (const [msg, re] of cases) assert.match(P.hintFor(new Error(msg), prov) || '', re, msg);
  assert.equal(P.hintFor(new Error('something odd'), prov), null);
});

test('WebLLM module URL comes only from OFFICE_CONFIG, never from a provider record (imported bundles are untrusted)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'providers.js'), 'utf8');
  assert.ok(!/provider\.moduleUrl/.test(src), 'provider.moduleUrl must not be read');
  assert.match(src, /OFFICE_CONFIG\.webllm\.moduleUrl/);
});

test('WebLLM preset leaves the base URL empty instead of the literal string "undefined"', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'mufassir.js'), 'utf8');
  assert.match(src, /provBase'\)\.value = preset\.baseUrl \|\| ''/);
  assert.match(src, /function usable\(p\) \{ return !!\(p && \(p\.baseUrl \|\| p\.type === 'local-webllm'\)/);
});
