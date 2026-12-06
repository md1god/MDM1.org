'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Secrets = require('../secrets.js');

test('session-only secret can be removed when IndexedDB is unavailable', async () => {
  const name = 'test.session.secret';
  await Secrets.setSession(name, 'temporary-value');
  try {
    assert.equal(await Secrets.hasSecret(name), true);
    assert.deepEqual(await Secrets.removeSecret(name), { ok: true, sessionOnly: true });
    // With no IndexedDB, this rejects only if the in-memory copy is gone.
    await assert.rejects(() => Secrets.getSecret(name), /IndexedDB غير متاح/);
  } finally {
    Secrets.clearSession();
  }
});

test('persistent secret deletion reports IndexedDB failure', async () => {
  await assert.rejects(() => Secrets.removeSecret('test.persisted.secret'), /IndexedDB غير متاح/);
});


test('prototype property names are not mistaken for session secrets', async () => {
  for (const name of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
    await assert.rejects(() => Secrets.getSecret(name), /IndexedDB غير متاح/);
    await assert.rejects(() => Secrets.hasSecret(name), /IndexedDB غير متاح/);
    await assert.rejects(() => Secrets.removeSecret(name), /IndexedDB غير متاح/);
  }
});

test('prototype-named session secret can be stored and removed safely', async () => {
  const name = '__proto__';
  try {
    await Secrets.setSession(name, 'temporary-prototype-value');
    assert.equal(await Secrets.hasSecret(name), true);
    assert.equal(await Secrets.getSecret(name), 'temporary-prototype-value');
    assert.deepEqual(await Secrets.removeSecret(name), { ok: true, sessionOnly: true });
    await assert.rejects(() => Secrets.getSecret(name), /IndexedDB غير متاح/);
  } finally {
    Secrets.clearSession();
  }
});

test('secret names must be non-empty strings', async () => {
  for (const bad of ['', '   ', null, undefined, 5, {}]) {
    await assert.rejects(() => Secrets.setSecret(bad, 'v'));
    await assert.rejects(() => Secrets.getSecret(bad));
  }
});
