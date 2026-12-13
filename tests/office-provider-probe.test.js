const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-model.part.js', 'utf8');
const a = src.indexOf('var providerChatHealth');
const b = src.indexOf('/* ── browser-local WebGPU model');
const c = src.indexOf('/* One tiny real generation');
const d = src.indexOf('function listZenModels');
assert.ok(a > 0 && b > a && c > b && d > c, 'source markers found');

function sandbox(responses, initialSettings) {
  const calls = [];
  const ctx = {
    settings: Object.assign({ zenBase: 'https://opencode.ai/zen/v1', groqBase: 'https://api.groq.com/openai/v1', openrouterBase: 'https://openrouter.ai/api/v1', groqModel: '' }, initialSettings || {}),
    location: { origin: 'https://mdm1.org' },
    secret: (f) => ({ zenKey: 'zk', groqKey: 'gk', openrouterKey: 'ok' }[f]),
    safeJson: (s, f) => { try { return JSON.parse(s); } catch (e) { return f; } },
    nativeFetch: (url) => {
      calls.push(url);
      const host = new URL(url).host;
      const configured = responses[url] || responses[host];
      const r = Array.isArray(configured) ? configured.shift() : configured;
      if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve({ ok: r.status === 200, status: r.status, text: () => Promise.resolve(JSON.stringify(r.body)) });
    },
    saveSettings: () => {},
    JSON, Date, Promise, Boolean, String, Error, TypeError, Object, URL, console
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(a, b).replace(/\/\* ── browser-local[\s\S]*$/, '') + '\n' + src.slice(c, d) +
    '\nthis.api = { markChatHealth, chatUsable, isNetworkError, autoProviderOrder, liveProbe, health: providerChatHealth };', ctx);
  return { api: ctx.api, calls, settings: ctx.settings };
}
// providerChatHealth block only needs the first helpers; cut everything after chatUsable's helper group.
const helperEnd = src.indexOf('autoProviderOrder');
assert.ok(helperEnd > a);

// Regression coverage for provider-wide health versus model-specific failures.
const listing = (id) => ({ connected: true, free: [id], models: [{ id }] });

test('Zen network refusal, Groq ok, OpenRouter 401: probe reports each truthfully', async () => {
  const { api } = sandbox({
    'opencode.ai': 'network',
    'api.groq.com': { status: 200, body: { choices: [{ message: { content: 'جاهز' } }] } },
    'openrouter.ai': { status: 401, body: { error: { message: 'User not found.' } } }
  });
  const z = await api.liveProbe('zen', listing('m-free'));
  const g = await api.liveProbe('groq', listing('openai/gpt-oss-20b'));
  const o = await api.liveProbe('openrouter', listing('x:free'));
  assert.equal(z.ok, false); assert.match(z.text, /Failed to fetch/);
  assert.equal(g.ok, true); assert.match(g.text, /Groq رد فعلياً/);
  assert.equal(o.ok, false); assert.match(o.text, /المفتاح مرفوض/);
  // health feeds auto routing: Groq first, failed providers skipped
  assert.deepEqual(Array.from(api.autoProviderOrder()), ['groq', 'zen', 'openrouter', 'openai', 'gemini']);
  assert.equal(api.chatUsable('zen'), false);
  assert.equal(api.chatUsable('openrouter'), false);
  assert.equal(api.chatUsable('groq'), true);
});

test('reasoning model with empty content still counts as a live reply (HTTP 200 + choices)', async () => {
  const { api } = sandbox({ 'api.groq.com': { status: 200, body: { choices: [{ message: { content: '', reasoning: 'x' } }] } } });
  assert.equal((await api.liveProbe('groq', listing('openai/gpt-oss-20b'))).ok, true);
});

test('catalogue failure is reported without a chat request', async () => {
  const { api, calls } = sandbox({ 'api.groq.com': { status: 200, body: { choices: [] } } });
  const bad = await api.liveProbe('groq', { connected: false, error: 'HTTP 401' });
  assert.equal(bad.ok, false); assert.equal(calls.length, 0);
  await api.liveProbe('groq', listing('openai/gpt-oss-20b'));
  assert.equal(calls.length, 1);
});

test('model-specific quota failure tries another model and does not block the provider', async () => {
  const { api, calls } = sandbox({
    'api.groq.com': [
      { status: 429, body: { error: { message: 'rate limit reached' } } },
      { status: 200, body: { choices: [{ message: { content: 'جاهز' } }] } }
    ]
  });
  const result = await api.liveProbe('groq', { connected: true, free: ['model-a', 'model-b'], models: [{ id: 'model-a' }, { id: 'model-b' }] });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(api.chatUsable('groq'), true);
  assert.equal(api.health.groq.ok, true);
});

test('provider health is persisted and only provider-wide failures block routing', async () => {
  const { api } = sandbox({ 'openrouter.ai': { status: 401, body: { error: { message: 'invalid key' } } } });
  await api.liveProbe('openrouter', listing('x:free'));
  assert.equal(api.health.openrouter.blocked, true);
  assert.equal(api.chatUsable('openrouter'), false);
});

test('markChatHealth persists without credentials and scopes blocked to provider-wide failures', () => {
  const { api, settings } = sandbox({});
  api.markChatHealth('groq', false, '429 rate limit on one model', false);
  assert.equal(api.chatUsable('groq'), true, 'a model quota failure must not disable the provider');
  assert.equal(settings.providerHealth.groq.blocked, false);
  assert.equal(settings.providerHealth.groq.error, '429 rate limit on one model');
  api.markChatHealth('groq', false, 'HTTP 401 invalid key', true);
  assert.equal(api.chatUsable('groq'), false, 'a rejected key blocks the provider');
  assert.equal(settings.providerHealth.groq.blocked, true);
  const persisted = JSON.stringify(settings.providerHealth);
  assert.ok(!persisted.includes('zk') && !persisted.includes('gk') && !/Bearer|api[-_]?key/i.test(persisted), 'no key material in persisted health');
});

test('chat-path auth and network failures are recorded as provider-wide (static regression)', () => {
  const start = src.indexOf('function runOpenAiChain');
  const zenStart = src.indexOf("if (mode === 'zen') {", start);
  const groqStart = src.indexOf("if (mode === 'groq') {", zenStart);
  assert.ok(start > 0 && zenStart > start && groqStart > zenStart, 'chat-path markers found');
  const openai = src.slice(start, zenStart);
  assert.match(openai, /markChatHealth\(provider, false, 'HTTP ' \+ r\.status \+ ' ' \+ msg, true\)/);
  assert.match(openai, /markChatHealth\(provider, false, e\.message, isNetworkError\(e\)\)/);
  const zen = src.slice(zenStart, groqStart);
  assert.match(zen, /markChatHealth\('zen', false, 'HTTP ' \+ r\.status \+ ' ' \+ msg, true\)/);
  assert.match(zen, /markChatHealth\('zen', false, e\.message, isNetworkError\(e\)\)/);
});

test('persisted provider health survives a fresh page and keeps known-good routing first', () => {
  const now = Date.now();
  const { api } = sandbox({}, {
    providerHealth: {
      groq: { ok: true, at: now, blocked: false, error: null },
      openrouter: { ok: false, at: now, blocked: true, error: 'HTTP 401 invalid key' },
      zen: { ok: false, at: now, blocked: false, error: 'HTTP 429 rate limit on one model' }
    }
  });
  assert.equal(api.health.groq.ok, true);
  assert.equal(api.chatUsable('groq'), true);
  assert.equal(api.chatUsable('openrouter'), false, 'persisted auth failure still blocks');
  assert.equal(api.chatUsable('zen'), true, 'persisted model quota failure does not block');
  assert.deepEqual(Array.from(api.autoProviderOrder()), ['groq', 'zen', 'openrouter', 'openai', 'gemini']);
});

test('provider health older than six hours is not treated as current', () => {
  const stale = Date.now() - 7 * 60 * 60 * 1000;
  const { api } = sandbox({}, {
    providerHealth: { openrouter: { ok: false, at: stale, blocked: true, error: 'HTTP 401 invalid key' } }
  });
  assert.equal(api.health.openrouter, undefined);
  assert.equal(api.chatUsable('openrouter'), true);
});

test('a repeated success refreshes the proven timestamp and a repeated failure stays blocked', () => {
  const { api } = sandbox({});
  api.markChatHealth('groq', true, null, false);
  api.health.groq.at = Date.now() - 7 * 60 * 60 * 1000;
  api.markChatHealth('groq', true, null, false);
  assert.ok(Date.now() - api.health.groq.at < 5000, 'success timestamp refreshed');
  assert.equal(api.autoProviderOrder()[0], 'groq');

  api.markChatHealth('openrouter', false, 'HTTP 401 invalid key', true);
  api.health.openrouter.at = Date.now() - 30 * 60 * 1000;
  api.markChatHealth('openrouter', false, 'HTTP 401 invalid key', true);
  assert.ok(Date.now() - api.health.openrouter.at < 5000, 'failure timestamp refreshed');
  assert.equal(api.chatUsable('openrouter'), false, 'continuing auth failure stays blocked');
});
