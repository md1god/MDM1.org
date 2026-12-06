'use strict';
/* Runs the shipped provider-health helpers (extracted from the model fragment). */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const model = fs.readFileSync('office/standalone-model.part.js', 'utf8');
const block = model.slice(model.indexOf('var providerChatHealth = {};'), model.indexOf('/* A browser-level failure'));

function boot(disk) {
  const settings = JSON.parse(disk.value);
  const ctx = vm.createContext({ settings, saveSettings: () => { disk.value = JSON.stringify(settings); } });
  vm.runInContext(block, ctx);
  return ctx;
}

test('clearing a provider survives a reload (replaced or disconnected key)', () => {
  const disk = { value: '{}' };
  const first = boot(disk);
  first.markChatHealth('groq', false, 'HTTP 401', true);
  first.markChatHealth('zen', true, null);
  assert.equal(boot(disk).chatUsable('groq'), false);
  first.clearChatHealth('groq');
  const reloaded = boot(disk);
  assert.equal(reloaded.chatUsable('groq'), true);
  assert.ok(!JSON.parse(disk.value).providerHealth.groq);
  assert.ok(JSON.parse(disk.value).providerHealth.zen);
  reloaded.clearChatHealth(null);
  assert.deepEqual(JSON.parse(disk.value).providerHealth, {});
});

test('persisted errors never contain key material', () => {
  const disk = { value: '{}' };
  boot(disk).markChatHealth('groq', false, 'bad key gsk_abcdef1234567890 Bearer abc.def-ghi sk-or-v1-0123456789abcdef', true);
  assert.doesNotMatch(disk.value, /abcdef1234|abc\.def|0123456789abcdef/);
});

test('model-scoped 403 does not block the provider; 401 and key-level 403 do', () => {
  const { isProviderWideAuthFailure: wide } = boot({ value: '{}' });
  assert.equal(wide(401, ''), true);
  assert.equal(wide(403, '{"error":{"message":"Forbidden"}}'), true);
  assert.equal(wide(403, '{"error":{"code":"model_permission_blocked_org"}}'), false);
  assert.equal(wide(403, 'Your input was flagged by moderation'), false);
  for (const status of [402, 404, 429, 500]) assert.equal(wide(status, ''), false);
});

test('the vault gate stacks above the connect center that opens it', () => {
  const css = fs.readFileSync('office/styles.css', 'utf8');
  const z = (selector) => Number(css.match(new RegExp('\\' + selector + '\\{[^}]*z-index:(\\d+)'))[1]);
  assert.ok(z('.office-vault-gate') > z('.office-modal'));
});
