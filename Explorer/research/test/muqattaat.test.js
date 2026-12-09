'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../muqattaat.js');

function fakeCorpus(stuffSurah, stuffText) {
  const words = ['كتاب', 'علم', 'ربك', 'نور', 'سماء', 'ارض', 'عبد', 'هدى', 'رحمه', 'ملك'];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return { surahs: Array.from({ length: 114 }, (_, i) => ({ ayahs: Array.from({ length: 40 }, () => ({ text: Array.from({ length: 8 }, () => words[Math.floor(rnd() * words.length)]).join(' ') + (i + 1 === stuffSurah ? ' ' + stuffText : '') })) })) };
}
test('29 surahs, 14 distinct opening letters', () => {
  assert.equal(Object.keys(M.OPENINGS).length, 29);
  const all = new Set(); Object.keys(M.OPENINGS).forEach((n) => M.openingSet(Number(n)).forEach((i) => all.add(i)));
  assert.equal(all.size, 14);
  assert.deepEqual(M.openingSet(50), [20]);
});
test('countLetters folds alef/hamza variants and ignores marks', () => {
  const v = M.countLetters('أَبَا إِبْ');
  assert.equal(v[0], 3); assert.equal(v[1], 2);
});
test('a planted over-representation of ق in surah 50 is detected; null surahs stay unremarkable; deterministic', () => {
  const c = fakeCorpus(50, 'قققق قققق قققق قققق قققق');
  const r = M.analyze(c, { draws: 2000 }), r2 = M.analyze(c, { draws: 2000 });
  assert.equal(r.ok, true); assert.equal(r.surahsTested, 29);
  const q = r.rows.find((x) => x.surah === 50);
  assert.ok(q.enrichment > 1.5 && q.p < 0.02 && q.pSet < 0.05, JSON.stringify(q));
  assert.ok(q.p >= 1 / 114);
  assert.deepEqual(r.rows.map((x) => x.p), r2.rows.map((x) => x.p));
  assert.ok(r.rows.every((x) => x.pAdj >= x.p));
  assert.ok(r.nominalSignificant < 10);
});
test('incomplete corpus is rejected, not guessed', () => {
  assert.equal(M.analyze({ surahs: [] }).ok, false);
});
