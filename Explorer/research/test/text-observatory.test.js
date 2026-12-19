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
  assert.equal(O.ALGORITHM, 'text-observatory-v3');
  const original = corpus.surahs[0].ayahs[0].text;
  assert.deepEqual(O.tokenize(original), ['بسم', 'الله', 'الرحمن', 'الرحيم']);
  assert.equal(corpus.surahs[0].ayahs[0].text, original);
  assert.equal(O.normalize('إِنَّ ٱللَّهَ'), O.normalize('ان الله'));
});

test('normalization preserves letters outside the declared Arabic folding rules', () => {
  const outsideAlphabet = String.fromCodePoint(0x6CC);
  assert.equal(O.normalize('ى'), 'ي');
  assert.equal(O.normalize(outsideAlphabet), outsideAlphabet);
  assert.notEqual(O.normalize(outsideAlphabet), 'ي');
  assert.deepEqual(O.tokenize(outsideAlphabet), [outsideAlphabet]);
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

test('ranked table filters are deterministic, searchable, sortable and bounded', () => {
  const items = [
    { term: 'الله', occurrences: 12, ayahCount: 9, surahCount: 4 },
    { term: 'الرحمن', occurrences: 8, ayahCount: 8, surahCount: 6 },
    { term: 'الرحيم', occurrences: 5, ayahCount: 3, surahCount: 2 },
    { term: 'نور', occurrences: 20, ayahCount: 2, surahCount: 1 }
  ];
  const filtered = O.filterRanked(items, { query: 'الرح', minAyahs: 3, minSurahs: 2, sortBy: 'surahs', limit: 1 });
  assert.equal(filtered.total, 2);
  assert.equal(filtered.rows[0].term, 'الرحمن');
  assert.equal(filtered.truncated, true);
  assert.deepEqual(O.filterRanked(items, { sortBy: 'alphabetical', limit: 10 }).rows.map(x => x.term),
    ['الرحمن', 'الرحيم', 'الله', 'نور']);
  assert.equal(O.filterRanked(items, { minAyahs: 100 }).total, 0);
  assert.equal(items.length, 4, 'filtering must not mutate the source rows');
  assert.ok(O.filterRanked(items, { limit: 10000 }).rows.length <= 100);
});

test('surah profiles and invalid corpus states remain descriptive and bounded', () => {
  const profiles = O.surahProfiles(corpus);
  assert.equal(profiles.length, 2);
  assert.equal(profiles[0].ayahs, 2);
  assert.equal(O.analyze(null).ok, false);
  assert.equal(O.topWords(corpus, { limit: 10000 }).length <= 100, true);
});

test('term relations count verse-level co-occurrence and expose bounded descriptive metrics', () => {
  const related = O.termRelations(corpus, { minLength: 2, minSharedAyahs: 2, maxTerms: 20, limit: 50 });
  const pair = related.relations.find(x => x.left === 'الرحمن' && x.right === 'الرحيم');
  assert.ok(pair);
  assert.equal(pair.sharedAyahs, 3);
  assert.equal(pair.leftAyahs, 3);
  assert.equal(pair.rightAyahs, 3);
  assert.equal(pair.jaccard, 1);
  assert.equal(pair.lift, 1.3333);
  assert.equal(pair.pmiBits, 0.415);
  assert.equal(related.unit, 'ayah-presence');
  assert.equal(related.testedPairCount, 10);
  assert.ok(pair.pValue >= 0 && pair.pValue <= 1);
  assert.ok(pair.qValue >= pair.pValue && pair.qValue <= 1);
  assert.ok(Math.abs(pair.pValue - 0.25) < 1e-12);
  assert.equal(O.termRelations(corpus, { minLength: 2, minSharedAyahs: 2, maxTerms: 20, limit: 50 }).relations
    .find(x => x.left === 'الرحمن' && x.right === 'الرحيم').qValue, pair.qValue);
  assert.match(related.note, /لا يثبت/);
  assert.equal(O.termRelations(corpus, { minSharedAyahs: 4 }).relations.length, 0);
  assert.ok(O.termRelations(corpus, { maxTerms: 10000, limit: 10000 }).candidateTermCount <= 120);
});

test('structural patterns report relative phrase positions without claiming ring structure', () => {
  const structural = O.structuralPatterns(corpus, { minWords: 3, maxWords: 3, minAyahs: 3, minSurahs: 2, edgeRatio: 0.2 });
  const phrase = structural.candidates.find(x => x.phrase === 'الله الرحمن الرحيم');
  assert.ok(phrase);
  assert.equal(phrase.ayahCount, 3);
  assert.equal(phrase.surahCount, 2);
  assert.equal(phrase.occurrences, 3);
  assert.equal(phrase.positionCounts.opening, 2);
  assert.equal(phrase.positionCounts.closing, 1);
  assert.equal(structural.unit, 'ayah-position-within-surah');
  assert.match(structural.note, /لا يثبت بنية حلقية/);
  assert.equal(O.structuralPatterns(corpus, { minAyahs: 4 }).candidateCount, 0);
  assert.ok(O.structuralPatterns(corpus, { limit: 10000 }).candidates.length <= 100);
});

test('multiple-testing correction includes every selected term pair, including zero-overlap pairs', () => {
  const related = O.termRelations(corpus, { minLength: 2, minSharedAyahs: 4, maxTerms: 20, limit: 50 });
  assert.equal(related.relations.length, 0);
  assert.equal(related.testedPairCount, 10);
  assert.match(related.statistics, /Benjamini-Hochberg/);
  assert.match(related.note, /لا يثبت/);
});
