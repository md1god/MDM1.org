'use strict';
/* Why the badge said "key saved, no live response" while 575k tokens had
   already been used: buildBootstrap only trusted a last-model string match
   against the *current* listing, ignoring the persisted chat health.
   And why employees kept failing duties: apModelReady accepted any saved
   key, proven or not. Both now require a recorded successful completion. */
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const model = read('office/standalone-model.part.js');
const start = model.indexOf('var providerChatHealth');
const end = model.indexOf('function autoProviderOrder');
assert.ok(start > 0 && end > start, 'chat health block found');
const block = model.slice(start, end);

function sandbox(savedHealth) {
  const ctx = {
    settings: { providerHealth: savedHealth || {} },
    saveSettings() {},
    JSON, Object, Array, String, Boolean, Number, Date, console
  };
  vm.createContext(ctx);
  vm.runInContext(block + '\nthis.api = { providerChatHealth, markChatHealth, chatUsable, providerLiveProven };', ctx);
  ctx.settingsRef = ctx.settings;
  return ctx;
}

test('a persisted successful health entry proves the provider live', () => {
  const o = sandbox({ groq: { ok: true, at: Date.now(), blocked: false } });
  assert.equal(o.api.providerLiveProven('groq'), true);
  assert.equal(o.api.providerLiveProven('openrouter'), false, 'never-tested provider is not proven');
});

test('health older than the 6h window no longer proves anything', () => {
  const o = sandbox({ groq: { ok: true, at: Date.now() - 7 * 3600 * 1000, blocked: false } });
  assert.equal(o.api.providerChatHealth.groq, undefined, 'stale entries are not even hydrated');
  assert.equal(o.api.providerLiveProven('groq'), false);
});

test('a recorded completion proves the provider and persists to settings', () => {
  const o = sandbox({});
  o.api.markChatHealth('openrouter', true, null, false);
  assert.equal(o.api.providerLiveProven('openrouter'), true);
  assert.equal(o.settingsRef.providerHealth.openrouter.ok, true);
});

test('a provider-wide auth failure blocks and un-proves the provider', () => {
  const o = sandbox({ groq: { ok: true, at: Date.now(), blocked: false } });
  o.api.markChatHealth('groq', false, 'HTTP 401 invalid key', true);
  assert.equal(o.api.chatUsable('groq'), false);
  assert.equal(o.api.providerLiveProven('groq'), false);
});

test('the bootstrap badge trusts proven health, not only a model-name match', () => {
  const domain = read('office/standalone-domain.part.js');
  const at = domain.indexOf('var healthLive');
  assert.ok(at > 0, 'healthLive computed in buildBootstrap');
  const chunk = domain.slice(at, at + 400);
  assert.match(chunk, /providerLiveProven\(mode\)/);
  assert.match(chunk, /healthLive \|\| \(lastLive && listing\.connected\)/);
});

test('autopilot readiness requires a proven provider, revenue skips duties without one', () => {
  const autopilot = read('office/standalone-autopilot.part.js');
  const at = autopilot.indexOf('function apModelReady()');
  assert.match(autopilot.slice(at, at + 1600), /providerLiveProven\(m\)/);
  const revenue = read('office/standalone-revenue.part.js');
  assert.match(revenue, /!apModelReady\(\)\) return Promise\.resolve\(\{ ran: \[\], noModel: true \}\)/);
  assert.match(revenue, /مهام الموظفين متوقفة: لا يوجد نموذج حي مثبت بعد/);
});
