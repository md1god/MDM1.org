'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Runtime = require('../nova-runtime-client.js');

test('requires a loopback endpoint and sufficiently long token', async () => {
  await assert.rejects(Runtime.health({ endpoint: 'https://example.com', token: 'x'.repeat(40) }), /localhost/);
  await assert.rejects(Runtime.health({ endpoint: 'http://127.0.0.1:8765', token: 'short' }), /32/);
});

test('rejects malformed module before network access', async () => {
  await assert.rejects(Runtime.run({ endpoint: 'http://127.0.0.1:8765', token: 'x'.repeat(40), module: [] }), /JSON/);
});
