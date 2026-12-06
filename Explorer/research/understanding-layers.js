/* Structured understanding lenses for Quran research.
   Lenses are analytical methods, not independent authorities or evidence sources.
   Some lenses are reflection-only or modality-dependent and must not be forced. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirUnderstanding = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LAYERS = [
    { id: 1, key: 'literal', ar: 'الفهم الحرفي والظاهر', en: 'Literal Understanding', axis: 1, mode: 'exegesis', evidence: ['quran'], rule: 'ابدأ بالدلالة المباشرة ولا تتجاوزها إلى معنى باطني بلا قرينة.' },
    { id: 2, key: 'linguistic', ar: 'الفهم اللغوي والمعجمي', en: 'Linguistic Understanding', axis: 1, mode: 'exegesis', evidence: ['quran', 'dictionaries', 'grammar'], rule: 'وثّق الجذر والصيغة والإعراب والاستعمال؛ لا تجعل الاشتقاق وحده دليلاً.' },
    { id: 3, key: 'analytical', ar: 'الفهم التحليلي', en: 'Analytical Understanding', axis: 1, mode: 'exegesis', evidence: ['quran', 'tafsir'], rule: 'فكّك الدعوى إلى مقدمات وروابط ونتائج قابلة للفحص.' },
    { id: 4, key: 'synthetic', ar: 'الفهم التركيبي والتوليدي', en: 'Synthetic / Generative Understanding', axis: 1, mode: 'hypothesis', evidence: ['quran', 'tafsir', 'cross_sources'], rule: 'اقترح تركيباً جديداً، ووسمه فرضية حتى يختبر ولا تنسبه للمفسرين.' },
    { id: 5, key: 'systemic', ar: 'الفهم النظمي والشمولي', en: 'Systemic Understanding', axis: 1, mode: 'exegesis', evidence: ['quran', 'surah_context', 'cross_ayah'], rule: 'حلل العلاقات داخل السورة وبين الآيات والموضوعات مع بيان نوع كل علاقة.' },
    { id: 6, key: 'critical', ar: 'الفهم النقدي', en: 'Critical Understanding', axis: 1, mode: 'verification', evidence: ['all_sources'], rule: 'افحص المصدر والاقتباس والسياق والتعارض والتحيز وحدود الدليل.' },
    { id: 7, key: 'inductive_deductive', ar: 'الفهم الاستقرائي والاستنباطي', en: 'Inductive & Deductive Understanding', axis: 1, mode: 'reasoning', evidence: ['quran', 'tafsir', 'logic'], rule: 'صرّح بقاعدة الاستقراء أو المقدمة الاستنباطية واختبر الحالات المضادة.' },
    { id: 8, key: 'metacognitive', ar: 'الفهم ما وراء المعرفي', en: 'Metacognitive Understanding', axis: 1, mode: 'reflection', evidence: ['method_log', 'uncertainty'], rule: 'اعرض كيف تكوّن الاستنتاج وما الذي قد يغيّره؛ لا تدّعِ وعياً ذاتياً بشرياً.' },
    { id: 9, key: 'perceptual', ar: 'الفهم الإدراكي والحسي', en: 'Perceptual Understanding', axis: 2, mode: 'modality', evidence: ['recitation', 'manuscript', 'sensory_context'], rule: 'لا يُفعّل إلا عند توفر مادة صوتية أو بصرية أو وصف حسي موثق.' },
    { id: 10, key: 'procedural', ar: 'الفهم التطبيقي والإجرائي', en: 'Procedural Understanding', axis: 2, mode: 'application', evidence: ['fiqh', 'practice', 'context'], rule: 'ميّز بين الدلالة والتطبيق والحكم الفقهي؛ لا تستخرج حكماً بلا أصوله.' },
    { id: 11, key: 'visual_spatial', ar: 'الفهم البصري والمكاني', en: 'Visual-Spatial Understanding', axis: 2, mode: 'modality', evidence: ['visual_source', 'spatial_text'], rule: 'استخدم الرسوم التوضيحية عند الحاجة ولا تحول التصوير إلى دليل نصي.' },
    { id: 12, key: 'quantitative', ar: 'الفهم الكمي والرياضي', en: 'Quantitative & Mathematical Understanding', axis: 2, mode: 'analysis', evidence: ['verified_data', 'statistics'], rule: 'اعرض البيانات والمنهج والفرضية الصفرية ومعدل الخطأ؛ لا تساوِ النمط العددي بالإعجاز.' },
    { id: 13, key: 'auditory', ar: 'الفهم الصوتي والإيقاعي', en: 'Auditory & Rhythmic Understanding', axis: 2, mode: 'modality', evidence: ['recitation', 'phonetics', 'qiraat'], rule: 'حلل الصوت والتجويد والقراءات؛ لا تصف التلاوة بأنها موسيقى.' },
    { id: 14, key: 'emotional', ar: 'الفهم العاطفي والتعاطفي', en: 'Emotional / Empathetic Understanding', axis: 3, mode: 'reflection', evidence: ['text', 'human_context'], rule: 'قدّم أثر المعنى الإنساني كتدبر لا كقول منسوب للمفسر.' },
    { id: 15, key: 'social', ar: 'الفهم الاجتماعي', en: 'Social Understanding', axis: 3, mode: 'contextual', evidence: ['social_history', 'text'], rule: 'اربط الخطاب بالسياق الاجتماعي الموثق وتجنب إسقاطات الحاضر غير المعلنة.' },
    { id: 16, key: 'cultural', ar: 'الفهم السياقي والثقافي', en: 'Contextual & Cultural Understanding', axis: 3, mode: 'contextual', evidence: ['asbab', 'history', 'language'], rule: 'افصل سبب النزول الثابت عن الأخبار المختلف فيها والعادات المستنتجة.' },
    { id: 17, key: 'intrapersonal', ar: 'الفهم الذاتي والنفسي', en: 'Intrapersonal Understanding', axis: 3, mode: 'reflection', evidence: ['text', 'reflection'], rule: 'اعرض أسئلة تدبر وتطبيق ذاتي دون تشخيص نفسي أو نسبة مقصد إلى المخاطَب.' },
    { id: 18, key: 'intuitive', ar: 'الفهم الحدسي', en: 'Intuitive Understanding', axis: 4, mode: 'hypothesis', evidence: ['candidate_patterns'], rule: 'الحدس يولّد سؤالاً أو فرضية فقط؛ لا يمنحها درجة صدق أو حجية.' },
    { id: 19, key: 'symbolic', ar: 'الفهم الرمزي والمجازي', en: 'Symbolic & Metaphorical Understanding', axis: 4, mode: 'constrained-interpretation', evidence: ['rhetoric', 'tafsir', 'language'], rule: 'لا تقبل الرمز أو المجاز إلا بقرينة لغوية أو بلاغية أو نقل تفسيري معتبر.' },
    { id: 20, key: 'spiritual', ar: 'الفهم الوجودي والروحي', en: 'Existential / Spiritual Understanding', axis: 4, mode: 'reflection', evidence: ['quran', 'tafsir', 'creed'], rule: 'افصل التدبر الإيماني عن تقرير الغيب أو العقيدة دون دليل.' }
  ];

  var ADDITIONAL = [
    { id: 21, axis: 1, mode: 'exegesis', key: 'qiraat', ar: 'فهم القراءات والرسم', en: 'Readings & Orthography', evidence: ['qiraat', 'mushaf'], rule: 'لا تخلط اختلاف القراءة باختلاف التفسير، وثبت الرواية.' },
    { id: 22, axis: 1, mode: 'verification', key: 'tafsir_transmitted', ar: 'التفسير بالمأثور ونقد الرواية', en: 'Transmitted Exegesis', evidence: ['hadith', 'athar', 'isnad'], rule: 'انسب الرواية وميّز درجتها ولا تصححها آلياً.' },
    { id: 23, axis: 1, mode: 'exegesis', key: 'rhetorical', ar: 'الفهم البلاغي والخطابي', en: 'Rhetorical & Discourse', evidence: ['language', 'rhetoric', 'context'], rule: 'حلل النظم والحجاج والتقديم والتأخير والالتفات بقرائن.' },
    { id: 24, axis: 2, mode: 'application', key: 'jurisprudential', ar: 'الفهم الفقهي والأصولي', en: 'Jurisprudential & Usuli', evidence: ['fiqh', 'usul', 'tafsir'], rule: 'اعرض المذاهب ومناط الحكم ودلالة النص ولا تصدر فتوى.' },
    { id: 25, axis: 4, mode: 'constrained-interpretation', key: 'theological', ar: 'الفهم العقدي', en: 'Theological Understanding', evidence: ['creed', 'tafsir', 'language'], rule: 'انسب الأقوال للمدارس والعلماء ولا توحّد المختلف فيه.' },
    { id: 26, axis: 3, mode: 'contextual', key: 'maqasidi', ar: 'الفهم المقاصدي والأخلاقي', en: 'Maqasidi & Ethical', evidence: ['quran', 'sunnah', 'usul'], rule: 'ميّز المقصد المستقرأ عن النص الصريح وعن التنزيل المعاصر.' },
    { id: 27, axis: 1, mode: 'exegesis', key: 'intertextual', ar: 'الفهم القرآني البيني', en: 'Intertextual / Quran-by-Quran', evidence: ['cross_ayah', 'quran'], rule: 'اربط الآيات مع توضيح وجه الارتباط وحدوده.' },
    { id: 28, axis: 1, mode: 'exegesis', key: 'narrative', ar: 'الفهم القصصي والبنائي', en: 'Narrative & Structural', evidence: ['quran', 'surah_context'], rule: 'حلل بنية القصة وتسلسلها دون استكمال الفراغات من الخيال.' },
    { id: 29, axis: 3, mode: 'contextual', key: 'historical_critical', ar: 'الفهم التاريخي ونقد المصادر', en: 'Historical-Critical', evidence: ['primary_sources', 'history', 'isnad'], rule: 'رتب المصادر زمنياً وميّز التاريخ الموثق من الرواية والفرضية.' },
    { id: 30, axis: 1, mode: 'exegesis', key: 'thematic', ar: 'الفهم الموضوعي', en: 'Thematic Understanding', evidence: ['cross_ayah', 'topics', 'tafsir'], rule: 'اجمع الآيات وفق معيار معلن ولا تنتقِ الشواهد المؤيدة فقط.' },
    { id: 31, axis: 4, mode: 'reflection', key: 'epistemic', ar: 'الفهم المعرفي وحدود اليقين', en: 'Epistemic & Uncertainty', evidence: ['all_sources', 'method_log'], rule: 'صنّف النتائج إلى قطعي/راجح/مختلف فيه/فرضية/غير معلوم مع سبب.' }
  ];

  function get(idOrKey) {
    var numeric = typeof idOrKey === 'number' || /^\d+$/.test(String(idOrKey || '')) ? Number(idOrKey) : null;
    return LAYERS.find(function (x) { return (numeric != null && x.id === numeric) || x.key === String(idOrKey); }) ||
      ADDITIONAL.find(function (x) { return (numeric != null && x.id === numeric) || x.key === String(idOrKey); }) || null;
  }

  function list(options) {
    options = options || {};
    var all = LAYERS.concat(ADDITIONAL);
    if (options.includeAdditional === false) all = LAYERS.slice();
    if (options.mode) all = all.filter(function (x) { return x.mode === options.mode; });
    return all.slice();
  }

  function applicability(layer, availableEvidence) {
    var item = typeof layer === 'string' || typeof layer === 'number' ? get(layer) : layer;
    if (!item) return { status: 'unknown-layer', reason: 'طبقة الفهم غير معروفة.' };
    var available = Array.isArray(availableEvidence) ? availableEvidence.map(function (x) {
      return typeof x === 'string' ? x : (x && (x.type || x.kind || x.sourceType)) || '';
    }) : [];
    if (!available.length) return { status: 'not_applicable', reason: 'لا توجد أدلة متاحة بعد لتطبيق هذه العدسة.' };
    if (!item.evidence.some(function (x) { return x === 'all_sources' || available.indexOf(x) !== -1; })) {
      return { status: 'not_applicable', reason: 'نوع الأدلة المتاحة لا يطابق متطلبات هذه العدسة.' };
    }
    return { status: 'applicable', reason: item.rule };
  }

  return { layers: LAYERS, additional: ADDITIONAL, get: get, list: list, applicability: applicability };
}));
