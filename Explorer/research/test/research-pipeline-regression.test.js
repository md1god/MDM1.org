'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Research = require('../research.js');
const Chunk = require('../chunk.js');
const Embed = require('../embed.js');
const Extract = require('../extract.js');
const Understanding = require('../understanding-layers.js');
const Tafsir = require('../tafsir-rag.js');
const Providers = require('../providers.js');
const KB = require('../kb.js');
const Util = require('../util.js');

test('research splits attached Arabic conjunctions and keeps question text', () => {
  const parts = Research.decompose('ما معنى الرحمة والصلاة؟');
  assert.ok(parts.some((part) => part.trim() === 'الصلاة'));
});

test('evidence dedupe normalizes whitespace in passages before fingerprinting', () => {
  const evidence = Research.dedupeEvidence([
    { sourceUrl: 'https://a.test/book', file: 'كتاب أ', page: 1, text: 'نص   فيه مسافات\nمتعددة', score: 0.2 },
    { sourceUrl: 'https://a.test/book', file: 'كتاب أ', page: 1, text: 'نص فيه مسافات متعددة', score: 0.7 }
  ]);
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].score, 0.7);
});

test('failed critical review performs bounded external gap retrieval', async () => {
  let calls = 0;
  const kb = { search: async () => [], listChunks: async () => [] };
  const result = await Research.research(kb, 'p', 'ما معنى الرحمة؟', {
    maxRetries: 1, maxExternalGapQueries: 2,
    retrieveExternalEvidence: async () => { calls++; return []; }
  });
  assert.ok(calls > 0);
  assert.ok(calls <= 2);
  assert.equal(result.review.attempts, 1);
  assert.equal(result.review.passed, false);
});

test('evidence dedupe keeps the highest score and does not collapse unrelated sources without chunkId', () => {
  const evidence = Research.dedupeEvidence([
    { sourceUrl: 'https://a.test/book', file: 'كتاب أ', page: 1, text: 'نص ضعيف', snippet: 'ضعيف', score: 0.1 },
    { sourceUrl: 'https://a.test/book', file: 'كتاب أ', page: 1, text: 'نص أفضل', snippet: 'أفضل', score: 0.9 },
    { sourceUrl: 'https://a.test/book', file: 'كتاب أ', page: 1, text: 'نص أفضل', snippet: 'أفضل', score: 0.6 },
    { sourceUrl: 'https://b.test/book', file: 'كتاب ب', page: 1, text: 'نص مصدر آخر', snippet: 'مصدر آخر', score: 0.5 }
  ]);
  assert.equal(evidence.length, 3);
  assert.ok(evidence.every((item) => item.chunkId));
  assert.equal(evidence[0].score, 0.9);
  assert.equal(evidence[1].sourceUrl, 'https://b.test/book');
  assert.equal(evidence[2].text, 'نص ضعيف');
  const corpus = Object.fromEntries(evidence.map((item) => [item.chunkId, item]));
  assert.equal(Research.verifyCitation({ chunkId: evidence[0].chunkId, snippet: 'نص أفضل' }, corpus).ok, true);
});

test('citation verifier accepts UI-truncated quotes but still requires exact source text', () => {
  const corpus = { c1: { id: 'c1', text: 'هذا نص طويل محفوظ في المصدر الأصلي دون تغيير.' } };
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'هذا نص طويل محفوظ…' }, corpus).ok, true);
  assert.equal(Research.verifyCitation({ chunkId: 'c1', snippet: 'هذا نص مخترع…' }, corpus).ok, false);
});

test('chunking preserves heading names, word boundaries, and source offsets', () => {
  const body = '## العنوان\r\n' + ('كلمة عربية طويلة تتكرر لاختبار حدود التقطيع. ').repeat(12);
  const chunks = Chunk.chunkDocument({ format: 'md', text: body, sections: [{ title: 'العنوان', level: 2 }] }, { file: 'x.md', sourcePath: '/library/x.md', size: 80, overlap: 10 });
  assert.ok(chunks.length > 1);
  assert.equal(chunks[0].section, 'العنوان');
  assert.ok(chunks.every((part) => part.sourcePath === '/library/x.md'));
  assert.ok(chunks.every((part) => Number.isInteger(part.charStart) && Number.isInteger(part.charEnd) && part.charEnd > part.charStart));
  assert.ok(chunks.every((part) => part.charStart === 0 || /\s/.test(body[part.charStart - 1])));
  assert.ok(chunks.every((part) => part.charEnd === body.length || /\s/.test(body[part.charEnd])));
});

test('document IDs retain full source identity beyond the short hash', () => {
  const kb = Object.create(KB.KB.prototype);
  assert.notEqual(kb._docId('project', 'folder/a.txt'), kb._docId('project', 'folder/b.txt'));
});

test('Arabic light stemming leaves short function words unchanged', () => {
  assert.equal(Embed.lightStem('في'), 'في');
  assert.equal(Embed.lightStem('من'), 'من');
  assert.equal(Embed.lightStem('والله'), 'الله');
});

test('hybrid RRF filters keyword-only hits below the minimum query coverage', async () => {
  const chunks = [
    { id: 'weak', projectId: 'p', docId: 'd1', file: 'weak.txt', text: 'alpha', vector: [0, 0] },
    { id: 'strong', projectId: 'p', docId: 'd2', file: 'strong.txt', text: 'alpha beta gamma', vector: [0, 0] }
  ];
  const kb = new KB.KB({ byProject: async () => chunks }, { embed: async () => [1, 0] });
  const hits = await kb.search('p', 'alpha beta gamma delta', { mode: 'hybrid', k: 5, minKeywordCoverage: 0.3 });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].chunkId, 'strong');
  assert.equal(hits[0].keywordCoverage, 0.75);
});

test('KB citations retain source path and exact chunk offsets', async () => {
  const chunk = {
    id: 'p:doc:x:c0', projectId: 'p', docId: 'p:doc:x', file: 'book.md',
    sourcePath: '/library/book.md', page: 2, section: 'باب الرحمة',
    charStart: 120, charEnd: 168, text: 'الرحمة أساس العمل الصالح', vector: []
  };
  const kb = new KB.KB({ byProject: async () => [chunk] });
  const hits = await kb.keywordSearch('p', 'الرحمة', 4);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].sourcePath, '/library/book.md');
  assert.equal(hits[0].charStart, 120);
  assert.equal(hits[0].charEnd, 168);
});

test('remote embedding batches inputs and adopts provider vector dimension', async () => {
  const originalFetch = global.fetch;
  let requestBody;
  global.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({ data: [{ embedding: [1, 0, 0] }, { embedding: [0, 1, 0] }] }) };
  };
  try {
    const embedder = Embed.createEmbedder({ type: 'remote', url: 'https://embed.test/v1/embeddings', model: 'arabic-embed', consent: true });
    const vectors = await embedder.embedBatch(['الأول', 'الثاني']);
    assert.deepEqual(requestBody.input, ['الأول', 'الثاني']);
    assert.equal(vectors.length, 2);
    assert.equal(embedder.dim, 3);
  } finally { global.fetch = originalFetch; }
});

test('hash fallback processes large byte arrays without Latin-1 expansion', () => {
  const hash = Util.fnv1aBytes(new Uint8Array(1024 * 1024));
  assert.match(hash, /^[0-9a-f]{8}$/);
  assert.equal(Util.fnv1aBytes(new Uint8Array(0)), '811c9dc5');
});

test('invalid numeric HTML entities never throw RangeError', () => {
  assert.equal(Extract.decodeEntities('&#x110000;'), '\uFFFD');
  assert.equal(Extract.decodeEntities('&#xD800;'), '\uFFFD');
});

test('additional understanding layers have stable numeric IDs and require evidence', () => {
  assert.equal(Understanding.get('21').key, 'qiraat');
  assert.equal(Understanding.get(31).key, 'epistemic');
  assert.equal(Understanding.applicability('thematic', []).status, 'not_applicable');
});

test('tafsir book search honors the configured base URL', async () => {
  let requested = '';
  const client = Tafsir.createClient({
    baseUrl: 'https://quranpedia.test/v1',
    fetch: async (url) => { requested = url; return { ok: true, text: async () => '' }; }
  });
  await client.searchBook(7, 'الرحمة');
  assert.ok(requested.startsWith('https://quranpedia.test/v1/book/content-search/7'));
});

test('Google generation sends systemInstruction and temperature separately', async () => {
  const originalFetch = global.fetch;
  let body;
  global.fetch = async (_url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) };
  };
  try {
    const result = await Providers.generate({
      type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-test',
      apiKey: 'test-key', consentSendData: true
    }, { system: 'التزم بالمصادر', prompt: 'حلل النص', temperature: 0.35, maxTokens: 20 });
    assert.equal(result.text, 'ok');
    assert.equal(body.systemInstruction.parts[0].text, 'التزم بالمصادر');
    assert.equal(body.contents[0].parts[0].text, 'حلل النص');
    assert.equal(body.generationConfig.temperature, 0.35);
  } finally { global.fetch = originalFetch; }
});

test('applicable understanding lenses run bounded retrieval and retain their source citations', async () => {
  const evidence = {
    chunkId: 'tafsir-lens-1', file: 'tafsir.txt', kind: 'tafsir',
    sourceUrl: 'https://tafsir.example/book', surah_number: 2, ayah_number: 255,
    text: 'نص تفسيري موثق عن الرحمة والسياق والدلالة.', snippet: 'نص تفسيري موثق عن الرحمة',
    score: 0.9
  };
  const queries = [];
  let generatedLenses = [];
  const kb = {
    search: async (_projectId, query) => { queries.push(query); return [evidence]; },
    listChunks: async () => [{ id: evidence.chunkId, file: evidence.file, kind: evidence.kind, text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'ما دلالة الرحمة في الآية؟', {
    maxRetries: 0, maxLenses: 4,
    quranReferences: [
      { surah_number: 2, ayah_number: 255 },
      { surah_number: 3, ayah_number: 1 }
    ],
    generate: async (context) => { generatedLenses = context.lenses; return { text: 'اقتراح غير موثق' }; }
  });
  assert.ok(result.lenses.length > 0);
  assert.ok(result.lenses.length <= 5);
  assert.ok(result.lenses.some((lens) => lens.key === 'thematic'));
  assert.ok(result.lenses.some((lens) => lens.key === 'intertextual'));
  assert.ok(result.lenses.filter((lens) => lens.query).every((lens) => lens.status === 'applied' && lens.evidence.length > 0));
  assert.ok(result.lenses.some((lens) => lens.key === 'epistemic' && lens.status === 'reflection-only'));
  assert.ok(queries.some((query) => query.startsWith('العلاقات الموضوعية')));
  assert.ok(result.evidence.some((item) => item.chunkId === evidence.chunkId));
  assert.deepEqual(generatedLenses.map((lens) => lens.key), result.lenses.map((lens) => lens.key));
});

test('understanding lenses do not activate when there is no evidence to support them', async () => {
  const kb = { search: async () => [], listChunks: async () => [] };
  const result = await Research.research(kb, 'p', 'سؤال بلا مصادر', { maxRetries: 0 });
  assert.deepEqual(result.lenses, []);
});

test('a failed lens retrieval is reported without aborting the research result', async () => {
  const evidence = {
    chunkId: 'quran-lens-1', file: 'quran.txt', kind: 'quran',
    text: 'نص قرآني تجريبي محفوظ.', snippet: 'نص قرآني تجريبي محفوظ.',
    score: 0.8
  };
  const kb = {
    search: async (_projectId, query) => {
      if (query.startsWith('النصوص الأصلية')) throw new Error('lens index unavailable');
      return [evidence];
    },
    listChunks: async () => [{ id: evidence.chunkId, file: evidence.file, text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'ما تفسير الآية؟', {
    maxRetries: 0, maxLenses: 3,
    quranReferences: [{ surah_number: 1, ayah_number: 1 }, { surah_number: 2, ayah_number: 1 }]
  });
  assert.equal(result.lenses[0].status, 'failed');
  assert.match(result.lenses[0].error, /lens index unavailable/);
  assert.ok(result.retrievalErrors.some((item) => item.lens === result.lenses[0].key));
  assert.ok(result.finalAnswer);
});

test('quantitative lens is not activated by an unverified statistics-labelled file', async () => {
  const evidence = {
    chunkId: 'stats-1', file: 'counts.csv', sourceType: 'statistics',
    text: 'عدد 12 و 18', snippet: 'عدد 12 و 18', score: 0.7
  };
  const kb = {
    search: async () => [evidence],
    listChunks: async () => [{ id: evidence.chunkId, file: evidence.file, text: evidence.text }]
  };
  const result = await Research.research(kb, 'p', 'إحصاء الأعداد في المصدر', { maxRetries: 0 });
  assert.equal(result.lenses.some((lens) => lens.key === 'quantitative'), false);
});
