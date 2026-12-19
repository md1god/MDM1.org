/* Fixed-margin permutation tests for verse-level term presence.
 * The switch chain preserves every ayah's selected-term count and every
 * selected term's ayah frequency. It is a separate null model from the
 * hypergeometric baseline in text-observatory.js.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTextObservatoryPermutation = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ALGORITHM = 'text-observatory-fixed-margin-switch-v1';

  function hashSeed(value) {
    var text = String(value == null ? 20261219 : value), hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0 || 1;
  }

  function makeRandom(seed) {
    var state = hashSeed(seed);
    return function () {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function quantile(sorted, probability) {
    if (!sorted.length) return 0;
    var position = (sorted.length - 1) * probability;
    var lower = Math.floor(position), upper = Math.ceil(position);
    if (lower === upper) return sorted[lower];
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  }

  function adjustBH(items) {
    var sorted = items.slice().sort(function (a, b) { return a.empiricalPValue - b.empiricalPValue; });
    var running = 1;
    for (var i = sorted.length - 1; i >= 0; i--) {
      running = Math.min(running, sorted[i].empiricalPValue * sorted.length / (i + 1));
      sorted[i].qValue = Math.max(0, Math.min(1, running));
    }
  }

  function normalizeWord(value) {
    return String(value == null ? '' : value).normalize('NFC').toLowerCase()
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\uFEFF]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, '\u0627')
      .replace(/\u0649/g, '\u064A').replace(/\u0624/g, '\u0648').replace(/\u0626/g, '\u064A').replace(/\u0629/g, '\u0647')
      .trim();
  }

  function buildMatrix(corpus, options) {
    options = options || {};
    var minLength = Math.max(1, Math.min(12, Number(options.minLength) || 3));
    var maxTerms = Math.max(2, Math.min(40, Number(options.maxTerms) || 20));
    var documents = [], rowLengths = [], frequencies = Object.create(null);
    var surahs = corpus && Array.isArray(corpus.surahs) ? corpus.surahs : [];
    surahs.forEach(function (surah) {
      (Array.isArray(surah.ayahs) ? surah.ayahs : []).forEach(function (ayah) {
        if (!ayah || typeof ayah.text !== 'string') return;
        var tokens = normalizeWord(ayah.text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
        rowLengths.push(tokens.length);
        var unique = Object.create(null), words = [];
        tokens.forEach(function (word) {
          if (Array.from(word).length < minLength || unique[word]) return;
          unique[word] = true; words.push(word);
        });
        documents.push(words);
        words.forEach(function (word) { frequencies[word] = (frequencies[word] || 0) + 1; });
      });
    });
    var requestedTerms = Array.isArray(options.selectedTerms) ? options.selectedTerms.map(normalizeWord) : null;
    var terms = requestedTerms && requestedTerms.length
      ? Array.from(new Set(requestedTerms.filter(Boolean))).sort()
      : Object.keys(frequencies).sort(function (a, b) {
        return frequencies[b] - frequencies[a] || (a < b ? -1 : a > b ? 1 : 0);
      }).slice(0, maxTerms);
    var missingTerms = terms.filter(function (term) { return !Object.prototype.hasOwnProperty.call(frequencies, term); });
    var termIndex = Object.create(null);
    terms.forEach(function (term, index) { termIndex[term] = index; });
    var matrix = documents.map(function (words) {
      return words.filter(function (word) { return Object.prototype.hasOwnProperty.call(termIndex, word); })
        .map(function (word) { return termIndex[word]; }).sort(function (a, b) { return a - b; });
    });
    return { terms: terms, matrix: matrix, rowLengths: rowLengths, missingTerms: missingTerms };
  }


  function diagnoseTrace(samples) {
    var n = samples.length;
    if (n < 3) return { effectiveSampleSize: 0, lag1Autocorrelation: null, integratedAutocorrelationTime: null };
    var mean = samples.reduce(function (sum, value) { return sum + value; }, 0) / n;
    var centered = samples.map(function (value) { return value - mean; });
    var variance = centered.reduce(function (sum, value) { return sum + value * value; }, 0);
    if (variance <= 1e-12) {
      return { effectiveSampleSize: 0, lag1Autocorrelation: 1, integratedAutocorrelationTime: null };
    }
    var maxLag = Math.min(n - 1, Math.floor(n / 2));
    var rhoSum = 0, lag1 = null, usedLags = 0;
    for (var lag = 1; lag <= maxLag; lag++) {
      var covariance = 0;
      for (var i = 0; i < n - lag; i++) covariance += centered[i] * centered[i + lag];
      var rho = covariance / variance;
      if (lag === 1) lag1 = rho;
      if (!Number.isFinite(rho) || rho <= 0) break;
      rhoSum += rho;
      usedLags++;
    }
    var tau = Math.max(1, 1 + 2 * rhoSum);
    var ess = Math.max(1, Math.min(n, n / tau));
    return { effectiveSampleSize: Number(ess.toFixed(3)),
      lag1Autocorrelation: lag1 == null ? null : Number(lag1.toFixed(6)),
      integratedAutocorrelationTime: Number(tau.toFixed(3)), positiveLagsUsed: usedLags };
  }

  function run(corpus, options) {
    options = options || {};
    var built = buildMatrix(corpus, options), terms = built.terms, matrix = built.matrix;
    var termCount = terms.length, ayahCount = matrix.length;
    if (built.missingTerms.length) return { ok: false, algorithm: ALGORITHM, reason: 'selected_terms_not_found', missingTerms: built.missingTerms };
    if (termCount < 2 || ayahCount < 2) {
      return { ok: false, algorithm: ALGORITHM, reason: 'insufficient_data', termCount: termCount, ayahCount: ayahCount };
    }

    var permutations = Math.max(99, Math.min(5000, Math.floor(Number(options.permutations) || 499)));
    var seed = options.seed == null ? 20261219 : options.seed;
    var random = makeRandom(seed);
    var rowSets = matrix.map(function (row) { return new Set(row); });
    var columnRows = terms.map(function () { return new Set(); });
    var pairCounts = Array.from({ length: termCount }, function () { return new Array(termCount).fill(0); });
    var edgeCount = 0;
    rowSets.forEach(function (set, rowIndex) {
      set.forEach(function (term) { columnRows[term].add(rowIndex); edgeCount++; });
    });
    for (var i = 0; i < termCount; i++) {
      for (var j = i + 1; j < termCount; j++) {
        var intersection = 0;
        var smaller = columnRows[i].size <= columnRows[j].size ? columnRows[i] : columnRows[j];
        var other = smaller === columnRows[i] ? columnRows[j] : columnRows[i];
        smaller.forEach(function (row) { if (other.has(row)) intersection++; });
        pairCounts[i][j] = intersection;
      }
    }

    var burnInAttempts = Math.max(100, Math.min(1000000, Math.floor(Number(options.burnInAttempts) || Math.max(1000, edgeCount * 5))));
    var attemptsPerDraw = Math.max(100, Math.min(100000, Math.floor(Number(options.attemptsPerDraw) || Math.max(500, Math.min(20000, edgeCount * 2)))));
    var acceptedSwaps = 0, attemptedSwaps = 0;

    function attemptSwap() {
      attemptedSwaps++;
      var r1 = Math.floor(random() * ayahCount), r2 = Math.floor(random() * ayahCount);
      if (r1 === r2 || !rowSets[r1].size || !rowSets[r2].size) return;
      var left = Array.from(rowSets[r1]), right = Array.from(rowSets[r2]);
      var a = left[Math.floor(random() * left.length)], b = right[Math.floor(random() * right.length)];
      if (a === b || rowSets[r1].has(b) || rowSets[r2].has(a)) return;

      rowSets[r1].delete(a); rowSets[r1].add(b);
      rowSets[r2].delete(b); rowSets[r2].add(a);
      columnRows[a].delete(r1); columnRows[a].add(r2);
      columnRows[b].delete(r2); columnRows[b].add(r1);

      left.forEach(function (term) {
        if (term === a) return;
        pairCounts[Math.min(a, term)][Math.max(a, term)]--;
        pairCounts[Math.min(b, term)][Math.max(b, term)]++;
      });
      right.forEach(function (term) {
        if (term === b) return;
        pairCounts[Math.min(b, term)][Math.max(b, term)]--;
        pairCounts[Math.min(a, term)][Math.max(a, term)]++;
      });
      acceptedSwaps++;
    }

    var pairResults = [];
    for (var a = 0; a < termCount; a++) {
      for (var b = a + 1; b < termCount; b++) {
        pairResults.push({ left: terms[a], right: terms[b], leftIndex: a, rightIndex: b,
          observedSharedAyahs: pairCounts[a][b], samples: [], exceedances: 0 });
      }
    }
    var observed = pairResults.map(function (pair) { return pair.observedSharedAyahs; });
    for (var burn = 0; burn < burnInAttempts; burn++) attemptSwap();
    for (var draw = 0; draw < permutations; draw++) {
      for (var attempt = 0; attempt < attemptsPerDraw; attempt++) attemptSwap();
      pairResults.forEach(function (pair, index) {
        var value = pairCounts[pair.leftIndex][pair.rightIndex];
        pair.samples.push(value);
        if (value >= observed[index]) pair.exceedances++;
      });
    }

    var results = pairResults.map(function (pair) {
      var values = pair.samples.slice().sort(function (a, b) { return a - b; });
      var mean = values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
      var variance = values.reduce(function (sum, value) { return sum + Math.pow(value - mean, 2); }, 0) / Math.max(1, values.length - 1);
      var sd = Math.sqrt(variance), effect = pair.observedSharedAyahs - mean;
      var low = quantile(values, 0.025), high = quantile(values, 0.975);
      var trace = diagnoseTrace(pair.samples);
      return { left: pair.left, right: pair.right, observedSharedAyahs: pair.observedSharedAyahs,
        nullMean: Number(mean.toFixed(6)), nullInterval95: [Number(low.toFixed(6)), Number(high.toFixed(6))],
        effect: Number(effect.toFixed(6)), effectInterval95: [Number((pair.observedSharedAyahs - high).toFixed(6)), Number((pair.observedSharedAyahs - low).toFixed(6))],
        nullSd: Number(sd.toFixed(6)), standardizedEffect: sd > 0 ? Number((effect / sd).toFixed(6)) : null,
        effectiveSampleSize: trace.effectiveSampleSize, lag1Autocorrelation: trace.lag1Autocorrelation,
        integratedAutocorrelationTime: trace.integratedAutocorrelationTime,
        empiricalPValue: (pair.exceedances + 1) / (permutations + 1), qValue: 1,
        trace: options.includeTraces ? pair.samples.slice() : undefined };
    });
    adjustBH(results);
    var essValues = results.map(function (item) { return item.effectiveSampleSize; }).sort(function (a, b) { return a - b; });
    var minEss = essValues.length ? essValues[0] : 0;
    var medianEss = essValues.length ? quantile(essValues, 0.5) : 0;
    var essWarningThreshold = Math.max(10, Math.min(50, permutations * 0.1));

    var rowMarginsPreserved = rowSets.every(function (set, index) { return set.size === matrix[index].length; });
    var columnMarginsPreserved = columnRows.every(function (set, index) { return set.size === matrix.reduce(function (sum, row) { return sum + (row.indexOf(index) >= 0 ? 1 : 0); }, 0); });
    var pairCountsConsistent = true;
    for (var checkA = 0; checkA < termCount && pairCountsConsistent; checkA++) {
      for (var checkB = checkA + 1; checkB < termCount; checkB++) {
        var actualShared = 0;
        var checkSmaller = columnRows[checkA].size <= columnRows[checkB].size ? columnRows[checkA] : columnRows[checkB];
        var checkOther = checkSmaller === columnRows[checkA] ? columnRows[checkB] : columnRows[checkA];
        checkSmaller.forEach(function (row) { if (checkOther.has(row)) actualShared++; });
        if (actualShared !== pairCounts[checkA][checkB]) { pairCountsConsistent = false; break; }
      }
    }
    return { ok: true, algorithm: ALGORITHM, nullModel: 'fixed-margins-bipartite-switch-chain', unit: 'ayah-term-presence',
      ayahCount: ayahCount, candidateTermCount: termCount, testedPairCount: results.length,
      hypothesis: String(options.hypothesis || 'هل يزيد التشارك بين المفردات المحددة على المتوقع في نموذج الهوامش الثابتة؟').slice(0, 500),
      preRegisteredTerms: terms.slice(),
      parameters: { minLength: Math.max(1, Math.min(12, Number(options.minLength) || 3)), maxTerms: Math.max(2, Math.min(40, Number(options.maxTerms) || 20)),
        selectedTermsExplicit: Array.isArray(options.selectedTerms) && options.selectedTerms.length > 0,
        permutations: permutations, seed: seed, burnInAttempts: burnInAttempts, attemptsPerDraw: attemptsPerDraw },
      diagnostics: { edgeCount: edgeCount, attemptedSwaps: attemptedSwaps, acceptedSwaps: acceptedSwaps,
        acceptanceRate: attemptedSwaps ? Number((acceptedSwaps / attemptedSwaps).toFixed(6)) : 0,
        acceptedSwapsPerDraw: Number((acceptedSwaps / permutations).toFixed(3)),
        rowMarginsPreserved: rowMarginsPreserved, columnMarginsPreserved: columnMarginsPreserved, pairCountsConsistent: pairCountsConsistent,
        mixingMethod: 'single-chain-positive-autocorrelation-truncation',
        minEffectiveSampleSize: Number(minEss.toFixed(3)), medianEffectiveSampleSize: Number(medianEss.toFixed(3)),
        effectiveSampleSizeWarningThreshold: Number(essWarningThreshold.toFixed(3)),
        maxLag1Autocorrelation: results.reduce(function (max, item) {
          return item.lag1Autocorrelation == null ? max : Math.max(max, item.lag1Autocorrelation);
        }, -Infinity),
        mixingWarning: acceptedSwaps < Math.max(100, permutations * 5) || minEss < essWarningThreshold },
      results: results,
      statistics: 'One-sided empirical upper-tail test; plus-one correction; Benjamini-Hochberg across every selected term pair.',
      note: 'يحافظ نموذج التبديل على عدد المفردات المرشحة في كل آية وعلى عدد الآيات لكل مفردة. لا يحافظ على ترتيب الكلمات أو مواقعها أو حدود السور. فواصل 95% هنا تصف توزيع النموذج الصفري، وفاصل الأثر هو الفرق بين الرصد وحدي هذا التوزيع؛ وليست فواصل ثقة سكانية. سلاسل التبديل قد تحتاج إلى مزيد من الخطوات، لذا افحص تحذير الاختلاط وأعد التجربة بمعلمات مستقلة.' };
  }



  function inverseNormalCdf(p) {
    p = Math.max(1e-12, Math.min(1 - 1e-12, p));
    var a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
    var b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
    var c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
    var d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
    var low = 0.02425, high = 1 - low, q, r;
    if (p < low) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p > high) {
      q = Math.sqrt(-2 * Math.log(1 - p));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }

  function rankNormalizeChains(chains) {
    var entries = [];
    chains.forEach(function (chain, chainIndex) {
      chain.forEach(function (value, drawIndex) { entries.push({ value: value, chainIndex: chainIndex, drawIndex: drawIndex }); });
    });
    var sorted = entries.slice().sort(function (a, b) {
      return a.value - b.value || a.chainIndex - b.chainIndex || a.drawIndex - b.drawIndex;
    });
    var normalized = chains.map(function (chain) { return new Array(chain.length); });
    var start = 0;
    while (start < sorted.length) {
      var finish = start + 1;
      while (finish < sorted.length && sorted[finish].value === sorted[start].value) finish++;
      var averageRank = ((start + 1) + finish) / 2;
      var score = inverseNormalCdf((averageRank - 0.375) / (sorted.length + 0.25));
      for (var i = start; i < finish; i++) {
        var entry = sorted[i];
        normalized[entry.chainIndex][entry.drawIndex] = score;
      }
      start = finish;
    }
    return normalized;
  }

  function rhatForChains(chains) {
    var count = chains.length, length = chains[0].length;
    var means = chains.map(function (chain) { return chain.reduce(function (sum, value) { return sum + value; }, 0) / length; });
    var variances = chains.map(function (chain, index) {
      return chain.reduce(function (sum, value) { return sum + Math.pow(value - means[index], 2); }, 0) / (length - 1);
    });
    var within = variances.reduce(function (sum, value) { return sum + value; }, 0) / count;
    if (!(within > 1e-12) || !Number.isFinite(within)) return null;
    var meanOfMeans = means.reduce(function (sum, value) { return sum + value; }, 0) / count;
    var between = length * means.reduce(function (sum, value) { return sum + Math.pow(value - meanOfMeans, 2); }, 0) / (count - 1);
    var variancePlus = ((length - 1) / length) * within + between / length;
    return variancePlus > 0 && Number.isFinite(variancePlus) ? Math.sqrt(variancePlus / within) : null;
  }

  function multiChainEss(chains) {
    var count = chains.length, length = chains[0].length;
    var means = chains.map(function (chain) { return chain.reduce(function (sum, value) { return sum + value; }, 0) / length; });
    var variances = chains.map(function (chain, index) {
      return chain.reduce(function (sum, value) { return sum + Math.pow(value - means[index], 2); }, 0) / (length - 1);
    });
    var within = variances.reduce(function (sum, value) { return sum + value; }, 0) / count;
    if (!(within > 1e-12) || !Number.isFinite(within)) return 0;
    var meanOfMeans = means.reduce(function (sum, value) { return sum + value; }, 0) / count;
    var between = length * means.reduce(function (sum, value) { return sum + Math.pow(value - meanOfMeans, 2); }, 0) / (count - 1);
    var variancePlus = ((length - 1) / length) * within + between / length;
    if (!(variancePlus > 1e-12) || !Number.isFinite(variancePlus)) return 0;
    var rho = new Array(length); rho[0] = 1;
    for (var lag = 1; lag < length; lag++) {
      var autocovariance = 0;
      chains.forEach(function (chain, chainIndex) {
        var sum = 0;
        for (var i = 0; i < length - lag; i++) sum += (chain[i] - means[chainIndex]) * (chain[i + lag] - means[chainIndex]);
        autocovariance += sum / (length - 1);
      });
      rho[lag] = 1 - (within - autocovariance / count) / variancePlus;
    }
    var pairSum = 0, previousPair = Infinity;
    for (var pair = 0; pair * 2 + 1 < length; pair++) {
      var currentPair = rho[pair * 2] + rho[pair * 2 + 1];
      if (!Number.isFinite(currentPair) || currentPair < 0) break;
      currentPair = Math.min(currentPair, previousPair);
      if (currentPair <= 0) break;
      previousPair = currentPair; pairSum += currentPair;
    }
    var tau = Math.max(1, -1 + 2 * pairSum);
    return Math.max(1, Math.min(count * length, count * length / tau));
  }

  function splitChains(chains) {
    var half = Math.floor(chains[0].length / 2), split = [];
    chains.forEach(function (chain) {
      split.push(chain.slice(0, half));
      split.push(chain.slice(chain.length - half));
    });
    return split;
  }

  function diagnoseChains(chains, options) {
    options = options || {};
    var threshold = Number.isFinite(Number(options.rHatThreshold)) && Number(options.rHatThreshold) > 0 ? Number(options.rHatThreshold) : 1.01;
    var minBulkEss = Number.isFinite(Number(options.minBulkEss)) && Number(options.minBulkEss) >= 0 ? Number(options.minBulkEss) : 100;
    var minTailEss = Number.isFinite(Number(options.minTailEss)) && Number(options.minTailEss) >= 0 ? Number(options.minTailEss) : 100;
    if (!Array.isArray(chains) || chains.length < 2 || chains.some(function (chain) { return !Array.isArray(chain); })) {
      return { assessable: false, status: 'insufficient_chains', rHat: null, note: 'يلزم سلسلتان مستقلتان على الأقل.' };
    }
    var length = chains[0].length;
    if (length < 8 || chains.some(function (chain) {
      return chain.length !== length || chain.some(function (value) { return !Number.isFinite(value); });
    })) {
      return { assessable: false, status: 'unequal_or_short_chains', rHat: null,
        chainLengths: chains.map(function (chain) { return chain.length; }),
        note: 'يجب أن تكون السلاسل متساوية الطول، وبثماني مشاهدات على الأقل لكل سلسلة.' };
    }
    var split = splitChains(chains);
    var pooled = split.reduce(function (all, chain) { return all.concat(chain); }, []);
    var ranked = rankNormalizeChains(split);
    var rankRHat = rhatForChains(ranked);
    var sortedRaw = pooled.slice().sort(function (a, b) { return a - b; });
    var center = quantile(sortedRaw, 0.5);
    var folded = split.map(function (chain) { return chain.map(function (value) { return Math.abs(value - center); }); });
    var foldedRankRHat = rhatForChains(rankNormalizeChains(folded));
    if (rankRHat == null || foldedRankRHat == null) {
      return { assessable: false, status: 'zero_within_chain_variance', rHat: null,
        rankNormalizedRHat: rankRHat, foldedRankRHat: foldedRankRHat,
        chainCount: chains.length, drawsPerChain: length, splitChainCount: split.length,
        splitDrawsPerChain: split[0].length, threshold: threshold,
        note: 'تعذر تقدير التباين داخل السلاسل أو تباين القيم المطوية؛ لا يمكن منح اجتياز للتقارب.' };
    }
    var rHat = Math.max(rankRHat, foldedRankRHat);
    var bulkEss = multiChainEss(ranked);
    var lowerTail = quantile(sortedRaw, 0.05), upperTail = quantile(sortedRaw, 0.95);
    var lowerIndicators = split.map(function (chain) { return chain.map(function (value) { return value <= lowerTail ? 1 : 0; }); });
    var upperIndicators = split.map(function (chain) { return chain.map(function (value) { return value >= upperTail ? 1 : 0; }); });
    var lowerTailEss = multiChainEss(lowerIndicators), upperTailEss = multiChainEss(upperIndicators);
    var tailEss = Math.min(lowerTailEss, upperTailEss);
    var passed = Number.isFinite(rHat) && rHat <= threshold && bulkEss >= minBulkEss && tailEss >= minTailEss;
    return { assessable: true, status: passed ? 'screen_pass' : 'warning',
      rHat: Number(rHat.toFixed(6)), rankNormalizedRHat: Number(rankRHat.toFixed(6)),
      foldedRankRHat: Number(foldedRankRHat.toFixed(6)), threshold: threshold,
      bulkEffectiveSampleSize: Number(bulkEss.toFixed(3)),
      lowerTailEffectiveSampleSize: Number(lowerTailEss.toFixed(3)),
      upperTailEffectiveSampleSize: Number(upperTailEss.toFixed(3)),
      tailEffectiveSampleSize: Number(tailEss.toFixed(3)), minBulkEss: minBulkEss, minTailEss: minTailEss,
      screenPassed: passed, chainCount: chains.length, drawsPerChain: length, splitChainCount: split.length,
      splitDrawsPerChain: split[0].length,
      note: 'R-hat معياري بعد تقسيم السلاسل وتوحيد الرتب، مع النسخة المطوية لاكتشاف اختلاف المقياس. ESS يحسب من الارتباط الذاتي المجمّع بطريقة initial positive ثم monotone sequence؛ وESS الطرفي هو الأصغر بين مؤشري 5% و95%. هذه تشخيصات Monte Carlo لا تثبت صحة النموذج أو كفاية تمثيل فضاء الحالات.' };
  }

  function runMultiChain(corpus, options) {
    options = options || {};
    var chainCount = Math.max(2, Math.min(8, Math.floor(Number(options.chainCount) || 4)));
    var baseSeed = options.seed == null ? 20261219 : options.seed;
    var chainResults = [], usedSeeds = Object.create(null);
    for (var chainIndex = 0; chainIndex < chainCount; chainIndex++) {
      var chainSeed = hashSeed(String(baseSeed) + ':independent-chain:' + chainIndex), retry = 0;
      while (usedSeeds[chainSeed]) {
        retry++;
        chainSeed = hashSeed(String(baseSeed) + ':independent-chain:' + chainIndex + ':retry:' + retry);
      }
      usedSeeds[chainSeed] = true;
      var chainOptions = Object.assign({}, options, {
        seed: chainSeed,
        includeTraces: true
      });
      delete chainOptions.chainCount;
      var result = run(corpus, chainOptions);
      if (!result.ok) return { ok: false, reason: 'chain_failed', chainIndex: chainIndex,
        chainReason: result.reason, chainResultsCompleted: chainResults.length };
      chainResults.push(result);
    }
    var firstPairs = chainResults[0].results;
    var pairDiagnostics = firstPairs.map(function (pair, pairIndex) {
      var traces = chainResults.map(function (chain) { return chain.results[pairIndex].trace; });
      return { left: pair.left, right: pair.right, diagnostics: diagnoseChains(traces, options) };
    });
    var publicChains = chainResults.map(function (chain) {
      var copy = Object.assign({}, chain, { results: chain.results.map(function (pair) {
        var clean = Object.assign({}, pair);
        delete clean.trace;
        return clean;
      }) });
      return copy;
    });
    var firstResult = chainResults[0];
    return { ok: true, multiChain: true, algorithm: ALGORITHM, nullModel: 'fixed-margins-bipartite-switch-chain',
      ayahCount: firstResult.ayahCount, candidateTermCount: firstResult.candidateTermCount,
      testedPairCount: firstResult.testedPairCount, hypothesis: firstResult.hypothesis,
      parameters: Object.assign({}, firstResult.parameters, { seed: baseSeed, chainCount: chainCount }),
      chainCount: chainCount, independentSeeds: chainResults.map(function (chain) { return chain.parameters.seed; }),
      chains: publicChains, pairDiagnostics: pairDiagnostics,
      convergenceScreen: (function () {
        var rhats = pairDiagnostics.map(function (pair) { return pair.diagnostics.rHat; }).filter(Number.isFinite);
        var bulk = pairDiagnostics.map(function (pair) { return pair.diagnostics.bulkEffectiveSampleSize; }).filter(Number.isFinite);
        var tail = pairDiagnostics.map(function (pair) { return pair.diagnostics.tailEffectiveSampleSize; }).filter(Number.isFinite);
        return { threshold: Number(options.rHatThreshold) || 1.01,
          minBulkEss: Number.isFinite(Number(options.minBulkEss)) ? Number(options.minBulkEss) : 100,
          minTailEss: Number.isFinite(Number(options.minTailEss)) ? Number(options.minTailEss) : 100,
          assessablePairCount: pairDiagnostics.filter(function (pair) { return pair.diagnostics.assessable; }).length,
          passedPairCount: pairDiagnostics.filter(function (pair) { return pair.diagnostics.status === 'screen_pass'; }).length,
          warningPairCount: pairDiagnostics.filter(function (pair) { return pair.diagnostics.status !== 'screen_pass'; }).length,
          maxRHat: rhats.length ? Number(Math.max.apply(Math, rhats).toFixed(6)) : null,
          minBulkEffectiveSampleSize: bulk.length ? Number(Math.min.apply(Math, bulk).toFixed(3)) : null,
          minTailEffectiveSampleSize: tail.length ? Number(Math.min.apply(Math, tail).toFixed(3)) : null,
          allPairsPassed: pairDiagnostics.length > 0 && pairDiagnostics.every(function (pair) { return pair.diagnostics.status === 'screen_pass'; }),
          method: 'rank-normalized-split-rhat-plus-bulk-tail-ess',
          note: 'لا تُدمج قيم p أو q بين السلاسل؛ تُعرض نتائج كل سلسلة مستقلة. اجتياز التشخيص فحص Monte Carlo لا يثبت صحة النموذج أو التقارب الكامل.' };
      }()) };
  }

  function runLengthStratified(corpus, options) {
    options = options || {};
    var built = buildMatrix(corpus, options), terms = built.terms, matrix = built.matrix;
    var termCount = terms.length, ayahCount = matrix.length;
    if (built.missingTerms.length) return { ok: false, algorithm: ALGORITHM, reason: 'selected_terms_not_found', missingTerms: built.missingTerms };
    if (termCount < 2 || ayahCount < 2) return { ok: false, algorithm: ALGORITHM, reason: 'insufficient_data', termCount: termCount, ayahCount: ayahCount };

    var permutations = Math.max(99, Math.min(5000, Math.floor(Number(options.permutations) || 499)));
    var seed = options.seed == null ? 20261219 : options.seed;
    var random = makeRandom(seed);
    var columnRows = terms.map(function () { return new Set(); });
    matrix.forEach(function (row, rowIndex) { row.forEach(function (term) { columnRows[term].add(rowIndex); }); });
    var groupsByLength = Object.create(null);
    built.rowLengths.forEach(function (length, rowIndex) {
      (groupsByLength[length] || (groupsByLength[length] = [])).push(rowIndex);
    });
    var groups = Object.keys(groupsByLength).map(function (key) { return groupsByLength[key]; });
    var pairResults = [];
    for (var a = 0; a < termCount; a++) {
      for (var b = a + 1; b < termCount; b++) {
        var observed = 0;
        var smaller = columnRows[a].size <= columnRows[b].size ? columnRows[a] : columnRows[b];
        var other = smaller === columnRows[a] ? columnRows[b] : columnRows[a];
        smaller.forEach(function (row) { if (other.has(row)) observed++; });
        pairResults.push({ left: terms[a], right: terms[b], leftIndex: a, rightIndex: b,
          observedSharedAyahs: observed, samples: [], exceedances: 0 });
      }
    }

    var simulatedColumns = [];
    for (var draw = 0; draw < permutations; draw++) {
      simulatedColumns = terms.map(function () { return new Set(); });
      groups.forEach(function (groupRows) {
        for (var term = 0; term < termCount; term++) {
          var count = 0;
          groupRows.forEach(function (row) { if (columnRows[term].has(row)) count++; });
          var shuffledRows = groupRows.slice();
          for (var pick = 0; pick < count; pick++) {
            var swapIndex = pick + Math.floor(random() * (shuffledRows.length - pick));
            var tmp = shuffledRows[pick]; shuffledRows[pick] = shuffledRows[swapIndex]; shuffledRows[swapIndex] = tmp;
            simulatedColumns[term].add(shuffledRows[pick]);
          }
        }
      });
      pairResults.forEach(function (pair) {
        var leftSet = simulatedColumns[pair.leftIndex], rightSet = simulatedColumns[pair.rightIndex];
        var small = leftSet.size <= rightSet.size ? leftSet : rightSet;
        var large = small === leftSet ? rightSet : leftSet;
        var shared = 0;
        small.forEach(function (row) { if (large.has(row)) shared++; });
        pair.samples.push(shared);
        if (shared >= pair.observedSharedAyahs) pair.exceedances++;
      });
    }

    var results = pairResults.map(function (pair) {
      var values = pair.samples.slice().sort(function (a, b) { return a - b; });
      var mean = values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
      var variance = values.reduce(function (sum, value) { return sum + Math.pow(value - mean, 2); }, 0) / Math.max(1, values.length - 1);
      var sd = Math.sqrt(variance), effect = pair.observedSharedAyahs - mean;
      var low = quantile(values, 0.025), high = quantile(values, 0.975);
      return { left: pair.left, right: pair.right, observedSharedAyahs: pair.observedSharedAyahs,
        nullMean: Number(mean.toFixed(6)), nullInterval95: [Number(low.toFixed(6)), Number(high.toFixed(6))],
        effect: Number(effect.toFixed(6)), effectInterval95: [Number((pair.observedSharedAyahs - high).toFixed(6)), Number((pair.observedSharedAyahs - low).toFixed(6))],
        nullSd: Number(sd.toFixed(6)), standardizedEffect: sd > 0 ? Number((effect / sd).toFixed(6)) : null,
        empiricalPValue: (pair.exceedances + 1) / (permutations + 1), qValue: 1 };
    });
    adjustBH(results);
    var termMarginsPreserved = simulatedColumns.every(function (set, index) { return set.size === columnRows[index].size; });
    var stratumMarginsPreserved = groups.every(function (groupRows) {
      return columnRows.every(function (originalSet, termIndex) {
        var originalCount = groupRows.filter(function (row) { return originalSet.has(row); }).length;
        var simulatedCount = groupRows.filter(function (row) { return simulatedColumns[termIndex].has(row); }).length;
        return originalCount === simulatedCount;
      });
    });
    return { ok: true, algorithm: ALGORITHM, nullModel: 'length-stratified-term-presence-shuffle', unit: 'ayah-term-presence',
      ayahCount: ayahCount, candidateTermCount: termCount, testedPairCount: results.length,
      hypothesis: String(options.hypothesis || 'هل يزيد التشارك بين المفردات المحددة على المتوقع داخل فئات طول الآية؟').slice(0, 500),
      preRegisteredTerms: terms.slice(),
      parameters: { minLength: Math.max(1, Math.min(12, Number(options.minLength) || 3)),
        permutations: permutations, seed: seed, selectedTermsExplicit: Array.isArray(options.selectedTerms) && options.selectedTerms.length > 0 },
      diagnostics: { lengthStrataCount: groups.length, verseLengthStrataPreserved: true,
        termFrequenciesWithinLengthStrataPreserved: stratumMarginsPreserved, totalTermFrequenciesPreserved: termMarginsPreserved,
        rowTermCountsPreserved: false },
      results: results,
      statistics: 'One-sided empirical upper-tail test; plus-one correction; Benjamini-Hochberg across every selected term pair.',
      note: 'يبدل هذا النموذج وجود كل مفردة بين الآيات ذات عدد الكلمات المطبع نفسه، فيحافظ على فئة طول كل آية وعلى تكرار كل مفردة داخل كل فئة طول. لا يحافظ على عدد المفردات المحددة داخل كل آية، ولا على ترتيب الكلمات أو مواقعها أو حدود السور. فواصل 95% تصف توزيع النموذج الصفري وليست فواصل ثقة سكانية. لا تجمع قيم هذا النموذج مع نموذج الهوامش الثابتة.' };
  }

  return { ALGORITHM: ALGORITHM, run: run, runMultiChain: runMultiChain, runLengthStratified: runLengthStratified, diagnoseTrace: diagnoseTrace, diagnoseChains: diagnoseChains };
}));
