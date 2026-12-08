/* Deterministic Quran-text checks for analyst claims. A claim may carry machine-checkable statements ("checks");
 * the app evaluates them directly against the imported corpus, so counts/co-occurrence are facts of the text, not model assertions.
 * What a check proves is only what it measures (string/word occurrence in the supplied text) — never the meaning drawn from it. */
(function (root, factory) { var api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.MufassirCorpusTools = api; }(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TYPES = { count: 1, cooccur: 1, exists: 1 };
  function norm(text) {
    return String(text == null ? '' : text).normalize('NFC')
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ﻿]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا')
      .replace(/[ىی]/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function words(s) { return norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean); }
  function rows(corpus) {
    if (!corpus) return [];
    if (corpus.__rows) return corpus.__rows;
    var out = [];
    (corpus.surahs || []).forEach(function (s) {
      (s.ayahs || []).forEach(function (a) { out.push({ ref: s.number + ':' + a.number, surah: s.number, text: a.text, norm: norm(a.text), words: words(a.text) }); });
    });
    try { Object.defineProperty(corpus, '__rows', { value: out, enumerable: false }); } catch (e) {}
    return out;
  }
  function scoped(corpus, scope) {
    var r = rows(corpus); if (!scope || !scope.surah) return r;
    return r.filter(function (x) { return x.surah === Number(scope.surah); });
  }
  /* term: single word or a phrase (matched as consecutive words) in 'word' mode; plain substring in 'substring' mode. */
  function occurrences(row, term, mode) {
    var t = norm(term); if (!t) return 0;
    if (mode === 'substring') { var n = 0, i = row.norm.indexOf(t); while (i >= 0) { n++; i = row.norm.indexOf(t, i + t.length); } return n; }
    var tw = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean), c = 0, w = row.words;
    for (var i2 = 0; i2 + tw.length <= w.length; i2++) { var ok = true; for (var j = 0; j < tw.length; j++) if (w[i2 + j] !== tw[j]) { ok = false; break; } if (ok) c++; }
    return c;
  }
  function validateCheck(c) {
    if (!c || typeof c !== 'object' || !TYPES[c.type]) return null;
    var mode = c.mode === 'substring' ? 'substring' : 'word', scope = c.scope && Number(c.scope.surah) >= 1 && Number(c.scope.surah) <= 114 ? { surah: Number(c.scope.surah) } : null;
    var expected = Number.isFinite(Number(c.expected)) && c.expected !== null && c.expected !== '' ? Number(c.expected) : null;
    if (c.type === 'count') { var term = String(c.term || '').trim().slice(0, 80); return term ? { type: 'count', term: term, mode: mode, scope: scope, expected: expected } : null; }
    if (c.type === 'cooccur') {
      var terms = (Array.isArray(c.terms) ? c.terms : []).map(function (x) { return String(x || '').trim().slice(0, 80); }).filter(Boolean).slice(0, 4);
      return terms.length >= 2 ? { type: 'cooccur', terms: terms, mode: mode, scope: scope, unit: c.unit === 'surah' ? 'surah' : 'ayah', expected: expected } : null;
    }
    var ref = String(c.ayahRef || '').trim(), t2 = String(c.term || '').trim().slice(0, 80);
    return /^\d{1,3}:\d{1,3}$/.test(ref) && t2 ? { type: 'exists', term: t2, mode: mode, ayahRef: ref } : null;
  }
  function run(corpus, check) {
    var c = validateCheck(check); if (!c) return { status: 'invalid', note: 'فحص غير صالح' };
    if (!rows(corpus).length) return { check: c, status: 'no-corpus', note: 'لا مصحف مستورد للفحص' };
    var base = scoped(corpus, c.scope), actual, refs = [];
    if (c.type === 'count') {
      actual = 0; base.forEach(function (r) { var n = occurrences(r, c.term, c.mode); if (n) { actual += n; if (refs.length < 30) refs.push(r.ref); } });
    } else if (c.type === 'exists') {
      var row = rows(corpus).filter(function (r) { return r.ref === c.ayahRef; })[0]; actual = row ? occurrences(row, c.term, c.mode) : 0; if (actual) refs.push(c.ayahRef);
      return { check: c, status: actual ? 'confirmed' : 'contradicted', actual: actual, refs: refs };
    } else {
      var groups = {}; base.forEach(function (r) { var k = c.unit === 'surah' ? String(r.surah) : r.ref; var g = groups[k] || (groups[k] = { hits: c.terms.map(function () { return 0; }), first: r.ref }); c.terms.forEach(function (t, i) { g.hits[i] += occurrences(r, t, c.mode); }); });
      actual = 0; Object.keys(groups).forEach(function (k) { if (groups[k].hits.every(function (n) { return n > 0; })) { actual++; if (refs.length < 30) refs.push(c.unit === 'surah' ? 'سورة ' + k : k); } });
    }
    var status = c.expected == null ? 'measured' : (actual === c.expected ? 'confirmed' : 'contradicted');
    return { check: c, status: status, actual: actual, refs: refs, note: 'يقيس ورود النص فقط؛ لا يثبت معنى ولا دلالة.' };
  }
  /* Annotate every accepted claim in `analyses` with checkResults (max 5 checks per claim). */
  function runChecks(corpus, analyses, opts) {
    var budget = (opts && opts.maxChecks) || 60, memo = {};
    (analyses || []).forEach(function (a) { (a.claims || []).forEach(function (cl) {
      var list = Array.isArray(cl.checks) ? cl.checks.slice(0, 5) : []; if (!list.length) return;
      cl.checkResults = list.map(function (c) {
        var key = JSON.stringify(c); if (memo[key]) return memo[key];
        if (budget <= 0) return { check: validateCheck(c), status: 'skipped', note: 'تجاوز حد الفحوص في التشغيل الواحد (' + ((opts && opts.maxChecks) || 60) + ') ولم يُنفّذ هذا الفحص.' };
        budget--; return (memo[key] = run(corpus, c));
      });
    }); });
  }
  function sanitizeChecks(list) { return (Array.isArray(list) ? list : []).slice(0, 5).map(validateCheck).filter(Boolean); }
  var LABEL = { skipped: 'لم يُنفّذ', confirmed: 'مطابق', contradicted: 'مخالف للنص', measured: 'قياس', 'no-corpus': 'لا مصحف', invalid: 'غير صالح' };
  function describe(res) {
    if (!res || !res.check) return (LABEL[res && res.status] || 'فحص') + (res && res.note ? ': ' + res.note : '');
    var c = res.check, what = c.type === 'count' ? 'عدد «' + c.term + '»' : c.type === 'cooccur' ? 'اقتران ' + c.terms.map(function (t) { return '«' + t + '»'; }).join(' + ') + ' في ' + (c.unit === 'surah' ? 'السورة' : 'الآية') : '«' + c.term + '» في ' + c.ayahRef;
    return (LABEL[res.status] || res.status) + ' — ' + what + (c.scope ? ' (سورة ' + c.scope.surah + ')' : '') + ': الفعلي ' + res.actual + (c.expected != null ? '، المدّعى ' + c.expected : '') + ((res.refs || []).length ? ' [' + res.refs.slice(0, 8).join('، ') + ((res.refs || []).length > 8 ? '…' : '') + ']' : '');
  }
  var PROMPT_NOTE = 'يمكنك إرفاق "checks" لأي ادعاء يتضمن عدّاً أو اقتراناً نصياً حتى يتحقق التطبيق منه آلياً في المصحف: {"type":"count","term":"كلمة","mode":"word|substring","expected":عدد_اختياري,"scope":{"surah":2}} أو {"type":"cooccur","terms":["أ","ب"],"unit":"ayah|surah"} أو {"type":"exists","term":"كلمة","ayahRef":"2:255"}. لا تذكر عدداً من ذاكرتك على أنه حقيقة: ضعه في expected ليُفحص.';
  return { norm: norm, validateCheck: validateCheck, sanitizeChecks: sanitizeChecks, describe: describe, run: run, runChecks: runChecks, PROMPT_NOTE: PROMPT_NOTE };
}));
