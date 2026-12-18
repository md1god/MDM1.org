'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../text-observatory.js');

const corpus = { ayah_count: 4, surahs: [
  { number: 1, name: 'الفاتحة', ayahs: [
    { number: 1, text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ' },
    { number: 2, text: 'اللَّهُ الرَّحْمَٰنُ الرَّحِيمُ' }
  ] },
  { number: 2, name: 'البقرة', ayahs: [
    { number: 1, text: 'بسم الله الرحمن الرحيم' },
    { number: 2, text: 'الله نور' }
  ] }
] };

test('normalization is explicit, repeatable, and does not mutate source text', () => {
  const original = corpus.surahs[0].ayahs[0].text;
  assert.deepEqual(O.tokenize(original), ['بسم', 'الله', 'الرحمن', 'الرحيم']);
  assert.equal(corpus.surahs[0].ayahs[0].text, original);
  assert.equal(O.normalize('إِنَّ ٱللَّهَ'), O.normalize('ان الله'));
});

test('summary and top-word counts are corpus-derived with distinct ayah/surah coverage', () => {
  const s = O.summary(corpus);
  assert.equal(s.ayahCount, 4);
  assert.equal(s.surahCount, 2);
  assert.equal(s.tokenCount, 13);
  const allah = O.topWords(corpus, { minLength: 2, limit: 20 }).find(x => x.term === 'الله');
  assert.equal(allah.occurrences, 4);
  assert.equal(allah.ayahCount, 4);
  assert.equal(allah.surahCount, 2);
});

test('word and phrase search return exact normalized-token references, not substring matches', () => {
  const found = O.searchTerm(corpus, 'الله الرحمن');
  assert.equal(found.occurrences, 3);
  assert.deepEqual(found.rows.map(x => x.ref), ['1:1', '1:2', '2:1']);
  assert.equal(O.searchTerm(corpus, 'نور', { limit: 1 }).rows[0].ref, '2:2');
  assert.equal(O.searchTerm(corpus, 'نوران').occurrences, 0);
  const spread = O.distribution(corpus, 'الله الرحمن');
  assert.equal(spread.occurrences, 3);
  assert.deepEqual(spread.rows.map(x => [x.surah, x.occurrences, x.ayahCount]), [[1, 2, 2], [2, 1, 1]]);
  const phrases = O.repeatedPhrases(corpus, { minWords: 3, maxWords: 3, minAyahs: 2, minSurahs: 2, limit: 20 });
  assert.ok(phrases.some(x => x.phrase === 'الله الرحمن الرحيم' && x.ayahCount === 3 && x.surahCount === 2));
});

test('surah profiles and invalid corpus states remain descriptive and bounded', () => {
  const profiles = O.surahProfiles(corpus);
  assert.equal(profiles.length, 2);
  assert.equal(profiles[0].ayahs, 2);
  assert.equal(O.analyze(null).ok, false);
  assert.equal(O.topWords(corpus, { limit: 10000 }).length <= 100, true);
});
