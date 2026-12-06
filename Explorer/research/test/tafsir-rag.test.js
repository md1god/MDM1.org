const test = require('node:test');
const assert = require('node:assert/strict');
const TafsirRAG = require('../tafsir-rag.js');
const Understanding = require('../understanding-layers.js');
const Research = require('../research.js');

test('parses exact ayah references and bounded ranges', () => {
  assert.deepEqual(TafsirRAG.parseAyahRefs('2:255, 3:1-3, 114:6'), [
    { surah_number: 2, ayah_number: 255 },
    { surah_number: 3, ayah_number: 1 },
    { surah_number: 3, ayah_number: 2 },
    { surah_number: 3, ayah_number: 3 },
    { surah_number: 114, ayah_number: 6 }
  ]);
  assert.deepEqual(TafsirRAG.parseAyahRefs('115:1, 2:1-2:99, bad'), []);
});

test('deduplicates and bounds ayah references', () => {
  assert.deepEqual(TafsirRAG.uniqueRefs([
    { surah_number: 2, ayah_number: 3 },
    { surah_number: 2, ayah_number: 3 },
    { surah_number: 0, ayah_number: 1 }
  ]), [{ surah_number: 2, ayah_number: 3, surah_name: null }]);
});

test('chooses Arabic tafsir books by transparent priority order', () => {
  const books = [
    { id: 1, name: 'تفسير ابن كثير', language: { code: 'ar' } },
    { id: 2, name: 'English Ibn Kathir', language: { code: 'en' } },
    { id: 3, name: 'جامع البيان الطبري', language: { code: 'ar' } },
    { id: 4, name: 'تفسير القرطبي', language: { code: 'ar' } }
  ];
  assert.deepEqual(TafsirRAG.pickDefaultBooks(books, 3).map(x => x.id), [3, 1, 4]);
});

test('understanding lenses keep the 20 user-defined core types', () => {
  assert.equal(Understanding.layers.length, 20);
  assert.equal(Understanding.get('symbolic').id, 19);
  assert.equal(Understanding.get('spiritual').id, 20);
});

test('sensory lens is not forced when there is no sensory evidence', () => {
  assert.equal(Understanding.applicability('perceptual', ['quran', 'tafsir']).status, 'not_applicable');
  assert.equal(Understanding.applicability('perceptual', ['recitation']).status, 'applicable');
});

test('intuition and generative synthesis are hypothesis modes, not source authority', () => {
  assert.equal(Understanding.get('intuitive').mode, 'hypothesis');
  assert.equal(Understanding.get('synthetic').mode, 'hypothesis');
});

test('retrieves exact tafsir passages with source, author, part, and page metadata', async () => {
  const calls = [];
  const fakeFetch = async url => {
    calls.push(url);
    let payload;
    if (url.includes('/search/')) payload = { items: [{ ayahs: '2:255' }] };
    else if (url.endsWith('/surah/tafsirs/2')) payload = [
      { id: 37, name: 'تفسير الطبري', author: 'محمد بن جرير الطبري', language: { code: 'ar' } }
    ];
    else if (url.endsWith('/ayah/2/255/book/37')) payload = {
      book: { id: 37, name: 'تفسير الطبري', author: { ar_name: 'محمد بن جرير الطبري' } },
      content: [{ text: 'نص تفسيري موثق للاختبار.', part: 1, page: 42, ayahs: '2:255' }]
    };
    else throw new Error('Unexpected URL: ' + url);
    return { ok: true, status: 200, json: async () => payload };
  };
  const client = TafsirRAG.createClient({ fetch: fakeFetch });
  const result = await client.retrieve('آية الكرسي', null, { maxAyahs: 4, maxBooks: 2 });
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].text, 'نص تفسيري موثق للاختبار.');
  assert.equal(result.evidence[0].author, 'محمد بن جرير الطبري');
  assert.equal(result.evidence[0].page, 42);
  assert.equal(result.evidence[0].chunkId, 'quranpedia:37:2:255:0');
  assert.ok(calls.some(url => url.includes('/search/')));
});

test('does not return invented passages when the API returns no content', async () => {
  const fakeFetch = async url => ({
    ok: true,
    status: 200,
    json: async () => url.includes('/search/') ? { items: [{ ayahs: '2:1' }] } :
      url.endsWith('/surah/tafsirs/2') ? [{ id: 22, name: 'تفسير ابن كثير', language: { code: 'ar' } }] :
      { book: { id: 22, name: 'تفسير ابن كثير' }, content: [] }
  });
  const result = await TafsirRAG.createClient({ fetch: fakeFetch }).retrieve('اختبار', null, {});
  assert.equal(result.evidence.length, 0);
  assert.equal(result.refs.length, 1);
});

test('extracts ayah references from Quranpedia in-book search links', () => {
  assert.deepEqual(TafsirRAG.parseSearchHtml('<a href="/surah/1/2?ayah_id=255">نتيجة</a>'), [
    { surah_number: 2, ayah_number: 255, surah_name: null }
  ]);
});

test('uses full-text book search when no Quran/topic reference is available', async () => {
  const fakeFetch = async url => {
    if (url.includes('/search/')) return { ok: true, json: async () => ({ items: [] }) };
    if (url.endsWith('/surah/tafsirs/1')) return { ok: true, json: async () => [
      { id: 37, name: 'تفسير الطبري', language: { code: 'ar' } }
    ] };
    if (url.includes('/book/content-search/37?query=')) return {
      ok: true, text: async () => '<a href="/surah/1/2?ayah_id=255">نتيجة بحث داخل التفسير</a>'
    };
    if (url.endsWith('/ayah/2/255/book/37')) return {
      ok: true,
      json: async () => ({ book: { id: 37, name: 'تفسير الطبري' }, content: [{ text: 'مقطع التفسير المسترجع.', part: 1, page: 42 }] })
    };
    throw new Error('Unexpected URL: ' + url);
  };
  const result = await TafsirRAG.createClient({ fetch: fakeFetch }).retrieve('الرحمة', null, {});
  assert.equal(result.refs[0].surah_number, 2);
  assert.equal(result.refs[0].ayah_number, 255);
  assert.equal(result.evidence[0].text, 'مقطع التفسير المسترجع.');
  assert.equal(result.retrieval, 'fulltext-plus-ayah-live-api');
});

test('external tafsir for the overall query does not falsely clear every sub-question gap', async () => {
  let sentToGenerator = [];
  const evidence = {
    chunkId: 'quranpedia:37:2:255:0',
    file: 'تفسير الطبري',
    text: 'نص تفسيري مطابق للاقتباس.',
    snippet: 'نص تفسيري مطابق للاقتباس.',
    page: 42,
    section: '2:255',
    score: 0.8,
    kind: 'tafsir'
  };
  const kb = {
    search: async () => [],
    listChunks: async () => []
  };
  const result = await Research.research(kb, 'project-1', 'سؤال عن الرحمة وأثرها في المجتمع', {
    externalEvidence: [evidence],
    generate: async request => {
      sentToGenerator = request.evidence;
      return { text: 'تحليل تجريبي' };
    }
  });
  assert.ok(sentToGenerator.some(item => item.chunkId === evidence.chunkId));
  assert.ok(result.missing.length > 0);
  assert.ok(result.coverageNotes.length > 0);
  assert.equal(result.verified, false);
});

test('a hung Quranpedia request times out instead of freezing research', async () => {
  const client = TafsirRAG.createClient({ fetch: () => new Promise(() => {}), timeoutMs: 30 });
  await assert.rejects(() => client.listBooks(1), /مهلة/);
  await assert.rejects(() => client.searchBook(1, 'الرحمة'), /مهلة/);
});
