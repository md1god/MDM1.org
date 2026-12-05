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
  var STORE_KEY = 'mufassir.quran.corpus.v1';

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
    if (cached) return cached;
    options = options || {};
    if (options.store) {
      try {
        var saved = await options.store.get('kv', STORE_KEY);
        if (saved && saved.value && validateCorpus(saved.value).ok) { cached = saved.value; return cached; }
      } catch (e) {}
    }
    var url = options.url || (typeof document !== 'undefined' ? new URL('quran/quran-corpus.json.gz.b64', document.baseURI).href : null);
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
      cached = corpus;
      return cached;
    } catch (error) { throw error; }
  }

  async function importHtml(file, store) {
    if (!file || typeof file.text !== 'function') throw new Error('ملف المصحف غير صالح.');
    if (file.size > 15 * 1024 * 1024) throw new Error('حجم ملف المصحف أكبر من الحد المسموح (15MB).');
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
      if (surah.number !== i + 1) errors.push('ترتيب السورة ' + (i + 1));
      if (!Array.isArray(surah.ayahs) || surah.ayahs.length !== surah.ayah_count) errors.push('عدد آيات السورة ' + (i + 1));
      if (surah.basmala_display) basmalas++;
      (surah.ayahs || []).forEach(function (ayah, j) {
        total++;
        if (ayah.number !== j + 1 || !String(ayah.text || '').trim()) errors.push('ترقيم/نص الآية ' + (i + 1) + ':' + (j + 1));
      });
    });
    if (total !== 6236 || (corpus && corpus.ayah_count !== total)) errors.push('إجمالي الآيات لا يساوي 6236');
    if (basmalas !== 112) errors.push('عدد مواضع البسملة المستقلة لا يساوي 112');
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
  function getContext(corpus, surahNumber, ayahNumber, radius) {
    var surah = getSurah(corpus, surahNumber);
    if (!surah) return [];
    radius = Math.max(0, Math.min(10, Number(radius) || 0));
    var n = Number(ayahNumber);
    if (!Number.isInteger(n) || n < 1 || n > surah.ayahs.length) return [];
    return surah.ayahs.slice(Math.max(0, n - 1 - radius), Math.min(surah.ayahs.length, n + radius));
  }
  function search(corpus, query, limit) {
    var q = normalize(query), parts = tokens(query);
    if (!q || !parts.length || !corpus || !Array.isArray(corpus.surahs)) return [];
    limit = Math.max(1, Math.min(100, Number(limit) || 30));
    var found = [];
    corpus.surahs.forEach(function (surah) {
      surah.ayahs.forEach(function (ayah) {
        var text = normalize(ayah.text);
        var phrase = text.indexOf(q) !== -1;
        var matched = parts.filter(function (part) { return text.indexOf(part) !== -1; });
        if (!phrase && !matched.length) return;
        var score = (phrase ? 1000 : 0) + matched.length * 10 + matched.length / parts.length;
        found.push({
          surah_number: surah.number, surah_name: surah.name, ayah_number: ayah.number,
          text: ayah.text, score: score,
          match_type: phrase ? 'phrase' : (matched.length === parts.length ? 'all_terms' : 'partial_terms')
        });
      });
    });
    found.sort(function (a, b) { return b.score - a.score || a.surah_number - b.surah_number || a.ayah_number - b.ayah_number; });
    return found.slice(0, limit);
  }

  return {
    load: load, importHtml: importHtml, validateCorpus: validateCorpus,
    normalizeForSearch: normalize, getSurah: getSurah, getAyah: getAyah,
    getContext: getContext, search: search
  };
}));
