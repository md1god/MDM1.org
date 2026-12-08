/* المفسّر — per-project local knowledge base + RAG retrieval.
   Local indexing (no cloud). Incremental: reindex changed only; drop chunks on delete.
   Keyword + semantic + hybrid. Every result carries source citation. Original preserved. */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var Extract = root.MufassirExtract || (typeof require === 'function' ? require('./extract.js') : null);
  var Chunk = root.MufassirChunk || (typeof require === 'function' ? require('./chunk.js') : null);
  var Embed = root.MufassirEmbed || (typeof require === 'function' ? require('./embed.js') : null);
  var api = factory(util, Extract, Chunk, Embed);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirKB = api;
}(typeof self !== 'undefined' ? self : this, function (util, Extract, Chunk, Embed) {
  'use strict';

  var INDEXABLE = { txt: 1, md: 1, markdown: 1, html: 1, htm: 1, csv: 1, json: 1, pdf: 1, docx: 1 };
  /* Per-file indexing cap (matches the local bridge MAX_READ). Without it a
     huge file is hashed, decoded, chunked and stored whole, which can freeze
     or OOM the tab and bloat IndexedDB. Callers may override via
     options.maxBytes (used by tests with small fixtures). */
  var MAX_FILE_BYTES = 64 * 1024 * 1024;
  function byteSize(raw) {
    if (raw == null) return 0;
    if (typeof raw === 'string') return new TextEncoder().encode(raw).length;
    if (raw.byteLength != null) return raw.byteLength;
    return raw.length || 0;
  }

  function KB(store, embedder, options) {
    this.store = store;
    this.embedder = embedder || (Embed && Embed.createEmbedder({ type: 'builtin' })); this.embeddingModel = embeddingTag(this.embedder);
    this.options = options || {};
    this.concurrency = this.options.concurrency || 2;
    this._tokenCache = new Map();   // chunk id -> { text, tokens }; invalidated by text change
  }

  /* Is this a Quran reference file? (original must never be altered) */
  KB.prototype.isQuranFile = function (name) { var n = String(name || ''); if (/(tafsir|تفسير|hadith|حديث|translation|ترجمة)/i.test(n)) return false; return /(quran|qur['’]an|mushaf|قرآن|قران|مصحف)/i.test(n); };

  KB.prototype.listDocs = function (projectId) { return this.store.byProject('docs', projectId); };
  KB.prototype.listChunks = function (projectId) { return this.store.byProject('chunks', projectId); };

  KB.prototype._docId = function (projectId, sourceKey) {
    // Include the reversible source key so a short-hash collision cannot merge documents.
    var key = String(sourceKey == null ? '' : sourceKey);
    return String(projectId) + ':doc:' + simpleHash(key) + ':' + encodeURIComponent(key);
  };

  /* Index one document. bytes = Uint8Array | string. Returns {status, doc}. */
  KB.prototype.indexDocument = async function (projectId, input, options) {
    options = options || {};
    var name = input.name || input.file || 'untitled';
    var format = Extract.formatOf(name);
    if (!INDEXABLE[format] && !options.force) return { status: 'skipped', reason: 'unsupported-format', format: format };
    var raw = input.bytes != null ? input.bytes : input.text;
    var maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_FILE_BYTES;
    var rawSize = byteSize(raw);
    if (rawSize > maxBytes) throw new Error('الملف كبير جداً للفهرسة (' + Math.ceil(rawSize / 1048576) + 'MB)؛ الحد الأقصى ' + Math.ceil(maxBytes / 1048576) + 'MB لكل ملف. قسّم الملف الكبير إلى أجزاء أصغر.');
    var hashInput = typeof raw === 'string' ? raw : (raw == null ? new Uint8Array(0) : (raw instanceof Uint8Array ? raw : new Uint8Array(raw)));
    var contentHash = await util.sha256Hex(hashInput);
    var sourceKey = input.sourceKey || input.path || name;
    var docId = await this._docId(projectId, sourceKey);

    var existing = await this.store.get('docs', docId);
    var activeEmbeddingModel = embeddingTag(this.embedder);
    var activeEmbeddingDim = Number(this.embedder.dim) > 0 ? Number(this.embedder.dim) : null;
    var existingEmbeddingDim = existing && Number(existing.embeddingDim) > 0 ? Number(existing.embeddingDim) : null;
    if (existing && existingEmbeddingDim == null) {
      var previousChunks = await this.store.all('chunks');
      for (var pc = 0; pc < previousChunks.length; pc++) {
        if (previousChunks[pc].docId === docId && Array.isArray(previousChunks[pc].vector) && previousChunks[pc].vector.length) {
          existingEmbeddingDim = previousChunks[pc].vector.length;
          break;
        }
      }
    }
    var embeddingDimensionMatches = activeEmbeddingDim == null ? existingEmbeddingDim != null : existingEmbeddingDim === activeEmbeddingDim;
    if (existing && (existing.status === 'indexed' || existing.status === 'empty') && existing.contentHash === contentHash &&
        existing.embeddingModel === activeEmbeddingModel && embeddingDimensionMatches &&
        (existing.chunkCount > 0 || existing.status === 'empty') && !options.force) {
      return { status: 'unchanged', doc: existing };
    }

    var bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
    var extracted = await Extract.extract(name, bytes, { format: format });
    var originalText = extracted.text || '';
    // retain original immutable copy; never silently normalize Quran
    var quran = this.isQuranFile(name) || !!input.quran;
    if (quran) return { status: 'requires-quran-import', reason: 'يجب إدخال النص القرآني عبر قسم القرآن ليُفهرس بالآية؛ يمنع تقطيعه إلى مقاطع عامة.' };

    // Keep the previous index intact until the replacement has been fully extracted and embedded.
    // Redact on the FULL text first: a secret split across a chunk boundary
    // would evade per-chunk patterns. The per-chunk pass below stays as a check.
    var preRedact = util.redactSecrets(extracted.text || '');
    var redactedSecrets = preRedact.count;
    if (preRedact.count) extracted = Object.assign({}, extracted, { text: preRedact.text });
    var chunks = Chunk.chunkDocument(extracted, { projectId: projectId, docId: docId, file: name, sourcePath: input.path || null, size: options.size || 900, overlap: options.overlap });
    chunks.forEach(function (c) { if (c && typeof c.text === 'string' && !quran) { var r = util.redactSecrets(c.text); if (r.count) { c.text = r.text; redactedSecrets += r.count; } } });
    // embed in batches
    var embedded = []; var BATCH = this.concurrency * 4;
    for (var i = 0; i < chunks.length; i += BATCH) {
      if (options.shouldCancel && options.shouldCancel()) return { status: 'cancelled' };
      var slice = chunks.slice(i, i + BATCH);
      var vecs = await this.embedder.embedBatch(slice.map(function (c) { return c.text; }));
      if (!Array.isArray(vecs) || vecs.length !== slice.length ||
          vecs.some(function (vector) { return !Array.isArray(vector) || !vector.length || vector.some(function (value) { return !Number.isFinite(Number(value)); }); })) {
        throw new Error('استجابة التضمين لا تحتوي متجهات صالحة لكل مقطع؛ لم يتم استبدال الفهرس السابق.');
      }
      var batchDim = vecs[0].length;
      if (vecs.some(function (vector) { return vector.length !== batchDim; })) {
        throw new Error('أبعاد متجهات التضمين غير متطابقة؛ لم يتم استبدال الفهرس السابق.');
      }
      for (var j = 0; j < slice.length; j++) { slice[j].vector = vecs[j]; slice[j].id = docId + ':c' + (i + j); slice[j].embeddingModel = embeddingTag(this.embedder); slice[j].embeddingDim = slice[j].vector.length; slice[j].embeddingVersion = this.embedder.version || '1'; slice[j].chunkIndex = i + j; slice[j].original = slice[j].text; embedded.push(slice[j]); }
      if (options.onProgress) options.onProgress({ docId: docId, done: Math.min(i + BATCH, chunks.length), total: chunks.length });
      await util.yieldToUI();
    }
    var emptyExtraction = !String(originalText || '').trim() || embedded.length === 0;
    var emptyWarning = emptyExtraction
      ? (format === 'pdf' ? 'لم يُستخرج نص من ملف PDF؛ قد يكون ممسوحاً ضوئياً ويحتاج OCR.' : 'لم يُستخرج نص قابل للفهرسة من الملف.')
      : null;
    var rawBytes = input.bytes != null ? input.bytes : raw;
    var doc = {
      id: docId, projectId: projectId, name: name, format: format, sourceKey: sourceKey,
      sourcePath: input.path || null, contentHash: contentHash, mtime: input.mtime || null,
      bytes: rawBytes && rawBytes.byteLength != null ? rawBytes.byteLength : (rawBytes && rawBytes.length || 0),
      redactedSecrets: redactedSecrets, chunkCount: embedded.length, status: extracted.error ? 'partial' : (emptyExtraction ? 'empty' : 'indexed'), error: extracted.error || emptyWarning, warning: emptyWarning,
      embeddingModel: embeddingTag(this.embedder), embeddingDim: Number(this.embedder.dim) > 0 ? Number(this.embedder.dim) : (embedded[0] && embedded[0].vector ? embedded[0].vector.length : null), quran: quran, original: true, originalText: quran ? originalText : undefined,   // keep immutable original for Quran
      pages: extracted.pages ? extracted.pages.length : (extracted.meta && extracted.meta.numPages) || null,
      sections: extracted.sections || [], sourceType: input.sourceType || (quran ? 'quran' : 'reference'), sourceFamily: input.sourceFamily || (quran ? 'quran' : 'general'), updated: util.now()
    };
    // Refuse non-atomic adapters: a failed re-index must never destroy or partially overwrite the last good index.
    if (typeof this.store.commitDocumentIndex !== 'function') {
      throw new Error('التخزين الحالي لا يدعم الاستبدال الذرّي لفهرس المستند؛ أُوقفت إعادة الفهرسة للحفاظ على النسخة السابقة.');
    }
    await this.store.commitDocumentIndex(doc, embedded);
    var finalStatus = extracted.error ? 'partial' : (emptyExtraction ? 'empty' : (existing ? 'reindexed' : 'indexed'));
    return { status: finalStatus, doc: doc };
  };

  KB.prototype._removeChunks = async function (projectId, docId) {
    var chunks = await this.store.byProject('chunks', projectId);
    var jobs = chunks.filter(function (c) { return c.docId === docId; }).map(function (c) { return this.store.del('chunks', c.id); }, this);
    await Promise.all(jobs);
  };

  KB.prototype.removeDocument = async function (projectId, docId) {
    // A caller must never be able to delete another project's document by
    // supplying its globally unique document id.
    var doc = await this.store.get('docs', docId);
    if (!doc || String(doc.projectId) !== String(projectId)) {
      return { ok: false, reason: 'document-not-found-in-project' };
    }
    await this._removeChunks(projectId, docId);
    await this.store.del('docs', docId);
    return { ok: true };
  };

  /* switch embedder; reindex all docs if the embedding model changed (vectors no longer comparable). */
  KB.prototype.setEmbedder = async function (embedder, projectId) {
    var previousTag = this.embeddingModel;
    var previousDim = Number(this.embedder && this.embedder.dim) > 0 ? Number(this.embedder.dim) : null;
    var nextTag = embeddingTag(embedder);
    var nextDim = Number(embedder && embedder.dim) > 0 ? Number(embedder.dim) : null;
    this.embedder = embedder;
    this.embeddingModel = nextTag;
    var changed = previousTag !== nextTag || (previousDim != null && nextDim != null && previousDim !== nextDim);
    if (changed && projectId) {
      var result = await this.reindexAll(projectId);
      this.embeddingModel = embeddingTag(this.embedder);
      return { changed: true, previous: previousTag, current: this.embeddingModel, reindexed: result.reindexed, failed: result.failed };
    }
    return { changed: changed, previous: previousTag, current: this.embeddingModel };
  };
  KB.prototype.reindexAll = async function (projectId) {
    var docs = await this.listDocs(projectId);
    var chunks = await this.listChunks(projectId);
    var byDoc = Object.create(null), reindexed = 0, failed = [];
    chunks.forEach(function (chunk) { (byDoc[chunk.docId] = byDoc[chunk.docId] || []).push(chunk); });
    for (var i = 0; i < docs.length; i++) {
      var doc = docs[i], list = byDoc[doc.id] || [];
      if (!list.length) continue;
      try {
        var vectors = await this.embedder.embedBatch(list.map(function (chunk) { return chunk.original || chunk.text; }));
        if (!Array.isArray(vectors) || vectors.length !== list.length ||
            vectors.some(function (vector) { return !Array.isArray(vector) || !vector.length; })) {
          throw new Error('عدد أو شكل متجهات embedding لا يطابق مقاطع المستند');
        }
        var dim = vectors[0].length;
        if (vectors.some(function (vector) { return vector.length !== dim; })) throw new Error('أبعاد متجهات embedding غير متطابقة');
        var updatedChunks = list.map(function (chunk, index) {
          return Object.assign({}, chunk, {
            vector: vectors[index], embeddingModel: embeddingTag(this.embedder),
            embeddingDim: dim, embeddingVersion: this.embedder.version || '1'
          });
        }, this);
        var updatedDoc = Object.assign({}, doc, {
          embeddingModel: embeddingTag(this.embedder), embeddingDim: dim, updated: util.now()
        });
        if (typeof this.store.commitDocumentIndex !== 'function') throw new Error('التخزين لا يدعم الاستبدال الذرّي لفهرس المستند');
        await this.store.commitDocumentIndex(updatedDoc, updatedChunks);
        reindexed++;
      } catch (error) {
        failed.push({ docId: doc.id, name: doc.name, error: error.message || String(error) });
      }
    }
    this.embeddingModel = embeddingTag(this.embedder);
    return { reindexed: reindexed, failed: failed };
  };
  KB.prototype.embedderInfo = function () { var e = this.embedder || {}; return { type: e.type || 'builtin', kind: e.kind || 'lexical', name: e.name || 'mufassir-builtin-lexical', version: e.version || '1', neural: !!e.neural, local: e.type === 'builtin' || e.type === 'local-endpoint', model: this.embeddingModel }; };

  /* ---- retrieval ---- */
  KB.prototype._corpus = async function (projectId, filter) {
    var chunks = await this.listChunks(projectId);
    // Original Quran text is searched only through the ayah-indexed Quran module, never generic chunks.
    chunks = chunks.filter(function (c) { return !(c.quranOriginal || c.sourceType === 'quran-original' || this.isQuranFile(c.file)); }, this);
    if (filter) chunks = chunks.filter(filter);
    return chunks;
  };

  KB.prototype.keywordSearch = async function (projectId, query, k, filter, minKeywordCoverage) {
    var chunks = await this._corpus(projectId, filter);
    var qTokens = util.tokenize(query).map(stem).filter(function (token, index, all) { return token && all.indexOf(token) === index; });
    if (!qTokens.length) return [];
    var N = chunks.length || 1;
    // document frequency (Arabic-aware stems)
    var self = this;
    var df = {}; chunks.forEach(function (c) { var seen = {}; tokensOf(self, c).forEach(function (t) { if (!seen[t]) { seen[t] = 1; df[t] = (df[t] || 0) + 1; } }); });
    var scored = chunks.map(function (c) {
      var tokens = tokensOf(self, c); var tf = {}; tokens.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; }); var len = tokens.length || 1;
      var score = 0, matchedTerms = 0;
      qTokens.forEach(function (qt) {
        var f = tf[qt] || 0, matchedKey = qt; if (!f) { // partial match on stems
          for (var key in tf) { if (key.indexOf(qt) === 0 || qt.indexOf(key) === 0) { f = tf[key] * 0.5; matchedKey = key; break; } }
        }
        if (f) { matchedTerms++; var idf = Math.log(1 + N / ((df[matchedKey] || 0) + 0.5)); score += (f / len) * idf; }
      });
      // phrase bonus
      if (score > 0 && util.normalizeForSearch(c.text).indexOf(util.normalizeForSearch(query)) !== -1) score += 1;
      return { chunk: c, score: score, keywordCoverage: matchedTerms / qTokens.length };
    }).filter(function (s) { return s.score > 0 && (minKeywordCoverage == null || s.keywordCoverage >= minKeywordCoverage); }).sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, k || 8).map(function (s) {
      var citation = toCitation(s.chunk, s.score, 'keyword');
      citation.keywordCoverage = s.keywordCoverage;
      return citation;
    });
  };

  KB.prototype.semanticSearch = async function (projectId, query, k, filter) {
    var chunks = await this._corpus(projectId, filter); if (!chunks.length) return [];
    var qv = await this.embedder.embed(query);
    var activeTag = embeddingTag(this.embedder);
    this.embeddingModel = activeTag;
    var scored = chunks.filter(function (c) {
      if (!Array.isArray(c.vector) || c.vector.length !== qv.length) return false;
      if (c.embeddingModel) return c.embeddingModel === activeTag;
      return true;
    }).map(function (c) { return { chunk: c, score: Embed.cosine(qv, c.vector || []) }; })
      .filter(function (s) { return s.score > 0.0001; }).sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, k || 8).map(function (s) { return toCitation(s.chunk, s.score, 'semantic'); });
  };

  KB.prototype.hybridSearch = async function (projectId, query, k, filter, minKeywordCoverage) {
    k = k || 8;
    var minCoverage = Number.isFinite(Number(minKeywordCoverage)) ? Math.max(0, Math.min(1, Number(minKeywordCoverage))) : 0.25;
    var kw = await this.keywordSearch(projectId, query, k * 3, filter, minCoverage);
    var sem = await this.semanticSearch(projectId, query, k * 3, filter);
    // reciprocal rank fusion
    var fused = {}; var C = 60;
    kw.forEach(function (c, i) { var key = c.chunkId; fused[key] = fused[key] || { c: c, score: 0 }; fused[key].score += 1 / (C + i + 1); fused[key].keywordScore = c.score; });
    sem.forEach(function (c, i) { var key = c.chunkId; fused[key] = fused[key] || { c: c, score: 0 }; fused[key].score += 1 / (C + i + 1); fused[key].semanticScore = c.score; });
    return Object.keys(fused).map(function (key) { var v = fused[key]; return Object.assign({}, v.c, { score: v.score, keywordScore: v.keywordScore, semanticScore: v.semanticScore, mode: 'hybrid' }); }).sort(function (a, b) { return b.score - a.score; }).slice(0, k);
  };

  KB.prototype.search = async function (projectId, query, options) {
    options = options || {}; var mode = options.mode || 'hybrid'; var k = options.k || 8; var filter = options.filter;
    // Prior-research memory documents are never evidence: hide them from every search unless the caller is the memory module itself.
    if (!options.includeMemory) { var userFilter = filter; filter = function (c) { if (String((c && c.file) || '').indexOf('Explorer-Memory-') === 0) return false; return userFilter ? userFilter(c) : true; }; }
    if (mode === 'keyword') return this.keywordSearch(projectId, query, k, filter);
    if (mode === 'semantic') return this.semanticSearch(projectId, query, k, filter);
    return this.hybridSearch(projectId, query, k, filter, options.minKeywordCoverage);
  };

  function embeddingTag(e){ if(!e) return 'mufassir-builtin-lexical@1'; return (e.name||e.type||'embed') + '@' + (e.version||'1'); }
  function stem(t) { return Embed && Embed.lightStem ? Embed.lightStem(t) : t; }
  /* Tokenizing each chunk twice per keyword search (df pass + scoring pass) is
     the hot path. Cache stems per chunk and reuse them while the text is
     unchanged (a reindex replaces the text, which invalidates the entry). */
  var TOKEN_CACHE_LIMIT = 4000;
  function tokensOf(kb, chunk) {
    var cache = kb._tokenCache;
    var hit = cache.get(chunk.id);
    if (hit && hit.text === chunk.text) return hit.tokens;
    var tokens = util.tokenize(chunk.text).map(stem);
    if (cache.size >= TOKEN_CACHE_LIMIT) cache.clear();
    cache.set(chunk.id, { text: chunk.text, tokens: tokens });
    return tokens;
  }
  function toCitation(chunk, score, mode) {
    return {
      chunkId: chunk.id, docId: chunk.docId, projectId: chunk.projectId,
      file: chunk.file, sourcePath: chunk.sourcePath || null, page: chunk.page != null ? chunk.page : null, section: chunk.section || null,
      charStart: chunk.charStart != null ? chunk.charStart : null, charEnd: chunk.charEnd != null ? chunk.charEnd : null,
      location: chunk.location || chunk.section || (chunk.page != null ? 'صفحة ' + chunk.page : null),
      snippet: snippet(chunk.text), text: chunk.text, score: score, mode: mode, kind: chunk.kind || 'text'
    };
  }
  function snippet(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > (n || 320) ? t.slice(0, n || 320) + '…' : t; }
  function simpleHash(s) { var h = 0x811c9dc5; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return h.toString(16); }
  function bufferToLatin1(buf) { var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); var parts = []; for (var i = 0; i < b.length; i += 8192) parts.push(String.fromCharCode.apply(null, b.subarray(i, i + 8192))); return parts.join(''); }

  /* SAFE incremental folder scan. Centralized. NEVER deletes on partial error.
     - reindex changed/added only; skip unchanged; 
     - remove a doc ONLY if scan fully succeeded AND parent dir listed OK AND file truly absent AND in scope;
     - distinguish not-found / read-error / dir-error / permission-denied / bridge-down;
     - root '' scope matches root files + all subdirs; subdir scope restricted;
     - records scan result in project timeline. */
  KB.prototype.scanFolder = async function (fsx, projectId, rel, options) {
    options = options || {}; rel = normSlash(rel || '').replace(/\/+$/, '');
    var self = this; var listed = {}, okDirs = {}, dirEntries = {}, seen = {}; var changed = 0, unchanged = 0, removed = 0, ignored = 0, processed = 0;
    var errors = [], failed = []; var scanComplete = true;
    var before = (await this.listDocs(projectId)).filter(function (d) { return d.sourcePath && inScope(d.sourcePath, rel); });

    async function walk(dir) {
      var entries;
      try { entries = await fsx.list(dir); }
      catch (e) { scanComplete = false; errors.push({ dir: dir, kind: classifyFsError(e, 'dir'), message: e.message || String(e) }); return; }
      okDirs[normSlash(dir)] = 1;
      dirEntries[normSlash(dir)] = dirEntries[normSlash(dir)] || {};
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        dirEntries[normSlash(dir)][e.name] = e.symlink ? 'symlink' : (e.kind === 'directory' ? 'dir' : 'file');
        if (e.symlink) { ignored++; continue; }
        var sourcePath = normSlash(e.path);
        if (e.kind === 'directory') { await walk(e.path); continue; }
        // file
        var name = e.name; var inScopeFile = inScope(sourcePath, rel);
        if (!INDEXABLE[extOfName(name)]) { if (inScopeFile) ignored++; continue; }
        if (!inScopeFile) continue;
        listed[sourcePath] = 1; seen[sourcePath] = 1;                 // verified present in listing
        try {
          var bytes = await fsx.readBytes(e.path);
          var r = await self.indexDocument(projectId, { name: name, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), sourceKey: sourcePath, path: sourcePath });
          processed++; if (r.status === 'unchanged') unchanged++; else changed++;
        } catch (err) { scanComplete = false; failed.push({ path: sourcePath, kind: classifyFsError(err, 'read'), message: err.message || String(err) }); }
        if (options.onProgress) try { options.onProgress({ processed: processed, changed: changed, failed: failed.length }); } catch (e) {}
        await util.yieldToUI();
      }
    }

    try { await walk(rel); } catch (e) { scanComplete = false; errors.push({ dir: rel, kind: classifyFsError(e, 'dir'), message: e.message || String(e) }); }

    // REMOVAL ONLY on a fully successful scan; file truly absent; in scope; not read-failed.
    // A doc is deletable only when every ancestor directory was successfully listed OR an
    // ancestor listing proves the containing directory itself no longer exists.
    function confirmedAbsent(sp) {
      var base = normSlash(rel); var baseParts = base ? base.split('/').filter(Boolean) : [];
      var parts = normSlash(sp).split('/').filter(Boolean).slice(baseParts.length); var cur = base;
      for (var i = 0; i < parts.length; i++) {
        var entries = dirEntries[cur];
        if (!entries) return false;                        // ancestor not listed -> cannot confirm
        var kind = entries[parts[i]];
        if (i === parts.length - 1) return kind !== 'file'; // final segment truly absent (deleted or changed type)
        if (kind === undefined) return true;                // ancestor directory gone -> file gone
        if (kind !== 'dir') return false;                   // path is now a file/symlink -> do not silently delete
        cur = cur ? cur + '/' + parts[i] : parts[i];
      }
      return false;
    }
    if (scanComplete && errors.length === 0 && failed.length === 0) {
      for (var d = 0; d < before.length; d++) {
        var doc = before[d]; var sp = normSlash(doc.sourcePath);
        if (listed[sp] || seen[sp]) continue;
        if (!confirmedAbsent(sp)) continue;
        await this.removeDocument(projectId, doc.id); removed++;
      }
    } else { /* keep previous index intact on any partial error */ }

    var result = { ok: scanComplete && errors.length === 0 && failed.length === 0, changed: changed, unchanged: unchanged, removed: removed, processed: processed, ignored: ignored, failed: failed, errors: errors, total: (await this.listDocs(projectId)).length, rel: rel, scannedDirs: Object.keys(okDirs).length };
    // record scan in project timeline
    try { var proj = await this.store.get('projects', projectId); if (proj) { proj.timeline = proj.timeline || []; proj.timeline.push({ t: util.now(), type: 'scan.result', data: { rel: rel, ok: result.ok, changed: changed, unchanged: unchanged, removed: removed, processed: processed, ignored: ignored, failed: failed.length, errors: errors.length } }); if (proj.timeline.length > 500) proj.timeline = proj.timeline.slice(-500); proj.updated = util.now(); await this.store.put('projects', proj); } } catch (e) {}
    if (options.onResult) try { options.onResult(result); } catch (e) {}
    return result;
  };

  /* classify FS errors: NOT_FOUND vs READ_ERROR vs DIR_ERROR vs PERMISSION_DENIED vs BRIDGE_DOWN */
  function classifyFsError(e, phase) {
    var msg = ((e && e.message) || String(e || '')).toLowerCase(); var code = (e && e.code) || '';
    if (code === 'NOT_FOUND' || /not[ _-]?found|no such|enoent|\b404\b/.test(msg)) return 'not-found';
    if (code === 'PERMISSION_DENIED' || /permission|denied|notallowed|not[ _-]?allowed|eacces|eperm|\b401\b|\b403\b|readonly|read-only/.test(msg)) return 'permission-denied';
    if (/fetch failed|econnrefused|econnreset|network|offline|failed to fetch|socket|hang up|\b503\b|\b504\b|\b502\b|timeout|aborted|bridge/.test(msg) || code === 'BRIDGE_DOWN') return 'bridge-down';
    if (phase === 'read' || code === 'READ_ERROR') return 'read-error';
    return 'dir-error';
  }
  function normSlash(p) { return String(p == null ? '' : p).replace(/\\/g, '/'); }
  function inScope(p, rel) { p = normSlash(p); rel = normSlash(rel || '').replace(/\/+$/, ''); if (!rel) return true; if (p === rel) return true; return p.indexOf(rel + '/') === 0; }
  function parentOf(p) { p = normSlash(p); var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function extOfName(n) { var m = String(n).toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }
  KB.classifyFsError = classifyFsError; KB.inScope = inScope;

  KB.INDEXABLE = INDEXABLE;
  KB.MAX_FILE_BYTES = MAX_FILE_BYTES;
  return { KB: KB, INDEXABLE: INDEXABLE, MAX_FILE_BYTES: MAX_FILE_BYTES };
}));
