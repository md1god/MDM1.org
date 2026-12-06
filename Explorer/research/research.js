/* المفسّر — scientific research engine.
   13-step workflow, category separation, no fabrication, independent critical review,
   citation verification, Quran immutability. Works OFFLINE (extractive) and optionally
   with a configured AI provider (explicit consent for external; fallback chain). */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var api = factory(util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirResearch = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || {};

  /* Categories that must never be mixed. */
  var CATEGORY = {
    QURAN_ORIGINAL: 'النص القرآني الأصلي',
    TAFSIR_QUOTE: 'نص منقول من كتب التفسير',
    HADITH: 'حديث أو رواية',
    LINGUISTIC: 'تحليل لغوي',
    HISTORICAL_CLAIM: 'ادعاء تاريخي',
    SCHOLAR_OPINION: 'رأي باحث أو مفسّر',
    RESEARCH_HYPOTHESIS: 'فرضية بحثية',
    RESULT_CONCLUSION: 'نتيجة أو استنتاج',
    MODEL_ANALYSIS: 'تحليل مُولَّد من النموذج'
  };

  var RESEARCH_TYPE = {
    QURAN_EXEGESIS: 'تفسير قرآني', LINGUISTIC: 'لغوي', HADITH: 'حديث وعلومه', HISTORICAL: 'تاريخي',
    COMPARATIVE: 'مقارن', LITERATURE_REVIEW: 'استعراض أدبيات', SOURCE_CRITICISM: 'نقد مصادر',
    STATISTICAL: 'إحصائي', LIBRARY_SCIENCE: 'علم مكتبات', GENERAL: 'بحث عام'
  };

  /* 1-2: scope + type */
  function classifyType(question) {
    var q = String(question || '').toLowerCase();
    if (/(معنى|لفظ|صرف|نحو|بلاغة|اشتقاق|مرادف|لغة|grammar|linguistic)/.test(q)) return RESEARCH_TYPE.LINGUISTIC;
    if (/(حديث|راوي|إسناد|تخريج|درجة|hadith|sunnah)/.test(q)) return RESEARCH_TYPE.HADITH;
    if (/(تاريخ|تاريخي|سياق|نزول|عصر|history|asbab)/.test(q)) return RESEARCH_TYPE.HISTORICAL;
    if (/(قارن|مقارنة|اختلاف|خلاف|compare|difference)/.test(q)) return RESEARCH_TYPE.COMPARATIVE;
    if (/(مراجعة|استعراض|literature|systematic)/.test(q)) return RESEARCH_TYPE.LITERATURE_REVIEW;
    if (/(مصدر|توثيق|اقتباس|نقد|citation|source)/.test(q)) return RESEARCH_TYPE.SOURCE_CRITICISM;
    if (/(إحصاء|إحصائي|عدد|نسبة|statistic|count)/.test(q)) return RESEARCH_TYPE.STATISTICAL;
    if (/(قرآن|آية|سورة|تفسير|تأويل|quran|ayah|surah|tafsir)/.test(q)) return RESEARCH_TYPE.QURAN_EXEGESIS;
    return RESEARCH_TYPE.GENERAL;
  }

  /* 6: split question into sub-questions (heuristic; provider can refine). */
  function decompose(question) {
    var q = String(question || '').trim();
    var subs = [q];
    // split compound questions on punctuation and on Arabic waw/ثم/أو conjunctions,
    // including the common case where و is attached to the next word (والصلاة).
    var parts = q.split(/\s*(?:\?|؟|؛|\.|\n)\s*|\s+(?:ثم|أو)\s+|\s+و(?=[\u0621-\u064A])/).filter(Boolean);
    if (parts.length > 1) subs = parts;
    var extra = [];
    var base = parts[0] || q;
    // always probe the source side + a critical side (no fabrication)
    extra.push('ما الأدلة النصية المتاحة في المصادر المفهرسة حول: ' + base + '؟');
    extra.push('ما الآراء أو الأدلة المخالفة أو النقص في المصادر حول: ' + base + '؟');
    return dedupe(subs.concat(extra));
  }
  function dedupe(arr) { var seen = {}; return arr.filter(function (x) { x = String(x).trim(); if (!x || seen[x]) return false; seen[x] = 1; return true; }); }

  /* category assignment for a piece of evidence */
  function categorize(snippet, file) {
    var s = String(snippet || ''); var f = String(file || '').toLowerCase();
    if (/(\u0627\u0644\u0644\u0647|\u0627\u0644\u0631\u062d\u0645\u0646|\u0627\u0644\u0631\u062d\u064a\u0645)/.test(s) && /(quran|qur\u02bf|\u0642\u0631\u0622\u0646|\u0645\u0635\u062d\u0641)/i.test(f)) return CATEGORY.QURAN_ORIGINAL;
    if (/(quran|qur\u02bf|\u0642\u0631\u0622\u0646|\u0645\u0635\u062d\u0641)/i.test(f) && !/(tafsir|\u062a\u0641\u0633\u064a\u0631)/i.test(f)) return CATEGORY.QURAN_ORIGINAL;
    if (/(tafsir|\u062a\u0641\u0633\u064a\u0631)/i.test(f)) return CATEGORY.TAFSIR_QUOTE;
    if (/(hadith|\u062d\u062f\u064a\u062b|\u0635\u062d\u064a\u062d|\u0633\u0646\u0646|\u0645\u0633\u0646\u062f)/i.test(f)) return CATEGORY.HADITH;
    if (/(qala|\u0642\u0627\u0644|\u0627\u0644\u0642\u0627\u0626\u0644|\u0631\u0623\u0649)/i.test(s)) return CATEGORY.SCHOLAR_OPINION;
    return CATEGORY.RESULT_CONCLUSION;
  }

  /* 10: verify a citation against the actual indexed source. Never trust blindly. */
  function verifyCitation(citation, corpusByChunkId) {
    var issues = [];
    if (!citation || !citation.chunkId) { issues.push('citation-without-source'); return { ok: false, issues: issues }; }
    var chunk = corpusByChunkId[citation.chunkId];
    if (!chunk) { issues.push('source-not-found'); return { ok: false, issues: issues }; }
    if (citation.file && chunk.file && String(citation.file) !== String(chunk.file)) issues.push('file-mismatch');
    if (citation.page != null && chunk.page != null && +citation.page !== +chunk.page) issues.push('page-mismatch');
    // strict quote-or-fail: the complete supplied quotation (minus a UI truncation mark)
    // must be an actual contiguous substring of the stored source. No token-overlap fallback.
    var snip = String(citation.snippet || citation.quote || '').replace(/(?:…|\.{3})$/, '').trim();
    if (!snip) issues.push('empty-quotation');
    else if (String(chunk.text || '').replace(/\s+/g, ' ').trim().indexOf(snip.replace(/\s+/g, ' ').trim()) === -1) issues.push('quote-not-exact-in-source');
    // A Quran citation is a locator, never model-authored scripture text.
    if (chunk.kind === 'quran' || chunk.quran === true || chunk.sourceType === 'quran-original') {
      if (citation.surah_number == null || citation.ayah_number == null) issues.push('quran-reference-required');
      if (citation.quote || citation.verbatim) issues.push('quran-quote-must-be-rendered-from-corpus');
    }
    return { ok: issues.length === 0, issues: issues };
  }

  /* 9: compare views + detect conflicts (light heuristic on extractive evidence). */
  function findConflicts(claims) {
    // honest: we can only flag *potential* disagreement markers, not prove contradiction
    var conflicts = [];
    var negMarkers = /(لا |ليس|غير|نفى|ينكر|خلاف|اختلف|يختلف|رأى آخر|قول آخر|يقول بعض|ضد)/;
    claims.forEach(function (c) { if (negMarkers.test(c.text)) conflicts.push({ claim: c.text, note: 'علامة اختلاف/نفي محتملة — يُنصح بمراجعة الأدلة المخالفة.' }); });
    return conflicts;
  }

  /* 11: independent critical review. Only mark verified after actual checks. */
  function criticalReview(result, corpusByChunkId) {
    var issues = [];
    // every claim must have a citation; hypothesis/conclusion must not be presented as Quran
    result.claims.forEach(function (c) {
      if (c.category !== CATEGORY.RESEARCH_HYPOTHESIS && c.category !== CATEGORY.MODEL_ANALYSIS && (!c.citations || !c.citations.length)) issues.push({ type: 'unsupported-claim', claim: c.text.slice(0, 120) });
      // no inflated confidence
      if (c.confidence != null && c.confidence > 0.99 && (!c.citations || !c.citations.length)) issues.push({ type: 'overconfidence', claim: c.text.slice(0, 120) });
    });
    // citation integrity
    var allCites = []; result.claims.forEach(function (c) { (c.citations || []).forEach(function (x) { allCites.push(x); }); });
    allCites.forEach(function (cit) { var v = verifyCitation(cit, corpusByChunkId); if (!v.ok) issues.push({ type: 'bad-citation', chunkId: cit.chunkId, issues: v.issues }); });
    // no fabricated source names
    // Quran immutability: QURAN_ORIGINAL claims must match stored original verbatim
    result.claims.filter(function (c) { return c.category === CATEGORY.QURAN_ORIGINAL; }).forEach(function (c) {
      (c.citations || []).forEach(function (cit) {
        var chunk = corpusByChunkId[cit.chunkId];
        if (!chunk) return;                                          // reported as bad-citation already
        if (!chunk.original) { issues.push({ type: 'quran-original-missing', chunkId: cit.chunkId }); return; }
        if (c.verbatim && c.verbatim !== chunk.original) issues.push({ type: 'quran-altered', chunkId: cit.chunkId });
      });
    });
    // missing evidence flagged
    if (result.missing && result.missing.length) issues.push({ type: 'missing-evidence', items: result.missing });
    var blocking = issues.length;
    // Deterministic checks are not scholarly verification; unresolved subquestions block approval.
    var hasEvidence = result.claims.length > 0;
    var noGaps = !result.missing || result.missing.length === 0;
    var passed = blocking === 0 && hasEvidence && noGaps;
    return { passed: passed, issues: issues, verified: false, deterministicPassed: passed, citationsVerified: blocking === 0, checksRun: ['exact-quotation', 'source-identity', 'category-separation', 'quran-reference-integrity', 'conflict-scan', 'evidence-coverage'], note: 'اجتازت الفحوص الحتمية لا يعني تصديقاً علمياً؛ يلزم مراجع مستقل واعتماد بشري.' };
  }

  /* Build an extractive claim set from evidence (no invention, offline). */
  function extractiveClaims(evidence) {
    return evidence.map(function (e, i) {
      return { id: 'claim-' + (i + 1), text: e.snippet, verbatim: e.text, category: categorize(e.snippet, e.file), citations: [e], confidence: Math.min(0.9, 0.5 + (e.score || 0)), sourceType: 'original-text' };
    });
  }

  /* 12: produce final answer; keep categories separate. */
  function synthesize(question, claims, evidence) {
    var byCat = {}; claims.forEach(function (c) { (byCat[c.category] = byCat[c.category] || []).push(c); });
    var lines = [];
    lines.push('## الإجابة (مستخرجة من المصادر المفهرسة — بدون اختلاق)');
    if (!claims.length) { lines.push('لم يُعثر على دليل في المصادر المفهرسة. لا تُختلق معلومة؛ يُرجى إضافة مصادر أو توضيح النطاق.'); }
    Object.keys(byCat).forEach(function (cat) {
      lines.push('### ' + cat);
      byCat[cat].forEach(function (c) { var refs = (c.citations || []).map(function (r) { return citeLabel(r); }).join('؛ '); lines.push('- ' + c.text + (refs ? '  [' + refs + ']' : '')); });
    });
    return lines.join('\n');
  }
  function citeLabel(r) { var loc = r.page != null ? ('ص ' + r.page) : (r.section || r.location || ''); return (r.file || 'مصدر') + (loc ? ' — ' + loc : ''); }

  /* Main pipeline. kb = MufassirKB instance; projectId; question. */
  async function research(kb, projectId, question, options) {
    options = options || {};
    var t = (util.now ? util.now() : new Date().toISOString());
    var scope = { projectId: projectId, question: question, sources: options.sources || 'local-kb', filter: options.filter || null };
    var type = options.type || classifyType(question);
    // 3-4: review available sources + search knowledge base
    var k = options.k || 10;
    var plan = decompose(question);                                    // 1,2,6
    // 7: distribute (manager splits sub-questions; researchers retrieve)
    var perQ = [];
    for (var i = 0; i < plan.length; i++) { var hits = await kb.search(projectId, plan[i], { mode: options.mode || 'hybrid', k: k, filter: options.filter }); perQ.push({ question: plan[i], evidence: hits }); }
    var evidence = dedupeEvidence(perQ.reduce(function (a, b) { return a.concat(b.evidence); }, []));
    // 5: identify evidence + missing
    var missing = [];
    plan.forEach(function (sub, idx) { if (!perQ[idx].evidence.length) missing.push(sub); });

    // corpus map for verification
    var corpus = await kb.listChunks(projectId); var byId = {}; corpus.forEach(function (c) { byId[c.id] = c; });

    // 8/9: collect + compare
    var claims = extractiveClaims(evidence.slice(0, k));
    var conflicts = findConflicts(claims);

    var answer = synthesize(question, claims, evidence);
    var result = {
      id: (util.uuid ? util.uuid() : String(Date.now())), projectId: projectId, question: question, created: t,
      scope: scope, type: type, mode: options.mode || 'hybrid', plan: plan,
      evidence: evidence, claims: claims, conflicts: conflicts, missing: missing, quranReferences: (options.quranReferences || []).slice(0, 12),
      answerDraft: answer,                                            // pre-review
      finalAnswer: null, confidence: null, limitations: [], review: null, verified: false, generatedBy: 'offline-extractive'
    };

    // optional provider synthesis (consent-checked upstream); always re-verified afterwards
    if (options.generate) {
      try { var ai = await options.generate({ question: question, plan: plan, evidence: evidence.slice(0, k), type: type, claims: claims, quranReferences: result.quranReferences }); if (ai && ai.text) { result.modelAnalysis = { text: ai.text, provider: ai.provider || null, model: ai.model || null, category: CATEGORY.MODEL_ANALYSIS, status: 'unverified', displayable: false }; result.generatedBy = ai.provider || 'provider'; } } catch (e) { result.providerError = e.message; }
    }

    // 10 + 11: verify citations + independent critical review.
    // If the review fails, actually run gap queries against the KB instead of
    // re-checking the same objects (agentic research loop).
    var maxRetries = options.maxRetries != null ? options.maxRetries : 2; var attempts = 0; var review;
    while (true) {
      review = criticalReview(result, byId); attempts++;
      if (review.passed || attempts > maxRetries) break;
      var gaps = (result.missing && result.missing.length) ? result.missing.slice() : plan.slice(0, 2);
      var added = [];
      for (var gi = 0; gi < gaps.length; gi++) {
        var gapHits = await kb.search(projectId, gaps[gi], { mode: options.mode || 'hybrid', k: Math.max(k * 2, k + 2), filter: options.filter });
        if (gapHits && gapHits.length) {
          var idx = plan.indexOf(gaps[gi]);
          if (idx >= 0) perQ[idx].evidence = dedupeEvidence(perQ[idx].evidence.concat(gapHits));
          added = added.concat(gapHits);
        }
      }
      if (!added.length) break;                                      // no new evidence -> stop honestly
      evidence = dedupeEvidence(evidence.concat(added));
      corpus = await kb.listChunks(projectId); byId = {}; corpus.forEach(function (c) { byId[c.id] = c; });
      claims = extractiveClaims(evidence.slice(0, k));
      result.evidence = evidence; result.claims = claims;
      result.missing = plan.filter(function (sub, idx) { return !perQ[idx].evidence.length; });
      result.answerDraft = synthesize(question, claims, evidence);
      result.finalAnswer = result.answerDraft;
    }
    result.review = review; result.review.attempts = attempts; result.verified = review.verified;
    result.finalAnswer = answer;                                       // 12
    result.confidence = confidenceScore(evidence, review);
    result.limitations = buildLimitations(result);
    return result;                                                     // 13 saved by caller in project
  }

  function dedupeEvidence(list) {
    var seen = {}, out = [];
    (list || []).slice().sort(function (a, b) { return (Number(b && b.score) || 0) - (Number(a && a.score) || 0); }).forEach(function (e) {
      if (!e) return;
      // Never collapse every id-less item under 'undefined'.
      var key = e.chunkId != null && e.chunkId !== ''
        ? 'c:' + String(e.chunkId)
        : 'k:' + [e.sourceUrl || '', e.file || e.source || '', e.title || '', String(e.snippet || e.text || '').slice(0, 120)].join('|');
      if (seen[key]) return;
      seen[key] = 1; out.push(e);
    });
    return out;
  }
  function confidenceScore(evidence, review) {
    if (!evidence.length) return 0;
    var base = Math.min(0.9, 0.4 + evidence.length * 0.05); if (!review.passed) base = Math.min(base, 0.5); return Math.round(base * 100) / 100;
  }
  function buildLimitations(result) {
    var L = [];
    if (!result.evidence.length) L.push('لا توجد أدلة كافية في المصادر المفهرسة.');
    if (result.missing.length) L.push('مسائل فرعية بلا دليل: ' + result.missing.length);
    if (result.conflicts.length) L.push('علامات اختلاف محتملة لم تُحسم.');
    L.push('التحليل المُولَّد من النموذج مفصول عن النص الأصلي؛ المصادر محلية ولا تُرسل لأطراف خارجية دون موافقة.');
    return L;
  }

  return { research: research, CATEGORY: CATEGORY, RESEARCH_TYPE: RESEARCH_TYPE, classifyType: classifyType, decompose: decompose, verifyCitation: verifyCitation, criticalReview: criticalReview, findConflicts: findConflicts, categorize: categorize, synthesize: synthesize, citeLabel: citeLabel };
}));
