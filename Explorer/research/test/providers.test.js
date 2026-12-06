'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../providers.js');

test('multiple providers + types; not locked to one model', () => {
  assert.ok(P.PROVIDER_TYPES.length >= 3);
  assert.ok(P.PROVIDER_TYPES.includes('openai-compatible')); assert.ok(P.PROVIDER_TYPES.includes('anthropic')); assert.ok(P.PROVIDER_TYPES.includes('local-openai')); assert.ok(P.PROVIDER_TYPES.includes('local-webllm'));
});

test('isLocal trusts the endpoint host, not the local-openai label', () => {
  assert.equal(P.isLocal({ type: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1' }), true);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'http://localhost:11434/v1' }), true);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'http://x' }), false);
  assert.equal(P.isLocal({ type: 'local-openai', baseUrl: 'https://api.openai.com/v1' }), false);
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

test('provider presets do not hard-code model ids; OpenRouter metadata headers are sent', async () => {
  const groq = P.getPreset('groq');
  assert.deepEqual(groq.models, []);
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
    assert.equal(bodies[0].max_completion_tokens, 1);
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
    assert.deepEqual(openCode, ['big-pickle', 'active-model']);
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
    if (String(url).includes('generativelanguage.googleapis.com')) {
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

test('research WebLLM provider discovers its real local catalog and generates locally', async () => {
  const original = global.MufassirLocalModel;
  global.MufassirLocalModel = {
    listModels: async () => ['local-qwen-1b', 'local-qwen-coder'],
    generate: async req => ({ text: 'local answer', provider: 'local-webllm', model: req.model })
  };
  try {
    const provider = { id: 'webllm-test', type: 'local-webllm', baseUrl: 'browser://webllm', model: '', consentSendData: false };
    const checked = await P.testConnection(provider);
    assert.equal(checked.ok, true);
    assert.equal(checked.catalogOnly, true);
    assert.deepEqual(checked.models, ['local-qwen-1b', 'local-qwen-coder']);
    assert.deepEqual(await P.listModels(provider), ['local-qwen-1b', 'local-qwen-coder']);
    const generated = await P.generate(Object.assign({}, provider, { model: 'local-qwen-1b' }), { prompt: 'test' });
    assert.equal(generated.text, 'local answer');
    assert.equal(generated.provider, 'local-webllm');
  } finally { if (original === undefined) delete global.MufassirLocalModel; else global.MufassirLocalModel = original; }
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

test('supported external providers use the server relay for test, models, and generation', async () => {
  const fs = require('node:fs'); const vm = require('node:vm');
  const code = fs.readFileSync(require.resolve('../providers.js'), 'utf8');
  const calls = [];
  const secrets = { getSecret: async () => null, setSecret: async () => {}, hasSecret: async () => false };
  const relay = { enabled: () => true, call: async (action, payload) => {
    calls.push({ action, payload });
    if (action === 'test_model_provider') return { ok: true, latencyMs: 23 };
    if (action === 'list_models') return { models: ['model-a'] };
    if (action === 'generate_model') return { text: 'relay answer', provider: payload.provider, model: payload.model };
    throw new Error('unexpected relay action');
  }};
  const root = { MufassirSecrets: secrets, ExplorerRelay: relay };
  const context = { self: root, module: { exports: {} }, require: () => secrets, URL, AbortController, Promise, Date, console };
  vm.runInNewContext(code, context);
  const P = context.module.exports;
  const provider = { id: 'groq-relay', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', consentSendData: true };
  assert.equal(P.usesRelay(provider), true);
  assert.equal((await P.testConnection(provider)).ok, true);
  assert.deepEqual(Array.from(await P.listModels(provider)), ['model-a']);
  assert.equal((await P.generate(provider, { prompt: 'test' })).text, 'relay answer');
  assert.equal(calls[2].payload.consentSendData, true);
  assert.deepEqual(calls.map(x => x.action), ['test_model_provider','list_models','generate_model']);
});

test('official OpenAI, Anthropic and Gemini presets are wired to the server relay', () => {
 const openai=P.getPreset('openai'), anthropic=P.getPreset('anthropic'), google=P.getPreset('google');
 assert.equal(openai.baseUrl,'https://api.openai.com/v1');assert.equal(openai.type,'openai-compatible');
 assert.equal(anthropic.baseUrl,'https://api.anthropic.com');assert.equal(anthropic.type,'anthropic');
 assert.equal(google.baseUrl,'https://generativelanguage.googleapis.com');assert.equal(google.type,'google');
});


test('provider presets contain endpoints only; no hard-coded model is selected', () => {
  for (const id of ['openai','anthropic','google','openrouter','groq','opencode','ollama','lmstudio','browser-local']) {
    const preset = P.getPreset(id);
    assert.ok(preset, 'missing preset ' + id);
    assert.deepEqual(preset.models, []);
  }
  assert.equal(P.getPreset('openai').baseUrl, 'https://api.openai.com/v1');
  assert.equal(P.getPreset('anthropic').baseUrl, 'https://api.anthropic.com');
  assert.equal(P.getPreset('google').baseUrl, 'https://generativelanguage.googleapis.com');
  assert.equal(P.getPreset('ollama').baseUrl, 'http://localhost:11434/v1');
  assert.equal(P.getPreset('lmstudio').baseUrl, 'http://localhost:1234/v1');
});

test('a user API key uses direct provider model discovery instead of the server relay', async () => {
  const calls = [], origFetch = global.fetch, origRelay = global.ExplorerRelay;
  global.ExplorerRelay = { enabled: () => true, call: async () => { throw new Error('relay should not receive a user key'); } };
  global.fetch = async (url, init) => { calls.push({ url, headers: init.headers }); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'account-model-1' }, { id: 'account-model-2' }] }) }; };
  try {
    const models = await P.listModels({ id: 'openai-test', type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', apiKey: 'user-key', consentSendData: true });
    assert.deepEqual(models, ['account-model-1', 'account-model-2']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/models');
    assert.equal(calls[0].headers.Authorization, 'Bearer user-key');
  } finally { global.fetch = origFetch; if (origRelay === undefined) delete global.ExplorerRelay; else global.ExplorerRelay = origRelay; }
});

test('model discovery connection check succeeds without requiring a preselected model', async () => {
  const origFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'only-account-model' }] }) });
  try {
    const result = await P.testConnection({ id: 'openai-test', type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', apiKey: 'user-key', consentSendData: true });
    assert.equal(result.ok, true);
    assert.equal(result.catalogOnly, true);
    assert.deepEqual(result.models, ['only-account-model']);
  } finally { global.fetch = origFetch; }
});


test('retired model ids are normalized and pasted API keys are cleaned', () => {
  const groq = P.normalize({ type: 'groq', model: 'llama-3.1-8b-instant', apiKey: '  "Bearer sk-example-key  "  ' });
  assert.equal(groq.model, 'openai/gpt-oss-20b');
  assert.equal(groq.apiKey, 'sk-example-key');
  const openrouter = P.normalize({ type: 'openrouter', model: 'deepseek/deepseek-r1:free' });
  assert.equal(openrouter.model, 'openrouter/free');
});

test('provider rate limits are reported with HTTP status for safe key retention', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: false, status: 429, text: async () => 'rate limited' });
  try {
    const result = await P.testConnection({ id: 'groq-429', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'sk-example', consentSendData: true });
    assert.equal(result.ok, false);
    assert.equal(result.status, 429);
  } finally { global.fetch = original; }
});


test('research provider reuses the unlocked Office vault key before considering relay', async () => {
  const oldOffice = global.MDM1Office, oldReady = global.MDM1OfficeReady, oldRelay = global.ExplorerRelay, oldFetch = global.fetch;
  let headers = null;
  global.MDM1Office = { getProviderKey: async type => type === 'groq' ? 'office-shared-key' : '', vaultStatus: () => ({ locked: false, hasKeys: true }) };
  global.MDM1OfficeReady = Promise.resolve();
  global.ExplorerRelay = { enabled: () => true, call: async () => { throw new Error('relay must not receive an Office-vault key'); } };
  global.fetch = async (url, init) => { headers = init.headers; return { ok: true, status: 200, json: async () => ({ data: [{ id: 'groq-account-model' }] }) }; };
  try {
    const models = await P.listModels({ id: 'office-vault-groq-test', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', consentSendData: true });
    assert.deepEqual(models, ['groq-account-model']);
    assert.equal(headers.Authorization, 'Bearer office-shared-key');
  } finally {
    global.fetch = oldFetch;
    if (oldOffice === undefined) delete global.MDM1Office; else global.MDM1Office = oldOffice;
    if (oldReady === undefined) delete global.MDM1OfficeReady; else global.MDM1OfficeReady = oldReady;
    if (oldRelay === undefined) delete global.ExplorerRelay; else global.ExplorerRelay = oldRelay;
  }
});

test('research provider refuses silent Office-vault fallback when the Office vault is locked', async () => {
  const oldOffice = global.MDM1Office;
  global.MDM1Office = { getProviderKey: async () => '', vaultStatus: () => ({ locked: true, hasKeys: true }) };
  try {
    await assert.rejects(
      () => P.listModels({ id: 'office-vault-locked-test', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', consentSendData: true }),
      /خزنة المكتب مقفلة/
    );
  } finally { if (oldOffice === undefined) delete global.MDM1Office; else global.MDM1Office = oldOffice; }
});
