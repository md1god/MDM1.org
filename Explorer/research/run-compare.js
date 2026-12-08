/* Compare two recorded discovery runs (memory entries). Pure, no DOM/network. Output describes textual overlap only; it never says which run is "true". */
(function (root, factory) { var api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.MufassirRunCompare = api; }(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function norm(s) {
    return String(s == null ? '' : s).replace(/[ً-ٰٟـ]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .toLowerCase().replace(/[^ء-يa-z0-9\s]/g, ' ').split(/\s+/).filter(function (w) { return w.length > 1; });
  }
  function jaccard(a, b) {
    // Null-prototype sets: a token such as "constructor" must not look present
    // through Object.prototype.
    var A = Object.create(null), B = Object.create(null), i, inter = 0, uni = 0, k;
    for (i = 0; i < a.length; i++) A[a[i]] = 1; for (i = 0; i < b.length; i++) B[b[i]] = 1;
    for (k in A) { uni++; if (B[k]) inter++; } for (k in B) if (!A[k]) uni++;
    return uni ? inter / uni : 0;
  }
  function claimsOf(e) { return (e && Array.isArray(e.claims) ? e.claims : []).map(function (c) { return { text: String(c.text || ''), tokens: norm(c.text), refs: (c.ayahRefs || []).slice(), status: c.status || '', family: c.family || '' }; }); }
  function setDiff(a, b) { var s = Object.create(null); b.forEach(function (x) { s[x] = 1; }); return a.filter(function (x) { return !s[x]; }); }
  function compare(a, b, opts) {
    var threshold = (opts && opts.threshold) || 0.5, ca = claimsOf(a), cb = claimsOf(b), usedB = {}, shared = [], onlyA = [];
    ca.forEach(function (x) {
      var best = -1, score = 0;
      cb.forEach(function (y, j) { if (usedB[j]) return; var s = jaccard(x.tokens, y.tokens); if (s > score) { score = s; best = j; } });
      if (best >= 0 && score >= threshold) { usedB[best] = 1; var y = cb[best]; shared.push({ a: x.text, b: y.text, similarity: Math.round(score * 100) / 100, statusChanged: x.status !== y.status ? { from: x.status, to: y.status } : null, refsOnlyInA: setDiff(x.refs, y.refs), refsOnlyInB: setDiff(y.refs, x.refs) }); }
      else onlyA.push(x.text);
    });
    var onlyB = cb.filter(function (_, j) { return !usedB[j]; }).map(function (y) { return y.text; });
    var fa = (a && a.modelFamilies || []).map(function (f) { return f.family || f; }), fb = (b && b.modelFamilies || []).map(function (f) { return f.family || f; });
    return {
      sameQuestion: norm(a && a.question).join(' ') === norm(b && b.question).join(' '),
      shared: shared, onlyInA: onlyA, onlyInB: onlyB,
      families: { onlyInA: setDiff(fa, fb), onlyInB: setDiff(fb, fa) },
      nextTests: { onlyInA: setDiff((a && a.nextTests) || [], (b && b.nextTests) || []), onlyInB: setDiff((b && b.nextTests) || [], (a && a.nextTests) || []) },
      note: 'مقارنة نصية بين سجلّين؛ التشابه لا يعني الصحة والاختلاف لا يعني الخطأ.'
    };
  }
  function toMarkdown(a, b, r) {
    var L = function (x) { return String(x || '').replace(/\s+/g, ' ').trim(); }, o = '# مقارنة بين بحثين\n\n- أ: ' + L(a && a.question) + ' (' + L((a && a.created || '').slice(0, 10)) + ')\n- ب: ' + L(b && b.question) + ' (' + L((b && b.created || '').slice(0, 10)) + ')\n- ' + (r.sameQuestion ? 'السؤال نفسه' : 'السؤالان مختلفان') + '\n\n> ' + r.note + '\n';
    o += '\n## ادعاءات مشتركة (' + r.shared.length + ')\n' + (r.shared.map(function (s) { return '- ' + L(s.a) + ' ↔ ' + L(s.b) + ' [' + s.similarity + ']' + (s.statusChanged ? ' — الحالة: ' + L(s.statusChanged.from) + ' → ' + L(s.statusChanged.to) : '') + (s.refsOnlyInA.length || s.refsOnlyInB.length ? ' — آيات تختلف' : ''); }).join('\n') || '_لا شيء_');
    o += '\n\n## في أ فقط (' + r.onlyInA.length + ')\n' + (r.onlyInA.map(function (x) { return '- ' + L(x); }).join('\n') || '_لا شيء_');
    o += '\n\n## في ب فقط (' + r.onlyInB.length + ')\n' + (r.onlyInB.map(function (x) { return '- ' + L(x); }).join('\n') || '_لا شيء_') + '\n';
    return o;
  }
  return { compare: compare, toMarkdown: toMarkdown, norm: norm };
}));
