'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Secrets = require('../secrets.js');

test('failed persistent secret deletion preserves the session copy for retry', async () => {
  const name = 'test.retry.secret';
  Secrets.setSession(name, 'still-available');
  try {
    await assert.rejects(() => Secrets.removeSecret(name), /IndexedDB غير متاح/);
    assert.equal(await Secrets.getSecret(name), 'still-available');
  } finally {
    Secrets.clearSession();
  }
});
