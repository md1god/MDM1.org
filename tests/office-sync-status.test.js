'use strict';
/* The sync panel must never say "not configured" for every cause. These tests
   pin the four real blockers and prove the line names the actual next step. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
const start = core.indexOf('function syncEndpoint');
const end = core.indexOf('function secureRelay');
assert.ok(start > 0 && end > start, 'sync status block found');
const body = 'var settings = this.__settings; var window = this.__window;\n' +
  'var num = this.__num; var secret = this.__secret; var vaultLocked = this.__vaultLocked;\n' +
  core.slice(start, end) + '\nthis.info = syncStatusInfo; this.line = syncStatusLine;';

function makeState(settings, opts) {
  const o = opts || {};
  const ctx = {
    __settings: settings,
    __window: { MDM1Auth: { status: () => ({ googleReady: Boolean(o.googleReady) }) } },
    __num: (v, d) => (isFinite(Number(v)) ? Number(v) : d),
    __secret: (f) => (o.secrets && o.secrets[f]) || '',
    __vaultLocked: () => Boolean(o.vaultLocked)
  };
  vm.createContext(ctx);
  vm.runInContext(body, ctx);
  return ctx;
}

test('disabled sync is not reported as a broken relay', () => {
  const o = makeState({ syncEnabled: false, relayUrl: '', syncUrl: '', syncVersion: 3 });
  const info = o.info();
  assert.equal(info.enabled, false);
  assert.equal(info.reason, 'disabled');
  assert.match(o.line(), /معطّلة/);
});

test('an enabled sync with no endpoint names the relay field', () => {
  const o = makeState({ syncEnabled: true, relayUrl: '', syncUrl: '', syncVersion: 3 }, { secrets: { syncSecret: 's' }, googleReady: true });
  const info = o.info();
  assert.equal(info.reason, 'relay');
  assert.equal(info.configured, false);
  assert.match(info.nextStep, /Relay/);
  assert.match(o.line(), /عنوان Relay غير مضبوط/);
});

test('the sync URL alone is enough; a relay URL is the default', () => {
  const viaSync = makeState({ syncEnabled: true, relayUrl: '', syncUrl: 'https://example.test/sync' }, { secrets: { syncSecret: 's' }, googleReady: true });
  assert.equal(viaSync.info().configured, true);
  assert.equal(viaSync.info().endpoint, 'https://example.test/sync');
  const viaRelay = makeState({ syncEnabled: true, relayUrl: 'https://example.test/relay/', syncUrl: '' }, { secrets: { syncSecret: 's' }, googleReady: true });
  assert.equal(viaRelay.info().endpoint, 'https://example.test/relay');
});

test('a missing sync secret is reported as a secret, not as a dead service', () => {
  const o = makeState({ syncEnabled: true, relayUrl: 'https://example.test/relay', syncUrl: '' }, { googleReady: true });
  assert.equal(o.info().reason, 'secret');
  assert.match(o.line(), /سر المزامنة غير محفوظ/);
});

test('a locked vault is reported before the missing secret', () => {
  const o = makeState({ syncEnabled: true, relayUrl: 'https://example.test/relay', syncUrl: '' }, { vaultLocked: true, googleReady: true });
  assert.equal(o.info().reason, 'vault');
});

test('a disconnected Google account is the last blocker and says so', () => {
  const o = makeState({ syncEnabled: true, relayUrl: 'https://example.test/relay', syncUrl: '' }, { secrets: { syncSecret: 's' }, googleReady: false });
  assert.equal(o.info().reason, 'google');
  assert.match(o.info().nextStep, /Google/);
});

test('a fully configured sync reports its version and last success', () => {
  const o = makeState({ syncEnabled: true, relayUrl: 'https://example.test/relay', syncUrl: '', syncVersion: 7, lastSyncAt: new Date().toISOString() }, { secrets: { syncSecret: 's' }, googleReady: true });
  const info = o.info();
  assert.equal(info.configured, true);
  assert.equal(info.version, 7);
  assert.match(o.line(), /مفعّلة/);
  assert.match(o.line(), /آخر نجاح/);
});
