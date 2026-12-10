'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../mufassir-docx.js');
const JSZip = require('../../vendor/jszip.min.js');

test('docx export: valid package, escaped text, schema element order', async () => {
  const bytes = await D.docxFromMarkdown('# عنوان\n\nسطر **غامق** & <x>\n- نقطة\n1. رقم\n\u0001خفي', { title: 'T & <>' });
  const zip = await JSZip.loadAsync(bytes);
  for (const n of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']) assert.ok(zip.file(n), n);
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('T &amp; &lt;&gt;'));
  assert.ok(xml.includes('سطر غامق &amp; &lt;x&gt;'));
  assert.equal(/\u0001/.test(xml), false);
  assert.ok(xml.indexOf('<w:pStyle') < xml.indexOf('<w:bidi/>'), 'pStyle must precede bidi');
  assert.ok(xml.indexOf('<w:b/>') < xml.indexOf('<w:rtl/>'), 'b must precede rtl');
  const core = await zip.file('docProps/core.xml').async('string');
  const coreNs = (core.match(/xmlns:cp="([^"]+)"/) || [])[1];
  assert.equal(coreNs, 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties', 'standard OPC core-properties namespace');
  assert.notEqual(coreNs, 'http://schemas.openxmlformats.org/package/2006/metadata-core-properties', 'no non-standard hyphenated namespace');
});
