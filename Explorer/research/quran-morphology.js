/* Explorer MAQAM adapter — local CSV alignment, source-labelled morphology. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirQuranMorphology = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = 'maqam-csv-adapter-v1';
  var REQUIRED = ['surah_index','verse_index','word_index','tanzil_imlaay','tanzil_uthmani','lex','stemgloss','pos','root','stem'];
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
      item._row = index + 2; return item;
    });
  }
  function normalize(value) {
    return String(value == null ? '' : value).normalize('NFC')
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا')
      .replace(/[ىی]/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().trim();
  }
  function align(corpus, csvText) {
    if (!corpus || !Array.isArray(corpus.surahs)) throw new Error('استورد المصحف المحلي أولاً.');
    var records = parseCSV(csvText), grouped = Object.create(null), seenRows = 0;
    records.forEach(function (r) {
      var s = Number(r.surah_index), a = Number(r.verse_index), w = Number(r.word_index);
      if (!Number.isInteger(s) || !Number.isInteger(a) || !Number.isInteger(w) || s < 1 || a < 1 || w < 1) return;
      var key = s + ':' + a; (grouped[key] || (grouped[key] = [])).push(r); seenRows++;
    });
    Object.keys(grouped).forEach(function (key) { grouped[key].sort(function (a,b) { return Number(a.word_index)-Number(b.word_index); }); });
    var matched = [], mismatches = [], corpusAyahs = 0, matchedWords = 0, candidateWords = 0;
    corpus.surahs.forEach(function (surah) {
      (surah.ayahs || []).forEach(function (ayah) {
        corpusAyahs++;
        var key = Number(surah.number) + ':' + Number(ayah.number), entries = grouped[key] || [];
        var tokens = String(ayah.text || '').normalize('NFC').replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '').split(/\s+/).filter(Boolean);
        var imlaay = entries.map(function (r) { return normalize(r.tanzil_imlaay); });
        var uthmani = entries.map(function (r) { return normalize(r.tanzil_uthmani); });
        var sourceTokens = tokens.map(normalize);
        var same = function (a,b) { return a.length === b.length && a.every(function (v,i) { return v && v === b[i]; }); };
        var matchedScript = same(sourceTokens, imlaay) ? 'imlaay' : same(sourceTokens, uthmani) ? 'uthmani' : null;
        candidateWords += entries.length;
        if (matchedScript) {
          matchedWords += entries.length;
          matched.push({ surah:Number(surah.number), ayah:Number(ayah.number), script:matchedScript,
            words:entries.map(function (r) { return { wordIndex:Number(r.word_index),
              text:matchedScript === 'imlaay' ? r.tanzil_imlaay : r.tanzil_uthmani,
              lex:r.lex, gloss:r.stemgloss, pos:r.pos, root:r.root, stem:r.stem,
              features:{ prc3:r.prc3, prc2:r.prc2, prc1:r.prc1, prc0:r.prc0, per:r.per, asp:r.asp, vox:r.vox,
                mod:r.mod, form_gen:r.form_gen, gen:r.gen, form_num:r.form_num, num:r.num, stt:r.stt, cas:r.cas, enc0:r.enc0, enc1:r.enc1 } }; }) });
        } else if (entries.length && mismatches.length < 100) mismatches.push({ ref:key, corpusTokens:sourceTokens, maqamImlaay:imlaay, maqamUthmani:uthmani });
      });
    });
    var matchedSurahs = Object.create(null);
    matched.forEach(function (v) { matchedSurahs[v.surah] = true; });
    return { adapter:VERSION, source:{ name:'MAQAM Quranic Arabic Morphological Corpus',
      repository:'https://github.com/CAMeL-Lab/MAQAM-Quranic-Corpus', dataset:'data/MAQAM Dataset.csv',
      license:'CC BY 4.0', paper:'https://aclanthology.org/2026.arabicnlp-main.11/' },
      stats:{ datasetRows:seenRows, corpusAyahs:corpusAyahs, matchedAyahs:matched.length,
        matchedSurahs:Object.keys(matchedSurahs).length, matchedWords:matchedWords,
        candidateWords:candidateWords, unmatchedAyahs:Math.max(0,corpusAyahs-matched.length) },
      coverage:corpusAyahs ? Math.round(matched.length/corpusAyahs*10000)/100 : 0,
      matched:matched, mismatches:mismatches,
      note:'المطابقة حرفية بعد تطبيع معلن ومقارنة تسلسل الكلمات داخل الآية؛ الآيات غير المطابقة مستبعدة ولا تُخمّن محاذاتها. الجذر والصيغة من MAQAM وليسا تفسيراً للمعنى، وقد توجد بدائل تحليلية.' };
  }
  return { VERSION:VERSION, REQUIRED:REQUIRED, parseCSV:parseCSV, align:align };
}));
