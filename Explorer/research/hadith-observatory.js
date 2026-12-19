/* Explorer Hadith Observatory — local, source-preserving hadith corpus analysis. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirHadithObservatory = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ALGORITHM = 'hadith-observatory-v1';
  var DATASET = 'Open Hadith Data (Jaguar16)';
  var DATASET_URL = 'https://github.com/Jaguar16/open-hadith-data';
  var DATA_LICENSE = 'CC0 1.0 for structured data; Arabic text is stated as public domain by dataset publisher; English translations are excluded.';
  var GRADES = ['sahih', 'hasan', 'daif', 'maudu'];
  function normalize(value) {
    return String(value == null ? '' : value).normalize('NFKC')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\uFEFF]/g, '')
      .replace(/[آأإٱٲٳٵ]/g, 'ا').replace(/[ىیئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه')
      .toLowerCase().trim();
  }
  function gradeKey(value) {
    var v = String(value == null ? '' : value).trim().toLowerCase();
    return GRADES.indexOf(v) >= 0 ? v : (v ? 'other' : 'ungraded');
  }
  function parseCollection(input) {
    if (!input || typeof input !== 'object' || !input.collection || typeof input.collection !== 'object') {
      throw new Error('ملف JSON لا يحتوي على كائن collection صالح.');
    }
    var meta = input.collection;
    if (!String(meta.id || '').trim() || !String(meta.name_ar || meta.name_en || '').trim()) {
      throw new Error('بيانات المصنّف ناقصة: يلزم collection.id واسم المصنّف.');
    }
    var records = [], skipped = 0;
    function add(h, book) {
      if (!h || typeof h !== 'object') { skipped++; return; }
      var matn = String(h.matn_ar || '').trim();
      var full = String(h.text_ar || '').trim();
      var text = matn || full;
      if (!text) { skipped++; return; }
      records.push({
        collectionId: String(meta.id),
        collectionNameAr: String(meta.name_ar || ''),
        collectionNameEn: String(meta.name_en || ''),
        collectionAuthorAr: String(meta.author_ar || ''),
        bookNumber: book && book.book_number != null ? String(book.book_number) : '',
        bookNameAr: book && book.name_ar ? String(book.name_ar) : '',
        chapterNumber: h.chapter_number == null ? null : h.chapter_number,
        hadithNumber: String(h.hadith_number == null ? '' : h.hadith_number),
        reference: String(h.reference || (meta.name_ar || meta.name_en || meta.id) + ' ' + (h.hadith_number || '')),
        textAr: full || matn,
        matnAr: matn || full,
        isnadAr: String(h.isnad_ar || ''),
        closingAr: String(h.closing_ar || ''),
        narrator: String(h.narrator || ''),
        sourceGrade: h.source_grade == null ? '' : String(h.source_grade).trim().toLowerCase(),
        gradeAr: String(h.grade_ar || ''),
        gradeEn: String(h.grade_en || ''),
        sourceReference: String(h.source_reference || ''),
        hasVariants: h.has_variants === true,
        urlSource: String(h.url_source || ''),
        scrapedAt: String(meta.scraped_at || ''),
        dataset: DATASET,
        datasetUrl: DATASET_URL,
        datasetLicense: DATA_LICENSE
      });
    }
    if (Array.isArray(input.hadiths)) input.hadiths.forEach(function (h) { add(h, null); });
    if (Array.isArray(input.books)) input.books.forEach(function (book) {
      if (book && Array.isArray(book.hadiths)) book.hadiths.forEach(function (h) { add(h, book); });
    });
    if (!records.length) throw new Error('لم يُعثر على أحاديث عربية في books[].hadiths أو hadiths[].');
    return {
      algorithm: ALGORITHM,
      dataset: DATASET,
      datasetUrl: DATASET_URL,
      license: DATA_LICENSE,
      collection: { id: String(meta.id), nameAr: String(meta.name_ar || ''), nameEn: String(meta.name_en || ''), authorAr: String(meta.author_ar || ''), scrapedAt: String(meta.scraped_at || '') },
      records: records,
      importedCount: records.length,
      skippedCount: skipped,
      note: 'بيانات مستخرجة آلياً بحسب ناشر المجموعة؛ يلزم الرجوع إلى المصدر والطبعات المحققة. درجة الحديث لا تُستنتج من اسم الكتاب، وتُعرض فقط إذا كانت موجودة صراحة في الحقل المصدر.'
    };
  }
  function combineCollections(collections) {
    var seen = Object.create(null), records = [], sources = [], duplicates = 0;
    (Array.isArray(collections) ? collections : []).forEach(function (item) {
      if (!item || !Array.isArray(item.records)) return;
      sources.push(item.collection);
      item.records.forEach(function (r) {
        var key = r.collectionId + '|' + r.reference + '|' + r.hadithNumber;
        if (seen[key]) { duplicates++; return; }
        seen[key] = true; records.push(r);
      });
    });
    return { algorithm: ALGORITHM, dataset: DATASET, records: records, collections: sources, count: records.length, duplicateRecordsSkipped: duplicates };
  }
  function summarize(corpus) {
    var records = corpus && Array.isArray(corpus.records) ? corpus.records : [];
    var collections = Object.create(null), grades = Object.create(null), withIsnad = 0, withMatn = 0, variants = 0;
    records.forEach(function (r) {
      var c = r.collectionId || 'unknown';
      collections[c] = (collections[c] || 0) + 1;
      var g = gradeKey(r.sourceGrade);
      grades[g] = (grades[g] || 0) + 1;
      if (r.isnadAr) withIsnad++;
      if (r.matnAr) withMatn++;
      if (r.hasVariants) variants++;
    });
    return { algorithm: ALGORITHM, totalHadiths: records.length, collectionCount: Object.keys(collections).length,
      collections: collections, explicitSourceGrades: grades, withIsnad: withIsnad, withArabicMatn: withMatn,
      variantFlags: variants, ungradedCount: grades.ungraded || 0,
      note: 'هذه إحصاءات للملفات المستوردة فقط. غياب الدرجة يعني أنها غير متاحة في الملف، ولا يعني صحة الحديث أو ضعفه.' };
  }
  function search(corpus, query, options) {
    options = options || {};
    var q = normalize(query), limit = Math.max(1, Math.min(100, Number(options.limit) || 30));
    if (q.length < 2) return { query: q, totalMatches: 0, matches: [], note: 'أدخل حرفين على الأقل.' };
    var rows = (corpus && Array.isArray(corpus.records) ? corpus.records : []).filter(function (r) {
      if (options.collectionId && r.collectionId !== options.collectionId) return false;
      if (options.grade && gradeKey(r.sourceGrade) !== options.grade) return false;
      return normalize(r.matnAr || r.textAr).indexOf(q) >= 0;
    });
    return { algorithm: ALGORITHM, query: q, totalMatches: rows.length, matches: rows.slice(0, limit),
      truncated: rows.length > limit, note: 'بحث نصي بعد تطبيع معلن؛ لا يثبت التطابق النصي وحدة الرواية أو صحة الإسناد.' };
  }
  function findAbjadMatches(corpus, term, letterSystems, options) {
    options = options || {};
    if (!letterSystems || typeof letterSystems.analyzeWord !== 'function') throw new Error('وحدة حساب أبجد غير متاحة.');
    var target = letterSystems.analyzeWord(term);
    if (!target.letterCount) return { target: target, matches: [], matchCount: 0 };
    var words = Object.create(null), records = corpus && Array.isArray(corpus.records) ? corpus.records : [];
    records.forEach(function (r) {
      var seenInRecord = Object.create(null);
      normalize(r.matnAr || r.textAr).split(/[^\p{L}\p{N}]+/u).filter(Boolean).forEach(function (word) {
        var entry = words[word] || (words[word] = { word: word, occurrences: 0, hadiths: Object.create(null), collections: Object.create(null), refs: [] });
        entry.occurrences++;
        var ref = r.collectionId + ':' + r.reference;
        entry.hadiths[ref] = true;
        entry.collections[r.collectionId] = true;
        if (!seenInRecord[word]) { if (entry.refs.length < 8) entry.refs.push(r.reference); seenInRecord[word] = true; }
      });
    });
    var matches = Object.keys(words).map(function (word) {
      var e = words[word];
      return { word: word, value: letterSystems.analyzeWord(word).value, occurrences: e.occurrences,
        hadithCount: Object.keys(e.hadiths).length, collectionCount: Object.keys(e.collections).length, sampleReferences: e.refs };
    }).filter(function (x) { return x.value === target.value && x.word !== target.normalized; })
      .sort(function (a, b) { return b.occurrences - a.occurrences || a.word.localeCompare(b.word); });
    var limit = Math.max(1, Math.min(100, Number(options.limit) || 25));
    return { algorithm: ALGORITHM, system: target.system, target: target, totalDistinctWords: Object.keys(words).length,
      matchCount: matches.length, matches: matches.slice(0, limit), truncated: matches.length > limit,
      note: 'تصادم عددي داخل المتون المستوردة وفق جدول أبجد المختار؛ لا يثبت ترادفاً أو اشتقاقاً أو صلة دلالية أو قصداً.' };
  }
  return { ALGORITHM: ALGORITHM, DATASET: DATASET, DATASET_URL: DATASET_URL, DATA_LICENSE: DATA_LICENSE,
    normalize: normalize, gradeKey: gradeKey, parseCollection: parseCollection, combineCollections: combineCollections,
    summarize: summarize, search: search, findAbjadMatches: findAbjadMatches };
}));
