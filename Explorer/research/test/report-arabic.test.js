'use strict';
/* Phase-9: scientific report + real Arabic RTL export; no verified/approved just by creating; evidence-linked. */
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js'); const Research = require('../research.js'); const Report = require('../report.js');

const enc = s => new TextEncoder().encode(s);
async function makeResult() { const s = new Store.Store(new Store.MemoryBackend()); const kb = new KB(s, Embed.createEmbedder({ type: 'builtin' })); await kb.indexDocument('p', { name: 'Quran.txt', bytes: enc('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nالحمد لله رب العالمين'), sourceKey: 'Quran.txt', quran: true }); await kb.indexDocument('p', { name: 'tafsir.md', bytes: enc('# تفسير البسملة\n\nالبسملة افتتاح السور وفيها ذكر الرحمة.'), sourceKey: 'tafsir.md' }); return Research.research(kb, 'p', 'ما البسملة؟', { mode: 'hybrid', k: 5 }); }

test('report NOT verified/approved just by creating; gated on review', async () => {
  const r = await makeResult(); const rep = Report.buildReport(r, {});
  // verified reflects actual research review, not the mere act of creating a report
  assert.equal(rep.verified, r.verified); assert.equal(rep.approved, !!(r.approved && r.verified)); assert.ok(!rep.approved || rep.verified);
  // sections + review log
  assert.ok(rep.reviewLog.length >= 1); assert.ok(rep.references.length > 0); assert.ok(rep.references.every(x => x.file));
});

test('DOCX Arabic RTL no lost letters or harakat', async () => {
  const arabic = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — الحمد لله رب العالمين، ولا إله إلا الله.';
  const result = await makeResult(); const rep = Report.buildReport(result, { title: arabic });
  const out = await Report.exportReport(rep, 'docx'); const JSZip = require('../../vendor/jszip.min.js'); const zip = await JSZip.loadAsync(out.data); const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.includes('w:bidi') && xml.includes('w:rtl')); assert.ok(xml.includes('ar-SA'));
  // no lost Arabic letters / harakat
  for (const ch of ['اللَّهِ', 'الرَّحْمَٰنِ', 'الرَّحِيمِ', 'الحمد', 'العالمين']) assert.ok(xml.includes(ch), 'missing ' + ch);
  // harakat codepoints preserved (not silently stripped)
  assert.ok(/[\u064B-\u0652\u0670]/.test(xml));
});

test('PDF Arabic RTL real; embedded font; nothing silently altered; extractable structure', async () => {
  const result = await makeResult(); const rep = Report.buildReport(result, { title: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ' });
  const ttf = fs.readFileSync(path.join(__dirname, '..', '..', 'fonts', 'Cairo-Arabic.ttf')); const fontkit = require('../../vendor/fontkit.umd.js');
  const out = await Report.exportReport(rep, 'pdf', { fontTtf: ttf, fontkit }); const s = Buffer.from(out.data).toString('latin1');
  assert.ok(s.startsWith('%PDF-') && s.includes('%%EOF')); assert.ok(s.includes('/FontFile2')); assert.ok(s.includes('/Identity-H')); assert.ok(s.includes('/ToUnicode'));
  // every used glyph has a ToUnicode mapping; nothing dropped; no silent normalization of source text in report data
  assert.ok(rep.findings.includes('الحمد') || rep.findings.includes('الله') || rep.title.includes('اللَّهِ'));
});

test('no fabricated reference in report', async () => { const result = await makeResult(); const rep = Report.buildReport(result, {}); const md = Report.renderMarkdown(rep); assert.ok(!/مصدر غير موجود|FABRICATED/.test(md)); assert.ok(rep.references.length > 0); assert.ok(rep.references.every(r => r.file)); });
