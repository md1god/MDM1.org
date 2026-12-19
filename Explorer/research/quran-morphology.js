/* Explorer MAQAM adapter — local CSV alignment, source-labelled morphology and coverage audit. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirQuranMorphology = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = 'maqam-csv-adapter-v3';
  var REQUIRED = ['surah_index','verse_index','word_index','tanzil_imlaay','tanzil_uthmani','lex','stemgloss','pos','root','stem'];
  var MISMATCH_SAMPLE_LIMIT = 100;

  function parseCSV(input) {
    var text = String(input || '').replace(/^\uFEFF/, '');
    var rows = [], row = [], field = '', quoted = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
        else field += ch;
      } else if (ch === '"' && field.length === 0) quoted = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(function (v) { return v !== ''; })) rows.push(row);
        row = [];
      } else field += ch;
    }
    if (quoted) throw new Error('ملف CSV يحتوي على حقل مقتبس غير مكتمل.');
    if (field.length || row.length) { row.push(field); if (row.some(function (v) { return v !== ''; })) rows.push(row); }
    if (rows.length < 2) throw new Error('ملف CSV فارغ أو بلا سجلات بيانات.');
    var headers = rows.shift().map(function (v) { return v.trim(); });
    var missing = REQUIRED.filter(function (h) { return headers.indexOf(h) < 0; });
    if (missing.length) throw new Error('أعمدة MAQAM المطلوبة غير موجودة: ' + missing.join(', '));
    return rows.map(function (values, index) {
      var item = {};
      headers.forEach(function (h, i) { item[h] = values[i] == null ? '' : values[i]; });
      item._row = index + 2;
      return item;
    });
  }

  function normalize(value) {
    return String(value == null ? '' : value).normalize('NFC')
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا')
      .replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().trim();
  }

  function align(corpus, csvText) {
    if (!corpus || !Array.isArray(corpus.surahs)) throw new Error('استورد المصحف المحلي أولاً.');
    var records = parseCSV(csvText), grouped = Object.create(null), corpusKeys = Object.create(null);
    var invalidCoordinateRows = 0, validDatasetRows = 0, duplicateWordRows = 0;
    records.forEach(function (r) {
      var s = Number(r.surah_index), a = Number(r.verse_index), w = Number(r.word_index);
      if (!Number.isInteger(s) || !Number.isInteger(a) || !Number.isInteger(w) || s < 1 || a < 1 || w < 1) {
        invalidCoordinateRows++;
        return;
      }
      var key = s + ':' + a;
      (grouped[key] || (grouped[key] = [])).push(r);
      validDatasetRows++;
    });
    Object.keys(grouped).forEach(function (key) {
      grouped[key].sort(function (a, b) { return Number(a.word_index) - Number(b.word_index) || a._row - b._row; });
      var seen = Object.create(null);
      grouped[key].forEach(function (r) {
        var index = String(Number(r.word_index));
        if (seen[index]) duplicateWordRows++;
        seen[index] = true;
      });
    });

    var matched = [], mismatchSamples = [], mismatchReasons = Object.create(null);
    var scriptStats = { imlaayAyahs: 0, uthmaniAyahs: 0, bothAyahs: 0, imlaayWords: 0, uthmaniWords: 0 };
    var corpusAyahs = 0, corpusWords = 0, matchedWords = 0, candidateWords = 0;
    var matchedSurahs = Object.create(null), surahStats = Object.create(null);
    corpus.surahs.forEach(function (surah) {
      var surahNumber = Number(surah.number);
      var current = surahStats[surahNumber] = {
        surah: surahNumber, name: String(surah.name || ''), corpusAyahs: 0, matchedAyahs: 0,
        corpusWords: 0, matchedWords: 0, coverage: 0, wordCoverage: 0
      };
      (surah.ayahs || []).forEach(function (ayah) {
        corpusAyahs++;
        current.corpusAyahs++;
        var key = surahNumber + ':' + Number(ayah.number);
        corpusKeys[key] = true;
        var entries = grouped[key] || [];
        var tokens = String(ayah.text || '').normalize('NFC')
          .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '').split(/\s+/).filter(Boolean);
        var sourceTokens = tokens.map(normalize);
        corpusWords += sourceTokens.length;
        current.corpusWords += sourceTokens.length;
        candidateWords += entries.length;

        var reason = '';
        if (!entries.length) reason = 'missing_dataset_verse';
        else {
          var seenIndices = Object.create(null), duplicate = false, contiguous = true;
          entries.forEach(function (entry, index) {
            var wordIndex = Number(entry.word_index);
            if (seenIndices[wordIndex]) duplicate = true;
            seenIndices[wordIndex] = true;
            if (wordIndex !== index + 1) contiguous = false;
          });
          if (duplicate) reason = 'duplicate_word_index';
          else if (!contiguous) reason = 'non_contiguous_word_index';
        }

        var imlaay = entries.map(function (r) { return normalize(r.tanzil_imlaay); });
        var uthmani = entries.map(function (r) { return normalize(r.tanzil_uthmani); });
        var same = function (a, b) { return a.length === b.length && a.every(function (v, i) { return v && v === b[i]; }); };
        var imlaayMatches = !reason && same(sourceTokens, imlaay);
        var uthmaniMatches = !reason && same(sourceTokens, uthmani);
        var matchedScripts = [];
        if (imlaayMatches) {
          matchedScripts.push('imlaay');
          scriptStats.imlaayAyahs++;
          scriptStats.imlaayWords += entries.length;
        }
        if (uthmaniMatches) {
          matchedScripts.push('uthmani');
          scriptStats.uthmaniAyahs++;
          scriptStats.uthmaniWords += entries.length;
        }
        if (imlaayMatches && uthmaniMatches) scriptStats.bothAyahs++;
        var matchedScript = imlaayMatches ? 'imlaay' : (uthmaniMatches ? 'uthmani' : '');
        if (!matchedScript && !reason) reason = 'token_sequence_mismatch';
        if (matchedScript) {
          matchedWords += entries.length;
          current.matchedWords += entries.length;
          current.matchedAyahs++;
          matchedSurahs[surahNumber] = true;
          matched.push({
            surah: surahNumber, ayah: Number(ayah.number), script: matchedScript, scripts: matchedScripts,
            words: entries.map(function (r) {
              return {
                wordIndex: Number(r.word_index),
                text: matchedScript === 'imlaay' ? r.tanzil_imlaay : r.tanzil_uthmani,
                lex: r.lex, gloss: r.stemgloss, pos: r.pos, root: r.root, stem: r.stem,
                sourceRow: r._row,
                features: {
                  prc3: r.prc3, prc2: r.prc2, prc1: r.prc1, prc0: r.prc0, per: r.per, asp: r.asp, vox: r.vox,
                  mod: r.mod, form_gen: r.form_gen, gen: r.gen, form_num: r.form_num, num: r.num,
                  stt: r.stt, cas: r.cas, enc0: r.enc0, enc1: r.enc1
                }
              };
            })
          });
        } else {
          mismatchReasons[reason] = (mismatchReasons[reason] || 0) + 1;
          if (mismatchSamples.length < MISMATCH_SAMPLE_LIMIT) {
            mismatchSamples.push({
              ref: key, reason: reason, corpusTokens: sourceTokens,
              maqamImlaay: imlaay, maqamUthmani: uthmani,
              sourceRows: entries.map(function (r) { return r._row; })
            });
          }
        }
      });
      current.coverage = current.corpusAyahs ? Math.round(current.matchedAyahs / current.corpusAyahs * 10000) / 100 : 0;
      current.wordCoverage = current.corpusWords ? Math.round(current.matchedWords / current.corpusWords * 10000) / 100 : 0;
    });

    var orphanDatasetRows = 0;
    Object.keys(grouped).forEach(function (key) {
      if (!corpusKeys[key]) orphanDatasetRows += grouped[key].length;
    });
    var surahCoverage = Object.keys(surahStats).map(function (key) { return surahStats[key]; }).sort(function (a, b) { return a.surah - b.surah; });
    return {
      adapter: VERSION,
      source: {
        name: 'MAQAM Quranic Arabic Morphological Corpus',
        repository: 'https://github.com/CAMeL-Lab/MAQAM-Quranic-Corpus',
        dataset: 'data/MAQAM Dataset.csv', license: 'CC BY 4.0',
        paper: 'https://aclanthology.org/2026.arabicnlp-main.11/'
      },
      stats: {
        datasetRows: records.length, validDatasetRows: validDatasetRows, invalidCoordinateRows: invalidCoordinateRows,
        orphanDatasetRows: orphanDatasetRows, duplicateWordRows: duplicateWordRows,
        corpusAyahs: corpusAyahs, matchedAyahs: matched.length,
        matchedSurahs: Object.keys(matchedSurahs).length, matchedWords: matchedWords, corpusWords: corpusWords,
        candidateWords: candidateWords, unmatchedAyahs: Math.max(0, corpusAyahs - matched.length),
        matchedImlaayAyahs: scriptStats.imlaayAyahs, matchedUthmaniAyahs: scriptStats.uthmaniAyahs,
        matchedBothScriptsAyahs: scriptStats.bothAyahs
      },
      coverage: corpusAyahs ? Math.round(matched.length / corpusAyahs * 10000) / 100 : 0,
      wordCoverage: corpusWords ? Math.round(matchedWords / corpusWords * 10000) / 100 : 0,
      scriptCoverage: {
        imlaay: { matchedAyahs: scriptStats.imlaayAyahs, coverage: corpusAyahs ? Math.round(scriptStats.imlaayAyahs / corpusAyahs * 10000) / 100 : 0, matchedWords: scriptStats.imlaayWords, wordCoverage: corpusWords ? Math.round(scriptStats.imlaayWords / corpusWords * 10000) / 100 : 0 },
        uthmani: { matchedAyahs: scriptStats.uthmaniAyahs, coverage: corpusAyahs ? Math.round(scriptStats.uthmaniAyahs / corpusAyahs * 10000) / 100 : 0, matchedWords: scriptStats.uthmaniWords, wordCoverage: corpusWords ? Math.round(scriptStats.uthmaniWords / corpusWords * 10000) / 100 : 0 },
        both: { matchedAyahs: scriptStats.bothAyahs }
      },
      mismatchReasons: mismatchReasons,
      mismatchSampleLimit: MISMATCH_SAMPLE_LIMIT,
      surahCoverage: surahCoverage,
      matched: matched,
      mismatchSamples: mismatchSamples,
      note: 'المطابقة تقارن تسلسل كلمات الآية كاملاً بعد تطبيع معلن، مع اشتراط ترقيم كلمات متصل بلا تكرار. الآيات غير المطابقة مستبعدة ولا تُخمّن محاذاتها. ملخص أسباب الاختلاف يشمل كل الحالات، بينما عينة التفاصيل محدودة بأول 100 حالة. الجذر والصيغة من MAQAM وليسا تفسيراً للمعنى، وقد توجد بدائل تحليلية.'
    };
  }


  function filterMatchedWords(matched, filters, options) {
    filters = filters || {};
    options = options || {};
    var queries = { word: normalize(filters.word), root: normalize(filters.root),
      lex: normalize(filters.lex), pos: normalize(filters.pos), stem: normalize(filters.stem) };
    var script = String(filters.script || '').trim();
    var limit = Math.max(1, Math.min(500, Math.floor(Number(options.limit) || 100)));
    var offset = Math.max(0, Math.floor(Number(options.offset) || 0));
    var filtered = [];
    (Array.isArray(matched) ? matched : []).forEach(function (verse) {
      var scripts = Array.isArray(verse.scripts) ? verse.scripts : [verse.script];
      if (script && scripts.indexOf(script) < 0) return;
      (verse.words || []).forEach(function (word) {
        var values = { word: word.text, root: word.root, lex: word.lex, pos: word.pos, stem: word.stem };
        if (Object.keys(queries).every(function (key) {
          return !queries[key] || normalize(values[key]).indexOf(queries[key]) >= 0;
        })) filtered.push({
          surah: verse.surah, ayah: verse.ayah, script: verse.script, scripts: scripts.slice(),
          wordIndex: word.wordIndex, text: word.text, root: word.root, lex: word.lex,
          pos: word.pos, stem: word.stem, sourceRow: word.sourceRow
        });
      });
    });
    return { total: filtered.length, offset: offset, limit: limit,
      truncated: offset + limit < filtered.length, rows: filtered.slice(offset, offset + limit) };
  }

  return { VERSION: VERSION, REQUIRED: REQUIRED, parseCSV: parseCSV, normalize: normalize, align: align, filterMatchedWords: filterMatchedWords };
}));
