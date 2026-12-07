/* المفسّر — real DOCX export (OOXML, RTL-aware, Arabic preserved). Uses JSZip. UMD. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirDocx = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var jszipPromise = null;
  async function loadJSZip() {
    if (root.JSZip) return root.JSZip;
    if (typeof require === 'function') { try { return require('jszip'); } catch (e) { try { return require('../vendor/jszip.min.js'); } catch (e2) {} } }
    if (typeof document !== 'undefined') {
      if (!jszipPromise) jszipPromise = new Promise(function (resolve, reject) { var el = document.createElement('script'); el.src = new URL('vendor/jszip.min.js', document.baseURI).href; el.onload = function () { if (root.JSZip) resolve(root.JSZip); else reject(new Error('JSZip غير محمّل')); }; el.onerror = function () { jszipPromise = null; reject(new Error('تعذر تحميل JSZip')); }; document.head.appendChild(el); });
      return jszipPromise;
    }
    throw new Error('JSZip غير محمّل');
  }
  function escXml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]; }).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }

  function run(text, opts) {
    opts = opts || {}; var rpr = '<w:rPr>' + (opts.bold ? '<w:b/><w:bCs/>' : '') + (opts.size ? '<w:sz w:val="' + opts.size + '"/><w:szCs w:val="' + opts.size + '"/>' : '') + '<w:rtl/><w:lang w:val="ar-SA" w:bidi="ar-SA"/></w:rPr>';   // CT_RPr element order
    // Keep one run/paragraph; represent newlines as <w:br/> so paragraph style/align survive.
    return '<w:r>' + rpr + '<w:t xml:space="preserve">' + escXml(text).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">') + '</w:t></w:r>';
  }
  function paragraph(text, opts) { opts = opts || {}; var pPr = '<w:pPr>' + (opts.style ? '<w:pStyle w:val="' + escXml(opts.style) + '"/>' : '') + '<w:bidi/>' + (opts.align ? '<w:jc w:val="' + opts.align + '"/>' : '<w:jc w:val="right"/>') + '</w:pPr>'; return '<w:p>' + pPr + run(text, opts) + '</w:p>'; }
  function heading(text, level) { return paragraph(text, { style: 'Heading' + (level || 1), bold: true }); }

  function mdToDocxBody(md) {
    // minimal markdown -> docx: headings, lists, paragraphs, bold
    var lines = String(md || '').split(/\r?\n/); var out = []; var inList = false;
    function closeList() { if (inList) { inList = false; } }
    lines.forEach(function (line) {
      var h = line.match(/^(#{1,6})\s+(.+)/);
      if (h) { closeList(); out.push(heading(strip(h[2]), Math.min(6, h[1].length))); return; }
      var li = line.match(/^\s*[-*]\s+(.+)/);
      if (li) { inList = true; out.push(paragraph('• ' + strip(li[1]))); return; }
      var ol = line.match(/^\s*(\d+)[.)]\s+(.+)/);
      if (ol) { inList = true; out.push(paragraph(ol[1] + '. ' + strip(ol[2]))); return; }
      if (line.trim() === '') { closeList(); return; }
      closeList(); out.push(paragraph(strip(line)));
    });
    return out.join('');
  }
  function strip(s) { return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/`(.+?)`/g, '$1').replace(/\[(.+?)\]\((.+?)\)/g, '$1'); }

  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo" w:eastAsia="Cairo"/><w:lang w:val="ar-SA" w:bidi="ar-SA"/><w:rtl/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/></w:style>' +
    [1, 2, 3, 4, 5, 6].map(function (l) { return '<w:style w:type="paragraph" w:styleId="Heading' + l + '"><w:name w:val="heading ' + l + '"/><w:basedOn w:val="Normal"/><w:pPr><w:bidi/><w:keepNext/><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="' + (32 - l * 2) + '"/><w:szCs w:val="' + (32 - l * 2) + '"/></w:rPr></w:style>'; }).join('') +
    '</w:styles>';

  async function docxFromMarkdown(md, meta) {
    meta = meta || {}; var JSZip = await loadJSZip(); var zip = new JSZip();
    var title = meta.title || 'مستكشف — تقرير بحثي';
    var body = (meta.rawBody ? paragraph(String(md)) : mdToDocxBody(md));
    var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
      heading(title, 1) + body +
      '<w:sectPr><w:bidi/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' +
      '</w:body></w:document>';

    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
    zip.file('word/document.xml', documentXml);
    zip.file('word/styles.xml', STYLES);
    zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    zip.file('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata-core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + escXml(title) + '</dc:title><dc:creator>مستكشف Explorer</dc:creator><dc:language>ar</dc:language></cp:coreProperties>');
    zip.file('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>مستكشف Explorer</Application></Properties>');
    return zip.generateAsync({ type: 'uint8array', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  return { docxFromMarkdown: docxFromMarkdown, mdToDocxBody: mdToDocxBody, escXml: escXml };
}));
