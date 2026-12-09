/* Explorer — the disconnected letters (al-muqatta'at): a statistical lab, not an interpreter.
 * Question tested: do the letters that open a surah occur in that surah more than chance would give?
 * Method: enrichment = (rate of the surah's opening letters inside the surah) / (their rate in the whole text).
 * pSurah (primary): share of all 114 surahs whose enrichment for the SAME letters is at least as high (is this surah unusual in its own letters?).
 * pSet (secondary): share of random letter sets of the same size that reach that enrichment in this surah (seeded Monte Carlo; for a
 * single letter it cannot go below 1/28). Holm correction over the 29 surahs is applied to pSurah.
 * Result = a hypothesis with its null model. It never assigns a meaning to any letter. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirMuqattaat = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* hija'i order, same as resonance.js: number = position 1..28 (alef/hamza share 1) */
  var LETTERS = ['ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];
  var ALIAS = { 'أ': 'ء', 'إ': 'ء', 'آ': 'ء', 'ؤ': 'ء', 'ئ': 'ء', 'ٱ': 'ء', 'ا': 'ء', 'ة': 'ه', 'ى': 'ي' };
  /* opening letters per surah (standard reading of the opening verses; alef written as ا) */
  var OPENINGS = { 2: 'الم', 3: 'الم', 7: 'المص', 10: 'الر', 11: 'الر', 12: 'الر', 13: 'المر', 14: 'الر', 15: 'الر', 19: 'كهيعص', 20: 'طه', 26: 'طسم', 27: 'طس', 28: 'طسم', 29: 'الم', 30: 'الم', 31: 'الم', 32: 'الم', 36: 'يس', 38: 'ص', 40: 'حم', 41: 'حم', 42: 'حمعسق', 43: 'حم', 44: 'حم', 45: 'حم', 46: 'حم', 50: 'ق', 68: 'ن' };
  function toIndex(ch) { var c = ALIAS[ch] || ch; return LETTERS.indexOf(c); }
  function countLetters(text) {
    var v = new Array(28).fill(0), clean = String(text == null ? '' : text).replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, '');
    for (var i = 0; i < clean.length; i++) { var k = toIndex(clean[i]); if (k >= 0) v[k]++; }
    return v;
  }
  function openingSet(surah) {
    var s = OPENINGS[surah]; if (!s) return null;
    var set = []; for (var i = 0; i < s.length; i++) { var k = toIndex(s[i]); if (k >= 0 && set.indexOf(k) < 0) set.push(k); }
    return set;
  }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function sum(v, idx) { var s = 0; for (var i = 0; i < idx.length; i++) s += v[idx[i]]; return s; }
  function randomSet(rand, size) { var pool = []; for (var i = 0; i < 28; i++) pool.push(i); var out = []; for (var k = 0; k < size; k++) { var j = k + Math.floor(rand() * (28 - k)); var t = pool[k]; pool[k] = pool[j]; pool[j] = t; out.push(pool[k]); } return out; }
  /* corpus: { surahs: [ { ayahs: [ { text } ] } ] } indexed so that surahs[n-1] is surah n */
  function analyze(corpus, options) {
    options = options || {};
    var draws = options.draws || 4000, seed = options.seed == null ? 20261209 : options.seed;
    var surahs = corpus && corpus.surahs ? corpus.surahs : [];
    if (surahs.length < 114) return { ok: false, error: 'corpus-incomplete', surahCount: surahs.length };
    var per = surahs.map(function (s) { return countLetters((s.ayahs || []).map(function (a) { return a.text; }).join(' ')); });
    var total = new Array(28).fill(0); per.forEach(function (v) { for (var i = 0; i < 28; i++) total[i] += v[i]; });
    var all = sum(total, LETTERS.map(function (_, i) { return i; })), rand = mulberry32(seed), rows = [];
    Object.keys(OPENINGS).map(Number).forEach(function (n) {
      var v = per[n - 1], set = openingSet(n), len = sum(v, LETTERS.map(function (_, i) { return i; }));
      if (!len || !all) return;
      function enrich(ids) { var base = sum(total, ids) / all; return base ? (sum(v, ids) / len) / base : 0; }
      var obs = enrich(set), ge = 0, gs = 0, baseSet = sum(total, set) / all;
      for (var d = 0; d < draws; d++) if (enrich(randomSet(rand, set.length)) >= obs) ge++;
      per.forEach(function (pv) { var l2 = sum(pv, LETTERS.map(function (_, i) { return i; })); if (l2 && baseSet && (sum(pv, set) / l2) / baseSet >= obs - 1e-12) gs++; });
      rows.push({ surah: n, opening: OPENINGS[n], letters: set.map(function (i) { return LETTERS[i]; }), numbers: set.map(function (i) { return i + 1; }), size: set.length, letterCount: len, observedRate: sum(v, set) / len, baselineRate: sum(total, set) / all, enrichment: obs, pSet: (ge + 1) / (draws + 1), p: Math.max(1, gs) / per.length });
    });
    /* Holm correction over the 29 surahs */
    var order = rows.slice().sort(function (a, b) { return a.p - b.p; }), m = rows.length, run = 0;
    order.forEach(function (r, i) { run = Math.max(run, Math.min(1, r.p * (m - i))); r.pAdj = run; });
    var nominal = rows.filter(function (r) { return r.p < 0.05; }).length;
    return { ok: true, draws: draws, seed: seed, surahsTested: m, nominalSignificant: nominal, expectedByChance: Math.round(m * 0.05 * 10) / 10, significantAfterCorrection: rows.filter(function (r) { return r.pAdj < 0.05; }).length,
      rows: rows.sort(function (a, b) { return a.surah - b.surah; }),
      caveats: ['اختبار إحصائي فقط: لا يعطي أي حرف معنى.', 'الحروف الشائعة (ا ل م) تُعدَّل نسبتها بنسبتها في القرآن كله.', 'نتيجة ضعيفة لا تنفي وجود حكمة، ونتيجة قوية لا تثبت تفسيراً بعينه.', 'نموذج العدم: مجموعات حروف عشوائية بنفس الحجم؛ قد توجد فروق أسلوبية بين السور تفسّر الارتفاع.'] };
  }
  return { LETTERS: LETTERS, OPENINGS: OPENINGS, countLetters: countLetters, openingSet: openingSet, analyze: analyze };
}));
