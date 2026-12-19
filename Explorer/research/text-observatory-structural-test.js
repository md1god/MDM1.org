/* Text Observatory positional permutation test — conditional within-surah randomization. */
(function (root, factory) {
  'use strict';
  var O = typeof module === 'object' && module.exports ? require('./text-observatory.js') : root.MufassirTextObservatory;
  var api = factory(O);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTextObservatoryStructuralTest = api;
}(typeof self !== 'undefined' ? self : this, function (O) {
  'use strict';

  var ALGORITHM = 'text-observatory-structural-permutation-v1';
  var CATEGORIES = ['opening', 'middle', 'closing'];

  function categoryAt(index, length, edgeRatio) {
    var relative = length > 1 ? index / (length - 1) : 0.5;
    return relative <= edgeRatio ? 0 : (relative >= 1 - edgeRatio ? 2 : 1);
  }

  function seedHash(seed) {
    var text = String(seed == null ? '' : seed), hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0 || 0x9e3779b9;
  }

  function makeRandom(seed) {
    var state = seedHash(seed);
    return function () {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function shuffleMap(length, random) {
    var order = new Array(length);
    for (var i = 0; i < length; i++) order[i] = i;
    for (var j = length - 1; j > 0; j--) {
      var k = Math.floor(random() * (j + 1));
      var temp = order[j]; order[j] = order[k]; order[k] = temp;
    }
    var map = new Int32Array(length);
    order.forEach(function (oldIndex, newIndex) { map[oldIndex] = newIndex; });
    return map;
  }

  function statistic(observed, expected) {
    var total = 0;
    for (var i = 0; i < 3; i++) {
      if (expected[i] > 0) total += Math.pow(observed[i] - expected[i], 2) / expected[i];
      else if (observed[i] > 0) return Infinity;
    }
    return total;
  }

  function round(value) {
    var rounded = Number(value.toFixed(6));
    return Object.is(rounded, -0) ? 0 : rounded;
  }

  function benjaminiHochberg(items) {
    var sorted = items.slice().sort(function (a, b) {
      return a.pValue - b.pValue || a.phrase.localeCompare(b.phrase);
    });
    var running = 1, count = sorted.length;
    for (var i = count - 1; i >= 0; i--) {
      running = Math.min(running, sorted[i].pValue * count / (i + 1));
      sorted[i].qValue = Math.min(1, running);
    }
  }

  function run(corpus, options) {
    options = options || {};
    if (!O || typeof O.validate !== 'function' || typeof O.tokenize !== 'function') {
      return { ok: false, reason: 'observatory_engine_unavailable' };
    }
    var validation = O.validate(corpus);
    if (!validation.ok) return { ok: false, reason: 'invalid_corpus', validation: validation };
    var minWords = Math.max(2, Math.min(5, Math.floor(Number(options.minWords) || 2)));
    var maxWords = Math.max(minWords, Math.min(5, Math.floor(Number(options.maxWords) || 3)));
    var minAyahs = Math.max(2, Math.min(6236, Math.floor(Number(options.minAyahs) || 3)));
    var minSurahs = Math.max(1, Math.min(114, Math.floor(Number(options.minSurahs) || 2)));
    var edgeRatio = Math.max(0.05, Math.min(0.4, Number(options.edgeRatio) || 0.2));
    var permutations = Math.max(99, Math.min(5000, Math.floor(Number(options.permutations) || 199)));
    var maxTests = Math.max(1, Math.min(2000, Math.floor(Number(options.maxTests) || 250)));
    var limit = Math.max(1, Math.min(100, Math.floor(Number(options.limit) || 50)));
    var seed = String(options.seed == null ? '20261220' : options.seed);
    var surahMeta = [], phraseMap = Object.create(null);

    (corpus.surahs || []).forEach(function (surah) {
      var ayahs = Array.isArray(surah.ayahs) ? surah.ayahs : [];
      var meta = { number: Number(surah.number), ayahCount: ayahs.length, categoryCounts: [0, 0, 0], index: surahMeta.length };
      ayahs.forEach(function (ayah, ayahIndex) {
        var category = categoryAt(ayahIndex, ayahs.length, edgeRatio);
        meta.categoryCounts[category]++;
        var tokens = O.tokenize(ayah.text || '');
        var local = Object.create(null);
        for (var size = minWords; size <= maxWords; size++) {
          for (var wordIndex = 0; wordIndex + size <= tokens.length; wordIndex++) {
            var phrase = tokens.slice(wordIndex, wordIndex + size).join(' ');
            var item = phraseMap[phrase] || (phraseMap[phrase] = {
              phrase: phrase, occurrences: 0, ayahCount: 0, positionCounts: [0, 0, 0],
              presence: Object.create(null), refs: []
            });
            item.occurrences++;
            if (!local[phrase]) {
              local[phrase] = true;
              item.ayahCount++;
              var positions = item.presence[meta.index] || (item.presence[meta.index] = []);
              positions.push(ayahIndex);
              item.positionCounts[category]++;
              if (item.refs.length < 40) item.refs.push({
                ref: meta.number + ':' + (Number(ayah.number) || ayahIndex + 1),
                surah: meta.number, ayah: Number(ayah.number) || ayahIndex + 1,
                position: CATEGORIES[category],
                relativePosition: round(ayahs.length > 1 ? ayahIndex / (ayahs.length - 1) : 0.5)
              });
            }
          }
        }
      });
      surahMeta.push(meta);
    });

    var candidates = Object.keys(phraseMap).map(function (phrase) {
      var item = phraseMap[phrase], surahIndexes = Object.keys(item.presence).map(Number);
      item.surahCount = surahIndexes.length;
      return item;
    }).filter(function (item) { return item.ayahCount >= minAyahs && item.surahCount >= minSurahs; })
      .sort(function (a, b) {
        return b.ayahCount - a.ayahCount || b.surahCount - a.surahCount || a.phrase.localeCompare(b.phrase);
      });
    var candidatePhraseCount = candidates.length;
    var tested = candidates.slice(0, maxTests);
    var prepared = tested.map(function (item) {
      var expected = [0, 0, 0], presence = [];
      Object.keys(item.presence).forEach(function (key) {
        var surahIndex = Number(key), indexes = item.presence[key], meta = surahMeta[surahIndex];
        var count = indexes.length;
        for (var c = 0; c < 3; c++) expected[c] += count * meta.categoryCounts[c] / Math.max(1, meta.ayahCount);
        presence.push({ surahIndex: surahIndex, indexes: indexes });
      });
      var observed = item.positionCounts.slice();
      return {
        item: item, presence: presence, expected: expected, observed: observed,
        observedStatistic: statistic(observed, expected), exceedances: 0,
        nullSum: 0, nullValues: []
      };
    });

    var random = makeRandom(seed);
    for (var iteration = 0; iteration < permutations; iteration++) {
      var maps = surahMeta.map(function (meta) { return shuffleMap(meta.ayahCount, random); });
      prepared.forEach(function (entry) {
        var counts = [0, 0, 0];
        entry.presence.forEach(function (group) {
          var meta = surahMeta[group.surahIndex], mapping = maps[group.surahIndex];
          group.indexes.forEach(function (oldIndex) {
            counts[categoryAt(mapping[oldIndex], meta.ayahCount, edgeRatio)]++;
          });
        });
        var value = statistic(counts, entry.expected);
        entry.nullSum += value;
        entry.nullValues.push(value);
        if (value >= entry.observedStatistic - 1e-12) entry.exceedances++;
      });
    }

    var results = prepared.map(function (entry) {
      var item = entry.item, total = item.ayahCount;
      var sortedNull = entry.nullValues.slice().sort(function (a, b) { return a - b; });
      var observedEdge = entry.observed[0] + entry.observed[2];
      var expectedEdge = entry.expected[0] + entry.expected[2];
      var strata = entry.presence.map(function (group) {
        return { surah: surahMeta[group.surahIndex].number, surahAyahs: surahMeta[group.surahIndex].ayahCount,
          phraseAyahs: group.indexes.length };
      }).sort(function (a, b) { return a.surah - b.surah; });
      return {
        phrase: item.phrase, occurrences: item.occurrences, ayahCount: item.ayahCount, surahCount: item.surahCount,
        observedPositionCounts: { opening: entry.observed[0], middle: entry.observed[1], closing: entry.observed[2] },
        expectedPositionCounts: { opening: round(entry.expected[0]), middle: round(entry.expected[1]), closing: round(entry.expected[2]) },
        observedStatistic: round(entry.observedStatistic),
        nullMeanStatistic: round(entry.nullSum / permutations),
        null95Statistic: round(sortedNull[Math.max(0, Math.ceil(permutations * 0.95) - 1)]),
        observedEdgeShare: round(observedEdge / total),
        expectedEdgeShare: round(expectedEdge / total),
        edgeShareDifference: round((observedEdge - expectedEdge) / total),
        pValue: (entry.exceedances + 1) / (permutations + 1), qValue: 1,
        sampleRefs: item.refs.slice(), perSurahPresenceCounts: strata
      };
    });
    benjaminiHochberg(results);
    results.sort(function (a, b) {
      return a.qValue - b.qValue || a.pValue - b.pValue ||
        b.ayahCount - a.ayahCount || a.phrase.localeCompare(b.phrase);
    });
    return {
      ok: true, algorithm: ALGORITHM, observatoryAlgorithm: O.ALGORITHM,
      nullModel: 'within-surah-position-shuffle-preserve-phrase-presence-count-per-surah',
      unit: 'ayah-presence-by-position-within-surah',
      hypothesis: 'تتوزع مواضع العبارة بين افتتاح ووسط وختام السور وفق تبادل مواضع الآيات داخل كل سورة مع تثبيت عدد آيات ورود العبارة في كل سورة.',
      alternative: 'يختلف توزيع مواضع العبارة عن التوزيع المتوقع تحت نموذج التبديل الموضعي المحدد.',
      parameters: { minWords: minWords, maxWords: maxWords, minAyahs: minAyahs, minSurahs: minSurahs,
        edgeRatio: edgeRatio, permutations: permutations, seed: seed, maxTests: maxTests, limit: limit },
      candidatePhraseCount: candidatePhraseCount, testedPhraseCount: prepared.length,
      familySelection: 'أعلى العبارات بحسب عدد آيات الورود ثم عدد السور ثم ترتيب العبارة؛ الاختيار لا يستخدم المواضع أو عدد التكرارات داخل الآية.',
      truncated: candidatePhraseCount > prepared.length, results: results.slice(0, limit),
      preserved: { surahLengths: true, phrasePresenceAyahsPerSurah: true, crossPhraseCoOccurrence: true },
      statistics: 'Pearson discrepancy across opening/middle/closing counts; Monte Carlo upper-tail p-values with plus-one correction; Benjamini-Hochberg across all tested phrases.',
      note: 'النموذج يخلط مواضع آيات العبارة داخل كل سورة مع تثبيت عدد آيات ورود كل عبارة في كل سورة، ويحافظ على أطوال السور وعلى ترابط حضور العبارات لأن خريطة التبديل نفسها تطبق على كل العبارات. اختيار عائلة الاختبار يعتمد على تكرار العبارة وعدد السور لا على مواضعها. النتيجة اختبار موضعي استكشافي؛ لا يثبت بنية حلقية أو تناظراً أو وحدة موضوعية أو دلالة.',
      seed: seed, repetitions: permutations
    };
  }

  return { ALGORITHM: ALGORITHM, run: run };
}));
