'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

global.window = {};
global.CFG = {};
global.handleApi = function () {};
global.clone = function (v) { return JSON.parse(JSON.stringify(v === undefined ? null : v)); };
require(path.join(__dirname, '..', 'office', 'standalone-engine.part.js'));
const policy = global.window.MDM1EnginePolicy;

function baseContext(overrides) {
  return Object.assign({
    policy: policy.defaultPolicy(), emergency: false, recentCount: 0, recentSameKind: 0,
    duplicate: false, spentToday: 0, connectorSentToday: 0, hour: 12
  }, overrides || {});
}
function intent(overrides) {
  return Object.assign({
    kind: 'send_telegram', agentId: 'ceo', channel: 'telegram',
    handle: 'cred:telegram:main', target: 'contact-1', text: 'مرحباً', previewConfirmed: true
  }, overrides || {});
}

test('connector intents are disabled by default unless the policy enables them', () => {
  const p = policy.defaultPolicy();
  Object.keys(p.kinds).filter(k => /^(send_telegram|send_whatsapp|publish_facebook|publish_instagram)$/.test(k))
    .forEach(k => {
      assert.equal(p.kinds[k].enabled, true, k);
      assert.equal(p.kinds[k].auto, false, 'every external effect requires approval: ' + k);
    });
  const d = policy.evaluate(intent(), baseContext({ policy: { kinds: {}, global: {} } }));
  assert.equal(d.verdict, 'deny');
  assert.equal(d.code, 'UNKNOWN_OR_DISABLED_KIND');
});

test('a secret-like handle, a raw token and a missing preview are denied', () => {
  assert.equal(policy.evaluate(intent({ handle: '123456789:AA-secret-token' }), baseContext()).code, 'INVALID_HANDLE');
  assert.equal(policy.evaluate(intent({ text: 'Bearer sk_test_1234567890abcdef1234' }), baseContext()).code, 'SECRET_IN_PAYLOAD');
  assert.equal(policy.evaluate(intent({ previewConfirmed: false }), baseContext()).code, 'DRAFT_PREVIEW_REQUIRED');
});

test('contact allowlist, daily cap and quiet hours are enforced', () => {
  const p = policy.defaultPolicy();
  p.kinds.send_whatsapp.contactAllowlist = ['contact-1'];
  assert.equal(policy.evaluate(intent({ kind: 'send_whatsapp', channel: 'whatsapp', handle: 'cred:whatsapp:main', target: 'stranger' }), baseContext({ policy: p })).code, 'CONTACT_NOT_ALLOWED');
  assert.equal(policy.evaluate(intent({ kind: 'send_whatsapp', channel: 'whatsapp', handle: 'cred:whatsapp:main' }), baseContext({ policy: p, connectorSentToday: 20 })).code, 'CONNECTOR_DAILY_CAP');
  assert.equal(policy.evaluate(intent({ kind: 'send_whatsapp', channel: 'whatsapp', handle: 'cred:whatsapp:main' }), baseContext({ policy: p, hour: 23 })).code, 'QUIET_HOURS');
  assert.equal(policy.evaluate(intent({ kind: 'send_whatsapp', channel: 'whatsapp', handle: 'cred:whatsapp:main' }), baseContext({ policy: p, hour: 12 })).verdict, 'needs_approval');
});

test('emergency mode freezes connectors and wrong channels are denied', () => {
  assert.equal(policy.evaluate(intent(), baseContext({ emergency: true })).code, 'EMERGENCY_FREEZE');
  assert.equal(policy.evaluate(intent({ channel: 'whatsapp' }), baseContext()).code, 'CHANNEL_NOT_ALLOWED');
});

test('intent fingerprints do not include secrets and change with handle/content', () => {
  const a = policy.fingerprint(intent());
  const b = policy.fingerprint(intent({ text: 'نص مختلف' }));
  const c = policy.fingerprint(intent());
  assert.notEqual(a, b);
  assert.equal(a, c);
  assert.equal(a.includes('cred:telegram:main'), true);
  assert.equal(a.includes('sk_'), false);
});
