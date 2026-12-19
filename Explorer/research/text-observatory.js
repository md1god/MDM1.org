/* Explorer Text Observatory — deterministic corpus measurements, not interpretation.
 * All counts are computed from the user's locally imported corpus. Search normalization
 * is explicit and lossy; original ayah text is never changed or presented as normalized.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTextObservatory = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ALGORITHM = 'text-observatory-v3';
  var NORMALIZATION = 'NFC; remove Arabic marks/tatweel; fold alef/hamza, alif-maqsura, waw/ya hamza, taa marbuta; lowercase; split on non-letter/digit';
  var cacheCorpus = null, cacheRows = null;

  function normalize(value) {
    return String(value == null ? '' : value).normalize('NFC')
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا')
      .replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function tokenize(value) {
    return normalize(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }
  function rows(corpus) {
    if (cacheCorpus === corpus && cacheRows) return cacheRows;
    var out = [];
    (corpus && Array.isArray(corpus.surahs) ? corpus.surahs : []).forEach(function (surah) {
      (surah && Array.isArray(surah.ayahs) ? surah.ayahs : []).forEach(function (ayah) {
        if (!ayah || typeof ayah.text !== 'string') return;
        var words = tokenize(ayah.text);
        out.push({ surah: Number(surah.number), surahName: String(surah.name || ''), ayah: Number(ayah.number), text: ayah.text, words: words });
      });
    });
    cacheCorpus = corpus; cacheRows = out;
    return out;
  }
  function validate(corpus) {
    var list = rows(corpus), errors = [];
    if (!corpus || !Array.isArray(corpus.surahs) || !corpus.surahs.length) errors.push('لا توجد سور في المصحف المستورد');
    if (corpus && Number.isFinite(corpus.ayah_count) && corpus.ayah_count !== list.length) errors.push('عدد الآيات لا يطابق السجلات القابلة للتحليل');
    if (list.some(function (r) { return !Number.isInteger(r.surah) || !Number.isInteger(r.ayah) || !r.words.length; })) errors.push('توجد سجلات بلا مرجع صالح أو بلا كلمات قابلة للتحليل');
    return { ok: errors.length === 0 && list.length > 0, errors: errors, surahCount: corpus && Array.isArray(corpus.surahs) ? corpus.surahs.length : 0, ayahCount: list.length };
  }
  function summary(corpus) {
    var list = rows(corpus), counts = {}, tokenCount = 0, nonEmpty = 0;
    list.forEach(function (r) { tokenCount += r.words.length; if (r.words.length) nonEmpty++; r.words.forEach(function (w) { counts[w] = (counts[w] || 0) + 1; }); });
    return {
      algorithm: ALGORITHM, normalization: NORMALIZATION,
      surahCount: corpus && corpus.surahs ? corpus.surahs.length : 0,
      ayahCount: list.length, tokenCount: tokenCount, uniqueNormalizedWords: Object.keys(counts).length,
      meanWordsPerAyah: nonEmpty ? Math.round(tokenCount / nonEmpty * 100) / 100 : 0,
      sourceFile: corpus && corpus.source && corpus.source.file_name || 'غير محدد',
      sourceSha256: corpus && corpus.source && corpus.source.sha256 || null,
      note: 'هذه إحصاءات على كلمات مطبّعة وفق القاعدة المعلنة؛ لا تمثل تحليلاً صرفياً أو دلالياً ولا تثبت علاقة سببية أو قصدية.'
    };
  }
  function topWords(corpus, options) {
    options = options || {};
    var minLength = Math.max(1, Math.min(12, Number(options.minLength) || 2));
    var limit = Math.max(1, Math.min(100, Number(options.limit) || 30));
    var counts = Object.create(null), ayahSets = Object.create(null), surahSets = Object.create(null), refs = Object.create(null);
    rows(corpus).forEach(function (r) {
      var seen = Object.create(null);
      r.words.forEach(function (w) {
        if (Array.from(w).length < minLength) return;
        counts[w] = (counts[w] || 0) + 1;
        if (!seen[w]) {
          seen[w] = true;
          (ayahSets[w] || (ayahSets[w] = Object.create(null)))[r.surah + ':' + r.ayah] = true;
          (surahSets[w] || (surahSets[w] = Object.create(null)))[r.surah] = true;
          var rr = refs[w] || (refs[w] = []); if (rr.length < 8) rr.push(r.surah + ':' + r.ayah);
        }
      });
    });
    return Object.keys(counts).map(function (term) {
      return { term: term, occurrences: counts[term], ayahCount: Object.keys(ayahSets[term]).length, surahCount: Object.keys(surahSets[term]).length, sampleRefs: refs[term] };
    }).sort(function (a, b) { return b.occurrences - a.occurrences || a.term.localeCompare(b.term); }).slice(0, limit);
  }
  function searchTerm(corpus, term, options) {
    options = options || {};
    var needle = tokenize(term);
    if (!needle.length) return { term: '', occurrences: 0, ayahCount: 0, surahCount: 0, rows: [] };
    var hits = [], occurrences = 0, surahs = Object.create(null);
    rows(corpus).forEach(function (r) {
      var n = 0;
      for (var i = 0; i + needle.length <= r.words.length; i++) {
        var ok = true;
        for (var j = 0; j < needle.length; j++) if (r.words[i + j] !== needle[j]) { ok = false; break; }
        if (ok) n++;
      }
      if (n) { occurrences += n; surahs[r.surah] = true; hits.push({ ref: r.surah + ':' + r.ayah, surah: r.surah, surahName: r.surahName, ayah: r.ayah, occurrences: n, text: r.text }); }
    });
    var limit = Math.max(1, Math.min(500, Number(options.limit) || 100));
    return { term: needle.join(' '), occurrences: occurrences, ayahCount: hits.length, surahCount: Object.keys(surahs).length, rows: hits.slice(0, limit), truncated: hits.length > limit };
  }
  function distribution(corpus, term) {
    var needle = tokenize(term);
    if (!needle.length) return { term: '', occurrences: 0, ayahCount: 0, surahCount: 0, rows: [] };
    var grouped = Object.create(null), total = 0, ayahs = 0;
    rows(corpus).forEach(function (r) {
      var count = 0;
      for (var i = 0; i + needle.length <= r.words.length; i++) {
        var ok = true;
        for (var j = 0; j < needle.length; j++) if (r.words[i + j] !== needle[j]) { ok = false; break; }
        if (ok) count++;
      }
      if (count) {
        var g = grouped[r.surah] || (grouped[r.surah] = { surah: r.surah, name: r.surahName, occurrences: 0, ayahCount: 0 });
        g.occurrences += count; g.ayahCount++; total += count; ayahs++;
      }
    });
    var result = Object.keys(grouped).map(function (key) { return grouped[key]; }).sort(function (a, b) { return a.surah - b.surah; });
    return { term: needle.join(' '), occurrences: total, ayahCount: ayahs, surahCount: result.length, rows: result };
  }
  function repeatedPhrases(corpus, options) {
    options = options || {};
    var minWords = Math.max(2, Math.min(5, Number(options.minWords) || 2));
    var maxWords = Math.max(minWords, Math.min(5, Number(options.maxWords) || 3));
    var minAyahs = Math.max(2, Math.min(100, Number(options.minAyahs) || 2));
    var minSurahs = Math.max(1, Math.min(114, Number(options.minSurahs) || 2));
    var limit = Math.max(1, Math.min(100, Number(options.limit) || 30));
    var map = Object.create(null);
    rows(corpus).forEach(function (r) {
      var local = Object.create(null);
      for (var size = minWords; size <= maxWords; size++) {
        for (var i = 0; i + size <= r.words.length; i++) {
          var phrase = r.words.slice(i, i + size).join(' ');
          var item = map[phrase] || (map[phrase] = { phrase: phrase, occurrences: 0, ayahs: Object.create(null), surahs: Object.create(null), refs: [] });
          item.occurrences++;
          if (!local[phrase]) {
            local[phrase] = true; item.ayahs[r.surah + ':' + r.ayah] = true; item.surahs[r.surah] = true;
            if (item.refs.length < 12) item.refs.push(r.surah + ':' + r.ayah);
          }
        }
      }
    });
    return Object.keys(map).map(function (key) {
      var x = map[key]; return { phrase: x.phrase, occurrences: x.occurrences, ayahCount: Object.keys(x.ayahs).length, surahCount: Object.keys(x.surahs).length, sampleRefs: x.refs };
    }).filter(function (x) { return x.ayahCount >= minAyahs && x.surahCount >= minSurahs; })
      .sort(function (a, b) { return b.surahCount - a.surahCount || b.ayahCount - a.ayahCount || b.occurrences - a.occurrences || a.phrase.localeCompare(b.phrase); })
      .slice(0, limit);
  }
  function surahProfiles(corpus) {
    var grouped = Object.create(null);
    rows(corpus).forEach(function (r) {
      var g = grouped[r.surah] || (grouped[r.surah] = { number: r.surah, name: r.surahName, ayahs: 0, words: 0, unique: Object.create(null) });
      g.ayahs++; g.words += r.words.length; r.words.forEach(function (w) { g.unique[w] = true; });
    });
    return Object.keys(grouped).map(function (k) {
      var g = grouped[k], uniqueCount = Object.keys(g.unique).length;
      return { number: g.number, name: g.name, ayahs: g.ayahs, words: g.words, uniqueNormalizedWords: uniqueCount, typeTokenRatio: g.words ? Math.round(uniqueCount / g.words * 10000) / 10000 : 0 };
    }).sort(function (a, b) { return a.number - b.number; });
  }
  // Hypergeometric upper tail for overlap between two verse-presence sets.
  // logFactorials are precomputed once per corpus; probabilities are descriptive, not proof.
  function logChoose(n, k, logFactorials) {
    if (k < 0 || k > n) return -Infinity;
    return logFactorials[n] - logFactorials[k] - logFactorials[n - k];
  }
  function hypergeomUpperTail(population, leftCount, rightCount, observed, logFactorials) {
    var max = Math.min(leftCount, rightCount), min = Math.max(0, leftCount + rightCount - population);
    if (observed <= min) return 1;
    if (observed > max || population <= 0) return 0;
    var denominator = logChoose(population, rightCount, logFactorials), total = 0;
    for (var k = observed; k <= max; k++) {
      var logP = logChoose(leftCount, k, logFactorials) +
        logChoose(population - leftCount, rightCount - k, logFactorials) - denominator;
      total += Math.exp(logP);
    }
    return Math.max(0, Math.min(1, total));
  }
  // Benjamini-Hochberg adjustment across every pair tested in the selected vocabulary.
  function benjaminiHochberg(items) {
    var sorted = items.slice().sort(function (a, b) { return a.pValue - b.pValue; });
    var running = 1, count = sorted.length;
    for (var i = count - 1; i >= 0; i--) {
      running = Math.min(running, sorted[i].pValue * count / (i + 1));
      sorted[i].qValue = Math.max(0, Math.min(1, running));
    }
  }
  // Verse-level co-occurrence is a discovery signal only; it does not imply semantic or causal relation.
  function termRelations(corpus, options) {
    options = options || {};
    var minLength = Math.max(2, Math.min(12, Number(options.minLength) || 3));
    var minSharedAyahs = Math.max(2, Math.min(100, Number(options.minSharedAyahs) || 2));
    var maxTerms = Math.max(10, Math.min(120, Number(options.maxTerms) || 60));
    var limit = Math.max(1, Math.min(500, Number(options.limit) || 100));
    var excluded = Object.create(null);
    (Array.isArray(options.excludeTerms) ? options.excludeTerms : []).forEach(function (term) {
      tokenize(term).forEach(function (word) { excluded[word] = true; });
    });
    var list = rows(corpus), documentFrequency = Object.create(null), documents = [];
    list.forEach(function (r) {
      var uniqueTerms = Object.create(null);
      r.words.forEach(function (word) {
        if (Array.from(word).length < minLength || excluded[word]) return;
        uniqueTerms[word] = true;
      });
      var terms = Object.keys(uniqueTerms);
      documents.push(terms);
      terms.forEach(function (word) { documentFrequency[word] = (documentFrequency[word] || 0) + 1; });
    });
    var selected = Object.keys(documentFrequency).sort(function (a, b) {
      return documentFrequency[b] - documentFrequency[a] || a.localeCompare(b);
    }).slice(0, maxTerms);
    var selectedSet = Object.create(null);
    selected.forEach(function (word) { selectedSet[word] = true; });
    var pairCounts = Object.create(null), scopeAyahs = documents.length;
    documents.forEach(function (terms) {
      var inScope = terms.filter(function (word) { return !!selectedSet[word]; }).sort();
      for (var i = 0; i < inScope.length; i++) {
        for (var j = i + 1; j < inScope.length; j++) {
          var key = inScope[i] + '\u0000' + inScope[j];
          pairCounts[key] = (pairCounts[key] || 0) + 1;
        }
      }
    });
    var logFactorials = new Array(scopeAyahs + 1);
    logFactorials[0] = 0;
    for (var f = 1; f <= scopeAyahs; f++) logFactorials[f] = logFactorials[f - 1] + Math.log(f);
    var tested = [];
    for (var a = 0; a < selected.length; a++) {
      for (var b = a + 1; b < selected.length; b++) {
        var left = selected[a], right = selected[b], key = left + '\u0000' + right;
        var shared = pairCounts[key] || 0, leftDocs = documentFrequency[left], rightDocs = documentFrequency[right];
        var denominator = leftDocs * rightDocs;
        var lift = denominator ? (shared * scopeAyahs) / denominator : 0;
        var union = leftDocs + rightDocs - shared;
        tested.push({
          left: left, right: right, sharedAyahs: shared, leftAyahs: leftDocs, rightAyahs: rightDocs,
          jaccard: union ? Math.round(shared / union * 10000) / 10000 : 0,
          lift: Math.round(lift * 10000) / 10000,
          pmiBits: lift > 0 ? Math.round(Math.log2(lift) * 10000) / 10000 : null,
          pValue: hypergeomUpperTail(scopeAyahs, leftDocs, rightDocs, shared, logFactorials),
          qValue: 1
        });
      }
    }
    benjaminiHochberg(tested);
    var relations = tested.filter(function (item) { return item.sharedAyahs >= minSharedAyahs; })
      .sort(function (a, b) { return b.sharedAyahs - a.sharedAyahs || a.qValue - b.qValue || a.pValue - b.pValue || a.left.localeCompare(b.left) || a.right.localeCompare(b.right); })
      .slice(0, limit);
    return { algorithm: ALGORITHM, unit: 'ayah-presence', scopeAyahs: scopeAyahs, candidateTermCount: selected.length,
      testedPairCount: tested.length, minSharedAyahs: minSharedAyahs, relations: relations,
      statistics: 'one-sided hypergeometric enrichment; Benjamini-Hochberg FDR q-values across all selected term pairs, including pairs below minSharedAyahs',
      note: 'التجاور يعني ظهور اللفظين في الآية نفسها فقط. pValue احتمال وصفي تحت نموذج سحب عشوائي بهوامش التكرار نفسها، وqValue تصحيح تعدد المقارنات بطريقة Benjamini-Hochberg. لا يثبت أي منهما علاقة دلالية أو سببية أو قصدية؛ والنتائج تتأثر بانتقاء المفردات ووحدة التحليل وحجم العينة.' };
  }
  // Positional recurrence candidates describe where phrases occur within surahs; they do not prove ring composition or thematic design.
  function structuralPatterns(corpus, options) {
    options = options || {};
    var minWords = Math.max(2, Math.min(5, Number(options.minWords) || 2));
    var maxWords = Math.max(minWords, Math.min(5, Number(options.maxWords) || 3));
    var minAyahs = Math.max(2, Math.min(500, Number(options.minAyahs) || 3));
    var minSurahs = Math.max(1, Math.min(114, Number(options.minSurahs) || 2));
    var edgeRatio = Math.max(0.05, Math.min(0.4, Number(options.edgeRatio) || 0.2));
    var limit = Math.max(1, Math.min(100, Number(options.limit) || 50));
    var list = rows(corpus), totals = Object.create(null), indexes = Object.create(null), map = Object.create(null);
    list.forEach(function (r) {
      totals[r.surah] = (totals[r.surah] || 0) + 1;
    });
    list.forEach(function (r) {
      var index = indexes[r.surah] || 0;
      indexes[r.surah] = index + 1;
      var total = totals[r.surah], relative = total > 1 ? index / (total - 1) : 0.5;
      var position = relative <= edgeRatio ? 'opening' : relative >= 1 - edgeRatio ? 'closing' : 'middle';
      var local = Object.create(null);
      for (var size = minWords; size <= maxWords; size++) {
        for (var i = 0; i + size <= r.words.length; i++) {
          var phrase = r.words.slice(i, i + size).join(' ');
          var item = map[phrase] || (map[phrase] = { phrase: phrase, occurrences: 0, ayahs: Object.create(null), surahs: Object.create(null), positions: { opening: 0, middle: 0, closing: 0 }, refs: [] });
          item.occurrences++;
          if (!local[phrase]) {
            local[phrase] = true;
            item.ayahs[r.surah + ':' + r.ayah] = true;
            item.surahs[r.surah] = true;
            item.positions[position]++;
            if (item.refs.length < 40) item.refs.push({ ref: r.surah + ':' + r.ayah, surah: r.surah, ayah: r.ayah, position: position, relativePosition: Math.round(relative * 10000) / 10000 });
          }
        }
      }
    });
    var candidates = Object.keys(map).map(function (key) {
      var x = map[key];
      return { phrase: x.phrase, occurrences: x.occurrences, ayahCount: Object.keys(x.ayahs).length,
        surahCount: Object.keys(x.surahs).length, positionCounts: x.positions, sampleRefs: x.refs };
    }).filter(function (x) { return x.ayahCount >= minAyahs && x.surahCount >= minSurahs; })
      .sort(function (a, b) { return b.surahCount - a.surahCount || b.ayahCount - a.ayahCount || b.occurrences - a.occurrences || a.phrase.localeCompare(b.phrase); })
      .slice(0, limit);
    return { algorithm: ALGORITHM, unit: 'ayah-position-within-surah', edgeRatio: edgeRatio,
      minAyahs: minAyahs, minSurahs: minSurahs, candidateCount: candidates.length, candidates: candidates,
      note: 'التصنيف افتتاح/وسط/ختام وصفي مبني على موضع الآية النسبي داخل السورة وبحدود edgeRatio المعلنة. تكرار العبارة أو توزعها لا يثبت بنية حلقية أو تناظراً أو وحدة موضوعية؛ يلزم تعريف تقسيم مستقل واختبار شواهد مخالفة.' };
  }
  // Stable, bounded filtering for the interactive word and phrase tables.
  function filterRanked(items, options) {
    options = options || {};
    var query = normalize(options.query || '');
    var minAyahs = Math.max(0, Math.min(6236, Number(options.minAyahs) || 0));
    var minSurahs = Math.max(0, Math.min(114, Number(options.minSurahs) || 0));
    var sortBy = ['occurrences', 'ayahs', 'surahs', 'alphabetical'].indexOf(options.sortBy) >= 0 ? options.sortBy : 'occurrences';
    var limit = Math.max(1, Math.min(100, Number(options.limit) || 25));
    var filtered = (Array.isArray(items) ? items : []).filter(function (item) {
      var label = String(item.term != null ? item.term : item.phrase != null ? item.phrase : '');
      return (!query || normalize(label).indexOf(query) >= 0) &&
        Number(item.ayahCount || 0) >= minAyahs && Number(item.surahCount || 0) >= minSurahs;
    }).slice();
    filtered.sort(function (a, b) {
      var key = sortBy === 'ayahs' ? 'ayahCount' : sortBy === 'surahs' ? 'surahCount' : 'occurrences';
      if (sortBy === 'alphabetical') {
        var al = String(a.term != null ? a.term : a.phrase || '');
        var bl = String(b.term != null ? b.term : b.phrase || '');
        return al < bl ? -1 : al > bl ? 1 : 0;
      }
      return Number(b[key] || 0) - Number(a[key] || 0) ||
        Number(b.occurrences || 0) - Number(a.occurrences || 0) ||
        (String(a.term != null ? a.term : a.phrase || '') < String(b.term != null ? b.term : b.phrase || '') ? -1 : String(a.term != null ? a.term : a.phrase || '') > String(b.term != null ? b.term : b.phrase || '') ? 1 : 0);
    });
    return { total: filtered.length, rows: filtered.slice(0, limit), truncated: filtered.length > limit,
      filters: { query: query, minAyahs: minAyahs, minSurahs: minSurahs, sortBy: sortBy, limit: limit } };
  }
  function analyze(corpus, options) {
    var check = validate(corpus);
    if (!check.ok) return { ok: false, validation: check, note: 'استورد مصحفاً صالحاً أولاً.' };
    return { ok: true, algorithm: ALGORITHM, summary: summary(corpus), topWords: topWords(corpus, options), repeatedPhrases: repeatedPhrases(corpus, options), surahProfiles: surahProfiles(corpus) };
  }
  return { ALGORITHM: ALGORITHM, NORMALIZATION: NORMALIZATION, normalize: normalize, tokenize: tokenize, validate: validate, summary: summary, topWords: topWords, searchTerm: searchTerm, distribution: distribution, repeatedPhrases: repeatedPhrases, surahProfiles: surahProfiles, termRelations: termRelations, structuralPatterns: structuralPatterns, filterRanked: filterRanked, analyze: analyze };
}));
