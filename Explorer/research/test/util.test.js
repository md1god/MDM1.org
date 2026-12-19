'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../util.js');

test('chunked: size 0 / NaN / negative never hangs and yields valid chunks', () => {
  assert.deepEqual(U.chunked([1, 2, 3], 0), [[1], [2], [3]]);
  assert.deepEqual(U.chunked([1, 2, 3], NaN), [[1], [2], [3]]);
  assert.deepEqual(U.chunked([1, 2, 3], -5), [[1], [2], [3]]);
  assert.deepEqual(U.chunked([], 3), []);
  assert.deepEqual(U.chunked('nope', 3), []);
  assert.deepEqual(U.chunked([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test('normalizeForSearch folds declared Arabic variants and preserves other letters', () => {
  assert.equal(U.normalizeForSearch('\u0623\u0625\u0622'), '\u0627\u0627\u0627');
  assert.equal(U.normalizeForSearch('\u0643\u0650\u062a\u064e\u0627\u0628\u064c'), '\u0643\u062a\u0627\u0628');
  const outsideKaf = String.fromCodePoint(0x06A9);
  const outsideYa = String.fromCodePoint(0x06CC);
  assert.equal(U.normalizeForSearch(outsideKaf + 'كتاب'), outsideKaf + 'كتاب');
  assert.equal(U.normalizeForSearch(outsideYa), outsideYa);
  assert.notEqual(U.normalizeForSearch(outsideYa), 'ي');
  // teh marbuta -> heh, Arabic alif maqsura -> Arabic yeh
  assert.equal(U.normalizeForSearch('\u0645\u062f\u0631\u0633\u0629 \u0639\u0644\u0649'), '\u0645\u062f\u0631\u0633\u0647 \u0639\u0644\u064a');
});

test('sha256Hex handles large input without a stack overflow', async () => {
  const big = 'x'.repeat(1024 * 1024);
  const hex = await U.sha256Hex(big);
  assert.match(hex, /^[0-9a-f]{64}$/);
});

test('esc neutralizes HTML and uuid matches UUID shape', () => {
  assert.equal(U.esc('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  assert.match(U.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});
