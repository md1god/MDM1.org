/* Quranpedia-backed, ayah-grounded tafsir retrieval.
   Live API only: no bulk scraping, mirroring, or permanent copy of third-party texts.
   Every returned passage retains book/author/part/page/ayah provenance. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirTafsirRAG = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_BASE = 'https://api.quranpedia.net/v1';
  var MAX_AYAHS = 8;
  var MAX_BOOKS = 6;
  var PRIORITY = [
    /الطبري|tabari/i, /ابن كثير|ibn.?kathir/i, /القرطبي|qurtubi/i,
    /البغوي|baghaw/i, /السعدي|sa.?adi/i, /الجلالين|jalalayn/i
  ];

  function asArray(value) {
    if (Array.isArray(value)) return value;
    if (value && Array.isArray(value.items)) return value.items;
    if (value && Array.isArray(value.data)) return value.data;
    return [];
  }

  function parseAyahRefs(value) {
    var refs = [];
    String(value || '').split(',').forEach(function (item) {
      var m = item.trim().match(/^(\d{1,3}):(\d{1,3})(?:-(?:(\d{1,3}):)?(\d{1,3}))?$/);
      if (!m) return;
      var s1 = Number(m[1]), a1 = Number(m[2]);
      var s2 = m[3] ? Number(m[3]) : s1, a2 = m[4] ? Number(m[4]) : a1;
      if (s1 < 1 || s1 > 114 || s2 !== s1 || a1 < 1 || a2 < a1 || a2 - a1 > 30) return;
      for (var a = a1; a <= a2; a++) refs.push({ surah_number: s1, ayah_number: a });
    });
    return refs;
  }

  function uniqueRefs(refs, limit) {
    var seen = Object.create(null), out = [];
    (refs || []).forEach(function (ref) {
      var s = Number(ref.surah_number), a = Number(ref.ayah_number);
      if (!Number.isInteger(s) || s < 1 || s > 114 || !Number.isInteger(a) || a < 1) return;
      var key = s + ':' + a;
      if (seen[key]) return;
      seen[key] = true;
      out.push({ surah_number: s, ayah_number: a, surah_name: ref.surah_name || null });
    });
    return out.slice(0, limit || MAX_AYAHS);
  }

  function pickDefaultBooks(books, limit) {
    var list = asArray(books).filter(function (book) {
      return book && Number.isInteger(Number(book.id)) && (!book.language || !book.language.code || book.language.code === 'ar');
    });
    var chosen = [];
    PRIORITY.forEach(function (pattern) {
      var match = list.find(function (book) {
        return pattern.test([book.name, book.short_name, book.author].join(' ')) &&
          !chosen.some(function (x) { return Number(x.id) === Number(book.id); });
      });
      if (match) chosen.push(match);
    });
    if (!chosen.length) chosen = list.slice(0, limit || MAX_BOOKS);
    return chosen.slice(0, limit || MAX_BOOKS);
  }

  function createClient(options) {
    options = options || {};
    var base = String(options.baseUrl || DEFAULT_BASE).replace(/\/$/, '');
    var fetcher = options.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!fetcher) throw new Error('fetch غير متاح؛ تعذر الاتصال بمصدر التفسير.');

    async function get(path) {
      var response = await fetcher(base + path, { method: 'GET', headers: { Accept: 'application/json' } });
      if (!response || !response.ok) {
        var status = response ? response.status : 'no-response';
        throw new Error('Quranpedia HTTP ' + status);
      }
      return response.json();
    }

    async function searchTopics(query) {
      var q = String(query || '').trim();
      if (q.length < 2) return [];
      var result = await get('/search/' + encodeURIComponent(q) + '/topics');
      return asArray(result).reduce(function (all, item) {
        return all.concat(parseAyahRefs(item.ayahs || item.ayah_references || ''));
      }, []);
    }

    async function listBooks(surahNumber) {
      var s = Number(surahNumber);
      if (!Number.isInteger(s) || s < 1 || s > 114) throw new Error('رقم السورة غير صالح.');
      return asArray(await get('/surah/tafsirs/' + s));
    }

    async function getAyahTafsir(ref, book) {
      var s = Number(ref.surah_number), a = Number(ref.ayah_number), id = Number(book.id);
      if (!Number.isInteger(s) || s < 1 || s > 114 || !Number.isInteger(a) || a < 1 || !Number.isInteger(id) || id < 1) {
        throw new Error('مرجع الآية أو الكتاب غير صالح.');
      }
      var result = await get('/ayah/' + s + '/' + a + '/book/' + id);
      var meta = result.book || book;
      var content = asArray(result.content);
      return content.filter(function (part) { return part && typeof part.text === 'string' && part.text.trim(); }).map(function (part, index) {
        return {
          id: 'quranpedia:' + id + ':' + s + ':' + a + ':' + index,
          chunkId: 'quranpedia:' + id + ':' + s + ':' + a + ':' + index,
          file: 'تفسير ' + (meta.name || book.name || ('كتاب ' + id)),
          section: s + ':' + a,
          location: 'سورة ' + s + '، آية ' + a,
          snippet: part.text.length > 320 ? part.text.slice(0, 320) + '…' : part.text,
          score: 0.8,
          kind: 'tafsir', category: 'TAFSIR_QUOTE',
          source: 'Quranpedia',
          sourceUrl: 'https://quranpedia.net',
          apiUrl: base + '/ayah/' + s + '/' + a + '/book/' + id,
          bookId: id, book: meta.name || book.name || ('كتاب ' + id),
          author: (meta.author && (meta.author.ar_name || meta.author.full_name)) || book.author || null,
          surah_number: s, ayah_number: a,
          part: part.part == null ? null : part.part,
          page: part.page == null ? null : part.page,
          ayahs: part.ayahs || (s + ':' + a),
          text: part.text,
          exact: true
        };
      });
    }

    async function retrieve(question, corpus, options2) {
      options2 = options2 || {};
      var refs = [];
      try { refs = refs.concat(await searchTopics(String(question || '').slice(0, 180))); }
      catch (e) { if (options2.onWarning) options2.onWarning('تعذر البحث في موضوعات Quranpedia: ' + e.message); }
      if (corpus && options2.quranSearch && typeof options2.quranSearch === 'function') {
        refs = refs.concat(options2.quranSearch(corpus, question, MAX_AYAHS));
      }
      refs = uniqueRefs(refs, options2.maxAyahs || MAX_AYAHS);
      if (!refs.length) return { refs: [], books: [], evidence: [], warnings: ['لم يُعثر على آيات مرتبطة بالسؤال في البحث النصي أو الموضوعي.'] };

      var books = [];
      if (Array.isArray(options2.bookIds) && options2.bookIds.length) {
        var ids = options2.bookIds.map(Number).filter(function (id) { return Number.isInteger(id) && id > 0; }).slice(0, MAX_BOOKS);
        var catalog = await listBooks(refs[0].surah_number);
        books = catalog.filter(function (book) { return ids.indexOf(Number(book.id)) !== -1; });
      } else {
        books = pickDefaultBooks(await listBooks(refs[0].surah_number), options2.maxBooks || MAX_BOOKS);
      }

      var jobs = [];
      refs.forEach(function (ref) {
        books.forEach(function (book) { jobs.push({ ref: ref, book: book }); });
      });
      var evidence = [], warnings = [];
      var concurrency = Math.max(1, Math.min(4, Number(options2.concurrency) || 3));
      for (var i = 0; i < jobs.length; i += concurrency) {
        var batch = await Promise.all(jobs.slice(i, i + concurrency).map(function (job) {
          return getAyahTafsir(job.ref, job.book).catch(function (error) {
            warnings.push(job.ref.surah_number + ':' + job.ref.ayah_number + ' / ' + job.book.name + ': ' + error.message);
            return [];
          });
        }));
        batch.forEach(function (items) { evidence = evidence.concat(items); });
      }
      return { refs: refs, books: books, evidence: evidence, warnings: warnings, retrieval: 'ayah-grounded-live-api' };
    }

    return { listBooks: listBooks, searchTopics: searchTopics, getAyahTafsir: getAyahTafsir, retrieve: retrieve };
  }

  return { createClient: createClient, parseAyahRefs: parseAyahRefs, uniqueRefs: uniqueRefs, pickDefaultBooks: pickDefaultBooks };
}));
