/* Explorer — evidence-grounded understanding engine.
 * Runs deterministic corpus analysis for the 20 core lenses and optionally asks
 * the configured model for per-lens hypotheses. Model output is never evidence.
 */
(function (root, factory) {
  'use strict';
  var Quran = root.MufassirQuran || (typeof require === 'function' ? require('./quran.js') : null);
  var Registry = root.MufassirUnderstanding || (typeof require === 'function' ? require('./understanding-layers.js') : null);
  var api = factory(Quran, Registry);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirUnderstandingEngine = api;
}(typeof self !== 'undefined' ? self : this, function (Quran, Registry) {
  'use strict';
  var STOP = /^(من|في|على|إلى|الى|عن|ما|ماذا|كيف|هل|هو|هي|هم|هن|هذا|هذه|ذلك|تلك|الذي|التي|ثم|قد|كان|كانت|إن|أن|لا|لم|لن|و|أو|ثم|the|and|for|with|from)$/;
  var STATUS = ['supported', 'disputed', 'insufficient', 'not_applicable'];

  function norm(s) {
    return String(s || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\u0621-\u064A0-9a-zA-Z ]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function words(s) {
    var seen = {};
    return norm(s).split(' ').filter(function (w) {
      if (w.length < 2 || STOP.test(w) || seen[w]) return false;
      seen[w] = true; return true;
    });
  }
  function unique(items, key) {
    var seen = {};
    return (items || []).filter(function (x) { var k = key(x); if (seen[k]) return false; seen[k] = true; return true; });
  }
  function explicitRefs(question, corpus) {
    var q = String(question || ''), re = /(?:^|[^0-9])(\d{1,3})\s*:\s*(\d{1,3})(?:\s*-\s*(?:(\d{1,3})\s*:\s*)?(\d{1,3}))?/g;
    var match, refs = [];
    while ((match = re.exec(q)) && refs.length < 300) {
      var startSurah = Number(match[1]), startAyah = Number(match[2]);
      var endSurah = match[3] ? Number(match[3]) : startSurah;
      var endAyah = match[4] ? Number(match[4]) : startAyah;
      if (startSurah < 1 || startSurah > 114 || endSurah < startSurah || endSurah > 114) continue;
      for (var sn = startSurah; sn <= endSurah && refs.length < 300; sn++) {
        var surah = corpus.surahs.find(function (item) { return Number(item.number) === sn; });
        if (!surah) continue;
        var from = sn === startSurah ? startAyah : 1;
        var to = sn === endSurah ? endAyah : surah.ayahs.length;
        if (from < 1 || to > surah.ayahs.length || to < from) { refs = []; break; }
        for (var an = from; an <= to && refs.length < 300; an++) {
          var ayah = surah.ayahs[an - 1];
          if (ayah) refs.push({ surah_number: sn, surah_name: surah.name, ayah_number: an, text: ayah.text });
        }
      }
    }
    return unique(refs, function (a) { return a.surah_number + ':' + a.ayah_number; });
  }
  function scopeFor(question, corpus) {
    if (!corpus || !Array.isArray(corpus.surahs)) return { type: 'none', ayahs: [], note: 'لم يتم تحميل المصحف المحلي.' };
    var q = String(question || ''), refs = explicitRefs(q, corpus);
    if (refs.length) return { type: 'explicit_refs', ayahs: refs, note: 'نطاق آيات محدد صراحةً في السؤال، ومراجع كل آية مطابقة للمصحف المحلي.' };
    var match = q.match(/(?:سورة|surah)\s*(\d{1,3})/i), surah = null;
    if (match) surah = corpus.surahs.find(function (item) { return Number(item.number) === Number(match[1]); }) || null;
    if (!surah) {
      var nq = norm(q);
      surah = corpus.surahs.find(function (s) { var name = norm(s.name); return s.name && (nq.indexOf('سوره ' + name) !== -1 || nq === name); }) || null;
    }
    if (surah) return { type: 'surah', surah_number: surah.number, surah_name: surah.name, ayahs: surah.ayahs.map(function (a) { return { surah_number: surah.number, surah_name: surah.name, ayah_number: a.number, text: a.text }; }), note: 'نطاق سورة كاملة من المصحف المحلي: ' + surah.name };
    var lexicalRefs = Quran && Quran.search ? Quran.search(corpus, q, 40) : [];
    return { type: lexicalRefs.length ? 'retrieved_ayahs' : 'question', ayahs: lexicalRefs.map(function (r) { return r; }), note: lexicalRefs.length ? 'آيات استرجعت بالمطابقة اللفظية المحلية؛ ليست حصراً موضوعياً كاملاً.' : 'لم تُسترجع آيات مطابقة لفظياً؛ لا يُفترض غياب الموضوع من القرآن.' };
  }
  function evidenceIndex(evidence) {
    var map = {};
    (evidence || []).forEach(function (e, i) {
      if (!e) return;
      var id = e.chunkId || e.id || ('evidence-' + i);
      map[id] = { id: id, type: e.kind || e.category || 'source', source: e.file || e.book || e.source || 'مصدر غير محدد',
        text: String(e.text || e.snippet || ''), ref: e.section || (e.surah_number && e.ayah_number ? e.surah_number + ':' + e.ayah_number : null),
        page: e.page == null ? null : e.page, author: e.author || null };
    });
    return map;
  }
  function baseLayer(layer, status, method, ayahs, evidenceIds, limitations) {
    return { id: layer.id, key: layer.key, name: layer.ar, mode: layer.mode, status: status,
      method: method, claims: [], counterevidence: [], ayahRefs: (ayahs || []).map(function (a) { return { surah_number: a.surah_number, ayah_number: a.ayah_number }; }),
      evidenceIds: evidenceIds || [], limitations: limitations || [layer.rule], modelAnalysis: null };
  }
  function analyzeDeterministic(layer, scope, evidence, question) {
    var ayahs = scope.ayahs || [], text = ayahs.map(function (a) { return a.text || ''; }).join(' ');
    var ids = (evidence || []).map(function (e) { return e.chunkId || e.id; }).filter(Boolean);
    var refs = ayahs.slice(0, 40);
    var applicable = 'applicable', method = '', result;
    if (layer.mode === 'modality') {
      var needs = layer.key === 'auditory' ? /recitation|phonetics|qiraat/ : layer.key === 'visual_spatial' ? /visual_source|spatial_text/ : /recitation|manuscript|sensory_context/;
      var has = (evidence || []).some(function (e) { return needs.test(String(e.kind || e.category || '')); });
      result = baseLayer(layer, has ? 'insufficient' : 'not_applicable', 'يتطلب هذا المنظور مدخلاً حسياً موثقاً غير متوفر في هذه الجلسة.', refs, ids, has ? ['توجد مادة ذات صلة لكن يلزم محلل متخصص للمادة نفسها.'] : ['لم تُرفق مادة صوتية/بصرية/مكانية قابلة للفحص.']);
      return result;
    }
    if (layer.key === 'literal') {
      method = 'عرض الآيات الأصلية المسترجعة كما وردت في قاعدة المصحف؛ لا ينتج المحرك تفسيراً حرفياً من تلقاء نفسه.';
      result = baseLayer(layer, ayahs.length ? 'supported' : 'insufficient', method, refs, ids, scope.type === 'surah' ? [] : [scope.note]);
      result.claims = ayahs.slice(0, 40).map(function (a) { return { text: 'نص الآية ' + a.surah_number + ':' + a.ayah_number + ' محفوظ في المصحف المحلي.', kind: 'corpus_fact', ayahRefs: [{ surah_number: a.surah_number, ayah_number: a.ayah_number }], evidenceIds: [], confidence: 1 }; });
      return result;
    }
    if (layer.key === 'linguistic') {
      var terms = words(question).filter(function (w) { return w.length >= 3; });
      result = baseLayer(layer, terms.length && ayahs.length ? 'insufficient' : 'insufficient', 'استخراج ألفاظ السؤال ومطابقتها نصياً فقط؛ لا تتوفر هنا قاعدة صرف/نحو/معجم موثقة.', refs, ids, ['المطابقة اللفظية ليست تحليلاً للجذر أو الإعراب أو الدلالة المعجمية.']);
      result.candidates = terms.slice(0, 12); return result;
    }
    if (layer.key === 'analytical') {
      var qs = String(question || '').split(/[؟?؛\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
      result = baseLayer(layer, 'insufficient', 'تفكيك السؤال إلى وحدات ومطابقة نطاق النص المتاح؛ هذا تخطيط أولي وليس تحليلاً دلالياً مكتملاً.', refs, ids, ayahs.length ? [] : [scope.note]);
      result.claims = qs.map(function (x) { return { text: 'مسألة تحليلية مطلوب فحصها: ' + x, kind: 'research_question', ayahRefs: [], evidenceIds: [], confidence: 1 }; });
      return result;
    }
    if (layer.key === 'synthetic' || layer.key === 'intuitive') {
      result = baseLayer(layer, 'insufficient', 'توليد فرضيات بحثية فقط؛ لا يمنح هذا المنظور الفرضية حجية تفسيرية.', refs, ids, ['لا تُعرض أي فرضية على أنها معنى قطعي أو تفسير منقول.']);
      result.claims = [{ text: 'يمكن اقتراح فرضيات حول العلاقات والأنماط بعد جمع شواهد مؤيدة ومخالفة كافية.', kind: 'hypothesis', ayahRefs: [], evidenceIds: [], confidence: 0.2 }];
      return result;
    }
    if (layer.key === 'systemic') {
      var surahCounts = {};
      ayahs.forEach(function (a) { surahCounts[a.surah_number] = (surahCounts[a.surah_number] || 0) + 1; });
      result = baseLayer(layer, 'insufficient', 'تحديد نطاق الآيات وعددها وتوزعها؛ تحليل الروابط الدلالية يحتاج مراجعة موضوعية.', refs, ids, ['لا يستنتج المحرك وحدة موضوعية من مجرد التجاور أو التكرار.']);
      result.scopeStats = { ayahCount: ayahs.length, surahDistribution: surahCounts, scopeType: scope.type };
      return result;
    }
    if (layer.key === 'critical') {
      var noMeta = (evidence || []).filter(function (e) { return !e.sourceUrl && !e.apiUrl && !e.file && !e.book; }).length;
      result = baseLayer(layer, 'supported', 'فحص اكتمال بيانات المصدر ونوع الدليل، دون ادعاء حسم صحة المضمون.', refs, ids, []);
      result.audit = { evidenceCount: (evidence || []).length, missingSourceMetadata: noMeta,
        quranScopeType: scope.type, scopeNote: scope.note, warning: 'التحقق البنيوي لا يساوي حكماً بصحة الرواية أو التفسير.' };
      return result;
    }
    if (layer.key === 'inductive_deductive') {
      result = baseLayer(layer, ayahs.length ? 'insufficient' : 'insufficient', 'لا يطبق استقراء كلي أو استنباط حكم قبل تعريف الفرضية ومجتمع الشواهد والحالات المضادة.', refs, ids, ['النطاق الجزئي لا يكفي لتعميم قانون على القرآن كله.']);
      result.sampleSize = ayahs.length; return result;
    }
    if (layer.key === 'metacognitive') {
      result = baseLayer(layer, 'supported', 'تسجيل حدود النطاق ومصدر البيانات وما يلزم لتغيير النتيجة.', refs, ids, []);
      result.reflection = { scope: scope.note, usedModel: false, knownLimits: ['الاسترجاع اللفظي قد يفوّت المرادفات والموضوعات غير المطابقة.', 'وجود تفسير مسترجع لا يثبت صحة كل قول فيه.', 'المخرجات التحليلية ليست بديلاً عن التحقيق العلمي.'] };
      return result;
    }
    if (layer.key === 'procedural') {
      return baseLayer(layer, 'not_applicable', 'لا يُستخرج إجراء أو حكم فقهي من دون أدلة فقهية وأصولية وسياق تنزيل.', refs, ids, ['لم تُحدد مسألة فقهية ولا مصادر أصولية كافية.']);
    }
    if (layer.key === 'quantitative') {
      var counts = {}; ayahs.forEach(function (a) { counts[a.surah_number] = (counts[a.surah_number] || 0) + 1; });
      result = baseLayer(layer, ayahs.length ? 'supported' : 'insufficient', 'إحصاء الآيات الموجودة في نطاق الاسترجاع فقط، دون ادعاء إحصاء موضوع أو جذر.', refs, ids, ['الأرقام تصف العينة المسترجعة فقط؛ لا تثبت إعجازاً عددياً أو دلالة مقصودة.']);
      result.metrics = { retrievedAyahs: ayahs.length, surahCounts: counts }; return result;
    }
    if (layer.key === 'emotional' || layer.key === 'intrapersonal' || layer.key === 'spiritual') {
      result = baseLayer(layer, 'insufficient', 'تدبر انعكاسي وأسئلة للتأمل، لا تقرير لمعنى ملزم أو تشخيص لحالة القارئ.', refs, ids, ['التأمل الشخصي منفصل عن التفسير المنقول والأحكام العقدية.']);
      result.reflectionQuestions = ['ما القيمة أو السلوك الذي يدعو إليه النص في سياقه؟', 'ما الذي يحتاج القارئ إلى مراجعته في فهمه أو عمله؟'];
      return result;
    }
    if (layer.key === 'social' || layer.key === 'cultural') {
      return baseLayer(layer, 'insufficient', 'يتطلب سياقاً تاريخياً أو اجتماعياً موثقاً مرتبطاً بالآيات.', refs, ids, ['لم تُرفق مصادر تاريخية/اجتماعية أو أسباب نزول محققة كافية.']);
    }
    if (layer.key === 'symbolic') {
      return baseLayer(layer, 'insufficient', 'لا يعتمد الرمز أو المجاز إلا بقرينة لغوية أو بلاغية أو نقل تفسيري محدد.', refs, ids, ['لا يجوز تحويل الاحتمال الرمزي إلى معنى مقصود بلا قرينة.']);
    }
    return baseLayer(layer, 'insufficient', 'لم يخصص لهذا المنظور محلل حتمي بعد.', refs, ids, ['يلزم تطوير محلل متخصص واختباره.']);
  }
  function parseJson(raw) {
    var s = String(raw || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/i, '');
    var first = s.indexOf('{'), last = s.lastIndexOf('}');
    if (first < 0 || last <= first) return null;
    try { return JSON.parse(s.slice(first, last + 1)); } catch (e) { return null; }
  }
  function modelPrompt(layer, question, scope, evidence) {
    var ev = (evidence || []).slice(0, 8).map(function (e) {
      return { id: e.chunkId || e.id || null, kind: e.kind || e.category || 'unknown', source: e.file || e.book || e.source || null,
        location: e.section || (e.surah_number && e.ayah_number ? e.surah_number + ':' + e.ayah_number : null),
        text: String(e.text || e.snippet || '').slice(0, 1200) };
    });
    var budget = 14000, used = 0, ayahs = []; (scope.ayahs || []).some(function (a) { var line = { ref: a.surah_number + ':' + a.ayah_number, text: String(a.text || '').slice(0, 320) }; var size = line.ref.length + line.text.length; if (used + size > budget) return true; used += size; ayahs.push(line); return false; });
    return 'أنت منفّذ لطبقة تحليل واحدة في نظام بحث قرآني. الطبقة: ' + layer.ar + ' (' + layer.key + ').\n' +
      'السؤال: ' + question + '\nالنطاق: ' + scope.note + '\nقاعدة الطبقة: ' + layer.rule + '\n' +
      'آيات من المصحف المحلي (النص هنا مرجع مغلق، لا تقتبس آية خارج هذه القائمة؛ قد يكون السياق مقتطفاً إذا تجاوز حد الحجم): ' + JSON.stringify(ayahs) + '\n' +
      'مصادر التفسير/الأدلة: ' + JSON.stringify(ev) + '\n' +
      'أخرج JSON فقط بالشكل {"status":"supported|disputed|insufficient|not_applicable","claims":[{"text":"...","kind":"textual_observation|tafsir_report|reasoned_inference|hypothesis|reflection","ayahRefs":["2:255"],"evidenceIds":["id"],"confidence":0.0}],"counterevidence":[{"text":"...","ayahRefs":["..."],"evidenceIds":["..."]}],"limitations":["..."]}. ' +
      'كل مرجع آية يجب أن يكون من القائمة المرفقة حرفياً، وكل evidenceId يجب أن يطابق معرفاً مرفقاً. لا تنشئ اقتباساً قرآنياً. لا تنسب رأياً لمفسر بلا مصدر. الفرضية ليست دليلاً. إذا لم يكف الدليل فأعد insufficient مع claims فارغة. لا تخلط التأمل بالتفسير أو الحكم.';
  }
  function validateModelOutput(parsed, layer, scope, evidenceMap) {
    if (!parsed || STATUS.indexOf(parsed.status) === -1 || !Array.isArray(parsed.claims) || !Array.isArray(parsed.counterevidence)) return { ok: false, reason: 'invalid-structured-output' };
    var allowedRefs = {};
    (scope.ayahs || []).forEach(function (a) { allowedRefs[a.surah_number + ':' + a.ayah_number] = true; });
    function validRef(ref) { return typeof ref === 'string' && !!allowedRefs[ref]; }
    var claims = [], rejected = [];
    parsed.claims.slice(0, 20).forEach(function (c) {
      if (!c || typeof c !== 'object') { rejected.push({ reason: 'invalid-entry' }); return; }
      var refs = Array.isArray(c.ayahRefs) ? c.ayahRefs : [], ids = Array.isArray(c.evidenceIds) ? c.evidenceIds : [];
      var badRefs = refs.filter(function (r) { return !validRef(r); });
      var badIds = ids.filter(function (id) { return !evidenceMap[id]; });
      if (badRefs.length || badIds.length || !String(c.text || '').trim()) { rejected.push({ reason: 'unsupported-reference-or-empty-claim', badRefs: badRefs, badIds: badIds }); return; }
      claims.push({ text: String(c.text).slice(0, 1800), kind: String(c.kind || 'reasoned_inference'), ayahRefs: refs, evidenceIds: ids,
        confidence: Math.max(0, Math.min(0.95, Number(c.confidence) || 0)) });
    });
    var counters = parsed.counterevidence.slice(0, 12).filter(function (c) {
      if (!c || typeof c !== 'object') return false;
      var refs = Array.isArray(c.ayahRefs) ? c.ayahRefs : [], ids = Array.isArray(c.evidenceIds) ? c.evidenceIds : [];
      return String(c.text || '').trim() && refs.every(validRef) && ids.every(function (id) { return !!evidenceMap[id]; });
    }).map(function (c) { return { text: String(c.text).slice(0, 1200), ayahRefs: c.ayahRefs || [], evidenceIds: c.evidenceIds || [] }; });
    return { ok: true, claims: claims, counterevidence: counters, rejected: rejected,
      status: rejected.length || (!claims.length && parsed.status === 'supported') ? 'insufficient' : parsed.status,
      limitations: (parsed.limitations || []).slice(0, 12).map(function (x) { return String(x).slice(0, 500); }) };
  }
  function sharedReferenceMap(layers) {
    var refs = {};
    (layers || []).forEach(function (layer) {
      (layer.claims || []).forEach(function (claim) {
        (claim.ayahRefs || []).forEach(function (ref) {
          var key = ref.surah_number + ':' + ref.ayah_number;
          refs[key] = refs[key] || [];
          if (refs[key].indexOf(layer.key) === -1) refs[key].push(layer.key);
        });
      });
    });
    return Object.keys(refs).filter(function (key) { return refs[key].length > 1; }).map(function (key) {
      return { ayahRef: key, layers: refs[key], note: 'اشتراك في مرجع الآية فقط؛ لا يعني اتفاقاً في المعنى.' };
    });
  }
  function adjudicationPrompt(question, layers, scope, evidence) {
    var findings = [], sourceEvidence = (evidence || []).slice(0, 12).map(function (e) { return { id: e.chunkId || e.id || null, source: e.file || e.book || e.source || null, location: e.section || null, text: String(e.text || e.snippet || '').slice(0, 500) }; });
    (layers || []).forEach(function (layer) {
      (layer.claims || []).forEach(function (claim) {
        if (findings.length >= 48) return;
        findings.push({ layerKey: layer.key, claim: claim.text, kind: claim.kind,
          ayahRefs: claim.ayahRefs || [], evidenceIds: claim.evidenceIds || [] });
      });
    });
    return 'أنت مراجع تركيبي مستقل لنتائج طبقات فهم متعددة. لا تصوّت ولا تعتبر كثرة الطبقات دليلاً. ميّز الاتفاق الحقيقي على الدعوى من مجرد اشتراكها في الآية، وبيّن التعارض والقصور. السؤال: ' + question +
      '\nالنطاق: ' + scope.note + '\nنتائج الطبقات: ' + JSON.stringify(findings) + '\nمصادر الأدلة المتاحة: ' + JSON.stringify(sourceEvidence) +
      '\nأخرج JSON فقط: {"status":"convergent|mixed|insufficient","agreements":[{"statement":"...","layerKeys":["literal","analytical"],"ayahRefs":["18:1"],"evidenceIds":[]}],"disagreements":[{"issue":"...","positions":[{"layerKey":"critical","position":"...","ayahRefs":["18:1"],"evidenceIds":[]}],"why_unresolved":"..."}],"gaps":["..."],"synthesisClaims":[{"text":"...","layerKeys":["analytical"],"ayahRefs":["18:1"],"evidenceIds":["source-id"],"kind":"reasoned_inference"}]}. ' +
      'كل layerKey يجب أن يكون من الطبقات المرفقة، وكل مرجع آية من النطاق المرفق، وكل معرف دليل موجود. الاتفاق يحتاج طبقتين مختلفتين على الأقل. لا تُحوّل التوافق إلى برهان، ولا تحسم الخلاف بلا دليل، ولا تكتب نص آية. إذا لم توجد نتائج كافية فاستخدم insufficient.';
  }
  function validateAdjudication(parsed, layers, scope, evidenceMap) {
    if (!parsed || ['convergent', 'mixed', 'insufficient'].indexOf(parsed.status) === -1 ||
        !Array.isArray(parsed.agreements) || !Array.isArray(parsed.disagreements) ||
        !Array.isArray(parsed.gaps) || !Array.isArray(parsed.synthesisClaims)) return { ok: false, reason: 'invalid-adjudication-output' };
    var claimLayerKeys = {}, refs = {}, claimSupport = {};
    (layers || []).forEach(function (layer) {
      if (layer.claims && layer.claims.length) claimLayerKeys[layer.key] = true;
      claimSupport[layer.key] = { refs: {}, evidence: {} };
      (layer.claims || []).forEach(function (claim) {
        (claim.ayahRefs || []).forEach(function (ref) { claimSupport[layer.key].refs[ref.surah_number + ':' + ref.ayah_number] = true; });
        (claim.evidenceIds || []).forEach(function (id) { claimSupport[layer.key].evidence[id] = true; });
      });
    });
    (scope.ayahs || []).forEach(function (x) { refs[x.surah_number + ':' + x.ayah_number] = true; });
    function validEvidence(ids) { return (ids || []).every(function (id) { return !!evidenceMap[id]; }); }
    function validRefs(items) { return (items || []).every(function (ref) { return !!refs[ref]; }); }
    function validClaimLayers(keys) { return (keys || []).every(function (key) { return !!claimLayerKeys[key]; }); }
    function claimSupportsLayer(key, refItems, evidenceItems) {
      var found = (layers || []).filter(function (layer) { return layer.key === key; })[0];
      if (!found) return false;
      return (found.claims || []).some(function (claim) {
        var refMatch = (refItems || []).some(function (ref) { return (claim.ayahRefs || []).some(function (r) { return r.surah_number + ':' + r.ayah_number === ref; }); });
        var evidenceMatch = (evidenceItems || []).some(function (id) { return (claim.evidenceIds || []).indexOf(id) !== -1; });
        return refMatch || evidenceMatch;
      });
    }
    function claimSupportMatches(keys, refItems, evidenceItems) {
      return (keys || []).every(function (key) { return claimSupportsLayer(key, refItems, evidenceItems); });
    }
    var agreements = (parsed.agreements || []).filter(function (x) {
      if (!x || typeof x !== 'object') return false;
      return String(x.statement || '').trim() && Array.isArray(x.layerKeys) && unique(x.layerKeys, String).length >= 2 &&
        validClaimLayers(x.layerKeys) && validRefs(x.ayahRefs) && validEvidence(x.evidenceIds) &&
        ((x.ayahRefs || []).length > 0 || (x.evidenceIds || []).length > 0) && claimSupportMatches(x.layerKeys, x.ayahRefs, x.evidenceIds);
    }).slice(0, 12);
    var disagreements = (parsed.disagreements || []).filter(function (x) {
      if (!x || typeof x !== 'object' || !Array.isArray(x.positions) || x.positions.length < 2) return false;
      if (x.positions.some(function (p) { return !p || typeof p !== 'object'; })) return false;
      return String(x.issue || '').trim() &&
        unique(x.positions.map(function (p) { return p.layerKey; }), String).length >= 2 &&
        x.positions.every(function (p) { return claimLayerKeys[p.layerKey] && String(p.position || '').trim() && validRefs(p.ayahRefs) && validEvidence(p.evidenceIds) && ((p.ayahRefs || []).length > 0 || (p.evidenceIds || []).length > 0) && claimSupportsLayer(p.layerKey, p.ayahRefs, p.evidenceIds); });
    }).slice(0, 12);
    var synthesisClaims = (parsed.synthesisClaims || []).filter(function (x) {
      if (!x || typeof x !== 'object') return false;
      return String(x.text || '').trim() && Array.isArray(x.layerKeys) && x.layerKeys.length > 0 &&
        validClaimLayers(x.layerKeys) && validRefs(x.ayahRefs) && validEvidence(x.evidenceIds) &&
        ((x.ayahRefs || []).length > 0 || (x.evidenceIds || []).length > 0) && claimSupportMatches(x.layerKeys, x.ayahRefs, x.evidenceIds);
    }).slice(0, 12);
    return { ok: true, status: parsed.status, agreements: agreements, disagreements: disagreements,
      gaps: parsed.gaps.slice(0, 16).map(function (x) { return String(x).slice(0, 500); }),
      synthesisClaims: synthesisClaims,
      rejectedCount: parsed.agreements.length - agreements.length + parsed.disagreements.length - disagreements.length + parsed.synthesisClaims.length - synthesisClaims.length,
      note: 'تركيب مولّد غير مصدّق؛ التوافق بين الطبقات لا يثبت صحة المعنى، والخلاف غير المحسوم يبقى ظاهراً.' };
  }
  async function run(question, corpus, evidence, options) {
    options = options || {};
    var layers = Registry ? Registry.layers.slice() : [];
    var scope = scopeFor(question, corpus);
    var map = evidenceIndex(evidence);
    var outputs = layers.map(function (layer) { return analyzeDeterministic(layer, scope, evidence || [], question); });
    if (options.generate && options.modelLayers === true) {
      var concurrency = Math.max(1, Math.min(3, Number(options.concurrency) || 2)), next = 0;
      async function worker() {
        while (next < layers.length) {
          var index = next++, layer = layers[index], current = outputs[index];
          if (current.status === 'not_applicable') continue;
          try {
            var budget = 14000, used = 0, modelAyahs = []; (scope.ayahs || []).some(function (a) { var size = String(a.text || '').slice(0, 320).length + 16; if (used + size > budget) return true; used += size; modelAyahs.push(a); return false; });
            var modelScope = Object.assign({}, scope, { ayahs: modelAyahs });
            var generated = await options.generate({ question: question, prompt: modelPrompt(layer, question, modelScope, evidence || []), system: 'التزم بالبينة المرفقة. أنت محلل طبقة واحدة، لا مرجع ديني ولا مصدر أدلة.', maxTokens: 900 });
            var parsed = parseJson(generated && generated.text);
            var checked = validateModelOutput(parsed, layer, modelScope, map);
            if (modelAyahs.length < (scope.ayahs || []).length) current.limitations.push('سياق النموذج اقتصر على ' + modelAyahs.length + ' آية بسبب حد حجم الإدخال؛ لا يُعمم على بقية النطاق.');
            if (!checked.ok) { current.modelAnalysis = { status: 'invalid', reason: checked.reason }; current.limitations.push('لم تُقبل مخرجات النموذج لعدم مطابقتها لبنية الأدلة.'); continue; }
            current.modelAnalysis = { status: 'validated-structure-not-truth', provider: generated.provider || null, model: generated.model || null,
              claims: checked.claims, counterevidence: checked.counterevidence, rejectedClaims: checked.rejected };
            current.claims = current.claims.concat(checked.claims);
            current.counterevidence = checked.counterevidence;
            current.limitations = current.limitations.concat(checked.limitations);
            if (checked.status === 'disputed') current.status = 'disputed';
            else if (checked.status === 'insufficient' && current.status === 'supported') current.status = 'insufficient';
          } catch (error) {
            current.modelAnalysis = { status: 'failed', reason: String(error && error.message || error) };
            current.limitations.push('تعذر تنفيذ التحليل المولّد لهذه الطبقة.');
          }
        }
      }
      var workers = []; for (var w = 0; w < concurrency; w++) workers.push(worker());
      await Promise.all(workers);
    }
    var summary = { total: outputs.length, supported: 0, disputed: 0, insufficient: 0, not_applicable: 0 };
    var modelRequested = options.modelLayers === true, modelAvailable = typeof options.generate === 'function';
    outputs.forEach(function (x) { summary[x.status] = (summary[x.status] || 0) + 1; });
    var adjudication = { status: 'not-requested', sharedReferenceMap: sharedReferenceMap(outputs), agreements: [], disagreements: [], gaps: [], synthesisClaims: [], note: 'لم يُشغّل التركيب المولّد؛ خريطة المراجع المشتركة لا تعني اتفاقاً دلالياً.' };
    if (modelRequested && modelAvailable) {
      try {
        var adjudicationRaw = await options.generate({ question: question, prompt: adjudicationPrompt(question, outputs, scope, evidence || []), system: 'أنت مراجع تركيبي مستقل. لا تصوّت ولا ترفع الفرضية إلى حقيقة.', maxTokens: 1200 });
        var adjudicationCheck = validateAdjudication(parseJson(adjudicationRaw && adjudicationRaw.text), outputs, scope, map);
        adjudication = adjudicationCheck.ok ? Object.assign({ status: 'completed-unverified', provider: adjudicationRaw.provider || null, model: adjudicationRaw.model || null, sharedReferenceMap: sharedReferenceMap(outputs) }, adjudicationCheck) : { status: 'invalid', reason: adjudicationCheck.reason, sharedReferenceMap: sharedReferenceMap(outputs) };
      } catch (adjudicationError) { adjudication = { status: 'failed', reason: String(adjudicationError && adjudicationError.message || adjudicationError), sharedReferenceMap: sharedReferenceMap(outputs) }; }
    }
    return { version: 1, question: question, created: new Date().toISOString(), scope: { type: scope.type, surah_number: scope.surah_number || null, surah_name: scope.surah_name || null, ayah_count: (scope.ayahs || []).length, ayahRefs: (scope.ayahs || []).map(function (a) { return { surah_number: a.surah_number, ayah_number: a.ayah_number }; }), note: scope.note },
      evidenceCount: (evidence || []).length, summary: summary, layers: outputs, adjudication: adjudication,
      modelExecution: { requested: modelRequested, available: modelAvailable, status: !modelRequested ? 'not-requested' : (modelAvailable ? 'completed-or-failed-per-layer' : 'skipped-no-consented-provider') },
      policy: ['النص القرآني لا يُنشأ بواسطة النموذج.', 'التفسير المنقول والتحليل والفرضية والتدبر أنواع منفصلة.', 'التحقق البنيوي من المراجع لا يثبت صحة الاستنتاج.', 'لا تصويت بالأغلبية؛ كل نتيجة مرتبطة بأدلتها وحدودها.'] };
  }
  return { run: run, scopeFor: scopeFor, explicitRefs: explicitRefs, analyzeDeterministic: analyzeDeterministic, validateModelOutput: validateModelOutput, modelPrompt: modelPrompt, sharedReferenceMap: sharedReferenceMap, validateAdjudication: validateAdjudication };
}));
