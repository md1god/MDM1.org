'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../text-observatory-permutation.js');

const corpus = { ayah_count: 8, surahs: [
  { number: 1, name: 'الفاتحة', ayahs: [
    { number: 1, text: 'الله الرحمن الرحيم نور بسم' },
    { number: 2, text: 'الله الرحمن الرحيم نور' },
    { number: 3, text: 'الله الرحمن بسم' },
    { number: 4, text: 'الله الرحيم نور' }
  ] },
  { number: 2, name: 'البقرة', ayahs: [
    { number: 1, text: 'الله الرحمن نور' },
    { number: 2, text: 'الله الرحيم بسم' },
    { number: 3, text: 'الرحمن الرحيم نور' },
    { number: 4, text: 'الله الرحمن الرحيم بسم' }
  ] }
] };

const options = { minLength: 2, maxTerms: 10, permutations: 99, seed: 20261219,
  burnInAttempts: 1000, attemptsPerDraw: 200 };

test('fixed-margin permutation is deterministic for the same seed and parameters', () => {
  const first = P.run(corpus, options);
  const second = P.run(corpus, options);
  assert.deepEqual(first, second);
  assert.equal(first.algorithm, 'text-observatory-fixed-margin-switch-v1');
  assert.equal(first.nullModel, 'fixed-margins-bipartite-switch-chain');
});

test('switch chain preserves every ayah row margin and every term column margin', () => {
  const result = P.run(corpus, options);
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.rowMarginsPreserved, true);
  assert.equal(result.diagnostics.columnMarginsPreserved, true);
  assert.equal(result.diagnostics.pairCountsConsistent, true);
  assert.ok(result.diagnostics.acceptedSwaps > 0);
});

test('all selected pairs receive empirical p-values and family-wide BH q-values', () => {
  const result = P.run(corpus, options);
  const n = result.candidateTermCount;
  assert.equal(result.testedPairCount, n * (n - 1) / 2);
  assert.equal(result.results.length, result.testedPairCount);
  result.results.forEach(pair => {
    assert.ok(pair.empiricalPValue >= 1 / 100 && pair.empiricalPValue <= 1);
    assert.ok(pair.qValue >= pair.empiricalPValue && pair.qValue <= 1);
    assert.equal(pair.nullInterval95.length, 2);
    assert.equal(pair.effectInterval95.length, 2);
    assert.ok(pair.nullInterval95[0] <= pair.nullInterval95[1]);
    assert.ok(pair.effectInterval95[0] <= pair.effectInterval95[1]);
  });
});

test('seed changes the reproducible permutation stream without changing observed margins', () => {
  const first = P.run(corpus, options);
  const second = P.run(corpus, { ...options, seed: 17 });
  assert.equal(first.diagnostics.rowMarginsPreserved, true);
  assert.equal(second.diagnostics.rowMarginsPreserved, true);
  assert.notDeepEqual(first.results.map(x => x.nullMean), second.results.map(x => x.nullMean));
});

test('invalid or undersized corpus returns a structured non-result', () => {
  const result = P.run({ surahs: [{ ayahs: [{ text: 'الله' }] }] }, options);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'insufficient_data');
});

test('explicit vocabulary and hypothesis are captured before the test run', () => {
  const result = P.run(corpus, { ...options, selectedTerms: ['الله', 'الرحمن', 'الرحيم'], hypothesis: 'اختبار اقتران محدد مسبقاً' });
  assert.deepEqual(result.preRegisteredTerms, ['الرحمن', 'الرحيم', 'الله']);
  assert.equal(result.hypothesis, 'اختبار اقتران محدد مسبقاً');
  assert.equal(result.parameters.selectedTermsExplicit, true);
  assert.equal(result.testedPairCount, 3);
});

test('explicit vocabulary rejects terms absent from the corpus instead of silently substituting', () => {
  const result = P.run(corpus, { ...options, selectedTerms: ['الله', 'غيرموجود'] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'selected_terms_not_found');
  assert.deepEqual(result.missingTerms, ['غيرموجود']);
});


test('length-stratified null preserves verse-length groups and term margins within each group', () => {
  const first = P.runLengthStratified(corpus, options);
  const second = P.runLengthStratified(corpus, options);
  assert.deepEqual(first, second);
  assert.equal(first.nullModel, 'length-stratified-term-presence-shuffle');
  assert.equal(first.diagnostics.verseLengthStrataPreserved, true);
  assert.equal(first.diagnostics.termFrequenciesWithinLengthStrataPreserved, true);
  assert.equal(first.diagnostics.totalTermFrequenciesPreserved, true);
  assert.equal(first.diagnostics.rowTermCountsPreserved, false);
  assert.equal(first.testedPairCount, first.candidateTermCount * (first.candidateTermCount - 1) / 2);
  first.results.forEach(pair => assert.ok(pair.empiricalPValue >= 1 / 100 && pair.qValue >= pair.empiricalPValue));
});

test('known synthetic association is measured against the original observed corpus, not burn-in state', () => {
  const ayahs = [];
  for (let i = 0; i < 40; i++) ayahs.push({ number: i + 1, text: 'alpha beta' });
  for (let i = 0; i < 30; i++) ayahs.push({ number: i + 41, text: 'gamma' });
  for (let i = 0; i < 30; i++) ayahs.push({ number: i + 71, text: 'delta' });
  const synthetic = { surahs: [{ number: 1, name: 'synthetic', ayahs }] };
  const settings = { selectedTerms: ['alpha', 'beta', 'gamma', 'delta'], minLength: 1,
    permutations: 199, seed: 42, burnInAttempts: 10000, attemptsPerDraw: 1000 };
  const fixed = P.run(synthetic, settings);
  const pair = fixed.results.find(x => x.left === 'alpha' && x.right === 'beta');
  assert.equal(pair.observedSharedAyahs, 40);
  assert.ok(pair.effect > 20);
  assert.ok(pair.empiricalPValue <= 0.01);
  const length = P.runLengthStratified(synthetic, settings);
  const lengthPair = length.results.find(x => x.left === 'alpha' && x.right === 'beta');
  assert.equal(lengthPair.observedSharedAyahs, 40);
  assert.equal(lengthPair.empiricalPValue, 1, 'the pair is fixed within its only two-token length stratum');
});

test('permutation vocabulary normalization matches the observatory normalization rules', () => {
  const variant = String.fromCodePoint(0x0610, 0x0672) + 'لف';
  const matchingCorpus = { surahs: [{ number: 1, name: 'fixture', ayahs: [
    { number: 1, text: variant + ' ثاني' },
    { number: 2, text: 'ثاني' }
  ] }] };
  const result = P.run(matchingCorpus, { selectedTerms: ['الف', 'ثاني'], minLength: 1,
    permutations: 99, seed: 9, burnInAttempts: 100, attemptsPerDraw: 100 });
  assert.equal(result.ok, true, 'a normalized term selected by the observatory must match in the permutation engine');
});

test('global-null simulation keeps nominal false-positive rate within a declared tolerance', () => {
  let state = 20261219;
  function random() {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }
  const terms = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
  let tested = 0, nominalHits = 0, adjustedHits = 0;
  for (let replicate = 0; replicate < 20; replicate++) {
    const ayahs = [];
    for (let i = 0; i < 100; i++) {
      const words = terms.filter(() => random() < 0.28);
      ayahs.push({ number: i + 1, text: words.length ? words.join(' ') : 'neutral' });
    }
    const result = P.run({ surahs: [{ number: 1, name: 'null simulation', ayahs }] }, {
      selectedTerms: terms, minLength: 2, permutations: 199, seed: replicate + 100,
      burnInAttempts: 10000, attemptsPerDraw: 1000
    });
    result.results.forEach(pair => {
      tested++;
      if (pair.empiricalPValue < 0.05) nominalHits++;
      if (pair.qValue < 0.05) adjustedHits++;
    });
  }
  const observedRate = nominalHits / tested;
  assert.equal(tested, 300);
  assert.ok(observedRate <= 0.10, 'observed nominal false-positive rate=' + observedRate);
  assert.ok(adjustedHits <= 3, 'adjusted false discoveries=' + adjustedHits);
});

test('fixed-margin null calibration spans multiple prevalence rates and corpus sizes', () => {
  let state = 0x6d2b79f5;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const terms = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
  const prevalences = [0.12, 0.28, 0.55];
  const sizes = [80, 160];
  let testedPairs = 0, nominalHits = 0, adjustedHits = 0, corpora = 0;
  for (const size of sizes) {
    for (const prevalence of prevalences) {
      for (let replicate = 0; replicate < 6; replicate++) {
        const ayahs = [];
        for (let row = 0; row < size; row++) {
          const present = terms.filter(() => random() < prevalence);
          ayahs.push({ number: row + 1, text: present.length ? present.join(' ') : 'neutral' });
        }
        const result = P.run({ surahs: [{ number: 1, name: 'calibration', ayahs }] }, {
          selectedTerms: terms, minLength: 2, permutations: 99,
          seed: 7000 + size * 10 + Math.round(prevalence * 100) + replicate,
          burnInAttempts: 1500, attemptsPerDraw: 100
        });
        assert.equal(result.ok, true, 'calibration corpus must retain all selected terms');
        assert.equal(result.diagnostics.rowMarginsPreserved, true);
        assert.equal(result.diagnostics.columnMarginsPreserved, true);
        assert.equal(result.testedPairCount, 15);
        corpora++;
        for (const pair of result.results) {
          testedPairs++;
          if (pair.empiricalPValue < 0.05) nominalHits++;
          if (pair.qValue < 0.05) adjustedHits++;
        }
      }
    }
  }
  assert.equal(corpora, 36);
  assert.equal(testedPairs, 540);
  const nominalRate = nominalHits / testedPairs;
  assert.ok(nominalRate <= 0.12, 'grid nominal false-positive rate=' + nominalRate);
  assert.ok(adjustedHits <= 8, 'grid adjusted false discoveries=' + adjustedHits);
});


test('length-stratified null calibration spans prevalence rates and verse-length strata', () => {
  let state = 0x51a7c0de;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const terms = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
  const prevalences = [0.12, 0.28, 0.55];
  const sizes = [80, 160];
  let testedPairs = 0, nominalHits = 0, adjustedHits = 0, corpora = 0;
  for (const size of sizes) {
    for (const prevalence of prevalences) {
      for (let replicate = 0; replicate < 6; replicate++) {
        const ayahs = [];
        for (let row = 0; row < size; row++) {
          const targetLength = row < size / 2 ? 8 : 12;
          const present = terms.filter(() => random() < prevalence);
          const tokens = present.concat(Array(targetLength - present.length).fill('padword'));
          ayahs.push({ number: row + 1, text: tokens.join(' ') });
        }
        const result = P.runLengthStratified({ surahs: [{ number: 1, name: 'length calibration', ayahs }] }, {
          selectedTerms: terms, minLength: 2, permutations: 99,
          seed: 91000 + size * 10 + Math.round(prevalence * 100) + replicate
        });
        assert.equal(result.ok, true, 'length calibration corpus must retain all selected terms');
        assert.equal(result.diagnostics.verseLengthStrataPreserved, true);
        assert.equal(result.diagnostics.termFrequenciesWithinLengthStrataPreserved, true);
        assert.equal(result.diagnostics.totalTermFrequenciesPreserved, true);
        assert.equal(result.diagnostics.rowTermCountsPreserved, false);
        assert.equal(result.diagnostics.lengthStrataCount, 2);
        assert.equal(result.testedPairCount, 15);
        corpora++;
        for (const pair of result.results) {
          testedPairs++;
          if (pair.empiricalPValue < 0.05) nominalHits++;
          if (pair.qValue < 0.05) adjustedHits++;
        }
      }
    }
  }
  assert.equal(corpora, 36);
  assert.equal(testedPairs, 540);
  const nominalRate = nominalHits / testedPairs;
  assert.ok(nominalRate <= 0.12, 'length-stratified nominal false-positive rate=' + nominalRate);
  assert.ok(adjustedHits <= 8, 'length-stratified adjusted false discoveries=' + adjustedHits);
});


test('fixed-margin switch chain reports autocorrelation-adjusted effective sample size', () => {
  const result = P.run(corpus, options);
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.mixingMethod, 'single-chain-positive-autocorrelation-truncation');
  assert.ok(result.diagnostics.minEffectiveSampleSize >= 0);
  assert.ok(result.diagnostics.minEffectiveSampleSize <= options.permutations);
  assert.ok(result.diagnostics.medianEffectiveSampleSize >= result.diagnostics.minEffectiveSampleSize);
  assert.ok(result.results.every(pair => Number.isFinite(pair.effectiveSampleSize)));
  assert.ok(result.results.every(pair => pair.effectiveSampleSize >= 0 && pair.effectiveSampleSize <= options.permutations));
});

test('fixed-margin mixing diagnostic flags a chain with constant pair traces', () => {
  const staticCorpus = { surahs: [{ number: 1, name: 'static', ayahs: [
    { number: 1, text: 'alpha bravo' }, { number: 2, text: 'alpha bravo' },
    { number: 3, text: 'alpha bravo' }, { number: 4, text: 'alpha bravo' }
  ] }] };
  const result = P.run(staticCorpus, {
    selectedTerms: ['alpha', 'bravo'], minLength: 1, permutations: 99,
    seed: 7, burnInAttempts: 100, attemptsPerDraw: 100
  });
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.acceptedSwaps, 0);
  assert.equal(result.results[0].effectiveSampleSize, 0);
  assert.equal(result.results[0].lag1Autocorrelation, 1);
  assert.equal(result.diagnostics.mixingWarning, true);
});

test('effective sample size is bounded for negatively correlated and independent traces', () => {
  const independent = P.diagnoseTrace([1, 4, 2, 5, 3, 6, 2, 4, 1, 5, 3, 6]);
  const alternating = P.diagnoseTrace([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
  assert.ok(independent.effectiveSampleSize > 0 && independent.effectiveSampleSize <= 12);
  assert.ok(alternating.effectiveSampleSize > 0 && alternating.effectiveSampleSize <= 12);
});


test('rank-normalized split R-hat and bulk-tail ESS screen well-mixed independent chains', () => {
  function makeChain(seed, length) {
    let state = seed >>> 0;
    return Array.from({ length }, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    });
  }
  const chains = [makeChain(11, 400), makeChain(22, 400), makeChain(33, 400), makeChain(44, 400)];
  const result = P.diagnoseChains(chains);
  assert.equal(result.assessable, true);
  assert.equal(result.status, 'screen_pass');
  assert.ok(result.rHat <= 1.01);
  assert.ok(result.rankNormalizedRHat <= 1.01);
  assert.ok(result.foldedRankRHat <= 1.01);
  assert.ok(result.bulkEffectiveSampleSize >= 100);
  assert.ok(result.tailEffectiveSampleSize >= 100);
  assert.match(result.note, /ESS الطرفي/);
});

test('folded rank R-hat detects chain scale differences despite similar means', () => {
  function makeChain(seed, scale) {
    let state = seed >>> 0;
    return Array.from({ length: 300 }, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state / 4294967296 - 0.5) * scale;
    });
  }
  const result = P.diagnoseChains([makeChain(51, 1), makeChain(52, 1), makeChain(53, 8), makeChain(54, 8)]);
  assert.equal(result.assessable, true);
  assert.ok(result.foldedRankRHat > 1.01);
  assert.ok(result.rHat >= result.rankNormalizedRHat);
});

test('rank normalization is invariant to a strictly increasing transformation', () => {
  function makeChain(seed) {
    let state = seed >>> 0;
    return Array.from({ length: 120 }, () => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 4294967296;
    });
  }
  const chains = [makeChain(91), makeChain(92), makeChain(93)];
  const original = P.diagnoseChains(chains, { minBulkEss: 1, minTailEss: 1 });
  const transformed = P.diagnoseChains(chains.map(chain => chain.map(value => Math.exp(value))), { minBulkEss: 1, minTailEss: 1 });
  assert.ok(Math.abs(original.rankNormalizedRHat - transformed.rankNormalizedRHat) < 1e-6);
});

test('split R-hat warns when independent chains have separated means', () => {
  const chains = [
    Array(20).fill(0).map((_, i) => i % 2 ? -0.1 : 0.1),
    Array(20).fill(0).map((_, i) => 9.9 + (i % 2 ? -0.1 : 0.1)),
    Array(20).fill(0).map((_, i) => 19.9 + (i % 2 ? -0.1 : 0.1))
  ];
  const result = P.diagnoseChains(chains);
  assert.equal(result.assessable, true);
  assert.equal(result.status, 'warning');
  assert.ok(result.rHat > 1.01);
});

test('constant chains never receive a convergence pass', () => {
  const same = P.diagnoseChains([Array(12).fill(3), Array(12).fill(3)]);
  const shifted = P.diagnoseChains([Array(12).fill(3), Array(12).fill(4)]);
  assert.equal(same.assessable, false);
  assert.equal(same.status, 'zero_within_chain_variance');
  assert.equal(shifted.assessable, false);
  assert.equal(shifted.status, 'zero_within_chain_variance');
});

test('split R-hat rejects unequal, non-finite, and short traces', () => {
  assert.equal(P.diagnoseChains([[1, 2, 3, 4], [1, 2, 3]]).status, 'unequal_or_short_chains');
  assert.equal(P.diagnoseChains([[1, 2, 3], [1, 2, 3]]).status, 'unequal_or_short_chains');
  assert.equal(P.diagnoseChains([[1, 2, NaN, 4], [1, 2, 3, 4]]).status, 'unequal_or_short_chains');
  assert.equal(P.diagnoseChains([[1, 2, 3, 4]]).status, 'insufficient_chains');
});

test('multi-chain runner uses independent deterministic seeds and keeps chain p-values separate', () => {
  const settings = { ...options, chainCount: 2, permutations: 99, burnInAttempts: 100, attemptsPerDraw: 100 };
  const first = P.runMultiChain(corpus, settings);
  const second = P.runMultiChain(corpus, settings);
  assert.equal(first.ok, true);
  assert.equal(first.chainCount, 2);
  assert.notEqual(first.independentSeeds[0], first.independentSeeds[1]);
  assert.deepEqual(first.independentSeeds, second.independentSeeds);
  assert.deepEqual(first.chains.map(x => x.results.map(p => p.empiricalPValue)),
    second.chains.map(x => x.results.map(p => p.empiricalPValue)));
  assert.ok(first.chains.every(chain => chain.results.every(pair => !Object.hasOwn(pair, 'trace'))));
  assert.equal(first.convergenceScreen.method, 'rank-normalized-split-rhat-plus-bulk-tail-ess');
  assert.equal(first.convergenceScreen.allPairsPassed,
    first.pairDiagnostics.length > 0 && first.pairDiagnostics.every(pair => pair.diagnostics.status === 'screen_pass'));
  assert.equal(first.multiChain, true);
  assert.equal(first.testedPairCount, first.chains[0].testedPairCount);
  assert.equal(first.candidateTermCount, first.chains[0].candidateTermCount);
  assert.equal(first.parameters.seed, settings.seed);
  assert.equal(first.parameters.chainCount, 2);
  assert.ok(first.pairDiagnostics.every(pair => Object.hasOwn(pair.diagnostics, 'rankNormalizedRHat')));
  assert.ok(first.pairDiagnostics.every(pair => Object.hasOwn(pair.diagnostics, 'bulkEffectiveSampleSize')));
});
