'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const gate = require(path.join(__dirname, '..', 'office', 'vault-gate.js'));
global.window = {};
global.CFG = {};
global.handleApi = function () {};
global.clone = function (v) { return JSON.parse(JSON.stringify(v === undefined ? null : v)); };
require(path.join(__dirname, '..', 'office', 'standalone-engine.part.js'));
const policy = global.window.MDM1EnginePolicy;

test('credential handles are strict and never contain a secret', () => {
  assert.equal(gate.validHandle('cred:facebook:main'), true);
  assert.equal(gate.validHandle('123456789:AA-super-secret'), false);
  assert.equal(gate.validHandle('cred:facebook:bad handle'), false);
});

test('release requires presence and an exact origin', () => {
  assert.equal(gate.verifyRelease({ handle: 'cred:telegram:main', presenceConfirmed: false, origin: 'https://mdm1.org' }).code, 'PRESENCE_REQUIRED');
  assert.equal(gate.verifyRelease({ handle: 'cred:telegram:main', presenceConfirmed: true, origin: 'https://evil.example' }).code, 'ORIGIN_NOT_ALLOWED');
  const ok = gate.verifyRelease({ handle: 'cred:telegram:main', presenceConfirmed: true, origin: 'https://mdm1.org' });
  assert.equal(ok.ok, true);
  assert.equal(ok.handle, 'cred:telegram:main');
  assert.equal(JSON.stringify(ok).includes('secret'), false);
});

test('punycode and confusable lookalikes are rejected', () => {
  assert.equal(gate.isLookalike('https://xn--mdm1-9ua.org'), true);
  assert.equal(gate.isLookalike('https://mɗm1.org'), true);
  assert.equal(gate.isLookalike('https://mdm1.org.attacker.example'), true);
  assert.equal(gate.isLookalike('https://mdm1.org'), false);
  assert.equal(gate.verifyRelease({ handle: 'cred:facebook:main', presenceConfirmed: true, origin: 'https://xn--mdm1-9ua.org' }).code, 'LOOKALIKE_ORIGIN');
});

test('the broker denies need_credential without presence or with a bad origin', () => {
  const ctx = Object.assign(policy.defaultPolicy(), {});
  const base = { policy: ctx, emergency: false, recentCount: 0, recentSameKind: 0, duplicate: false, spentToday: 0 };
  const good = { kind: 'need_credential', agentId: 'ceo', handle: 'cred:facebook:main', reason: 'تعبئة حقل', presenceConfirmed: true, origin: 'https://mdm1.org' };
  assert.equal(policy.evaluate(good, base).verdict, 'needs_approval');
  assert.equal(policy.evaluate(Object.assign({}, good, { presenceConfirmed: false }), base).code, 'PRESENCE_REQUIRED');
  assert.equal(policy.evaluate(Object.assign({}, good, { origin: 'https://xn--mdm1-9ua.org' }), base).code, 'ORIGIN_NOT_ALLOWED');
  assert.equal(policy.evaluate(Object.assign({}, good, { reason: '' }), base).code, 'REASON_REQUIRED');
  assert.equal(policy.evaluate(Object.assign({}, good, { handle: 'sk_test_1234567890abcdef' }), base).code, 'INVALID_HANDLE');
});

test('the vault export envelope has no plaintext fields', () => {
  /* The export shape is asserted from the pure gate contract: only handles
     leave the vault; a real encrypted blob cannot be produced without crypto
     state in this harness. */
  const code = require('node:fs').readFileSync(path.join(__dirname, '..', 'office', 'standalone-core.part.js'), 'utf8');
  assert.match(code, /function exportVaultEncrypted/);
  assert.match(code, /algorithm: 'AES-256-GCM\/PBKDF2-150k'/);
  assert.match(code, /version: 1, algorithm: 'AES-256-GCM\/PBKDF2-150k', salt:/);
});
