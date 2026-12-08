'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Store = require('../store.js');
const { KB } = require('../kb.js');
const Embed = require('../embed.js');
const Research = require('../research.js');
const Quran = require('../quran.js');

function freshKB() { const s = new Store.Store(new Store.MemoryBackend()); return { store: s, kb: new KB(s, Embed.createEmbedder({ type: 'builtin' }), { concurrency: 2 }) }; }
const enc = (s) => new TextEncoder().encode(s);

test('add source + index; keyword + semantic + hybrid retrieval with citations', async () => {
  const { kb } = freshKB(); const pid = 'p1';
  await kb.indexDocument(pid, { name: 'tafsir.md', bytes: enc('# التفسير\n\nقال المفسر في الرحمة أن الله يرحم عباده. سورة الفاتحة تذكر الرحمن الرحيم.'), sourceKey: 'tafsir.md' });
  await kb.indexDocument(pid, { name: 'notes.txt', bytes: enc('ملاحظات عن النحو والصرف والكلمة والجملة.'), sourceKey: 'notes.txt' });
  const docs = await kb.listDocs(pid); assert.equal(docs.length, 2);
  for (const mode of ['keyword', 'semantic', 'hybrid']) {
    const hits = await kb.search(pid, 'الرحمة', { mode, k: 5 });
    assert.ok(hits.length >= 1, mode);
    const top = hits[0]; assert.ok(top.file, mode); assert.ok('snippet' in top, mode); assert.ok('chunkId' in top, mode); assert.ok('score' in top, mode);
  }
  // semantic finds the Arabic concept doc
  const sem = await kb.search(pid, 'الرحمة', { mode: 'semantic', k: 5 });
  assert.ok(sem.some(h => h.file === 'tafsir.md'));
});

test('keyword search reuses cached tokenization and invalidates on reindex', async () => {
  const util = require('../util.js');
  const { kb } = freshKB(); const pid = 'cache';
  await kb.indexDocument(pid, { name: 'a.txt', bytes: enc('الرحمة أساس الدين والرحمة صفة'), sourceKey: 'a' });
  const real = util.tokenize;
  const seen = [];
  util.tokenize = function (text) { seen.push(String(text)); return real.apply(this, arguments); };
  const corpusCalls = () => seen.filter(x => x !== 'الرحمة').length;   // the query itself is always tokenized
  try {
    const first = await kb.search(pid, 'الرحمة', { mode: 'keyword', k: 5 });
    const afterFirst = corpusCalls();
    assert.ok(afterFirst >= 1, 'first search tokenizes the corpus');
    const second = await kb.search(pid, 'الرحمة', { mode: 'keyword', k: 5 });
    assert.equal(corpusCalls(), afterFirst, 'second search must reuse cached tokens');
    assert.deepEqual(second.map(h => h.chunkId), first.map(h => h.chunkId), 'cached results stay identical');
    await kb.indexDocument(pid, { name: 'a.txt', bytes: enc('الرحمة أساس الدين والرحمة صفة عظيمة'), sourceKey: 'a', force: true, mtime: Date.now() });
    await kb.search(pid, 'الرحمة', { mode: 'keyword', k: 5 });
    assert.ok(corpusCalls() > afterFirst, 'reindexed chunk must be re-tokenized');
  } finally { util.tokenize = real; }
});

test('per-project isolation', async () => {
  const { kb } = freshKB();
  await kb.indexDocument('A', { name: 'a.txt', bytes: enc('محتوى المشروع أ'), sourceKey: 'a' });
  await kb.indexDocument('B', { name: 'b.txt', bytes: enc('محتوى المشروع ب'), sourceKey: 'b' });
  assert.equal((await kb.listChunks('A')).every(c => c.projectId === 'A'), true);
  const hitsA = await kb.search('A', 'المشروع', { mode: 'keyword', k: 5 });
  assert.ok(hitsA.every(h => h.projectId === 'A'));
});

test('incremental reindex: unchanged skipped; changed reindexed; no duplicates', async () => {
  const { kb } = freshKB(); const pid = 'p';
  const r1 = await kb.indexDocument(pid, { name: 'f.txt', bytes: enc('النص الأصلي'), sourceKey: 'f' });
  assert.equal(r1.status, 'indexed');
  const n1 = (await kb.listChunks(pid)).length;
  const r2 = await kb.indexDocument(pid, { name: 'f.txt', bytes: enc('النص الأصلي'), sourceKey: 'f' });
  assert.equal(r2.status, 'unchanged');
  assert.equal((await kb.listChunks(pid)).length, n1);              // no duplicate indexing
  const r3 = await kb.indexDocument(pid, { name: 'f.txt', bytes: enc('النص المعدّل بالكامل الآن'), sourceKey: 'f' });
  assert.equal(r3.status, 'reindexed');
  const chunks = await kb.listChunks(pid); assert.equal(chunks.length >= 1, true);
  assert.ok(chunks.every(c => !c.text.includes('الأصلي')));          // old chunks removed
});

test('delete source removes its chunks', async () => {
  const { kb } = freshKB(); const pid = 'p';
  const r = await kb.indexDocument(pid, { name: 'x.txt', bytes: enc('كلمة فريدة خاصة جداً'), sourceKey: 'x' });
  assert.ok((await kb.search(pid, 'فريدة', { mode: 'keyword' })).length >= 1);
  await kb.removeDocument(pid, r.doc.id);
  assert.equal((await kb.listChunks(pid)).length, 0);
  assert.equal((await kb.search(pid, 'فريدة', { mode: 'keyword' })).length, 0);
  assert.equal((await kb.listDocs(pid)).length, 0);
});

test('oversized file is rejected before indexing and stores nothing', async () => {
  const KBmod = require('../kb.js');
  assert.equal(KBmod.MAX_FILE_BYTES, 64 * 1024 * 1024);
  const { kb } = freshKB(); const pid = 'p';
  const big = enc('نص كبير '.repeat(50)); // ~450 bytes with Arabic multibyte
  await assert.rejects(
    () => kb.indexDocument(pid, { name: 'big.txt', bytes: big, sourceKey: 'big' }, { maxBytes: 64 }),
    /كبير جداً/
  );
  assert.equal((await kb.listDocs(pid)).length, 0);
  assert.equal((await kb.listChunks(pid)).length, 0);
  // Exactly at the limit is accepted (string input measured in UTF-8 bytes).
  const exact = 'a'.repeat(64);
  const ok = await kb.indexDocument(pid, { name: 'exact.txt', bytes: exact, sourceKey: 'exact' }, { maxBytes: 64 });
  assert.ok(ok.doc && ok.doc.id);
  // Default cap constant also applies to string input over the limit.
  await assert.rejects(
    () => kb.indexDocument(pid, { name: 'big2.txt', text: 'x'.repeat(65), sourceKey: 'big2' }, { maxBytes: 64 }),
    /كبير جداً/
  );
  assert.equal((await kb.listDocs(pid)).length, 1);
});

test('document deletion cannot cross project boundaries', async () => {
  const { kb } = freshKB();
  const foreign = await kb.indexDocument('project-B', {
    name: 'private.txt', bytes: enc('بيانات خاصة بالمشروع ب'), sourceKey: 'private'
  });
  const before = await kb.listChunks('project-B');
  const denied = await kb.removeDocument('project-A', foreign.doc.id);
  assert.deepEqual(denied, { ok: false, reason: 'document-not-found-in-project' });
  const docsAfter = await kb.listDocs('project-B');
  assert.equal(docsAfter.length, 1);
  assert.equal(docsAfter[0].id, foreign.doc.id);
  assert.equal(docsAfter[0].projectId, 'project-B');
  assert.deepEqual((await kb.listChunks('project-B')).map(c => c.id).sort(), before.map(c => c.id).sort());
  assert.ok((await kb.search('project-B', 'بيانات خاصة', { mode: 'keyword' })).length > 0);
});

test('extract formats: MD TXT HTML CSV JSON DOCX', async () => {
  const { kb } = freshKB(); const pid = 'p';
  const files = [
    ['a.md', '# عنوان\n\nنص **markdown**.'],
    ['b.txt', 'نص عادي بسيط'],
    ['c.html', '<html><body><h1>عنوان</h1><p>فقرة</p><script>bad()</script></body></html>'],
    ['d.csv', 'name,city\nأحمد,القاهرة\nسارة,الرياض'],
    ['e.json', JSON.stringify({ quran: 'الحمد لله', n: 1 })]
  ];
  for (const [name, content] of files) await kb.indexDocument(pid, { name, bytes: enc(content), sourceKey: name });
  const docs = await kb.listDocs(pid); assert.equal(docs.length, 5);
  const csvDoc = docs.find(d => d.name === 'd.csv'); assert.equal(csvDoc.format, 'csv');
  const htmlHit = await kb.search(pid, 'فقرة', { mode: 'keyword', k: 3 }); assert.ok(htmlHit.length >= 1); assert.ok(!htmlHit[0].text.includes('<script>'));
  // HTML script content not indexed
  const scriptHit = await kb.search(pid, 'bad', { mode: 'keyword', k: 3 }); assert.equal(scriptHit.length, 0);
});

test('DOCX extraction', async () => {
  const Docx = require('../mufassir-docx.js');
  const bytes = await Docx.docxFromMarkdown('# عنوان\n\nالحمد لله رب العالمين', { title: 'اختبار' });
  const { kb } = freshKB();
  const r = await kb.indexDocument('p', { name: 'x.docx', bytes, sourceKey: 'x.docx' });
  assert.equal(r.status, 'indexed'); assert.ok(r.doc.chunkCount >= 1);
  const hits = await kb.search('p', 'الحمد', { mode: 'keyword', k: 3 }); assert.ok(hits.length >= 1);
});

test('PDF extraction (generated PDF round-trip)', async () => {
  const Pdf = require('../mufassir-pdf.js');
  const fontkit = require('../../vendor/fontkit.umd.js');
  const fs = require('fs'); const ttf = fs.readFileSync(require('path').join(__dirname, '..', '..', 'fonts', 'Cairo-Arabic.ttf'));
  const pdf = await Pdf.pdfFromMarkdown('# الحمد لله رب العالمين\n\nنص عربي للاختبار.', { title: 'اختبار', fontTtf: ttf, fontkit });
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), '%PDF-');
  const { kb } = freshKB();
  const r = await kb.indexDocument('p', { name: 'x.pdf', bytes: pdf, sourceKey: 'x.pdf' });
  assert.equal(r.status, 'indexed'); assert.ok(r.doc.chunkCount >= 1);
});

test('Quran immutability: original preserved; differences shown; no silent normalize', () => {
  const verse = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';                  // with harakat
  const corpus = {
    schema_version: 1,
    source: { sha256: 'a'.repeat(64), size_bytes: verse.length },
    surah_count: 1,
    ayah_count: 1,
    surahs: [{ number: 1, name: 'الفاتحة', ayah_count: 1, basmala_display: false, ayahs: [{ number: 1, text: verse }] }]
  };
  const before = JSON.parse(JSON.stringify(corpus));

  // Search normalization is transient; stored and returned original text is not changed.
  const hits = Quran.search(corpus, 'بسم الله الرحمن الرحيم', 10);
  assert.equal(hits[0].text, verse);
  assert.equal(Quran.getAyah(corpus, 1, 1).text, verse);
  assert.ok(Quran.verifyQuote(corpus, 1, 1, verse).ok);

  // A different/normalized string is not silently fixed or accepted as the original.
  assert.equal(Quran.verifyQuote(corpus, 1, 1, 'بسم الله الرحمن الرحيم').ok, false);
  assert.equal(Quran.verifyQuote(corpus, 1, 1, verse + 'م').ok, false);
  assert.deepEqual(corpus, before);
  assert.equal(Quran.validateCorpus(corpus).ok, false);                     // incomplete corpus is not claimed valid
});

test('no fabricated source/page/quote: verifyCitation rejects invented', () => {
  const corpus = { 'c1': { id: 'c1', file: 'f.txt', page: 3, text: 'النص الأصلي هنا' } };
  assert.equal(Research.verifyCitation({ chunkId: 'c1', file: 'f.txt', page: 3, snippet: 'النص الأصلي' }, corpus).ok, true);
  assert.equal(Research.verifyCitation({ chunkId: 'NOPE', file: 'x', page: 1 }, corpus).ok, false);
  assert.equal(Research.verifyCitation({ chunkId: 'c1', file: 'f.txt', page: 99 }, corpus).ok, false);     // invented page
  assert.equal(Research.verifyCitation({ chunkId: 'c1', file: 'f.txt', snippet: 'اقتباس مخترع' }, corpus).ok, false); // invented quote
  assert.equal(Research.verifyCitation({ file: 'x' }, corpus).ok, false);  // no source
});

test('verifyCitation collapses whitespace for matching but rejects actual text changes and does not mutate source', () => {
  const corpus = { 'c1': { id: 'c1', file: 'f.txt', page: 1, text: 'النص   الأصلي هنا' } };
  const before = JSON.parse(JSON.stringify(corpus));
  // normal spacing
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'النص الأصلي' }, corpus).ok, true);
  // repeated spaces in snippet or source are not meaningful for matching
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'النص   الأصلي' }, corpus).ok, true);
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'النص الأصلي' }, { c1: { id: 'c1', file: 'f.txt', text: 'النص   الأصلي' } }).ok, true);
  // newline in snippet vs spaced source
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'النص\nالأصلي' }, { c1: { id: 'c1', file: 'f.txt', text: 'النص الأصلي' } }).ok, true);
  // actual difference still fails
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'النص الآخر' }, corpus).ok, false);
  // stored source not normalized in place
  assert.deepEqual(corpus, before);
});

test('category separation: Quran vs tafsir vs hadith vs hypothesis vs conclusion', () => {
  const C = Research.CATEGORY;
  assert.equal(Research.categorize('الحمد لله', 'Quran.txt'), C.QURAN_ORIGINAL);
  assert.equal(Research.categorize('قال المفسر', 'Tafsir.txt'), C.TAFSIR_QUOTE);
  assert.equal(Research.categorize('روى البخاري', 'Hadith.txt'), C.HADITH);
  // distinct categories exist
  for (const k of ['QURAN_ORIGINAL', 'TAFSIR_QUOTE', 'HADITH', 'LINGUISTIC', 'HISTORICAL_CLAIM', 'RESEARCH_HYPOTHESIS', 'RESULT_CONCLUSION', 'MODEL_ANALYSIS', 'SCHOLAR_OPINION']) assert.ok(C[k]);
});

test('offline research on empty kb: no fabrication, says no evidence, not verified', async () => {
  const { kb } = freshKB();
  const r = await Research.research(kb, 'p', 'سؤال بلا مصادر؟', { mode: 'hybrid' });
  assert.equal(r.claims.length, 0); assert.ok(r.missing.length >= 1); assert.equal(r.verified, false); assert.equal(r.confidence, 0);
  assert.ok(r.finalAnswer.includes('لم يُعثر') || r.finalAnswer.includes('لا'));
});

test('research workflow produces plan + citations + independent review + verified only after checks', async () => {
  const { kb } = freshKB(); const pid = 'p';
  await kb.indexDocument(pid, { name: 's.txt', bytes: enc('سورة الفاتحة تذكر الرحمن الرحيم. الرحمة أساس الدين.'), sourceKey: 's' });
  const r = await Research.research(kb, pid, 'ما معنى الرحمة في المصادر؟', { mode: 'hybrid', k: 5 });
  assert.ok(r.plan.length >= 1);
  assert.ok(r.evidence.length >= 1);
  assert.ok(r.review && Array.isArray(r.review.checksRun));
  assert.equal(r.review.citationsVerified, true);
  for (const check of ['exact-quotation', 'source-identity', 'category-separation', 'quran-reference-integrity', 'conflict-scan', 'evidence-coverage']) {
    assert.ok(r.review.checksRun.includes(check), check);
  }
  // verified reflects actual checks; never blindly true
  assert.equal(r.verified, false);
  if (r.verified) assert.equal(r.review.passed, true);
});

test('an empty file with unchanged content is not re-indexed on every scan', async () => {
  const Store = require('../store.js'), Embed = require('../embed.js');
  const KBm = require('../kb.js');
  const kb = new (KBm.KB || KBm)(new Store.Store(new Store.MemoryBackend()), Embed.createEmbedder());
  assert.equal((await kb.indexDocument('p', { name: 'e.txt', text: '' })).status, 'empty');
  assert.equal((await kb.indexDocument('p', { name: 'e.txt', text: '' })).status, 'unchanged');
});
