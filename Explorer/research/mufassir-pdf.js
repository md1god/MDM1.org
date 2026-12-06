/* المفسّر — real PDF export with correct Arabic shaping (RTL).
   Minimal PDF writer + fontkit shaping + embedded TTF (Cairo). CIDFontType2 + Identity-H + ToUnicode.
   Valid PDF readable by any renderer; Arabic preserved (no silent alteration). UMD. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirPdf = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  async function getFontkit() { if (root.fontkit && root.fontkit.create) return root.fontkit; if (typeof require === 'function') { try { return require('@pdf-lib/fontkit'); } catch (e) {} try { return require('../vendor/fontkit.umd.js'); } catch (e) {} } if (typeof document !== 'undefined') { var src = (root.MUFASSIR_VENDOR || 'vendor') + '/fontkit.umd.js'; await new Promise(function (res, rej) { var el = document.createElement('script'); el.src = src; el.setAttribute('data-fontkit', '1'); el.onload = function () { res(); }; el.onerror = function () { rej(new Error('تعذر تحميل fontkit')); }; document.head.appendChild(el); }); if (root.fontkit) return root.fontkit; } throw new Error('fontkit غير محمّل'); }

  /* ---------- PDF assembly ---------- */
  function PdfDoc() { this.objects = []; }
  PdfDoc.prototype.add = function (body) { this.objects.push(body); return this.objects.length; };
  PdfDoc.prototype.build = function (rootObjNum) {
    var header = '%PDF-1.7\n%\u00E2\u00E3\u00CF\u00D3\n'; var chunks = [latin1(header)]; var pos = byteLen(header); var offsets = [0];
    for (var i = 0; i < this.objects.length; i++) {
      var obj = (i + 1) + ' 0 obj\n' + this.objects[i] + '\nendobj\n'; offsets[i + 1] = pos; var b = latin1(obj); chunks.push(b); pos += byteLen(obj);
    }
    var xrefStart = pos, n = this.objects.length + 1, xref = 'xref\n0 ' + n + '\n0000000000 65535 f \n';
    for (var j = 1; j < n; j++) xref += pad10(offsets[j]) + ' 00000 n \n';
    chunks.push(latin1(xref + 'trailer\n<< /Size ' + n + ' /Root ' + rootObjNum + ' 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF'));
    var total = chunks.reduce(function (a, c) { return a + c.length; }, 0), bytes = new Uint8Array(total), off = 0;
    chunks.forEach(function (c) { bytes.set(c, off); off += c.length; }); return bytes;
  };
  function latin1(s) { var out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff; return out; }
  function byteLen(s) { return latin1(s).length; }
  function pad10(n) { var s = String(n); while (s.length < 10) s = '0' + s; return s; }
  function streamObj(dict, bytes) { return '<< ' + dict + ' /Length ' + bytes.length + ' >>\nstream\n' + bytesToLatin1(bytes) + '\nendstream'; }
  function bytesToLatin1(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return s; }

  /* ---------- shaping ---------- */
  /* Punctuation the embedded font lacks would render as a tofu box; map it to a visible equivalent. */
  var PUNCT_FALLBACK = { '\u2014': '-', '\u2013': '-', '\u2212': '-', '\u2022': '-', '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2026': '...', '\u00A0': ' ' };
  function substitute(font, text) {
    if (!font || typeof font.hasGlyphForCodePoint !== 'function') return text;
    return Array.from(String(text)).map(function (ch) {
      var cp = ch.codePointAt(0);
      return PUNCT_FALLBACK[ch] != null && !font.hasGlyphForCodePoint(cp) ? PUNCT_FALLBACK[ch] : ch;
    }).join('');
  }
  /* Paragraphs are RTL. Latin letters/digits (with inner . : / - , joiners) are LTR runs inside them:
     shape each run on its own and place the runs right-to-left in logical order, so "2:255" and
     "report-2026.txt" keep their reading order, and mirror brackets that sit in the RTL context. */
  var LTR_RUN = /[A-Za-z0-9\u0660-\u0669]+(?:[.:\/\-,][A-Za-z0-9\u0660-\u0669]+)*/g;
  var MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '\u00AB': '\u00BB', '\u00BB': '\u00AB' };
  function shapeLine(font, text, fontSize) {
    text = String(text);
    var runs = [], last = 0, m;
    LTR_RUN.lastIndex = 0;
    while ((m = LTR_RUN.exec(text))) {
      if (m.index > last) runs.push({ t: text.slice(last, m.index), rtl: true });
      runs.push({ t: m[0], rtl: false }); last = m.index + m[0].length;
    }
    if (last < text.length) runs.push({ t: text.slice(last), rtl: true });
    if (!runs.length) runs.push({ t: '', rtl: true });
    var shaped = runs.map(function (r) {
      var t = r.rtl ? r.t.replace(/[()\[\]{}<>\u00AB\u00BB]/g, function (c) { return MIRROR[c]; }) : r.t;
      return shapeRun(font, t, fontSize);
    });
    var total = shaped.reduce(function (a, r) { return a + r.width; }, 0), right = total, items = [];
    shaped.forEach(function (r) {
      var start = right - r.width;
      r.items.forEach(function (it) { items.push(Object.assign({}, it, { x: it.x + start })); });
      right = start;
    });
    return { items: items, width: total };
  }
  function shapeRun(font, text, fontSize) {
    text = substitute(font, text);
    var run = font.layout(text), glyphs = run.glyphs, positions = run.positions, scale = fontSize / (font.unitsPerEm || 1000);
    var x = 0, out = [];
    for (var i = 0; i < glyphs.length; i++) {
      var g = glyphs[i], p = positions[i] || { xAdvance: g.advanceWidth || 0, xOffset: 0, yOffset: 0 };
      var adv = (p.xAdvance != null ? p.xAdvance : (g.advanceWidth || 0)) * scale;
      out.push({ gid: g.id, dx: (p.xOffset || 0) * scale, dy: (p.yOffset || 0) * scale, x: x + (p.xOffset || 0) * scale, adv: adv, cps: g.codePoints || [] });
      x += adv;
    }
    return { items: out, width: x };
  }

  /* ---------- main ---------- */
  async function pdfFromMarkdown(md, options) {
    options = options || {}; var fontkit = options.fontkit || await getFontkit(); var ttf = options.fontTtf;
    if (!ttf) throw new Error('يلزم تمرير بايتات خط TTF (Cairo) للتضمين');
    var ttfBytes = ttf instanceof Uint8Array ? ttf : new Uint8Array(ttf);
    var font = fontkit.create(ttfBytes);
    var upem = font.unitsPerEm || 1000;

    var title = options.title || 'مستكشف — تقرير بحثي';
    var pageW = 595.28, pageH = 841.89, margin = 56, contentW = pageW - margin * 2;
    var fontSize = options.fontSize || 12;

    // blocks
    var blocks = [{ text: title, size: fontSize + 6, spaceAfter: fontSize }].concat(toBlocks(md, fontSize));

    // pass 1: layout pages
    var pages = [[]], cur = pages[0], y = pageH - margin;
    blocks.forEach(function (block) {
      var size = block.size || fontSize, lh = size * 1.7;
      var wrapped = wrapText(font, block.text || '', contentW, size);
      if (block.spaceBefore) y -= block.spaceBefore;
      wrapped.forEach(function (line) {
        if (y - lh < margin) { cur = []; pages.push(cur); y = pageH - margin; }
        cur.push({ shaped: shapeLine(font, line, size), x: margin + (contentW - shapeLine(font, line, size).width), y: y, size: size, text: line });
        y -= lh;
      });
      y -= (block.spaceAfter != null ? block.spaceAfter : size * 0.5);
    });

    // collect used glyphs
    var used = {}; pages.forEach(function (p) { p.forEach(function (l) { l.shaped.items.forEach(function (it) { used[it.gid] = it.cps; }); }); });
    var gidList = Object.keys(used).map(Number).sort(function (a, b) { return a - b; });

    // pass 2: assemble PDF
    var doc = new PdfDoc();
    var catalogId = doc.add('');                       // 1
    var pagesId = doc.add('');                         // 2
    var fontFileId = doc.add(streamObj('/Length1 ' + ttfBytes.length, ttfBytes));
    var descId = doc.add('<< /Type /FontDescriptor /FontName /Cairo /Flags 4 /FontBBox [' + [font.bbox.minX, font.bbox.minY, font.bbox.maxX, font.bbox.maxY].map(function (v) { return Math.round(v); }).join(' ') + '] /ItalicAngle 0 /Ascent ' + Math.round(font.ascent || 800) + ' /Descent ' + Math.round(font.descent || -200) + ' /CapHeight ' + Math.round(font.capHeight || 700) + ' /StemV 80 /FontFile2 ' + fontFileId + ' 0 R >>');
    var toUnicodeId = doc.add(streamObj('', latin1(buildToUnicode(gidList, used))));
    var W = gidList.map(function (g) { return g + ' [' + glyphAdvance(font, g, upem) + ']'; }).join(' ');
    var cidFontId = doc.add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Cairo /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + descId + ' 0 R /CIDToGIDMap /Identity /W [' + W + '] /DW 1000 >>');
    var type0Id = doc.add('<< /Type /Font /Subtype /Type0 /BaseFont /Cairo /Encoding /Identity-H /DescendantFonts [' + cidFontId + ' 0 R] /ToUnicode ' + toUnicodeId + ' 0 R >>');
    var kids = [];
    pages.forEach(function (lines) {
      var content = renderPage(lines);
      var cid = doc.add(streamObj('', latin1(content)));
      var pid = doc.add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Resources << /Font << /F1 ' + type0Id + ' 0 R >> >> /Contents ' + cid + ' 0 R >>');
      kids.push(pid);
    });
    doc.objects[catalogId - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
    doc.objects[pagesId - 1] = '<< /Type /Pages /Kids [' + kids.map(function (k) { return k + ' 0 R'; }).join(' ') + '] /Count ' + kids.length + ' >>';
    return doc.build(catalogId);
  }

  function glyphAdvance(font, gid, upem) { try { var g = font.getGlyph(gid); var adv = g && g.advanceWidth != null ? g.advanceWidth : 500; return Math.round(adv * 1000 / (upem || 1000)); } catch (e) { return 1000; } }

  function renderPage(lines) {
    var out = [];
    lines.forEach(function (l) {
      l.shaped.items.forEach(function (it) { out.push('BT /F1 ' + fmt(l.size) + ' Tf 1 0 0 1 ' + fmt(l.x + it.x + it.dx) + ' ' + fmt(l.y + it.dy) + ' Tm <' + hex4(it.gid) + '> Tj ET'); });
    });
    return out.join('\n');
  }
  function fmt(n) { return (Math.round(n * 100) / 100).toString(); }
  function utf16beHex(str) { var out = ['FEFF']; for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); out.push((((c >> 8) & 0xff).toString(16)).padStart(2, '0') + (c & 0xff).toString(16).padStart(2, '0')); } return out.join('').toUpperCase(); }
  function hex4(n) { var s = (n & 0xffff).toString(16); while (s.length < 4) s = '0' + s; return s; }

  function buildToUnicode(gidList, used) {
    var lines = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def', '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange'];
    var entries = gidList.map(function (g) {
      var cps = (used[g] || []).filter(function (cp) { return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF; });
      var hex = cps.length ? cps.map(utf16beCodePoint).join('') : 'FFFD';
      return '<' + hex4(g) + '> <' + hex + '>';
    });
    for (var i = 0; i < entries.length; i += 100) { var b = entries.slice(i, i + 100); lines.push(b.length + ' beginbfchar'); b.forEach(function (e) { lines.push(e); }); lines.push('endbfchar'); }
    lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'); return lines.join('\n');
  }

  /* UTF-16BE hex for a Unicode code point, including supplementary planes (surrogate pair). */
  function utf16beCodePoint(cp) {
    function h4(v) { var s = (v & 0xffff).toString(16); while (s.length < 4) s = '0' + s; return s.toUpperCase(); }
    if (cp <= 0xFFFF) return h4(cp);
    var v = cp - 0x10000;
    return h4(0xD800 + (v >> 10)) + h4(0xDC00 + (v & 0x3FF));
  }

  /* markdown -> blocks */
  function toBlocks(md, baseSize) {
    baseSize = baseSize || 12;
    var blocks = [];
    String(md || '').split(/\r?\n/).forEach(function (line) {
      if (line.trim() === '') { blocks.push({ text: '', spaceAfter: 4 }); return; }
      var h = line.match(/^(#{1,6})\s+(.+)/); if (h) { blocks.push({ text: strip(h[2].trim()), size: baseSize + (7 - h[1].length), spaceBefore: 8, spaceAfter: 6 }); return; }
      var li = line.match(/^\s*[-*]\s+(.+)/); if (li) { blocks.push({ text: '\u2022 ' + strip(li[1]) }); return; }
      var ol = line.match(/^\s*(\d+)[.)]\s+(.+)/); if (ol) { blocks.push({ text: ol[1] + '. ' + strip(ol[2]) }); return; }
      blocks.push({ text: strip(line) });
    });
    return blocks;
  }
  function strip(s) { return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/`(.+?)`/g, '$1').replace(/\[(.+?)\]\((.+?)\)/g, '$1'); }

  function wrapText(font, text, maxWidth, fontSize) {
    text = String(text || '').trim(); if (!text) return [''];
    var words = text.split(/\s+/), lines = [], cur = '';
    function widthOf(s) { return shapeLine(font, s, fontSize).width; }
    words.forEach(function (w) {
      var test = cur ? cur + ' ' + w : w;
      if (widthOf(test) <= maxWidth || !cur) cur = test; else { lines.push(cur); cur = w; }
      while (widthOf(cur) > maxWidth && cur.length > 1) { var cut = cur.length; while (cut > 1 && widthOf(cur.slice(0, cut)) > maxWidth) cut--; lines.push(cur.slice(0, cut)); cur = cur.slice(cut); }
    });
    if (cur) lines.push(cur); return lines.length ? lines : [''];
  }

  return { pdfFromMarkdown: pdfFromMarkdown, shapeLine: shapeLine };
}));
