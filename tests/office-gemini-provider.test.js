'use strict';
/*
 * Gemini provider tests with a mocked Google API. No network and no real key:
 * the mock key below is an obvious placeholder, never a credential.
 */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-model.part.js', 'utf8');
const FAKE_KEY = 'TEST_ONLY_NOT_A_REAL_KEY';

function slice(from, to) {
  const a = src.indexOf(from);
  const b = src.indexOf(to);
  assert.ok(a > 0 && b > a, 'source markers found: ' + from.slice(0, 40));
  return src.slice(a, b);
}

const healthSrc = slice('var providerChatHealth', 'function requestAdapterCached');
const probeSrc = slice('function liveProbe', 'function listZenModels');
const geminiListSrc = slice('function listGeminiModels', '/* OpenAI is a first-class paid provider');
const rawSrc = slice('function aiGenerateRaw', '/* Single instrumented entry point');

function makeSandbox(responses, extra) {
  const calls = [];
  const settings = Object.assign({
    modelOverrides: {},
    geminiBase: 'https://generativelanguage.googleapis.com/v1beta',
    geminiModel: '',
    freeOnly: true
  }, (extra && extra.settings) || {});
  const ctx = {
    settings,
    CFG: {},
    providerCache: {},
    location: { origin: 'https://mdm1.org' },
    navigator: { userAgent: 'node-test', deviceMemory: 8, hardwareConcurrency: 8 },
    secret: (f) => {
      if (f === 'geminiKey') return FAKE_KEY;
      const map = { zenKey: 'zk', groqKey: 'gk', openrouterKey: 'ok', openaiKey: 'oak' };
      return map[f];
    },
    safeJson: (s, f) => { try { return JSON.parse(s); } catch (e) { return f; } },
    nativeFetch: (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      const host = new URL(url).host;
      const configured = responses[host] || responses[url];
      const r = Array.isArray(configured) ? configured.shift() : configured;
      if (!r) return Promise.reject(new Error('unexpected fetch to ' + url));
      if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve({
        ok: r.status === 200,
        status: r.status,
        text: () => Promise.resolve(JSON.stringify(r.body)),
        json: () => Promise.resolve(r.body)
      });
    },
    saveSettings: () => {},
    currentMode: () => (extra && extra.mode) || 'gemini',
    getAgent: () => ({ id: 'ceo', name: 'CEO', englishName: 'CEO', roleMd: '', skillsMd: '', allowedTools: [], requiresApprovalFor: [], department: '' }),
    buildSystemPrompt: () => 'system prompt',
    demoReply: () => 'demo reply',
    quotaReserve: () => Promise.resolve({ allowed: true, skipped: false }),
    quotaRelease: () => {},
    poolFor: (listing) => (listing.free || []).slice(),
    availableChain: (agentId, pool) => pool.slice(),
    pickModel: (agentId, pool) => pool[0],
    estimateUsage: () => ({ inputTokens: 1, outputTokens: 1, totalTokens: 2, costUsd: 0 }),
    markUsage: () => {},
    markRateLimit: () => {},
    markModelError: () => {},
    modelById: () => null,
    JSON, Date, Promise, Boolean, String, Error, TypeError, Object, Array, URL, console
  };
  vm.createContext(ctx);
  vm.runInContext([healthSrc, probeSrc, geminiListSrc, rawSrc,
    'this.api = { liveProbe, listGeminiModels, aiGenerateRaw, chatUsable, health: providerChatHealth };'
  ].join('\n'), ctx);
  return { api: ctx.api, calls, settings };
}

const listing = (id) => ({ connected: true, free: [id], models: [{ id }] });

test('Gemini live probe succeeds against the native generateContent API', async () => {
  const { api, calls } = makeSandbox({
    'generativelanguage.googleapis.com': {
      status: 200,
      body: { candidates: [{ content: { parts: [{ text: 'تم' }] } }] }
    }
  });
  const res = await api.liveProbe('gemini', listing('gemini-flash-latest'));
  assert.equal(res.ok, true);
  assert.match(res.text, /Gemini/);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/models\/gemini-flash-latest:generateContent$/);
  assert.equal(calls[0].opts.headers['x-goog-api-key'], FAKE_KEY);
  assert.equal(calls[0].opts.headers.authorization, undefined, 'Gemini uses x-goog-api-key, not Bearer');
  assert.equal(api.health.gemini.ok, true);
  assert.equal(api.chatUsable('gemini'), true);
});

test('Gemini invalid key is reported and blocks the provider', async () => {
  const { api } = makeSandbox({
    'generativelanguage.googleapis.com': {
      status: 400,
      body: { error: { message: 'API key not valid. Please pass a valid API key.' } }
    }
  });
  const res = await api.liveProbe('gemini', listing('gemini-flash-latest'));
  assert.equal(res.ok, false);
  assert.match(res.text, /Gemini/);
  assert.equal(api.health.gemini.blocked, true);
  assert.equal(api.chatUsable('gemini'), false);
});

test('Gemini chat reply goes through aiGenerateRaw with the real gemini branch', async () => {
  const { api, calls } = makeSandbox({
    'generativelanguage.googleapis.com': [
      { status: 200, body: { models: [{ name: 'models/gemini-flash-latest', displayName: 'Gemini Flash', supportedGenerationMethods: ['generateContent'] }] } },
      { status: 200, body: { candidates: [{ content: { parts: [{ text: 'مرحبا من Gemini' }] } }] } }
    ]
  });
  const out = await api.aiGenerateRaw({ agentId: 'ceo', messages: [{ role: 'user', text: 'مرحبا' }] });
  assert.equal(out.mode, 'live');
  assert.equal(out.provider, 'gemini');
  assert.equal(out.text, 'مرحبا من Gemini');
  assert.equal(calls.length, 2, 'one model-list call then one generation call');
  assert.match(calls[0].url, /\/models\?pageSize=200$/);
  assert.match(calls[1].url, /\/models\/gemini-flash-latest:generateContent$/);
  assert.equal(calls[1].opts.headers['x-goog-api-key'], FAKE_KEY);
});

test('Gemini is listed everywhere providers are aggregated (static regression)', () => {
  const read = (p) => fs.readFileSync(p, 'utf8');
  assert.match(read('office/standalone-api.part.js'), /gemini: \{ connected: r\[5\]\.connected/);
  assert.match(read('office/standalone-domain.part.js'), /gemini: \{ connected: gemini\.connected/);
  assert.match(read('office/standalone-domain.part.js'), /gemini: \{ connected: Boolean\(r\[6\]\.connected\)/);
  assert.match(read('office/app.js'), /gemini:'Google Gemini'/);
  assert.match(read('office/app.js'), /Gemini: \$\{p\.gemini\?\.connected/);
  assert.match(read('office/standalone-ui.part.js'), /<option value="gemini">/);
});
