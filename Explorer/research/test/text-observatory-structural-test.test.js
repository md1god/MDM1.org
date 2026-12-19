'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../text-observatory.js');
const S = require('../text-observatory-structural-test.js');

function makeCorpus(positionMode) {
  const surahs = [];
  for (let surah = 1; surah <= 20; surah++) {
    const targetIndex = positionMode === 'opening' ? 0 :
      positionMode === 'balanced' ? (surah <= 4 ? 0 : (surah <= 16 ? 4 : 9)) :
      (surah % 3 === 0 ? 0 : (surah % 3 === 1 ? 4 : 9));
    const ayahs = [];
    for (let ayah = 0; ayah < 10; ayah++) {
      const unique = 'ك' + surah + 'ع' + ayah;
      const text = ayah === targetIndex ? 'نور فجر ' + unique : 'مفرد' + unique + ' خاص' + unique;
      ayahs.push({ number: ayah + 1, text });
    }
    surahs.push({ number: surah, name: 'سورة ' + surah, ayahs });
  }
  return { ayah_count: 200, surahs };
}

const settings = {
  minWords: 2, maxWords: 2, minAyahs: 3, minSurahs: 3,
  edgeRatio: 0.2, permutations: 199, seed: 'positional-test-seed', maxTests: 100, limit: 50
};

test('stratified positional test detects an opening concentration while preserving per-surah phrase counts', () => {
  const result = S.run(makeCorpus('opening'), settings);
  assert.equal(result.ok, true);
  assert.equal(result.nullModel, 'within-surah-position-shuffle-preserve-phrase-presence-count-per-surah');
  const phrase = result.results.find(item => item.phrase === 'نور فجر');
  assert.ok(phrase);
  assert.equal(phrase.ayahCount, 20);
  assert.equal(phrase.surahCount, 20);
  assert.equal(phrase.observedPositionCounts.opening, 20);
  assert.equal(phrase.observedPositionCounts.middle, 0);
  assert.equal(phrase.observedPositionCounts.closing, 0);
  assert.equal(phrase.perSurahPresenceCounts.length, 20);
  assert.ok(phrase.perSurahPresenceCounts.every(item => item.phraseAyahs === 1));
  assert.ok(phrase.pValue <= 0.01);
  assert.ok(phrase.qValue >= phrase.pValue && phrase.qValue <= 1);
  assert.deepEqual(result.preserved, {
    surahLengths: true, phrasePresenceAyahsPerSurah: true, crossPhraseCoOccurrence: true
  });
});

test('balanced positional distribution is not falsely flagged as an edge pattern', () => {
  const result = S.run(makeCorpus('balanced'), settings);
  const phrase = result.results.find(item => item.phrase === 'نور فجر');
  assert.ok(phrase);
  assert.deepEqual(phrase.observedPositionCounts, { opening: 4, middle: 12, closing: 4 });
  assert.equal(phrase.observedStatistic, 0);
  assert.equal(phrase.pValue, 1);
  assert.equal(phrase.edgeShareDifference, 0);
});

test('positional tests are deterministic for the same seed and parameters', () => {
  const first = S.run(makeCorpus('mixed'), settings);
  const second = S.run(makeCorpus('mixed'), settings);
  assert.deepEqual(first.results, second.results);
  assert.equal(first.seed, second.seed);
  assert.equal(first.repetitions, 199);
});

test('multiple-testing correction covers every tested phrase and selection is position-independent', () => {
  const result = S.run(makeCorpus('opening'), { ...settings, maxTests: 1 });
  assert.equal(result.testedPhraseCount, 1);
  assert.equal(result.truncated, result.candidatePhraseCount > 1);
  assert.equal(result.familySelection, 'أعلى العبارات بحسب عدد آيات الورود ثم عدد السور ثم ترتيب العبارة؛ الاختيار لا يستخدم المواضع أو عدد التكرارات داخل الآية.');
  for (const item of result.results) {
    assert.ok(item.pValue >= 1 / 200 && item.pValue <= 1);
    assert.ok(item.qValue >= item.pValue && item.qValue <= 1);
  }
});

test('invalid corpus is rejected explicitly and permutation bounds are clamped', () => {
  assert.equal(S.run(null, settings).ok, false);
  const result = S.run(makeCorpus('opening'), { ...settings, permutations: 0, maxTests: 9000 });
  assert.equal(result.parameters.permutations, 199);
  assert.equal(result.parameters.maxTests, 2000);
});

test('position categories are defined by the declared relative edge ratio', () => {
  const result = S.run(makeCorpus('opening'), { ...settings, edgeRatio: 0.4 });
  const phrase = result.results.find(item => item.phrase === 'نور فجر');
  assert.ok(phrase);
  assert.equal(phrase.observedPositionCounts.opening, 20);
  assert.equal(result.unit, 'ayah-presence-by-position-within-surah');
  assert.match(result.note, /لا يثبت بنية حلقية/);
});


test('candidate-family selection is independent of within-ayah occurrence multiplicity', () => {
  const phrases = ['أبجد باء', 'قمر ليل'].sort((a,b) => a.localeCompare(b));
  const first = phrases[0], second = phrases[1];
  const surahs = [];
  for (let surah = 1; surah <= 5; surah++) {
    const text = first + ' فاصل' + surah + ' ' + second + ' فاصل' + surah + ' ' + second + ' نهاية' + surah;
    surahs.push({ number: surah, ayahs: [
      { number: 1, text },
      { number: 2, text: 'نص' + surah + ' مختلف' + surah },
      { number: 3, text: 'لفظ' + surah + ' جديد' + surah }
    ] });
  }
  const corpus = { ayah_count: 15, surahs };
  const result = S.run(corpus, { minWords:2, maxWords:2, minAyahs:3, minSurahs:3,
    permutations:99, seed:'selection-check', maxTests:1, limit:1 });
  assert.ok(result.candidatePhraseCount >= 2);
  assert.equal(result.testedPhraseCount,1);
  assert.equal(result.results[0].phrase,O.tokenize(first).join(' '));
  assert.equal(result.results[0].occurrences,5);
});
