'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../secrets.js');

test('secret names must be non-empty strings (undefined/null do not reach IndexedDB)', async () => {
  for (const bad of [undefined, null, '', 0, {}]) {
    await assert.rejects(() => S.getSecret(bad), (e) => e && e.name === 'DataError', 'getSecret ' + String(bad));
    await assert.rejects(() => S.hasSecret(bad), (e) => e && e.name === 'DataError', 'hasSecret ' + String(bad));
    await assert.rejects(() => S.removeSecret(bad), (e) => e && e.name === 'DataError', 'removeSecret ' + String(bad));
    await assert.rejects(() => S.setSecret(bad, 'v', { sessionOnly: true }), (e) => e && e.name === 'DataError', 'setSecret ' + String(bad));
    assert.throws(() => S.setSession(bad, 'v'), (e) => e && e.name === 'DataError');
  }
});

test('session-only secrets are scoped and never inherited from Object.prototype', async () => {
  S.clearSession();
  await S.setSecret('k', 'v', { sessionOnly: true });
  assert.equal(await S.getSecret('k'), 'v');
  assert.equal(await S.hasSecret('k'), true);
  assert.ok((await S.listNames()).includes('k'));
  assert.equal(await S.getSecret('toString'), null, 'inherited keys must not be treated as secrets');
  await S.removeSecret('k');
  assert.equal(await S.hasSecret('k'), false);
});

test('__proto__ is a normal secret key and cannot pollute objects', async () => {
  S.clearSession();
  await S.setSecret('__proto__', 'safe', { sessionOnly: true });
  assert.equal(await S.getSecret('__proto__'), 'safe');
  assert.equal(({}).safe, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  S.clearSession();
});
