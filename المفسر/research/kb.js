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

  function KB(store, embedder, options) {
    this.store = store;
    this.embedder = embedder || (Embed && Embed.createEmbedder({ type: 'builtin' }));
    this.options = options || {};
    this.concurrency = this.options.concurrency || 2;
  }

  /* Is this a Quran reference file? (original must never be altered) */
  KB.prototype.isQuranFile = function (name) { return /quran|qur\u02bfan|qur\u02bf\u00e1n|\u0642\u0631\u0622\u0646|\u0642\u0631\u0627\u0646|mushaf|\u0645\u0635\u062d\u0641/i.test(String(name || '')); };

  KB.prototype.listDocs = function (projectId) { return this.store.byProject('docs', projectId); };
  KB.prototype.listChunks = function (projectId) { return this.store.byProject('chunks', projectId); };

  KB.prototype._docId = function (projectId, sourceKey) { return projectId + ':doc:' + (util.sha256Hex ? '' : '') + simpleHash(sourceKey); };

  /* Index one document. bytes = Uint8Array | string. Returns {status, doc}. */
  KB.prototype.indexDocument = async function (projectId, input, options) {
    options = options || {};
    var name = input.name || input.file || 'untitled';
    var format = Extract.formatOf(name);
    if (!INDEXABLE[format] && !options.force) return { status: 'skipped', reason: 'unsupported-format', format: format };
    var raw = input.bytes != null ? input.bytes : input.text;
    var rawForHash = typeof raw === 'string' ? raw : (raw ? bufferToLatin1(raw) : '');
    var contentHash = await util.sha256Hex(rawForHash);
    var sourceKey = input.sourceKey || input.path || name;
    var docId = this._docId(projectId, sourceKey);

    var existing = await this.store.get('docs', docId);
    if (existing && existing.contentHash === contentHash && existing.chunkCount > 0 && !options.force) {
      return { status: 'unchanged', doc: existing };
    }

    var bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
    var extracted = await Extract.extract(name, bytes, { format: format });
    var originalText = extracted.text || '';
    // retain original immutable copy; never silently normalize Quran
    var quran = this.isQuranFile(name) || !!input.quran;

    // remove old chunks first (reindex changed only)
    await this._removeChunks(docId);

    var chunks = Chunk.chunkDocument(extracted, { projectId: projectId, docId: docId, file: name, size: options.size || 900, overlap: options.overlap });
    // embed in batches
    var embedded = []; var BATCH = this.concurrency * 4;
    for (var i = 0; i < chunks.length; i += BATCH) {
      if (options.shouldCancel && options.shouldCancel()) return { status: 'cancelled' };
      var slice = chunks.slice(i, i + BATCH);
      var vecs = await this.embedder.embedBatch(slice.map(function (c) { return c.text; }));
      for (var j = 0; j < slice.length; j++) { slice[j].vector = vecs[j]; slice[j].id = docId + ':c' + (i + j); slice[j].chunkIndex = i + j; slice[j].original = slice[j].text; embedded.push(slice[j]); }
      if (options.onProgress) options.onProgress({ docId: docId, done: Math.min(i + BATCH, chunks.length), total: chunks.length });
      await util.yieldToUI();
    }
    // store
    for (var k = 0; k < embedded.length; k++) await this.store.put('chunks', embedded[k]);

    var doc = {
      id: docId, projectId: projectId, name: name, format: format, sourceKey: sourceKey,
      sourcePath: input.path || null, contentHash: contentHash, mtime: input.mtime || null,
      bytes: input.bytes ? input.bytes.length : (rawForHash.length || 0),
      chunkCount: embedded.length, status: extracted.error ? 'partial' : 'indexed', error: extracted.error || null,
      quran: quran, original: true, originalText: quran ? originalText : undefined,   // keep immutable original for Quran
      pages: extracted.pages ? extracted.pages.length : (extracted.meta && extracted.meta.numPages) || null,
      sections: extracted.sections || [], updated: util.now()
    };
    await this.store.put('docs', doc);
    return { status: existing ? 'reindexed' : 'indexed', doc: doc };
  };

  KB.prototype._removeChunks = async function (docId) {
    var chunks = await this.store.all('chunks');
    var jobs = chunks.filter(function (c) { return c.docId === docId; }).map(function (c) { return this.store.del('chunks', c.id); }, this);
    await Promise.all(jobs);
  };

  KB.prototype.removeDocument = async function (projectId, docId) {
    await this._removeChunks(docId); await this.store.del('docs', docId); return { ok: true };
  };

  /* ---- retrieval ---- */
  KB.prototype._corpus = async function (projectId, filter) {
    var chunks = await this.listChunks(projectId);
    if (filter) chunks = chunks.filter(filter);
    return chunks;
  };

  KB.prototype.keywordSearch = async function (projectId, query, k, filter) {
    var chunks = await this._corpus(projectId, filter);
    var qTokens = util.tokenize(query).map(stem); if (!qTokens.length) return [];
    var N = chunks.length || 1;
    // document frequency (Arabic-aware stems)
    var df = {}; chunks.forEach(function (c) { var seen = {}; util.tokenize(c.text).map(stem).forEach(function (t) { if (!seen[t]) { seen[t] = 1; df[t] = (df[t] || 0) + 1; } }); });
    var scored = chunks.map(function (c) {
      var tokens = util.tokenize(c.text).map(stem); var tf = {}; tokens.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; }); var len = tokens.length || 1;
      var score = 0;
      qTokens.forEach(function (qt) {
        var f = tf[qt] || 0; if (!f) { // partial match on stems
          for (var key in tf) { if (key.indexOf(qt) === 0 || qt.indexOf(key) === 0) { f = tf[key] * 0.5; break; } }
        }
        if (f) { var idf = Math.log(1 + N / ((df[qt] || 0) + 0.5)); score += (f / len) * idf; }
      });
      // phrase bonus
      if (score > 0 && util.normalizeForSearch(c.text).indexOf(util.normalizeForSearch(query)) !== -1) score += 1;
      return { chunk: c, score: score };
    }).filter(function (s) { return s.score > 0; }).sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, k || 8).map(function (s) { return toCitation(s.chunk, s.score, 'keyword'); });
  };

  KB.prototype.semanticSearch = async function (projectId, query, k, filter) {
    var chunks = await this._corpus(projectId, filter); if (!chunks.length) return [];
    var qv = await this.embedder.embed(query);
    var scored = chunks.map(function (c) { return { chunk: c, score: Embed.cosine(qv, c.vector || []) }; }).filter(function (s) { return s.score > 0.0001; }).sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, k || 8).map(function (s) { return toCitation(s.chunk, s.score, 'semantic'); });
  };

  KB.prototype.hybridSearch = async function (projectId, query, k, filter) {
    k = k || 8;
    var kw = await this.keywordSearch(projectId, query, k * 3, filter);
    var sem = await this.semanticSearch(projectId, query, k * 3, filter);
    // reciprocal rank fusion
    var fused = {}; var C = 60;
    kw.forEach(function (c, i) { var key = c.chunkId; fused[key] = fused[key] || { c: c, score: 0 }; fused[key].score += 1 / (C + i + 1); fused[key].keywordScore = c.score; });
    sem.forEach(function (c, i) { var key = c.chunkId; fused[key] = fused[key] || { c: c, score: 0 }; fused[key].score += 1 / (C + i + 1); fused[key].semanticScore = c.score; });
    return Object.keys(fused).map(function (key) { var v = fused[key]; return Object.assign({}, v.c, { score: v.score, keywordScore: v.keywordScore, semanticScore: v.semanticScore, mode: 'hybrid' }); }).sort(function (a, b) { return b.score - a.score; }).slice(0, k);
  };

  KB.prototype.search = async function (projectId, query, options) {
    options = options || {}; var mode = options.mode || 'hybrid'; var k = options.k || 8; var filter = options.filter;
    if (mode === 'keyword') return this.keywordSearch(projectId, query, k, filter);
    if (mode === 'semantic') return this.semanticSearch(projectId, query, k, filter);
    return this.hybridSearch(projectId, query, k, filter);
  };

  function stem(t) { return Embed && Embed.lightStem ? Embed.lightStem(t) : t; }
  function toCitation(chunk, score, mode) {
    return {
      chunkId: chunk.id, docId: chunk.docId, projectId: chunk.projectId,
      file: chunk.file, page: chunk.page != null ? chunk.page : null, section: chunk.section || null,
      location: chunk.location || chunk.section || (chunk.page != null ? 'صفحة ' + chunk.page : null),
      snippet: snippet(chunk.text), text: chunk.text, score: score, mode: mode, kind: chunk.kind || 'text'
    };
  }
  function snippet(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > (n || 320) ? t.slice(0, n || 320) + '…' : t; }
  function simpleHash(s) { var h = 0x811c9dc5; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return h.toString(16); }
  function bufferToLatin1(buf) { var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }

  /* Incremental folder sync via a ScopedFS: reindex changed/added, remove deleted, skip unchanged + symlinks. */
  KB.prototype.scanFolder = async function (fsx, projectId, rel) {
    rel = rel || ''; var seen = {}; var changed = 0; var removed = 0; var self = this;
    var before = await this.listDocs(projectId);
    async function walk(dir) {
      var entries; try { entries = await fsx.list(dir); } catch (e) { return; }
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i]; if (e.symlink) continue; if (e.kind === 'directory') { await walk(e.path); continue; }
        var name = e.name; if (!INDEXABLE[extOfName(name)]) continue; var sourcePath = e.path; seen[sourcePath] = 1;
        try { var bytes = await fsx.readBytes(sourcePath); var r = await self.indexDocument(projectId, { name: name, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), sourceKey: sourcePath, path: sourcePath }); if (r.status !== 'unchanged') changed++; } catch (err) {}
        await util.yieldToUI();
      }
    }
    await walk(rel);
    for (var d = 0; d < before.length; d++) { var doc = before[d]; if (doc.sourcePath && inScope(doc.sourcePath, rel) && !seen[doc.sourcePath]) { await this.removeDocument(projectId, doc.id); removed++; } }
    return { changed: changed, removed: removed, total: (await this.listDocs(projectId)).length };
  };
  function inScope(p, rel) { if (!rel) return true; var base = rel.replace(/\/+$/, ''); return p === base || p.indexOf(base + '/') === 0; }
  function extOfName(n) { var m = String(n).toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }

  KB.INDEXABLE = INDEXABLE;
  return { KB: KB, INDEXABLE: INDEXABLE };
}));
