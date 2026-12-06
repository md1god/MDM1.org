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
    this.embedder = embedder || (Embed && Embed.createEmbedder({ type: 'builtin' })); this.embeddingModel = embeddingTag(this.embedder);
    this.options = options || {};
    this.concurrency = this.options.concurrency || 2;
  }

  /* Is this a Quran reference file? (original must never be altered) */
  KB.prototype.isQuranFile = function (name) { var n = String(name || ''); if (/(tafsir|تفسير|hadith|حديث|translation|ترجمة)/i.test(n)) return false; return /(quran|qur['’]an|mushaf|قرآن|قران|مصحف)/i.test(n); };

  KB.prototype.listDocs = function (projectId) { return this.store.byProject('docs', projectId); };
  KB.prototype.listChunks = function (projectId) { return this.store.byProject('chunks', projectId); };

  KB.prototype._docId = async function (projectId, sourceKey) {
    var key = projectId + ':doc:' + String(sourceKey);
    if (util.sha256Hex) {
      try { return projectId + ':doc:' + String(await util.sha256Hex(key)).slice(0, 32); } catch (e) { /* fall through */ }
    }
    // 64-bit fallback (two independent FNV-1a passes) instead of a single 32-bit hash.
    return projectId + ':doc:' + simpleHash(key) + simpleHash(key.split('').reverse().join(''));
  };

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
    var docId = await this._docId(projectId, sourceKey);

    var existing = await this.store.get('docs', docId);
    if (!existing) {
      // Stable migration path: reuse the id of an older doc with the same source key
      // instead of creating a duplicate after the hash scheme changed.
      var prior = await this.listDocs(projectId);
      existing = prior.filter(function (d) { return d.sourceKey === sourceKey; })[0] || null;
      if (existing) docId = existing.id;
    }
    if (existing && existing.contentHash === contentHash && (existing.chunkCount > 0 || existing.status === 'empty') && !options.force) {
      return { status: 'unchanged', doc: existing };
    }

    var bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
    var extracted = await Extract.extract(name, bytes, { format: format });
    var originalText = extracted.text || '';
    // retain original immutable copy; never silently normalize Quran
    var quran = this.isQuranFile(name) || !!input.quran;
    if (quran) return { status: 'requires-quran-import', reason: 'يجب إدخال النص القرآني عبر قسم القرآن ليُفهرس بالآية؛ يمنع تقطيعه إلى مقاطع عامة.' };

    // remove old chunks first (reindex changed only)
    await this._removeChunks(docId);

    // A scanned/image-only PDF yields no text. Record that honestly instead of
    // marking an empty document as successfully "indexed".
    if (!String(originalText).trim()) {
      var emptyDoc = {
        id: docId, projectId: projectId, name: name, format: format, sourceKey: sourceKey,
        sourcePath: input.path || null, contentHash: contentHash, mtime: input.mtime || null,
        bytes: input.bytes ? (input.bytes.byteLength != null ? input.bytes.byteLength : (input.bytes.length || 0)) : (rawForHash.length || 0),
        chunkCount: 0, status: 'empty', error: 'no-extractable-text',
        embeddingModel: embeddingTag(this.embedder), quran: quran, original: true,
        pages: extracted.pages ? extracted.pages.length : (extracted.meta && extracted.meta.numPages) || null,
        sections: extracted.sections || [], updated: util.now()
      };
      await this.store.put('docs', emptyDoc);
      return { status: existing ? 'reindexed' : 'indexed', doc: emptyDoc, warning: 'no-extractable-text' };
    }

    var chunks = Chunk.chunkDocument(extracted, { projectId: projectId, docId: docId, file: name, size: options.size || 900, overlap: options.overlap });
    // embed in batches
    var embedded = []; var BATCH = this.concurrency * 4;
    for (var i = 0; i < chunks.length; i += BATCH) {
      if (options.shouldCancel && options.shouldCancel()) return { status: 'cancelled' };
      var slice = chunks.slice(i, i + BATCH);
      var vecs = await this.embedder.embedBatch(slice.map(function (c) { return c.text; }));
      for (var j = 0; j < slice.length; j++) { slice[j].vector = vecs[j]; slice[j].id = docId + ':c' + (i + j); slice[j].embeddingModel = embeddingTag(this.embedder); slice[j].embeddingVersion = this.embedder.version || '1'; slice[j].chunkIndex = i + j; slice[j].original = slice[j].text; embedded.push(slice[j]); }
      if (options.onProgress) options.onProgress({ docId: docId, done: Math.min(i + BATCH, chunks.length), total: chunks.length });
      await util.yieldToUI();
    }
    // store
    for (var k = 0; k < embedded.length; k++) await this.store.put('chunks', embedded[k]);

    var doc = {
      id: docId, projectId: projectId, name: name, format: format, sourceKey: sourceKey,
      sourcePath: input.path || null, contentHash: contentHash, mtime: input.mtime || null,
      bytes: input.bytes ? (input.bytes.byteLength != null ? input.bytes.byteLength : (input.bytes.length || 0)) : (rawForHash.length || 0),
      chunkCount: embedded.length, status: extracted.error ? 'partial' : 'indexed', error: extracted.error || null,
      embeddingModel: embeddingTag(this.embedder), quran: quran, original: true, originalText: quran ? originalText : undefined,   // keep immutable original for Quran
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

  /* switch embedder; reindex all docs if the embedding model changed (vectors no longer comparable). */
  KB.prototype.setEmbedder = async function (embedder, projectId) {
    var prev = this.embeddingModel; this.embedder = embedder; this.embeddingModel = embeddingTag(embedder);
    if (prev && prev !== this.embeddingModel && projectId) { var r = await this.reindexAll(projectId); return { changed: true, previous: prev, current: this.embeddingModel, reindexed: r.reindexed }; }
    return { changed: prev !== this.embeddingModel, previous: prev, current: this.embeddingModel };
  };
  KB.prototype.reindexAll = async function (projectId) {
    var docs = await this.listDocs(projectId); var n = 0; var self = this;
    for (var i = 0; i < docs.length; i++) { var d = docs[i]; if (!d.sourcePath) continue; /* sourcePath docs re-read by caller; here re-embed stored text */ }
    // re-embed stored chunks from their preserved original text (no re-read needed)
    var chunks = await this.listChunks(projectId); var byDoc = {};
    chunks.forEach(function (c) { (byDoc[c.docId] = byDoc[c.docId] || []).push(c); });
    var keys = Object.keys(byDoc);
    for (var k = 0; k < keys.length; k++) { var list = byDoc[keys[k]]; var vecs = await self.embedder.embedBatch(list.map(function (c) { return c.original || c.text; })); for (var j = 0; j < list.length; j++) { list[j].vector = vecs[j]; list[j].embeddingModel = self.embeddingModel; list[j].embeddingVersion = self.embedder.version || '1'; await self.store.put('chunks', list[j]); } n++; }
    return { reindexed: n };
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

  function embeddingTag(e){ if(!e) return 'mufassir-builtin-lexical@1'; return (e.name||e.type||'embed') + '@' + (e.version||'1'); }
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
  function bufferToLatin1(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var out = '';
    for (var i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, Math.min(i + 0x8000, b.length)));
    return out;
  }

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
  return { KB: KB, INDEXABLE: INDEXABLE };
}));
