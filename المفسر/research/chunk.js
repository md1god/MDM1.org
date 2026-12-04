/* المفسّر — text chunking with full source metadata (UMD). */
(function (root, factory) {
  'use strict';
  var api = factory(root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirChunk = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || {};

  /* Split extracted document into retrieval chunks, preserving file/page/section. */
  function chunkDocument(extracted, options) {
    options = options || {};
    var size = options.size || 900;
    var overlap = options.overlap != null ? options.overlap : 120;
    var file = extracted.file || options.file || '';
    var projectId = options.projectId || null;
    var docId = options.docId || null;
    var chunks = [];

    function push(text, meta) {
      text = String(text || '').trim();
      if (!text) return;
      // size-bound split with overlap, on paragraph/sentence boundaries when possible
      var parts = splitBounded(text, size, overlap);
      parts.forEach(function (piece) {
        chunks.push(Object.assign({
          id: null, projectId: projectId, docId: docId, file: file,
          page: null, section: null, charStart: null, charEnd: null,
          text: piece, original: piece, kind: 'text'
        }, meta));
      });
    }

    // PDF: chunk per page then re-split
    if (extracted.format === 'pdf' && Array.isArray(extracted.pages) && extracted.pages.length) {
      extracted.pages.forEach(function (p) { push(p.text, { page: p.page, location: 'صفحة ' + p.page, kind: 'page' }); });
    } else if (extracted.format === 'csv' && Array.isArray(extracted.table)) {
      var rows = extracted.table; var header = rows[0] || [];
      for (var i = 1; i < rows.length; i++) {
        var line = header.map(function (h, j) { return (h || 'col' + (j + 1)) + ': ' + (rows[i][j] == null ? '' : rows[i][j]); }).join('; ');
        push(line, { section: 'row ' + i, location: 'صف ' + i, kind: 'table' });
      }
      if (rows.length <= 1) push(extracted.text || '', { kind: 'table' });
    } else {
      // section-aware for md/html
      var sections = Array.isArray(extracted.sections) ? extracted.sections : [];
      var body = extracted.text || '';
      if (sections.length) {
        var parts = splitByHeadings(body);
        parts.forEach(function (part) { push(part.text, { section: part.title, location: part.title, kind: 'section' }); });
      } else {
        push(body, { kind: 'text' });
      }
    }
    return chunks;
  }

  function splitByHeadings(text) {
    var lines = String(text || '').split(/\r?\n/); var out = []; var cur = { title: '', text: '' };
    lines.forEach(function (l) {
      var m = l.match(/^#{1,6}\s+(.+)/);
      if (m) { if (cur.text.trim()) out.push(cur); cur = { title: m[1].trim(), text: l + '\n' }; }
      else cur.text += l + '\n';
    });
    if (cur.text.trim()) out.push(cur);
    if (!out.length) out.push({ title: '', text: text });
    return out;
  }

  function splitBounded(text, size, overlap) {
    text = String(text || '');
    if (text.length <= size) return [text];
    var paragraphs = text.split(/\n{2,}/); var out = []; var buf = '';
    function flush() { if (buf.trim()) out.push(buf.trim()); buf = ''; }
    paragraphs.forEach(function (para) {
      if ((buf + '\n\n' + para).length > size && buf) flush();
      if (para.length > size) {
        flush();
        // hard split with overlap on sentence boundaries
        var step = Math.max(1, size - overlap); var i = 0;
        while (i < para.length) { out.push(para.slice(i, i + size).trim()); i += step; }
      } else { buf = buf ? buf + '\n\n' + para : para; }
    });
    flush();
    return out.length ? out : [text.slice(0, size)];
  }

  return { chunkDocument: chunkDocument, splitBounded: splitBounded, splitByHeadings: splitByHeadings };
}));
