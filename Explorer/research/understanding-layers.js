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
    { id: 31, axis: 4, mode: 'reflection', key: 'epistemic', ar: 'الفهم المعرفي وحدود اليقين', en: 'Epistemic & Uncertainty', evidence: ['all_sources', 'method_log'], rule: 'صنّف النتائج إلى قطعي/راجح/مختلف فيه/فرضية/غير معلوم مع سبب.' },
    { id: 32, axis: 1, mode: 'exegesis', key: 'root_morphology', ar: 'فهم الجذر والصرف', en: 'Root & Morphology', evidence: ['quran', 'dictionaries', 'grammar'], rule: 'حدد الجذر والوزن من معجم موثق، ولا تبنِ المعنى على الاشتقاق وحده.' },
    { id: 33, axis: 1, mode: 'exegesis', key: 'syntactic', ar: 'الفهم النحوي والإعرابي', en: 'Syntax & Iʿrab', evidence: ['quran', 'grammar'], rule: 'اذكر أوجه الإعراب المعتبرة وأثر كل وجه في المعنى.' },
    { id: 34, axis: 1, mode: 'exegesis', key: 'semantic_field', ar: 'فهم الحقل الدلالي', en: 'Semantic Field', evidence: ['quran', 'dictionaries', 'cross_ayah'], rule: 'قارن الألفاظ المتقاربة في مواضعها دون ادعاء الترادف أو نفيه بلا دليل.' },
    { id: 35, axis: 1, mode: 'exegesis', key: 'wujuh_nazair', ar: 'الوجوه والنظائر', en: 'Polysemy & Parallels', evidence: ['quran', 'dictionaries', 'tafsir'], rule: 'بيّن معنى اللفظ في كل موضع بقرينته ولا تعمم وجهاً واحداً.' },
    { id: 36, axis: 1, mode: 'exegesis', key: 'gharib', ar: 'غريب القرآن', en: 'Rare Vocabulary', evidence: ['dictionaries', 'tafsir', 'language'], rule: 'ارجع إلى كتب الغريب والمعاجم المتقدمة قبل الاستعمال المعاصر.' },
    { id: 37, axis: 1, mode: 'exegesis', key: 'morphosemantic', ar: 'دلالة الصيغ', en: 'Morphosemantics', evidence: ['quran', 'grammar', 'language'], rule: 'اربط اختلاف الصيغة بالسياق، ولا تجعل كل زيادة في المبنى زيادة قطعية في المعنى.' },
    { id: 38, axis: 1, mode: 'exegesis', key: 'particles', ar: 'دلالة الحروف والأدوات', en: 'Particles & Connectors', evidence: ['quran', 'grammar'], rule: 'اذكر معاني الأداة المحتملة وقرينة الترجيح.' },
    { id: 39, axis: 1, mode: 'exegesis', key: 'pronoun_reference', ar: 'مرجع الضمائر', en: 'Pronoun Reference', evidence: ['quran', 'tafsir', 'grammar'], rule: 'اعرض المراجع المحتملة للضمير ومن قال بكل منها.' },
    { id: 40, axis: 1, mode: 'exegesis', key: 'ellipsis', ar: 'الحذف والتقدير', en: 'Ellipsis & Implied Elements', evidence: ['quran', 'grammar', 'tafsir'], rule: 'لا تقدّر محذوفاً بلا قرينة، وسمّ التقدير تقديراً.' },
    { id: 41, axis: 1, mode: 'exegesis', key: 'word_order', ar: 'التقديم والتأخير', en: 'Word Order', evidence: ['quran', 'rhetoric', 'grammar'], rule: 'اعرض الأثر البلاغي المحتمل ولا تقطع بعلة واحدة.' },
    { id: 42, axis: 1, mode: 'exegesis', key: 'emphasis_restriction', ar: 'التوكيد والحصر والقصر', en: 'Emphasis & Restriction', evidence: ['quran', 'rhetoric', 'grammar'], rule: 'حدد أداة الأسلوب ونطاق الحصر وهل هو حقيقي أم إضافي.' },
    { id: 43, axis: 1, mode: 'exegesis', key: 'speech_acts', ar: 'الأساليب الخبرية والإنشائية', en: 'Speech Acts', evidence: ['quran', 'rhetoric'], rule: 'ميّز الخبر والأمر والنهي والاستفهام والغرض الذي تدل عليه القرينة.' },
    { id: 44, axis: 1, mode: 'exegesis', key: 'figurative', ar: 'الحقيقة والمجاز', en: 'Literal vs Figurative', evidence: ['rhetoric', 'tafsir', 'language'], rule: 'الأصل الحقيقة، واعرض الخلاف في المجاز مع قرينته.' },
    { id: 45, axis: 1, mode: 'exegesis', key: 'simile_parable', ar: 'الأمثال والتشبيهات', en: 'Parables & Similes', evidence: ['quran', 'tafsir', 'rhetoric'], rule: 'حدد المشبه والمشبه به ووجه الشبه دون توسيع الصورة.' },
    { id: 46, axis: 1, mode: 'exegesis', key: 'oaths', ar: 'أقسام القرآن', en: 'Quranic Oaths', evidence: ['quran', 'tafsir', 'rhetoric'], rule: 'حدد المقسم به والمقسم عليه ولا تفترض علاقة بلا بيان.' },
    { id: 47, axis: 1, mode: 'exegesis', key: 'dialogue', ar: 'فهم الحوار والجدل', en: 'Dialogue & Argumentation', evidence: ['quran', 'tafsir'], rule: 'حدد المتكلم والمخاطب والدعوى والجواب.' },
    { id: 48, axis: 1, mode: 'exegesis', key: 'addressee', ar: 'المخاطَب وأنواع الخطاب', en: 'Audience & Address', evidence: ['quran', 'tafsir', 'grammar'], rule: 'بيّن المخاطب المباشر وهل يعم غيره وبأي دليل.' },
    { id: 49, axis: 1, mode: 'exegesis', key: 'iltifat', ar: 'الالتفات وتحول الأسلوب', en: 'Iltifat', evidence: ['quran', 'rhetoric'], rule: 'حدد موضع التحول وأثره المحتمل بقرينة.' },
    { id: 50, axis: 1, mode: 'exegesis', key: 'fawasil', ar: 'الفواصل ومناسبتها', en: 'Verse Endings', evidence: ['quran', 'rhetoric', 'tafsir'], rule: 'اربط خاتمة الآية بمضمونها دون تكلف.' },
    { id: 51, axis: 1, mode: 'exegesis', key: 'munasabat', ar: 'المناسبات بين الآيات والسور', en: 'Coherence & Munasabat', evidence: ['quran', 'tafsir', 'cross_ayah'], rule: 'المناسبة اجتهاد؛ انسبها لقائلها أو وسمها فرضية.' },
    { id: 52, axis: 1, mode: 'exegesis', key: 'surah_axis', ar: 'مقصد السورة ومحورها', en: 'Surah Central Theme', evidence: ['quran', 'surah_context', 'tafsir'], rule: 'اختبر المحور على آيات السورة كلها واذكر ما لا يندرج فيه.' },
    { id: 53, axis: 1, mode: 'exegesis', key: 'ring_structure', ar: 'البنية الحلقية والتناظر', en: 'Ring Composition', evidence: ['quran', 'surah_context'], rule: 'وسم التناظر فرضية واذكر معيار التقسيم والمواضع المخالفة.' },
    { id: 54, axis: 1, mode: 'exegesis', key: 'opening_closing', ar: 'الفواتح والخواتم', en: 'Openings & Closings', evidence: ['quran', 'surah_context', 'tafsir'], rule: 'قارن مطلع السورة بخاتمتها دون ادعاء ارتباط غير ظاهر.' },
    { id: 55, axis: 1, mode: 'exegesis', key: 'muqattaat', ar: 'الحروف المقطعة', en: 'Disjointed Letters', evidence: ['quran', 'tafsir'], rule: 'اعرض الأقوال المنقولة وصرح بعدم القطع بمعناها.' },
    { id: 56, axis: 1, mode: 'verification', key: 'muhkam_mutashabih', ar: 'المحكم والمتشابه', en: 'Muhkam & Mutashabih', evidence: ['quran', 'tafsir', 'creed'], rule: 'رد المتشابه إلى المحكم ولا تخض فيما لا دليل عليه.' },
    { id: 57, axis: 1, mode: 'verification', key: 'mutashabih_lafzi', ar: 'المتشابه اللفظي', en: 'Near-Identical Passages', evidence: ['quran', 'cross_ayah'], rule: 'قارن الصيغ المتقاربة حرفياً وبيّن موضع الفرق وسياقه.' },
    { id: 58, axis: 3, mode: 'contextual', key: 'asbab_nuzul', ar: 'أسباب النزول', en: 'Occasions of Revelation', evidence: ['asbab', 'hadith', 'history'], rule: 'اذكر درجة الرواية وصيغة السببية، والعبرة لا تُقصر بلا دليل.' },
    { id: 59, axis: 3, mode: 'contextual', key: 'makki_madani', ar: 'المكي والمدني', en: 'Meccan & Medinan', evidence: ['quran', 'history', 'tafsir'], rule: 'اذكر معيار التصنيف ومواضع الخلاف.' },
    { id: 60, axis: 3, mode: 'contextual', key: 'chronology', ar: 'ترتيب النزول والتدرج', en: 'Revelation Chronology', evidence: ['history', 'hadith', 'asbab'], rule: 'الترتيب الزمني أكثره اجتهادي؛ لا تبنِ عليه حكماً بلا توثيق.' },
    { id: 61, axis: 1, mode: 'verification', key: 'naskh', ar: 'الناسخ والمنسوخ', en: 'Abrogation', evidence: ['quran', 'hadith', 'usul', 'tafsir'], rule: 'لا تثبت نسخاً بالاحتمال، واعرض إمكان الجمع والخلاف.' },
    { id: 62, axis: 1, mode: 'exegesis', key: 'am_khas', ar: 'العام والخاص', en: 'General & Specific', evidence: ['quran', 'usul', 'tafsir'], rule: 'حدد صيغة العموم ودليل التخصيص.' },
    { id: 63, axis: 1, mode: 'exegesis', key: 'mutlaq_muqayyad', ar: 'المطلق والمقيد', en: 'Absolute & Qualified', evidence: ['quran', 'usul', 'tafsir'], rule: 'لا تحمل المطلق على المقيد إلا مع بيان شرط الحمل.' },
    { id: 64, axis: 1, mode: 'exegesis', key: 'mujmal_mubayyan', ar: 'المجمل والمبين', en: 'Ambiguous & Clarified', evidence: ['quran', 'sunnah', 'usul'], rule: 'اذكر المبيِّن ودليله، وإلا فأبق الإجمال.' },
    { id: 65, axis: 1, mode: 'exegesis', key: 'mantuq_mafhum', ar: 'المنطوق والمفهوم', en: 'Explicit & Implied Meaning', evidence: ['quran', 'usul'], rule: 'ميّز المنطوق من مفهوم الموافقة والمخالفة وشروط كل منهما.' },
    { id: 66, axis: 1, mode: 'reasoning', key: 'dalalat', ar: 'دلالات الألفاظ الأصولية', en: 'Usuli Indications', evidence: ['quran', 'usul', 'language'], rule: 'صنف الدلالة: عبارة أو إشارة أو دلالة أو اقتضاء.' },
    { id: 67, axis: 2, mode: 'application', key: 'illah_qiyas', ar: 'العلة والقياس', en: 'Ratio & Analogy', evidence: ['usul', 'fiqh'], rule: 'اعرض العلة وطريق إثباتها والفوارق، ولا تُنشئ حكماً.' },
    { id: 68, axis: 2, mode: 'application', key: 'qawaid_fiqhiyyah', ar: 'القواعد الفقهية', en: 'Legal Maxims', evidence: ['fiqh', 'usul'], rule: 'اذكر نص القاعدة وشروطها ومستثنياتها.' },
    { id: 69, axis: 2, mode: 'application', key: 'comparative_fiqh', ar: 'الفقه المقارن', en: 'Comparative Fiqh', evidence: ['fiqh', 'tafsir'], rule: 'اعرض أقوال المذاهب بأدلتها من مصادرها دون إفتاء.' },
    { id: 70, axis: 2, mode: 'application', key: 'worship', ar: 'فقه العبادات في الآية', en: 'Acts of Worship', evidence: ['quran', 'sunnah', 'fiqh'], rule: 'ميّز أصل التشريع من تفصيله، وأحل الفتوى إلى أهلها.' },
    { id: 71, axis: 2, mode: 'application', key: 'transactions', ar: 'فقه المعاملات والمال', en: 'Transactions & Finance', evidence: ['quran', 'sunnah', 'fiqh'], rule: 'لا تحكم على منتج مالي معاصر من ظاهر آية وحده.' },
    { id: 72, axis: 2, mode: 'application', key: 'family', ar: 'أحكام الأسرة', en: 'Family Rulings', evidence: ['quran', 'sunnah', 'fiqh'], rule: 'اعرض النص والأقوال والسياق ولا تفتِ في واقعة شخصية.' },
    { id: 73, axis: 1, mode: 'verification', key: 'sunnah_bayan', ar: 'بيان السنة للقرآن', en: 'Sunnah as Explanation', evidence: ['hadith', 'sunnah', 'isnad'], rule: 'خرّج الحديث واذكر درجته ووجه بيانه.' },
    { id: 74, axis: 1, mode: 'verification', key: 'sahaba_tabiin', ar: 'فهم الصحابة والتابعين', en: 'Early Generations', evidence: ['athar', 'isnad', 'tafsir'], rule: 'انسب القول بسنده وميّز اختلاف التنوع من اختلاف التضاد.' },
    { id: 75, axis: 1, mode: 'verification', key: 'israiliyyat', ar: 'تمييز الإسرائيليات', en: 'Isra\'iliyyat Screening', evidence: ['tafsir', 'hadith', 'athar'], rule: 'وسم الأخبار الإسرائيلية ولا تجعلها دليلاً على معنى.' },
    { id: 76, axis: 1, mode: 'verification', key: 'comparative_tafsir', ar: 'التفسير المقارن', en: 'Comparative Exegesis', evidence: ['tafsir', 'cross_sources'], rule: 'قارن الأقوال بأسبابها ولا ترجح بالكثرة وحدها.' },
    { id: 77, axis: 1, mode: 'verification', key: 'tarjih', ar: 'قواعد الترجيح', en: 'Preference Rules', evidence: ['tafsir', 'language', 'usul'], rule: 'صرّح بقاعدة الترجيح وحجة القول المرجوح.' },
    { id: 78, axis: 1, mode: 'verification', key: 'school_method', ar: 'مناهج المفسرين', en: 'Exegetes\' Methodologies', evidence: ['tafsir', 'cross_sources'], rule: 'بيّن منهج كل مفسر وأثره دون تعميم على مدرسته.' },
    { id: 79, axis: 3, mode: 'contextual', key: 'translation', ar: 'فهم الترجمات وحدودها', en: 'Translation Limits', evidence: ['quran', 'language', 'cross_sources'], rule: 'الترجمة تفسير للمعنى؛ قارنها بالأصل العربي.' },
    { id: 80, axis: 3, mode: 'contextual', key: 'reception_history', ar: 'تاريخ التلقي والتفسير', en: 'Reception History', evidence: ['tafsir', 'history', 'cross_sources'], rule: 'رتب الأقوال زمنياً ولا تعتبر المتأخر أصح لتأخره.' },
    { id: 81, axis: 3, mode: 'contextual', key: 'manuscript_codex', ar: 'المخطوطات وتاريخ المصحف', en: 'Manuscripts & Codex History', evidence: ['manuscript', 'history', 'qiraat'], rule: 'اعتمد وصفاً موثقاً للمخطوط ولا تستنتج من صورة غير محققة.' },
    { id: 82, axis: 2, mode: 'application', key: 'tajwid', ar: 'التجويد وأداء المعنى', en: 'Tajwid', evidence: ['recitation', 'qiraat'], rule: 'صف الحكم من مصادر الأداء ولا تربطه بمعنى بلا دليل.' },
    { id: 83, axis: 2, mode: 'application', key: 'waqf_ibtida', ar: 'الوقف والابتداء', en: 'Pause & Resumption', evidence: ['quran', 'qiraat', 'grammar'], rule: 'بيّن أثر موضع الوقف في المعنى ومن قال به.' },
    { id: 84, axis: 2, mode: 'application', key: 'memorization', ar: 'الفهم المعين على الحفظ', en: 'Memorization Aid', evidence: ['quran', 'cross_ayah'], rule: 'اقترح روابط للتذكر ووسمها وسيلة تعليمية لا تفسيراً.' },
    { id: 85, axis: 3, mode: 'contextual', key: 'geographical', ar: 'الفهم الجغرافي والمكاني', en: 'Geographic', evidence: ['history', 'tafsir'], rule: 'لا تحدد موضعاً قرآنياً بلا مصدر، واذكر الخلاف.' },
    { id: 86, axis: 3, mode: 'contextual', key: 'archaeological', ar: 'الشواهد الأثرية', en: 'Archaeological', evidence: ['history', 'primary_sources'], rule: 'الأثر يُعرض بدرجة ثبوته ولا يُحمل على الآية قسراً.' },
    { id: 87, axis: 3, mode: 'contextual', key: 'anthropological', ar: 'أعراف العرب وقت النزول', en: 'Arabian Customs', evidence: ['history', 'asbab', 'social_history'], rule: 'وثق العرف من مصدر قريب من زمنه.' },
    { id: 88, axis: 3, mode: 'contextual', key: 'comparative_scripture', ar: 'المقارنة بالكتب السابقة', en: 'Comparative Scripture', evidence: ['quran', 'primary_sources', 'history'], rule: 'قارن النصوص بأمانة ولا تجعلها حاكمة على معنى القرآن.' },
    { id: 89, axis: 3, mode: 'contextual', key: 'civilizational', ar: 'السنن الإلهية والعمران', en: 'Divine Patterns & Civilization', evidence: ['quran', 'cross_ayah', 'tafsir'], rule: 'استقرئ المواضع كلها قبل تقرير سُنّة مطردة.' },
    { id: 90, axis: 3, mode: 'contextual', key: 'political', ar: 'فهم الحكم والشأن العام', en: 'Governance', evidence: ['quran', 'sunnah', 'fiqh'], rule: 'اعرض الأقوال المختلفة ولا تنتصر لتيار.' },
    { id: 91, axis: 3, mode: 'contextual', key: 'economic', ar: 'الفهم الاقتصادي', en: 'Economic', evidence: ['quran', 'fiqh', 'tafsir'], rule: 'ميّز القيمة المنصوصة من النموذج الاقتصادي المقترح.' },
    { id: 92, axis: 3, mode: 'contextual', key: 'educational', ar: 'الفهم التربوي', en: 'Pedagogical', evidence: ['quran', 'sunnah', 'tafsir'], rule: 'استخرج الهدي التربوي ووسمه استنباطاً.' },
    { id: 93, axis: 3, mode: 'contextual', key: 'family_ethics', ar: 'أخلاق المعاملة', en: 'Interpersonal Ethics', evidence: ['quran', 'sunnah', 'tafsir'], rule: 'اربط الخلق بنصه وسياقه ولا تعمم خارج دلالته.' },
    { id: 94, axis: 3, mode: 'contextual', key: 'environmental', ar: 'الفهم البيئي', en: 'Environmental', evidence: ['quran', 'sunnah', 'usul'], rule: 'لا تُسقط مفاهيم معاصرة على اللفظ دون إعلان ذلك.' },
    { id: 95, axis: 3, mode: 'contextual', key: 'legal_comparative', ar: 'المقارنة بالأنظمة القانونية', en: 'Comparative Law', evidence: ['fiqh', 'usul', 'history'], rule: 'قارن البنية والمقصد دون مساواة متكلفة.' },
    { id: 96, axis: 3, mode: 'reasoning', key: 'psychological_themes', ar: 'موضوعات النفس الإنسانية', en: 'Human Psyche Themes', evidence: ['quran', 'tafsir', 'cross_ayah'], rule: 'صف ما ينص عليه القرآن دون تشخيص ولا إسقاط نظريات.' },
    { id: 97, axis: 4, mode: 'hypothesis', key: 'scientific', ar: 'الإشارات الكونية والعلمية', en: 'Cosmic & Scientific Signs', evidence: ['quran', 'tafsir', 'verified_data'], rule: 'لا تربط الآية بنظرية متغيرة، ووسم الربط فرضية.' },
    { id: 98, axis: 4, mode: 'hypothesis', key: 'network', ar: 'التحليل الشبكي للمفاهيم', en: 'Concept Network', evidence: ['cross_ayah', 'topics'], rule: 'أعلن معيار الربط؛ الاقتران لا يعني دلالة.' },
    { id: 99, axis: 2, mode: 'analysis', key: 'corpus_statistics', ar: 'إحصاء المدونة', en: 'Corpus Statistics', evidence: ['verified_data', 'statistics'], rule: 'أعلن وحدة العد وقواعده ولا تنتقِ ما يوافق النتيجة.' },
    { id: 100, axis: 4, mode: 'hypothesis', key: 'counterfactual', ar: 'السؤال الافتراضي المقابل', en: 'Counterfactual', evidence: ['quran', 'tafsir'], rule: 'اسأل ماذا لو اختلف اللفظ للفهم فقط، ولا تغير النص ولا تنسب شيئاً.' },
    { id: 101, axis: 4, mode: 'hypothesis', key: 'analogical', ar: 'الفهم بالنظائر والقياس العقلي', en: 'Analogical', evidence: ['quran', 'cross_ayah'], rule: 'اذكر وجه الشبه وموضع انكساره.' },
    { id: 102, axis: 4, mode: 'reasoning', key: 'causal', ar: 'السببية والغائية', en: 'Causal & Teleological', evidence: ['quran', 'tafsir', 'logic'], rule: 'ميّز التعليل المنصوص من المستنبط.' },
    { id: 103, axis: 4, mode: 'reasoning', key: 'logical_argument', ar: 'البرهان وبنية الحجة', en: 'Logical Argument', evidence: ['quran', 'logic', 'tafsir'], rule: 'اعرض المقدمات والنتيجة ولا تفرض قالباً ليس في النص.' },
    { id: 104, axis: 4, mode: 'verification', key: 'falsification', ar: 'اختبار النقض', en: 'Falsification', evidence: ['all_sources'], rule: 'ابحث عن شاهد يبطل الفرضية قبل البحث عما يؤيدها.' },
    { id: 105, axis: 4, mode: 'verification', key: 'bias_audit', ar: 'كشف الانحياز المسبق', en: 'Bias Audit', evidence: ['all_sources', 'method_log'], rule: 'صرّح بالافتراض المسبق وانظر هل حملت النص عليه.' },
    { id: 106, axis: 4, mode: 'reasoning', key: 'questioning', ar: 'توليد الأسئلة البحثية', en: 'Research Questions', evidence: ['quran', 'tafsir', 'text'], rule: 'اطرح أسئلة قابلة للبحث دون تضمين جوابها.' },
    { id: 107, axis: 4, mode: 'reflection', key: 'tadabbur', ar: 'التدبر العملي', en: 'Practical Tadabbur', evidence: ['quran', 'text', 'tafsir'], rule: 'التدبر انعكاس شخصي لا يُنسب للتفسير ولا يخالفه.' },
    { id: 108, axis: 4, mode: 'reflection', key: 'names_attributes', ar: 'تدبر أسماء الله وصفاته', en: 'Divine Names & Attributes', evidence: ['quran', 'sunnah', 'creed'], rule: 'أثبت ما ثبت دون تكييف، واعرض الخلاف بأمانة.' },
    { id: 109, axis: 4, mode: 'reflection', key: 'eschatological', ar: 'آيات الآخرة والغيب', en: 'Eschatological', evidence: ['quran', 'sunnah', 'creed'], rule: 'اقتصر على الثابت ولا تحدد زمناً أو كيفية بلا نص.' },
    { id: 110, axis: 4, mode: 'reflection', key: 'supplication', ar: 'أدعية القرآن', en: 'Quranic Supplications', evidence: ['quran', 'sunnah', 'tafsir'], rule: 'بيّن قائل الدعاء وسياقه ومعناه.' },
    { id: 111, axis: 4, mode: 'reflection', key: 'transformative', ar: 'أثر الفهم في العمل', en: 'Transformative', evidence: ['quran', 'sunnah', 'text'], rule: 'حوّل المعنى إلى أسئلة عمل دون إلزام بما لم يلزم به النص.' }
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
