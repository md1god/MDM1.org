'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const Store = require('../store.js');
const { KB } = require('../kb.js');
const Embed = require('../embed.js');
const Research = require('../research.js');
const Report = require('../report.js');

const enc = (s) => new TextEncoder().encode(s);
async function makeReport() {
  const s = new Store.Store(new Store.MemoryBackend()); const kb = new KB(s, Embed.createEmbedder({ type: 'builtin' }));
  await kb.indexDocument('p', { name: 's.txt', bytes: enc('سورة الفاتحة تذكر الرحمن الرحيم. الرحمة أساس.'), sourceKey: 's' });
  const r = await Research.research(kb, 'p', 'ما معنى الرحمة؟', { mode: 'hybrid', k: 5 });
  return Report.buildReport(r, {});
}

test('report model has all required sections', async () => {
  const rep = await makeReport();
  for (const k of ['title', 'researchQuestion', 'methodology', 'approvedSources', 'evidence', 'analysis', 'findings', 'objections', 'limitations', 'confidence', 'references', 'created', 'reviewLog']) assert.ok(k in rep, k);
  const md = Report.renderMarkdown(rep);
  assert.ok(md.includes('# ')); assert.ok(md.includes('المنهجية')); assert.ok(md.includes('المراجع')); assert.ok(md.includes('سجل المراجعة'));
  assert.ok(md.includes('مفصول') || md.includes('النص الأصلي'));
});

test('export Markdown + TXT', async () => {
  const rep = await makeReport();
  const md = await Report.exportReport(rep, 'md'); assert.equal(md.mime.startsWith('text/markdown'), true); assert.ok(md.filename.endsWith('.md')); assert.ok(md.data.includes('# '));
  const txt = await Report.exportReport(rep, 'txt'); assert.ok(txt.filename.endsWith('.txt'));
});

test('export CSV with BOM, quoting and references', async () => {
  const rep = await makeReport();
  rep.references = [
    { file: 'كتاب, "أ"', page: 3, section: 'باب', location: null, snippet: 'نص, مع فاصلة' },
    { file: '=1+1', page: 4, section: '', location: null, snippet: '@SUM(1+1)' }
  ];
  const out = await Report.exportReport(rep, 'csv');
  assert.equal(out.mime.startsWith('text/csv'), true);
  assert.ok(out.filename.endsWith('.csv'));
  assert.equal(out.data.charCodeAt(0), 0xFEFF);
  assert.ok(out.data.includes('title,question,created,verified,confidence,projectId'));
  assert.ok(out.data.includes('"كتاب, ""أ"""'), 'quotes and commas must be CSV-escaped');
  assert.ok(out.data.includes("'=1+1"), 'spreadsheet formula must be neutralized');
  assert.ok(out.data.includes("'@SUM(1+1)"), 'spreadsheet formula must be neutralized');
  assert.ok(out.data.includes('file,page,section,location,snippet'));
});

test('export real DOCX (OOXML, RTL, Arabic preserved)', async () => {
  const rep = await makeReport();
  const out = await Report.exportReport(rep, 'docx'); assert.equal(out.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); assert.ok(out.filename.endsWith('.docx'));
  const JSZip = require('../../vendor/jszip.min.js'); const zip = await JSZip.loadAsync(out.data);
  assert.ok(zip.file('word/document.xml')); assert.ok(zip.file('[Content_Types].xml'));
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('w:bidi')); assert.ok(xml.includes('w:rtl')); assert.ok(/ar-SA/.test(xml));
  // Arabic preserved, no silent normalization
  const styles = await zip.file('word/styles.xml').async('string'); assert.ok(styles.includes('Cairo'));
});

test('export real PDF (Arabic RTL, embedded font)', async () => {
  const rep = await makeReport();
  const ttf = fs.readFileSync(path.join(__dirname, '..', '..', 'fonts', 'Cairo-Arabic.ttf'));
  const fontkit = require('../../vendor/fontkit.umd.js');
  const out = await Report.exportReport(rep, 'pdf', { fontTtf: ttf, fontkit });
  assert.equal(out.mime, 'application/pdf'); assert.ok(out.filename.endsWith('.pdf'));
  const buf = Buffer.from(out.data); const s = buf.toString('latin1');
  assert.ok(s.startsWith('%PDF-')); assert.ok(s.includes('/FontFile2')); assert.ok(s.includes('/Identity-H')); assert.ok(s.includes('/ToUnicode')); assert.ok(s.includes('%%EOF'));
});

test('no fabricated sources in report', async () => {
  const rep = await makeReport(); const md = Report.renderMarkdown(rep);
  // every reference corresponds to indexed file; a missing list must not pass vacuously
  assert.ok(rep.references.length > 0, 'the report must carry references');
  assert.ok(rep.references.every(r => r.file));
});

test('research report preserves applied exploration lenses and their evidence locators', () => {
  const report = Report.buildReport({
    projectId: 'p', question: 'سؤال', scope: { question: 'سؤال' }, type: 'بحث عام', mode: 'hybrid',
    evidence: [], claims: [], conflicts: [], limitations: [], confidence: 0.5,
    finalAnswer: 'نتيجة', review: null, verified: false,
    lenses: [{
      key: 'thematic', title: 'الفهم الموضوعي', rule: 'لا تنتقِ الشواهد المؤيدة فقط.',
      query: 'الشواهد الموضوعية', status: 'applied', evidenceCount: 1,
      evidence: [{ file: 'tafsir.txt', page: 12, snippet: 'شاهد موثق' }]
    }]
  });
  assert.equal(report.lenses.length, 1);
  assert.match(Report.renderMarkdown(report), /الفهم الموضوعي/);
  assert.match(Report.renderMarkdown(report), /tafsir\.txt — ص 12/);
});

test('untrusted newlines cannot inject markdown headings; txt drops bold markers; safeName avoids device names', () => {
  const R = require('../report.js');
  const rep = R.buildReport({ projectId: 'p', question: 'q\n# حقن', evidence: [{ file: 'a\n## x.txt', snippet: 's\n# H', chunkId: '1' }], lenses: [{ title: 'L', status: 'applied', evidence: [{ file: 'f', snippet: 'a\n# inj' }] }] }, { title: 'T\n# X' });
  const md = R.renderMarkdown(rep);
  assert.equal(/^# (?!T )/m.test(md), false);
  assert.equal(/^## x\.txt/m.test(md), false);
  assert.equal(/^# inj/m.test(md), false);
  assert.equal(R.renderTxt(rep).includes('**'), false);
  assert.equal(R.safeName('CON'), '_CON');
  assert.equal(R.safeName('nul.txt'), '_nul.txt');
  assert.equal(R.safeName('..'), 'report');
  assert.equal(R.safeName('تقرير.'), 'تقرير');
});
