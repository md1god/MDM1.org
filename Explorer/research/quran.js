/* Explorer Quran corpus — immutable source text + ayah-level retrieval.
   User-provided corpus is stored locally; source provenance/riwayah are not asserted.
   Search normalization is a separate transient copy and never changes the displayed text. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || null;
  var api = factory(util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirQuran = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  var cached = null;
  var cachedSourceUrl = null;
  var STORE_KEY = 'mufassir.quran.corpus.v1';
  var EXPECTED_AYAH_COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];

  function normalize(text) {
    if (util && typeof util.normalizeForSearch === 'function') return util.normalizeForSearch(text);
    return String(text == null ? '' : text).normalize('NFC')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\uFEFF]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, '\u0627')
      .replace(/[\u0649\u06CC]/g, '\u064A').replace(/[\u0624]/g, '\u0648')
      .replace(/[\u0626]/g, '\u064A').replace(/[\u0629]/g, '\u0647')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function tokens(text) { return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean); }

  async function load(options) {
    options = options || {};
    // A cached copy is reused only when no different explicit URL was requested.
    if (cached && (!options.url || options.url === cachedSourceUrl)) return cached;
    if (options.store) {
      try {
        var saved = await options.store.get('kv', STORE_KEY);
        if (saved && saved.value && validateCorpus(saved.value).ok) { cached = saved.value; cachedSourceUrl = null; return cached; }
      } catch (e) {}
    }
    var url = options.url || null;
    // No bundled default corpus is shipped with the app; without an explicit
    // URL or a saved import, return null so the UI shows manual import
    // instead of a guaranteed 404 from a default fetch.
    if (!url || typeof fetch !== 'function') return null;
    try {
      var res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) { if (res.status === 404) return null; throw new Error('تعذر تحميل قاعدة القرآن: HTTP ' + res.status); }
      if (typeof DecompressionStream !== 'function') throw new Error('هذا المتصفح لا يدعم فك ضغط قاعدة القرآن (gzip).');
      var encoded = await res.text();
      var binary = atob(encoded.replace(/\s+/g, ''));
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      var corpus = JSON.parse(await new Response(stream).text());
      var check = validateCorpus(corpus);
      if (!check.ok) throw new Error('فشل فحص بنية المصحف: ' + check.errors.join('؛ '));
      cached = corpus; cachedSourceUrl = url;
      return cached;
    } catch (error) { throw error; }
  }

  async function importHtml(file, store) {
    if (!file || typeof file.text !== 'function') throw new Error('ملف المصحف غير صالح.');
    if (file.size > 15 * 1024 * 1024) throw new Error('حجم ملف المصحف أكبر من الحد المسموح (15MB).');
    if (typeof crypto === 'undefined' || !crypto.subtle || typeof file.arrayBuffer !== 'function') throw new Error('تعذر حساب بصمة SHA-256 للملف؛ أوقفنا الاستيراد حفاظاً على سلامة المصدر.');
    var html = await file.text();
    if (typeof DOMParser !== 'function') throw new Error('استيراد HTML يتطلب متصفحاً يدعم DOMParser.');
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var sections = Array.prototype.slice.call(doc.querySelectorAll('section.surah'));
    var surahs = sections.map(function (section, index) {
      var heading = section.querySelector('h2');
      var title = heading ? heading.textContent.trim() : '';
      var match = title.match(/\((\d+)\)\s*(.*)/);
      if (!match) throw new Error('تعذر قراءة عنوان السورة رقم ' + (index + 1));
      var ayahs = Array.prototype.slice.call(section.querySelectorAll('p.ayah')).map(function (p) {
        var marker = p.querySelector('.num');
        var digits = marker ? marker.textContent.replace(/[^0-9٠-٩]/g, '').replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }) : '';
        var clone = p.cloneNode(true);
        var number = clone.querySelector('.num');
        if (number) number.remove();
        return { number: Number(digits), text: clone.textContent.replace(/^\s+/, '').trim() };
      });
      var basmala = section.querySelector('p.basmala');
      return {
        number: Number(match[1]), name: match[2], ayah_count: ayahs.length,
        basmala_display: !!basmala, basmala_text: basmala ? basmala.textContent.trim() : null,
        ayahs: ayahs
      };
    });
    var sourceHash = null;
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle) {
        var digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        sourceHash = Array.prototype.map.call(new Uint8Array(digest), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      }
    } catch (e) {}
    var corpus = {
      schema_version: 1,
      source: {
        file_name: file.name || 'quran.html', sha256: sourceHash, size_bytes: file.size || null,
        provenance: 'ملف HTML اختاره المستخدم؛ لم يتم توثيق الرواية أو المصدر الخارجي بصورة مستقلة.',
        validation: 'فحص بنيوي آلي لعدد السور والآيات وتسلسل أرقامها فقط؛ ليس تصديقاً على الرسم أو الرواية.'
      },
      surah_count: surahs.length,
      ayah_count: surahs.reduce(function (n, surah) { return n + surah.ayah_count; }, 0),
      surahs: surahs
    };
    var check = validateCorpus(corpus);
    if (!check.ok) throw new Error('لم يُستورد الملف: ' + check.errors.join('؛ '));
    if (store) await store.put('kv', { id: STORE_KEY, value: corpus });
    cached = corpus;
    return corpus;
  }

  function validateCorpus(corpus) {
    var errors = [];
    if (!corpus || corpus.schema_version !== 1) errors.push('schema_version غير مدعوم');
    if (!corpus || !Array.isArray(corpus.surahs) || corpus.surahs.length !== 114) errors.push('عدد السور ليس 114');
    var total = 0, basmalas = 0;
    (corpus && Array.isArray(corpus.surahs) ? corpus.surahs : []).forEach(function (surah, i) {
      if (!surah || typeof surah !== 'object') { errors.push('السورة ' + (i + 1) + ' فارغة'); return; }
      if (surah.number !== i + 1) errors.push('ترتيب السورة ' + (i + 1));
      if (!String(surah.name || '').trim()) errors.push('اسم السورة ' + (i + 1) + ' مفقود');
      if (surah.ayah_count !== EXPECTED_AYAH_COUNTS[i]) errors.push('العدد المرجعي لآيات السورة ' + (i + 1) + ' غير مطابق');
      if (!Array.isArray(surah.ayahs) || surah.ayahs.length !== surah.ayah_count) errors.push('عدد آيات السورة ' + (i + 1));
      if (surah.basmala_display) basmalas++;
      (surah.ayahs || []).forEach(function (ayah, j) {
        total++;
        if (!ayah || ayah.number !== j + 1 || !String(ayah.text || '').trim()) errors.push('ترقيم/نص الآية ' + (i + 1) + ':' + (j + 1));
      });
    });
    if (total !== 6236 || (corpus && corpus.ayah_count !== total)) errors.push('إجمالي الآيات لا يساوي 6236');
    if (basmalas !== 112) errors.push('عدد مواضع البسملة المستقلة لا يساوي 112');
    if (!corpus || !corpus.source || !/^[0-9a-f]{64}$/.test(String(corpus.source.sha256 || ''))) errors.push('بصمة SHA-256 للمصدر مفقودة أو غير صالحة');
    if (!corpus || !corpus.source || !(Number(corpus.source.size_bytes) > 0)) errors.push('حجم ملف المصدر مفقود');
    return { ok: errors.length === 0, errors: errors, surahCount: corpus && corpus.surahs ? corpus.surahs.length : 0, ayahCount: total };
  }

  function getSurah(corpus, number) {
    number = Number(number);
    return corpus && Array.isArray(corpus.surahs) ? corpus.surahs[number - 1] || null : null;
  }
  function getAyah(corpus, surahNumber, ayahNumber) {
    var surah = getSurah(corpus, surahNumber);
    return surah ? surah.ayahs[Number(ayahNumber) - 1] || null : null;
  }
  // Short fragments are accepted only when they match a complete standalone Arabic token.
  // This preserves valid Quranic openings such as ص and طه while rejecting clipped word fragments.
  var MIN_QUOTE_ARABIC_LETTERS = 3;
  function hasStandaloneExactMatch(text, candidate) {
    var boundary = /[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FC\u064B-\u065F\u0670]/;
    var from = 0, index;
    while ((index = text.indexOf(candidate, from)) !== -1) {
      var before = index > 0 ? text.charAt(index - 1) : '';
      var afterIndex = index + candidate.length;
      var after = afterIndex < text.length ? text.charAt(afterIndex) : '';
      if (!boundary.test(before) && !boundary.test(after)) return true;
      from = index + 1;
    }
    return false;
  }
  function verifyQuote(corpus, surahNumber, ayahNumber, quote) {
    var ayah = getAyah(corpus, surahNumber, ayahNumber);
    if (!ayah) return { ok: false, status: 'invalid_reference' };
    if (typeof quote !== 'string' || !quote.trim()) return { ok: false, status: 'empty_quote' };
    var candidate = quote.trim();
    var arabicLetters = candidate.match(/[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FC]/g) || [];
    var exact = ayah.text.indexOf(candidate) !== -1;
    if (!exact) {
      return { ok: false, status: 'quote_rejected', surah_number: Number(surahNumber), ayah_number: Number(ayahNumber) };
    }
    if (arabicLetters.length < MIN_QUOTE_ARABIC_LETTERS && !hasStandaloneExactMatch(ayah.text, candidate)) {
      return { ok: false, status: 'quote_too_short', minimum_arabic_letters: MIN_QUOTE_ARABIC_LETTERS };
    }
    return {
      ok: true,
      status: 'exact_substring',
      surah_number: Number(surahNumber),
      ayah_number: Number(ayahNumber)
    };
  }

  function getContext(corpus, surahNumber, ayahNumber, radius) {
    var surah = getSurah(corpus, surahNumber);
    if (!surah) return [];
    radius = Math.max(0, Math.min(10, Number(radius) || 0));
    var n = Number(ayahNumber);
    if (!Number.isInteger(n) || n < 1 || n > surah.ayahs.length) return [];
    return surah.ayahs.slice(Math.max(0, n - 1 - radius), Math.min(surah.ayahs.length, n + radius));
  }
  /* Normalize the corpus ONCE into a flat, searchable index (per corpus object).
     Re-normalizing 6,236 ayahs on every keystroke was the dominant cost. */
  var indexRef = null, indexRows = null;
  function getIndex(corpus) {
    if (indexRef === corpus && indexRows) return indexRows;
    var rows = [];
    (corpus && Array.isArray(corpus.surahs) ? corpus.surahs : []).forEach(function (surah) {
      if (!surah || !Array.isArray(surah.ayahs)) return;
      surah.ayahs.forEach(function (ayah) {
        if (!ayah) return;
        rows.push({ surah_number: surah.number, surah_name: surah.name, ayah_number: ayah.number, text: ayah.text, norm: normalize(ayah.text) });
      });
    });
    indexRef = corpus; indexRows = rows;
    return rows;
  }

  function search(corpus, query, limit) {
    var q = normalize(query), parts = tokens(query);
    if (!q || !parts.length || !corpus || !Array.isArray(corpus.surahs)) return [];
    // 0 is a valid-ish request but must not silently become 30; treat null/undefined as default.
    var raw = (limit == null || limit === '') ? 30 : Number(limit);
    limit = Math.max(1, Math.min(100, isFinite(raw) ? raw : 30));
    var found = [];
    getIndex(corpus).forEach(function (row) {
      var text = row.norm;
      var phrase = text.indexOf(q) !== -1;
      var matched = parts.filter(function (part) { return text.indexOf(part) !== -1; });
      if (!phrase && !matched.length) return;
      var score = (phrase ? 1000 : 0) + matched.length * 10 + matched.length / parts.length;
      found.push({
        surah_number: row.surah_number, surah_name: row.surah_name, ayah_number: row.ayah_number,
        text: row.text, score: score,
        match_type: phrase ? 'phrase' : (matched.length === parts.length ? 'all_terms' : 'partial_terms')
      });
    });
    found.sort(function (a, b) { return b.score - a.score || a.surah_number - b.surah_number || a.ayah_number - b.ayah_number; });
    return found.slice(0, limit);
  }

  return {
    load: load, importHtml: importHtml, validateCorpus: validateCorpus,
    normalizeForSearch: normalize, getSurah: getSurah, getAyah: getAyah,
    getContext: getContext, verifyQuote: verifyQuote, search: search
  };
}));
