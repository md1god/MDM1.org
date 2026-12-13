/* Markdown export of a Discovery run. Pure function: no DOM, no network. Everything here is a hypothesis record, never evidence. */
(function (root, factory) { var api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.MufassirDiscoveryReport = api; }(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var INFERENCE = {
    'insufficient-derivation': 'استدلال غير مكتمل', 'non-deductive-inference-not-proof': 'استدلال غير استنباطي — ليس برهاناً',
    'invalid-formal-inference': 'اشتقاق منطقي غير صحيح', 'formal-scheme-valid-source-semantics-unverified': 'مخطط صحيح شكلياً — الدلالة لم تُتحقق',
    'traceable-deduction-needs-formal-review': 'قابل للتتبع — يحتاج مراجعة صورية'
  };
  function t(x, n) { return String(x == null ? '' : x).replace(/\r/g, '').trim().slice(0, n || 4000); }
  function line(x) { return t(x, 1800).replace(/\n+/g, ' '); }
  function claimMd(c) {
    var o = '- **' + line(c.text) + '**' + (c.kind ? ' _(' + line(c.kind) + ')_' : '');
    if (c.ayahRefs && c.ayahRefs.length) o += '\n  - الآيات: ' + c.ayahRefs.map(line).join('، ');
    if (c.evidenceIds && c.evidenceIds.length) o += '\n  - الأدلة: ' + c.evidenceIds.map(line).join('، ');
    if (c.checkResults && c.checkResults.length) { var CTm = (typeof self !== 'undefined' && self.MufassirCorpusTools) || (typeof require === 'function' ? require('./corpus-tools.js') : null); if (CTm) o += c.checkResults.map(function (x) { return '\n  - فحص النص: ' + line(CTm.describe(x)); }).join(''); }
    if (c.why || c.rationale) o += '\n  - التعليل: ' + line(c.why || c.rationale);
    if (c.independentFamilies) o += '\n  - تقارب مستقل: ' + c.independentFamilies + ' عائلة نموذج أخرى (مؤشر استكشافي، ليس برهاناً)';
    if (c.novelty === 'repeats-prior-memory') o += '\n  - الجِدّة: يكرر ذاكرة بحث سابقة (ليست دليلاً)';
    else if (c.novelty === 'new-relative-to-prior-memory') o += '\n  - الجِدّة: لا يكرر ذاكرة البحث السابقة';
    if (c.inferenceAudit && c.inferenceAudit.status) {
      var a = c.inferenceAudit;
      o += '\n  - فحص الاستدلال: ' + (INFERENCE[a.status] || a.status) + (a.totalPremises ? ' (المقدمات المسندة ' + a.groundedPremises + '/' + a.totalPremises + ')' : '') + ' — ليس برهاناً';
    }
    if (c.gateReasons && c.gateReasons.length) {
      o += '\n  - بوابة الإثبات: خُفّضت الحالة لأن: ' + c.gateReasons.map(line).join('؛ ');
    } else if (c.proof) {
      o += '\n  - بوابة الإثبات: ' + (c.status === 'well_supported'
        ? 'مستوفاة (اشتقاق مؤرّض'+(c.proof.formalValid ? ' صورياً' : '')+'، تأييد مدقق الأدلة، اكتملت محاولة النقض، بلا مخالفة نصية)'
        : 'فحص بنيوي مسجل — الحالة الحالية فرضية غير مثبتة ما لم تكن مدعومة جيداً') + '. الفحص البنيوي لا يثبت الدلالة.';
    }
    return o;
  }
  function list(title, arr) { return arr && arr.length ? '\n**' + title + '**\n' + arr.map(function (x) { return '- ' + line(x); }).join('\n') + '\n' : ''; }
  function review(title, r) {
    if (!r) return '';
    var o = '\n### ' + title + ' (' + line(r.status || '') + (r.family ? ' · ' + line(r.family) : '') + ')\n';
    o += (r.findings || []).length ? r.findings.map(function (f) { return '- ' + line(f.text) + (f.disposition ? ' [' + line(f.disposition) + ']' : ''); }).join('\n') + '\n' : '_لا ملاحظات مقبولة._\n';
    return o + list('الفجوات', r.gaps);
  }
  function build(question, r, opts) {
    opts = opts || {}; r = r || {};
    var date = opts.date || new Date().toISOString().slice(0, 10);
    var o = '# تقرير الاكتشاف المستقل\n\n- السؤال: ' + line(question) + '\n- التاريخ: ' + date + '\n- الحالة: ' + line(r.status || '') + '\n';
    o += '\n> ' + (r.epistemicNote ? line(r.epistemicNote) : 'مخرجات النماذج فرضيات للفحص، وليست أدلة. لا يوجد تصويت بالأغلبية.') + '\n';
    if (r.status === 'not_run') return o + '\n' + line(r.note || '') + '\n';
    if ((r.modelFamilies || []).length) o += '\n## النماذج\n' + r.modelFamilies.map(function (f) { return '- ' + line(f.family) + ' (' + line(f.model) + ')'; }).join('\n') + '\n';
    if ((r.roleWarnings || []).length) o += list('تحذيرات الأدوار', r.roleWarnings);
    o += '\n## المحللون المستقلون\n';
    (r.analyses || []).forEach(function (a) {
      o += '\n### ' + line(a.id) + ' · ' + line(a.family) + (a.model ? ' · ' + line(a.model) : '') + ' (' + line(a.status || 'ok') + ')\n';
      if (a.error) o += '\n⚠️ ' + line(a.error) + '\n';
      o += (a.claims || []).length ? a.claims.map(claimMd).join('\n') + '\n' : '_لا ادعاءات مقبولة._\n';
      if ((a.rejected || []).length) o += '\n_رُفض ' + a.rejected.length + ' ادعاء لعدم صحة المرجع أو غياب الإسناد._\n';
    });
    if (r.convergence && r.convergence.totalClaims) o += '\n## تقارب الفرضيات\n\n- ادعاءات: ' + r.convergence.totalClaims + ' · متقاربة بين عائلات مستقلة: ' + r.convergence.replicatedClaims + ' · أقصى عائلات مؤيدة لادعاء: ' + r.convergence.maxIndependentFamilies + '\n- ملاحظة: ' + line(r.convergence.note) + '\n';
    o += '\n## المراجعة' + review('مدقق الأدلة', r.verification) + review('المراجع المعارض', r.adversarial);
    var s = r.synthesis || {};
    o += '\n## التركيب (' + line(s.status || '') + (s.family ? ' · ' + line(s.family) : '') + ')\n';
    if (s.overview) o += '\n' + t(s.overview, 4000) + '\n\n';
    o += (s.claims || []).length ? s.claims.map(claimMd).join('\n') + '\n' : '_لا ادعاءات مركّبة مقبولة._\n';
    o += list('خلافات بقيت', s.disagreements) + list('اختبارات مقترحة', s.nextTests) + list('حدود', s.limitations);
    var CM = (typeof self !== 'undefined' && self.MufassirConstraintMatcher) || (typeof require === 'function' ? require('./constraint-matcher.js') : null);
    if (r.constraintMatching && CM) o += CM.toMarkdown(r.constraintMatching);
    if ((opts.externalNotes || []).length) o += '\n## المصادر الخارجية (غير موثّقة)\n' + opts.externalNotes.map(function (x) { return '- ' + line(x); }).join('\n') + '\n';
    return o;
  }
  return { build: build };
}));
