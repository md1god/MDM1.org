'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Secrets = require('../secrets.js');

test('session-only secret can be removed when IndexedDB is unavailable', async () => {
  const name = 'test.session.secret';
  Secrets.setSession(name, 'temporary-value');
  try {
    assert.equal(await Secrets.hasSecret(name), true);
    assert.deepEqual(await Secrets.removeSecret(name), { ok: true, sessionOnly: true });
    assert.equal(await Secrets.hasSecret(name), false);
    assert.equal(await Secrets.getSecret(name), null);
  } finally {
    Secrets.clearSession();
  }
});

test('persistent secret deletion reports IndexedDB failure', async () => {
  await assert.rejects(() => Secrets.removeSecret('test.persisted.secret'), /IndexedDB غير متاح/);
});
