'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const util = require('../util.js');
const i18n = require('../i18n.js');

test('chunked never loops forever on a bad size', () => {
  assert.deepEqual(util.chunked([1, 2, 3], 0), [[1], [2], [3]]);
  assert.deepEqual(util.chunked([1, 2, 3], -4), [[1], [2], [3]]);
  assert.deepEqual(util.chunked([1, 2, 3], NaN), [[1], [2], [3]]);
  assert.deepEqual(util.chunked([1, 2, 3], 2), [[1, 2], [3]]);
  assert.deepEqual(util.chunked(null, 2), []);
});

test('search normalization preserves letters outside the declared Arabic folding rules', () => {
  const outsideKaf = String.fromCodePoint(0x06A9);
  assert.equal(util.normalizeForSearch(outsideKaf + 'تاب'), outsideKaf + 'تاب');
  assert.notEqual(util.normalizeForSearch(outsideKaf + 'تاب'), 'كتاب');
});

test('sha256Hex handles large inputs', async () => {
  const h = await util.sha256Hex(new Uint8Array(2000000));
  assert.match(h, /^[0-9a-f]{64}$/);
});

test('t() ignores inherited property names', () => {
  for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(i18n.t(k), k);
});
