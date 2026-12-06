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

  function parseSearchHtml(html) {
    var refs = [], source = String(html || '');
    var anchorPattern = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi, match;
    while ((match = anchorPattern.exec(source))) {
      try {
        var url = new URL(match[1], 'https://quranpedia.net');
        var parts = url.pathname.split('/').filter(Boolean);
        var surahIndex = parts.indexOf('surah');
        var surah = surahIndex >= 0 ? Number(parts[parts.length - 1]) : 0;
        var ayah = Number(url.searchParams.get('ayah_id') || url.searchParams.get('ayah'));
        var tag = match[0];
        var sm = tag.match(/data-surah=["'](\d+)["']/i), am = tag.match(/data-ayah=["'](\d+)["']/i);
        if (sm) surah = Number(sm[1]);
        if (am) ayah = Number(am[1]);
        if (Number.isInteger(surah) && surah >= 1 && surah <= 114 && Number.isInteger(ayah) && ayah >= 1) {
          refs.push({ surah_number: surah, ayah_number: ayah });
        }
      } catch (e) {}
    }
    return uniqueRefs(refs, 100);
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

    var timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 15000;
    /* A hung Quranpedia request must not freeze the whole research run. */
    async function fetchT(url, init) {
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = null, timedOut = new Promise(function (_, reject) { timer = setTimeout(function () { if (ctl) ctl.abort(); reject(new Error('انتهت مهلة الاتصال بمصدر التفسير')); }, timeoutMs); });
      try { return await Promise.race([fetcher(url, ctl ? Object.assign({}, init, { signal: ctl.signal }) : init), timedOut]); }
      finally { clearTimeout(timer); }
    }

    async function get(path) {
      var response = await fetchT(base + path, { method: 'GET', headers: { Accept: 'application/json' } });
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

    async function searchBook(bookId, query) {
      var id = Number(bookId), q = String(query || '').trim();
      if (!Number.isInteger(id) || id < 1 || q.length < 2) return [];
      var url = base + '/book/content-search/' + id + '?query=' + encodeURIComponent(q.slice(0, 180));
      var response = await fetchT(url, { method: 'GET', headers: { Accept: 'text/html' } });
      if (!response || !response.ok) throw new Error('Quranpedia book search HTTP ' + (response ? response.status : 'no-response'));
      return parseSearchHtml(await response.text());
    }

    async function listBooks(surahNumber) {
      var s = Number(surahNumber);
      if (!Number.isInteger(s) || s < 1 || s > 114) throw new Error('رقم السورة غير صالح.');
      return asArray(await get('/surah/tafsirs/' + s));
    }

    async function getAyahTafsir(ref, book, question) {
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
          score: relevanceScore(question || '', part.text) + sourcePriority(book) * 0.001,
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
      var topicRefs = [], lexicalRefs = [], bookSearchRefs = [], warnings = [];
      try { topicRefs = await searchTopics(String(question || '').slice(0, 180)); }
      catch (e) { warnings.push('تعذر البحث في موضوعات Quranpedia: ' + e.message); }
      if (corpus && options2.quranSearch && typeof options2.quranSearch === 'function') {
        try {
          var localRefs = options2.quranSearch(corpus, question, MAX_AYAHS);
          lexicalRefs = Array.isArray(localRefs) ? localRefs : [];
        } catch (localSearchError) {
          warnings.push('تعذر البحث في corpus القرآني المحلي: ' + (localSearchError.message || String(localSearchError)));
          lexicalRefs = [];
        }
      }

      var seed = uniqueRefs(topicRefs.concat(lexicalRefs), 1)[0] || { surah_number: 1 };
      var books = [], catalog = [];
      try { catalog = await listBooks(seed.surah_number); }
      catch (catalogError) { warnings.push('تعذر تحميل فهرس كتب التفسير: ' + catalogError.message); }
      if (Array.isArray(options2.bookIds) && options2.bookIds.length) {
        var ids = options2.bookIds.map(Number).filter(function (id) { return Number.isInteger(id) && id > 0; }).slice(0, MAX_BOOKS);
        books = catalog.filter(function (book) { return ids.indexOf(Number(book.id)) !== -1; });
      } else {
        books = pickDefaultBooks(catalog, options2.maxBooks || MAX_BOOKS);
      }

      var searchConcurrency = Math.max(1, Math.min(3, Number(options2.concurrency) || 3));
      for (var b = 0; b < books.length; b += searchConcurrency) {
        var searchBatch = await Promise.all(books.slice(b, b + searchConcurrency).map(function (book) {
          return searchBook(book.id, question).catch(function (error) {
            warnings.push('بحث داخل ' + book.name + ': ' + error.message);
            return [];
          });
        }));
        searchBatch.forEach(function (items) { bookSearchRefs = bookSearchRefs.concat(items); });
      }

      var refs = uniqueRefs(bookSearchRefs.concat(topicRefs, lexicalRefs), options2.maxAyahs || MAX_AYAHS);
      if (!refs.length) return { refs: [], books: books, evidence: [], warnings: warnings.concat(['لم يُعثر على آيات مرتبطة بالسؤال في البحث النصي أو الموضوعي أو داخل كتب التفسير.']), retrieval: 'ayah-grounded-live-api' };

      var jobs = [];
      refs.forEach(function (ref) {
        books.forEach(function (book) { jobs.push({ ref: ref, book: book }); });
      });
      var evidence = [];
      var concurrency = Math.max(1, Math.min(4, Number(options2.concurrency) || 3));
      for (var i = 0; i < jobs.length; i += concurrency) {
        var batch = await Promise.all(jobs.slice(i, i + concurrency).map(function (job) {
          return getAyahTafsir(job.ref, job.book, question).catch(function (error) {
            warnings.push(job.ref.surah_number + ':' + job.ref.ayah_number + ' / ' + job.book.name + ': ' + error.message);
            return [];
          });
        }));
        batch.forEach(function (items) { evidence = evidence.concat(items); });
      }
      return { refs: refs, books: books, evidence: evidence, warnings: warnings, retrieval: 'fulltext-plus-ayah-live-api' };
    }

    return { listBooks: listBooks, searchTopics: searchTopics, searchBook: searchBook, getAyahTafsir: getAyahTafsir, retrieve: retrieve };
  }

  function sourcePriority(book) {
    var name = [book && book.name, book && book.short_name, book && book.author].join(' ');
    for (var i = 0; i < PRIORITY.length; i++) if (PRIORITY[i].test(name)) return PRIORITY.length - i;
    return 0;
  }
  function relevanceScore(query, text) {
    var q = String(query || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(function (x) { return x.length > 2; });
    var t = String(text || '').toLowerCase();
    if (!q.length || !t) return 0.35;
    var matches = q.filter(function (word) { return t.indexOf(word) !== -1; }).length;
    return Math.max(0.1, Math.min(0.95, 0.2 + 0.75 * matches / q.length));
  }

  return { createClient: createClient, parseAyahRefs: parseAyahRefs, parseSearchHtml: parseSearchHtml, uniqueRefs: uniqueRefs, pickDefaultBooks: pickDefaultBooks };
}));
