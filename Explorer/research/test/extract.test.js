'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Extract = require('../extract.js');

test('HTML strips script/style + decodes entities + sections', async () => {
  const r = await Extract.extract('x.html', Buffer.from('<h1>عنوان</h1><p>الحمد لله &amp; السلام</p><script>x()</script><style>a{}</style>'), {});
  assert.ok(r.text.includes('الحمد')); assert.ok(!r.text.includes('<script>')); assert.ok(!r.text.includes('x()')); assert.ok(r.text.includes('السلام')); assert.ok(r.sections.length >= 1);
});

test('CSV RFC4180 + header + rows', async () => {
  const r = await Extract.extract('x.csv', Buffer.from('name,note\n"أحمد, و","قال: ""مرحبا"""\nسارة,ok'), {});
  assert.equal(r.format, 'csv'); assert.ok(Array.isArray(r.table)); assert.equal(r.table[0][0], 'name');
  const row = r.table.find(row => row[0].includes('أحمد')); assert.ok(row && row[1].includes('مرحبا'));
});

test('JSON valid + invalid', async () => {
  const ok = await Extract.extract('x.json', Buffer.from('{"a":1,"b":["x"]}'), {}); assert.equal(ok.json.a, 1); assert.ok(ok.text.includes('"a": 1'));
  const bad = await Extract.extract('x.json', Buffer.from('{not json'), {}); assert.ok(bad.text.length >= 1); assert.equal(bad.json, null); assert.ok(bad.error && /JSON|Unexpected|property/i.test(bad.error), 'invalid JSON must be reported');
});

test('MD sections', async () => {
  const r = await Extract.extract('x.md', Buffer.from('# H1\n\nx\n\n## H2\n\ny'), {}); assert.equal(r.format, 'md'); assert.ok(r.sections.some(s => s.title === 'H1')); assert.ok(r.sections.some(s => s.title === 'H2'));
});

test('format detection', () => {
  assert.equal(Extract.formatOf('a.pdf'), 'pdf'); assert.equal(Extract.formatOf('a.docx'), 'docx'); assert.equal(Extract.formatOf('a.html'), 'html'); assert.equal(Extract.formatOf('a.csv'), 'csv'); assert.equal(Extract.formatOf('a.json'), 'json'); assert.equal(Extract.formatOf('a.md'), 'md'); assert.equal(Extract.formatOf('a.txt'), 'txt');
});

test('PDF item ordering keeps Arabic right column before left column', () => {
  const item = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
  const ordered = Extract.orderPdfItems([
    item('يسار السطر الأول', 40, 700),
    item('يمين السطر الأول', 360, 700),
    item('يسار السطر الثاني', 40, 680),
    item('يمين السطر الثاني', 360, 680)
  ], 600);
  assert.deepEqual(ordered.map((entry) => entry.str), [
    'يمين السطر الأول', 'يمين السطر الثاني', 'يسار السطر الأول', 'يسار السطر الثاني'
  ]);
});

test('PDF item ordering keeps English left column before right column', () => {
  const item = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
  const ordered = Extract.orderPdfItems([
    item('Left line one', 40, 700),
    item('Right line one', 360, 700),
    item('Left line two', 40, 680),
    item('Right line two', 360, 680)
  ], 600);
  assert.deepEqual(ordered.map((entry) => entry.str), [
    'Left line one', 'Left line two', 'Right line one', 'Right line two'
  ]);
});

test('DOCX zip bomb is rejected before inflating', async () => {
  const JSZip = require('../../vendor/jszip.min.js');
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:p><w:r><w:t>' + 'a'.repeat(110 * 1024 * 1024) + '</w:t></w:r></w:p>');
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  assert.ok(bytes.length < 1024 * 1024, 'the bomb is tiny on disk');
  const out = await Extract.extract('bomb.docx', bytes);
  assert.equal(out.text, '');
  assert.match(out.error, /كبير جداً/);
  const ok = new JSZip(); ok.file('word/document.xml', '<w:p><w:r><w:t>سلام</w:t></w:r></w:p>');
  const fine = await Extract.extract('ok.docx', await ok.generateAsync({ type: 'uint8array' }));
  assert.match(fine.text, /سلام/);
});
