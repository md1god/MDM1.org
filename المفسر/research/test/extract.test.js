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
  const bad = await Extract.extract('x.json', Buffer.from('{not json'), {}); assert.ok(bad.text.length >= 1);
});

test('MD sections', async () => {
  const r = await Extract.extract('x.md', Buffer.from('# H1\n\nx\n\n## H2\n\ny'), {}); assert.equal(r.format, 'md'); assert.ok(r.sections.some(s => s.title === 'H1')); assert.ok(r.sections.some(s => s.title === 'H2'));
});

test('format detection', () => {
  assert.equal(Extract.formatOf('a.pdf'), 'pdf'); assert.equal(Extract.formatOf('a.docx'), 'docx'); assert.equal(Extract.formatOf('a.html'), 'html'); assert.equal(Extract.formatOf('a.csv'), 'csv'); assert.equal(Extract.formatOf('a.json'), 'json'); assert.equal(Extract.formatOf('a.md'), 'md'); assert.equal(Extract.formatOf('a.txt'), 'txt');
});
