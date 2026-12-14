/* المفسّر — text extraction from PDF / TXT / MD / DOCX / HTML / CSV / JSON.
   Preserves original; returns {text, pages[], sections[], format, meta}. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirExtract = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var jszipPromise = null;
  function loadJSZip() {
    if (root.JSZip) return Promise.resolve(root.JSZip);
    if (jszipPromise) return jszipPromise;
    jszipPromise = new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = new URL('vendor/jszip.min.js', document.baseURI).href;
      el.onload = function () { if (root.JSZip) resolve(root.JSZip); else reject(new Error('JSZip غير محمّل')); };
      el.onerror = function () { jszipPromise = null; reject(new Error('تعذر تحميل JSZip')); };
      document.head.appendChild(el);
    });
    return jszipPromise;
  }
  function getJSZip() {
    if (root.JSZip) return Promise.resolve(root.JSZip);
    if (typeof require === 'function') { try { return Promise.resolve(require('jszip')); } catch (e) {} try { return Promise.resolve(require('../vendor/jszip.min.js')); } catch (e) {} }
    if (typeof document !== 'undefined') return loadJSZip();
    return Promise.reject(new Error('JSZip غير محمّل'));
  }

  function extOf(name) { var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }

  function formatOf(name) {
    var e = extOf(name);
    if (e === 'pdf') return 'pdf';
    if (e === 'docx') return 'docx';
    if (e === 'html' || e === 'htm') return 'html';
    if (e === 'csv') return 'csv';
    if (e === 'json') return 'json';
    if (e === 'md' || e === 'markdown') return 'md';
    if (e === 'txt' || e === 'text' || e === '') return 'txt';
    return 'txt'; // unknown -> attempt plain text
  }

  /* ---------- HTML ---------- */
  function decodeEntities(s) {
    return String(s).replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos|nbsp);/g, function (_, e) {
      if (e === 'amp') return '&'; if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'quot') return '"'; if (e === 'apos') return "'"; if (e === 'nbsp') return ' ';
      if (e[0] === '#') {
        var code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return isFinite(code) && code >= 0 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF) ? String.fromCodePoint(code) : '\uFFFD';
      }
      return '';
    });
  }
  /* Strip tags until the string stops changing: a single pass over a
     multi-character pattern can reintroduce a tag from crafted/nested markup
     (CodeQL js/incomplete-multi-character-sanitization). */
  function stripTags(s) {
    var previous;
    do { previous = s; s = s.replace(/<[^>]*>/g, ''); } while (s !== previous);
    return s;
  }
  function htmlToText(html) {
    var s = String(html || '');
    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    s = s.replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, ' ');
    s = s.replace(/<(h[1-6])[^>]*>/gi, '\n\n## ').replace(/<\/(h[1-6])>/gi, '\n\n');
    s = s.replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote|pre|table)>/gi, '\n');
    s = s.replace(/<(br|hr)\s*\/?>/gi, '\n');
    s = s.replace(/<li[^>]*>/gi, '- ');
    s = s.replace(/<td[^>]*>/gi, ' | ');
    s = stripTags(s);
    s = decodeEntities(s).replace(/</g, '');
    return s.replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function htmlSections(html) {
    var out = []; var re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi; var m;
    while ((m = re.exec(html))) out.push({ level: +m[1], title: htmlToText(m[2]) });
    return out;
  }

  /* ---------- Markdown ---------- */
  function mdSections(md) {
    var out = []; var lines = String(md || '').split(/\r?\n/);
    lines.forEach(function (l, i) { var m = l.match(/^(#{1,6})\s+(.+)/); if (m) out.push({ level: m[1].length, title: m[2].trim(), line: i + 1 }); });
    return out;
  }

  /* ---------- CSV (RFC4180) ---------- */
  function parseCsv(text, delimiter) {
    var s = String(text || ''); var rows = []; var row = []; var field = ''; var i = 0; var inQ = false;
    if (delimiter == null) delimiter = sniffDelimiter(s);
    while (i < s.length) {
      var c = s[i];
      if (inQ) { if (c === '"') { if (s[i + 1] === '"') { field += '"'; i += 2; continue; } inQ = false; i++; continue; } field += c; i++; continue; }
      if (c === '"') { inQ = true; i++; continue; }
      if (c === delimiter) { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  function sniffDelimiter(s) { var firstLine = s.split(/\r?\n/)[0] || ''; var counts = { ',': 0, ';': 0, '\t': 0, '|': 0 }; for (var k in counts) counts[k] = firstLine.split(k).length - 1; return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0] || ','; }
  function csvToText(rows) {
    if (!rows.length) return '';
    var header = rows[0]; var out = [];
    out.push(header.join(' | '));
    for (var i = 1; i < rows.length; i++) { var r = rows[i]; out.push(header.map(function (h, j) { return (h || ('col' + (j + 1))) + ': ' + (r[j] == null ? '' : r[j]); }).join('; ')); }
    return out.join('\n');
  }

  /* ---------- DOCX ---------- */
  function docxRunText(xml) { return decodeEntities(stripTags(xml)).replace(/</g, ''); }
  var MAX_DOCX_XML_BYTES = 100 * 1024 * 1024;
  async function extractDocx(bytes) {
    var JSZip = await getJSZip();
    var zip = await JSZip.loadAsync(bytes);
    var file = zip.file('word/document.xml');
    if (!file) throw new Error('DOCX غير صالح: word/document.xml مفقود');
    /* Zip-bomb guard: a few KB of zip can inflate to gigabytes and freeze the tab, so the declared size is checked before inflating. */
    var declared = file._data && Number(file._data.uncompressedSize);
    if (declared > MAX_DOCX_XML_BYTES) throw new Error('DOCX كبير جداً بعد فك الضغط (' + Math.ceil(declared / 1048576) + 'MB)؛ الحد ' + (MAX_DOCX_XML_BYTES / 1048576) + 'MB للنص الداخلي.');
    var xml = await file.async('string');
    if (xml.length > MAX_DOCX_XML_BYTES) throw new Error('DOCX كبير جداً بعد فك الضغط؛ الحد ' + (MAX_DOCX_XML_BYTES / 1048576) + 'MB للنص الداخلي.');
    // ordered token walk preserving paragraphs / breaks / tabs
    var paragraphs = []; var sections = []; var curSection = '';
    var paraRe = /<w:p\b[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g; var m;
    while ((m = paraRe.exec(xml))) {
      var p = m[0];
      var styleMatch = p.match(/<w:pStyle[^>]*w:val="([^"]+)"/);
      var style = styleMatch ? styleMatch[1] : '';
      // Walk text, tab, and break tokens in document order; don't strip break tags before parsing.
      var txt = ''; var tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/?\s*>|<w:br\b[^>]*\/?\s*>|<w:cr\b[^>]*\/?\s*>/g; var token;
      while ((token = tokenRe.exec(p))) {
        if (token[1] != null) txt += decodeEntities(token[1]);
        else if (/^<w:tab\b/i.test(token[0])) txt += '\t';
        else txt += '\n';
      }
      txt = txt.replace(/ +/g, ' ').replace(/ *\n */g, '\n').trim();
      if (style && /^heading|^title|^Heading/i.test(style)) { curSection = txt; sections.push({ level: 1, title: txt }); }
      if (txt) paragraphs.push((style && /^heading/i.test(style) ? '## ' : '') + txt);
    }
    var text = paragraphs.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    // fallback: any <w:t> if paragraphs empty
    if (!text) { var all = []; var re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g; while ((m = re.exec(xml))) all.push(decodeEntities(m[1])); text = all.join(' '); }
    return { text: text, sections: sections, pages: null, meta: { format: 'docx' } };
  }

  /* ---------- PDF ---------- */
  async function getPdfJs() {
    if (root.pdfjsLib) return root.pdfjsLib;
    var urls = [];
    if (root.MUFASSIR_VENDOR) urls.push(root.MUFASSIR_VENDOR + '/pdfjs/pdf.min.mjs');
    if (typeof require === 'function') { try { return require('pdfjs-dist'); } catch (e) {} }
    // browser dynamic import of vendored ESM
    var lastErr = null;
    for (var i = 0; i < urls.length; i++) { try { var mod = await import(urls[i]); var lib = mod.default || mod; return lib; } catch (e) { lastErr = e; } }
    // node fallback to vendored path
    if (typeof require === 'function') {
      try { var p = typeof require.resolve === 'function' ? require.resolve('../vendor/pdfjs/pdf.min.mjs') : null; if (p) { var m2 = await import('file://' + p); return m2.default || m2; } } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('pdf.js غير محمّل');
  }

  /* Preserve reading order in multi-column PDFs instead of interleaving both columns line-by-line. */
  function orderPdfItems(items, pageWidth) {
    var list = (items || []).slice();
    if (list.length < 4) return list;
    var arabic = 0, latin = 0, xs = [];
    list.forEach(function (item) {
      var value = String(item && item.str || '');
      if (/[\u0600-\u06FF]/.test(value)) arabic++;
      else if (/[A-Za-z]/.test(value)) latin++;
      var x = item && item.transform ? Number(item.transform[4]) : NaN;
      if (Number.isFinite(x)) xs.push(x);
    });
    var rtl = arabic > latin;
    function compare(a, b) {
      var ay = a && a.transform ? Number(a.transform[5]) : 0;
      var by = b && b.transform ? Number(b.transform[5]) : 0;
      if (Math.abs(ay - by) > 2) return by - ay;
      var ax = a && a.transform ? Number(a.transform[4]) : 0;
      var bx = b && b.transform ? Number(b.transform[4]) : 0;
      return rtl ? bx - ax : ax - bx;
    }
    if (xs.length < 4 || !(Number(pageWidth) > 0)) return list.sort(compare);
    xs.sort(function (a, b) { return a - b; });
    var minGap = Math.max(36, Number(pageWidth) * 0.12), split = null, largest = minGap;
    for (var i = 1; i < xs.length; i++) {
      var gap = xs[i] - xs[i - 1];
      if (gap <= largest) continue;
      var midpoint = (xs[i] + xs[i - 1]) / 2;
      var leftCount = 0, rightCount = 0;
      list.forEach(function (item) {
        var x = item && item.transform ? Number(item.transform[4]) : NaN;
        if (!Number.isFinite(x)) return;
        if (x <= midpoint) leftCount++; else rightCount++;
      });
      if (leftCount >= 2 && rightCount >= 2) { largest = gap; split = midpoint; }
    }
    if (split == null) return list.sort(compare);
    var left = [], right = [];
    list.forEach(function (item) {
      var x = item && item.transform ? Number(item.transform[4]) : NaN;
      if (!Number.isFinite(x)) { (rtl ? right : left).push(item); return; }
      (x <= split ? left : right).push(item);
    });
    left.sort(compare); right.sort(compare);
    return rtl ? right.concat(left) : left.concat(right);
  }

  async function extractPdf(bytes) {
    var pdfjs = await getPdfJs();
    if (pdfjs.GlobalWorkerOptions) {
      var isNode = typeof process !== 'undefined' && process.versions && process.versions.node;
      if (isNode && typeof require === 'function') { try { var wp = require.resolve('../vendor/pdfjs/pdf.worker.min.mjs'); var url = require('url'); pdfjs.GlobalWorkerOptions.workerSrc = (url.pathToFileURL ? url.pathToFileURL(wp).href : 'file://' + wp.replace(/\\/g, '/')); } catch (e) { pdfjs.GlobalWorkerOptions.workerSrc = ''; } }
      else { pdfjs.GlobalWorkerOptions.workerSrc = root.MUFASSIR_PDFJS_WORKER || ((root.MUFASSIR_VENDOR || 'vendor') + '/pdfjs/pdf.worker.min.mjs'); }
    }
    var data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var doc = await pdfjs.getDocument({ data: data, isEvalSupported: false, useSystemFonts: true }).promise;
    var pages = []; var allText = [];
    for (var pn = 1; pn <= doc.numPages; pn++) {
      var page = await doc.getPage(pn);
      var content = await page.getTextContent();
      var items = (content.items || []).filter(function (it) { return it && String(it.str || '').trim(); }).slice();
      var pageWidth = 0;
      try { pageWidth = page.getViewport({ scale: 1 }).width || 0; } catch (viewportError) {}
      items = orderPdfItems(items, pageWidth);
      var pageText = items.map(function (it) { return it.str; }).join(' ').replace(/\s+/g, ' ').trim();
      var lines = []; var line = ''; var lastY = null;
      items.forEach(function (it) {
        var y = it.transform ? it.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) { if (line.trim()) lines.push(line.trim()); line = ''; }
        line += it.str + (it.hasEOL ? '\n' : ' '); lastY = y;
      });
      if (line.trim()) lines.push(line.trim());
      var reconstructed = lines.join('\n').replace(/[ \t]+\n/g, '\n').trim() || pageText;
      pages.push({ page: pn, text: reconstructed });
      allText.push(reconstructed);
    }
    return { text: allText.join('\n\n').trim(), pages: pages, sections: [], meta: { format: 'pdf', numPages: doc.numPages } };
  }

  /* ---------- main ---------- */
  async function extract(name, bytes, options) {
    options = options || {};
    var format = options.format || formatOf(name);
    var size = bytes ? (bytes.byteLength != null ? bytes.byteLength : bytes.length || 0) : 0;
    var base = { file: name || '', format: format, bytes: size, original: true };
    try {
      if (format === 'pdf') { var r = await extractPdf(bytes); return Object.assign(base, r, { original: true }); }
      if (format === 'docx') { var d = await extractDocx(bytes); return Object.assign(base, d, { original: true }); }
      var text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8').decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
      if (format === 'html') { return Object.assign(base, { text: htmlToText(text), pages: null, sections: htmlSections(text), meta: { format: 'html' } }); }
      if (format === 'csv') { var rows = parseCsv(text); return Object.assign(base, { text: csvToText(rows), pages: null, sections: [], table: rows, meta: { format: 'csv', rows: rows.length } }); }
      if (format === 'json') {
        var parsed = null, jsonError = null;
        try { parsed = JSON.parse(text); } catch (e) { parsed = null; jsonError = e.message; }
        var pretty = parsed != null ? JSON.stringify(parsed, null, 2) : text;
        var jsonOut = Object.assign(base, { text: pretty, pages: null, sections: [], json: parsed, meta: { format: 'json' } });
        // Invalid JSON must be reported, not silently indexed as if it were valid.
        if (jsonError) jsonOut.error = jsonError;
        return jsonOut;
      }
      if (format === 'md') { return Object.assign(base, { text: text, pages: null, sections: mdSections(text), meta: { format: 'md' } }); }
      return Object.assign(base, { text: text, pages: null, sections: [], meta: { format: format } });
    } catch (e) { return Object.assign(base, { text: '', error: e.message, sections: [], pages: null }); }
  }

  return { extract: extract, formatOf: formatOf, htmlToText: htmlToText, parseCsv: parseCsv, csvToText: csvToText, mdSections: mdSections, htmlSections: htmlSections, decodeEntities: decodeEntities, orderPdfItems: orderPdfItems };
}));
