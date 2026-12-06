/* المفسّر — text chunking with full source metadata (UMD). */
(function (root, factory) {
  'use strict';
  var api = factory(root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirChunk = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || {};

  function chunkDocument(extracted, options) {
    options = options || {};
    var size = options.size || 900, overlap = options.overlap != null ? options.overlap : 120;
    var file = extracted.file || options.file || '', projectId = options.projectId || null, docId = options.docId || null;
    var chunks = [];

    function push(text, meta, sourceOffset) {
      text = String(text || '');
      if (!text.trim()) return;
      splitBoundedDetailed(text, size, overlap).forEach(function (piece) {
        chunks.push(Object.assign({
          id: null, projectId: projectId, docId: docId, file: file, sourcePath: options.sourcePath || null,
          page: null, section: null, charStart: (sourceOffset || 0) + piece.start,
          charEnd: (sourceOffset || 0) + piece.end,
          text: piece.text, original: piece.text, kind: 'text'
        }, meta || {}));
      });
    }

    if (extracted.format === 'pdf' && Array.isArray(extracted.pages) && extracted.pages.length) {
      extracted.pages.forEach(function (page) {
        push(page.text, { page: page.page, location: 'صفحة ' + page.page, kind: 'page' }, 0);
      });
    } else if (extracted.format === 'csv' && Array.isArray(extracted.table)) {
      var rows = extracted.table, header = rows[0] || [];
      for (var i = 1; i < rows.length; i++) {
        var line = header.map(function (h, j) { return (h || 'col' + (j + 1)) + ': ' + (rows[i][j] == null ? '' : rows[i][j]); }).join('; ');
        push(line, { section: 'row ' + i, location: 'صف ' + i, kind: 'table' }, 0);
      }
      if (rows.length <= 1) push(extracted.text || '', { kind: 'table' }, 0);
    } else {
      var sections = Array.isArray(extracted.sections) ? extracted.sections : [];
      var body = extracted.text || '';
      if (sections.length) {
        var parts = splitByHeadings(body, sections);
        parts.forEach(function (part) { push(part.text, { section: part.title, location: part.title, kind: 'section' }, part.start); });
      } else push(body, { kind: 'text' }, 0);
    }
    return chunks;
  }

  function splitByHeadings(text, sectionMeta) {
    text = String(text || '');
    var out = [], cur = { title: '', text: '', start: 0 };
    var titles = (sectionMeta || []).map(function (s) { return String(s.title || '').trim(); });
    var lineRe = /([^\r\n]*)(\r\n|\n|$)/g, match;
    while ((match = lineRe.exec(text))) {
      var fullLine = match[0], line = match[1], lineStart = match.index, lineEnd = lineRe.lastIndex;
      if (!fullLine.length) break;
      var heading = line.match(/^#{1,6}\s+(.+)/);
      if (heading) {
        if (cur.text.trim()) { cur.end = lineStart; out.push(cur); }
        cur = { title: heading[1].trim(), text: fullLine, start: lineStart };
      } else cur.text += fullLine;
      if (!match[2]) break;
      if (lineEnd >= text.length) break;
    }
    if (cur.text.trim()) { cur.end = text.length; out.push(cur); }
    if (!out.length) out.push({ title: titles[0] || '', text: text, start: 0, end: text.length });
    if (titles.length) out.forEach(function (part, index) { if (!part.title && titles[index]) part.title = titles[index]; });
    return out;
  }

  function splitBoundedDetailed(text, size, overlap) {
    text = String(text || '');
    size = Math.max(1, Number(size) || 900);
    overlap = Math.max(0, Math.min(Number(overlap) || 0, Math.max(0, size - 1)));
    if (!text.length) return [];
    var out = [], start = 0;
    while (start < text.length) {
      var hardEnd = Math.min(text.length, start + size), end = hardEnd;
      if (hardEnd < text.length) {
        var windowText = text.slice(start, hardEnd);
        var boundaries = [windowText.lastIndexOf('\n\n'), windowText.lastIndexOf('. '), windowText.lastIndexOf('؟ '), windowText.lastIndexOf('! '), windowText.lastIndexOf(' ')];
        var boundary = Math.max.apply(Math, boundaries);
        if (boundary >= Math.floor(size * 0.55)) end = start + boundary + 1;
        else {
          var nextSpace = text.indexOf(' ', hardEnd), nextNewline = text.indexOf('\n', hardEnd);
          var next = [nextSpace, nextNewline].filter(function (x) { return x >= 0; }).sort(function (a, b) { return a - b; })[0];
          if (next >= 0 && next - start <= size + 160) end = next;
        }
      }
      var left = start, right = end;
      while (left < right && /\s/.test(text[left])) left++;
      while (right > left && /\s/.test(text[right - 1])) right--;
      if (right > left) out.push({ text: text.slice(left, right), start: left, end: right });
      if (end >= text.length) break;
      var nextStart = Math.max(start + 1, end - overlap);
      while (nextStart > start && !/\s/.test(text[nextStart - 1])) nextStart--;
      while (nextStart < text.length && /\s/.test(text[nextStart])) nextStart++;
      start = nextStart > start ? nextStart : end;
    }
    return out;
  }

  function splitBounded(text, size, overlap) {
    return splitBoundedDetailed(text, size, overlap).map(function (part) { return part.text; });
  }

  return { chunkDocument: chunkDocument, splitBounded: splitBounded, splitByHeadings: splitByHeadings, splitBoundedDetailed: splitBoundedDetailed };
}));
