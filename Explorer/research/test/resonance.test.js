const test = require('node:test');
const assert = require('node:assert');
const R = require('../resonance.js');

test('resonance: higher frequency picks a higher plate mode', () => {
  const e = (m) => m[0] * m[0] + m[1] * m[1];
  assert.ok(e(R.modeFor(800)) > e(R.modeFor(120)));
});

test('resonance: silence yields no reading; readings are labelled as not tafsir', () => {
  assert.equal(R.summarize(new Array(50).fill({ level: 0, hz: 0 }), 0), null);
  const s = R.summarize(new Array(50).fill({ level: 0.5, hz: 220 }), 3);
  assert.equal(s.median, 220);
  assert.match(R.report('sono', s, null), /ليست معنى للآيات/);
});
