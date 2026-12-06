'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../store.js');
const { KB } = require('../kb.js');
const Embed = require('../embed.js');

const bytes = (value) => new TextEncoder().encode(value);

test('failed re-embedding preserves the previously committed document index', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const initial = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
  const first = await initial.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt', bytes: bytes('النص القديم محفوظ كما هو.')
  });
  assert.equal(first.status, 'indexed');
  const oldDoc = await store.get('docs', first.doc.id);
  const oldChunks = await store.all('chunks');

  const failing = new KB(store, {
    type: 'remote',
    embedBatch: async () => { throw new Error('embedding provider unavailable'); }
  });
  await assert.rejects(() => failing.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt', bytes: bytes('نص جديد يحاول استبدال القديم.')
  }), /embedding provider unavailable/);

  assert.deepEqual(await store.all('chunks'), oldChunks);
  assert.deepEqual(await store.get('docs', first.doc.id), oldDoc);
});

test('cancelled re-index leaves the previous document index untouched', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const initial = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
  const first = await initial.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt', bytes: bytes('المحتوى الأصلي.')
  });
  const oldChunks = await store.all('chunks');
  const oldDoc = await store.get('docs', first.doc.id);

  const cancelled = await initial.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt', bytes: bytes('المحتوى البديل.')
  }, { shouldCancel: () => true });

  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(await store.all('chunks'), oldChunks);
  assert.deepEqual(await store.get('docs', first.doc.id), oldDoc);
});

test('atomic commit replaces stale extra chunks when a document shrinks', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const kb = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
  const first = await kb.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt',
    bytes: bytes(('فقرة طويلة لاختبار تقطيع المستند. ').repeat(80))
  }, { size: 80, overlap: 10 });
  assert.ok(first.doc.chunkCount > 1);
  const second = await kb.indexDocument('project', {
    name: 'notes.txt', sourceKey: 'notes.txt', bytes: bytes('مستند قصير.')
  }, { size: 80, overlap: 10 });
  assert.equal(second.status, 'reindexed');
  const chunks = (await store.all('chunks')).filter((chunk) => chunk.docId === first.doc.id);
  assert.equal(chunks.length, second.doc.chunkCount);
  assert.equal(chunks.length, 1);
});

test('local embedding endpoint cannot silently send indexed text to a remote host', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ data: [{ embedding: [1, 0] }] }) };
  };
  try {
    const unsafe = Embed.createEmbedder({ type: 'local-endpoint', url: 'https://remote.example/v1/embeddings' });
    await assert.rejects(() => unsafe.embed('نص خاص'), /loopback/);
    await assert.rejects(() => unsafe.embedBatch(['نص خاص']), /loopback/);
    assert.equal(calls, 0);

    const local = Embed.createEmbedder({ type: 'local-endpoint', url: 'http://127.0.0.1:11434/v1/embeddings' });
    assert.deepEqual(await local.embed('نص محلي'), [1, 0]);
    assert.equal(calls, 1);
  } finally { global.fetch = originalFetch; }
});

test('partial extraction is reported as partial and retried even when source bytes are unchanged', async () => {
  const Extract = require('../extract.js');
  const originalExtract = Extract.extract;
  let calls = 0;
  Extract.extract = async () => {
    calls++;
    return calls === 1
      ? { text: 'نص جزئي', error: 'truncated document', sections: [], pages: null }
      : { text: 'النص الكامل بعد إعادة المحاولة', sections: [], pages: null };
  };
  try {
    const store = new Store.Store(new Store.MemoryBackend());
    const kb = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
    const input = { name: 'retry.txt', sourceKey: 'retry.txt', bytes: bytes('same source bytes') };
    const first = await kb.indexDocument('project', input);
    assert.equal(first.status, 'partial');
    assert.equal(first.doc.status, 'partial');
    const second = await kb.indexDocument('project', input);
    assert.equal(calls, 2);
    assert.equal(second.status, 'reindexed');
    assert.equal(second.doc.status, 'indexed');
    assert.equal((await store.all('chunks')).length, 1);
    assert.equal((await store.all('chunks'))[0].text, 'النص الكامل بعد إعادة المحاولة');
  } finally { Extract.extract = originalExtract; }
});

test('re-indexes unchanged source when embedding model or vector dimension changes', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const input = { name: 'vectors.txt', sourceKey: 'vectors.txt', bytes: bytes('نص ثابت للتضمين.') };
  const firstEmbedder = {
    type: 'remote', name: 'arabic-model', version: '1', dim: 2,
    embedBatch: async (texts) => texts.map(() => [1, 0])
  };
  const first = await new KB(store, firstEmbedder).indexDocument('project', input);
  assert.equal(first.status, 'indexed');
  const oldTag = first.doc.embeddingModel;
  assert.equal(first.doc.embeddingDim, 2);

  const secondEmbedder = {
    type: 'remote', name: 'arabic-model', version: '1', dim: 3,
    embedBatch: async (texts) => texts.map(() => [1, 0, 0])
  };
  const second = await new KB(store, secondEmbedder).indexDocument('project', input);
  assert.equal(second.status, 'reindexed');
  assert.equal(second.doc.embeddingModel, oldTag);
  assert.equal(second.doc.embeddingDim, 3);
  assert.equal((await store.all('chunks'))[0].vector.length, 3);
});

test('semantic retrieval excludes vectors produced by a different embedding model', async () => {
  const chunk = {
    id: 'c1', projectId: 'p', docId: 'd', file: 'old.txt',
    text: 'نص قديم', vector: [1, 0], embeddingModel: 'old-model@1#dim=2'
  };
  const embedder = {
    type: 'remote', name: 'new-model', version: '1', dim: 2,
    embed: async () => [1, 0]
  };
  const kb = new KB({ byProject: async () => [chunk] }, embedder);
  assert.deepEqual(await kb.semanticSearch('p', 'query', 5), []);
});

test('setEmbedder atomically updates both document metadata and chunk vectors', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const initialEmbedder = {
    type: 'remote', name: 'model-a', version: '1', dim: 2,
    embedBatch: async (texts) => texts.map(() => [1, 0])
  };
  const kb = new KB(store, initialEmbedder);
  const indexed = await kb.indexDocument('project', {
    name: 'model.txt', sourceKey: 'model.txt', bytes: bytes('نص لإعادة التضمين.')
  });
  const nextEmbedder = {
    type: 'remote', name: 'model-b', version: '2', dim: 3,
    embedBatch: async (texts) => texts.map(() => [0, 1, 0])
  };
  const switched = await kb.setEmbedder(nextEmbedder, 'project');
  assert.equal(switched.changed, true);
  assert.equal(switched.reindexed, 1);
  assert.deepEqual(switched.failed, []);
  const doc = await store.get('docs', indexed.doc.id);
  const chunk = (await store.all('chunks'))[0];
  assert.equal(doc.embeddingModel, 'model-b@2');
  assert.equal(doc.embeddingDim, 3);
  assert.equal(chunk.embeddingModel, 'model-b@2');
  assert.equal(chunk.embeddingDim, 3);
  assert.deepEqual(chunk.vector, [0, 1, 0]);
});

test('invalid embedding batch cannot overwrite a valid previous index', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const initial = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
  const first = await initial.indexDocument('project', {
    name: 'safe.txt', sourceKey: 'safe.txt', bytes: bytes('الفهرس السابق السليم.')
  });
  const oldDoc = await store.get('docs', first.doc.id);
  const oldChunks = await store.all('chunks');
  const invalid = new KB(store, {
    type: 'remote', name: 'bad-embedder', version: '1', dim: 2,
    embedBatch: async () => [[1, 0], [Number.NaN, 0]]
  });
  await assert.rejects(() => invalid.indexDocument('project', {
    name: 'safe.txt', sourceKey: 'safe.txt', bytes: bytes('المحتوى البديل.')
  }), /متجهات صالحة/);
  assert.deepEqual(await store.get('docs', first.doc.id), oldDoc);
  assert.deepEqual(await store.all('chunks'), oldChunks);
});

test('remote embedder keeps its dimension unknown until the first provider response', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ data: [{ embedding: [1, 0, 0, 0] }] })
  });
  try {
    const embedder = Embed.createEmbedder({
      type: 'remote', name: 'stable-remote-model', version: '1',
      url: 'https://embed.test/v1/embeddings', consent: true
    });
    assert.equal(embedder.dim, null);
    await embedder.embed('اختبار البعد');
    assert.equal(embedder.dim, 4);
  } finally { global.fetch = originalFetch; }
});

test('same remote model with unknown configured dimension does not re-index unchanged content', async () => {
  const store = new Store.Store(new Store.MemoryBackend());
  const input = { name: 'dynamic.txt', sourceKey: 'dynamic.txt', bytes: bytes('محتوى ثابت') };
  const makeEmbedder = () => ({
    type: 'remote', name: 'stable-remote-model', version: '1', dim: null,
    embed: async () => [1, 0, 0, 0],
    embedBatch: async (texts) => texts.map(() => [1, 0, 0, 0])
  });
  const first = await new KB(store, makeEmbedder()).indexDocument('project', input);
  assert.equal(first.doc.embeddingDim, 4);
  const second = await new KB(store, makeEmbedder()).indexDocument('project', input);
  assert.equal(second.status, 'unchanged');
});

test('semantic retrieval excludes same-model vectors with a stale dimension', async () => {
  const chunks = [{
    id: 'stale', projectId: 'p', docId: 'd', file: 'stale.txt',
    text: 'نص قديم', vector: [1, 0], embeddingModel: 'same-model@1', embeddingDim: 2
  }];
  const embedder = {
    type: 'remote', name: 'same-model', version: '1', dim: 3,
    embed: async () => [1, 0, 0]
  };
  const kb = new KB({ byProject: async () => chunks }, embedder);
  assert.deepEqual(await kb.semanticSearch('p', 'query', 5), []);
});

test('IPv6 loopback is accepted for a local embedding endpoint', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ data: [{ embedding: [1, 0] }] }) };
  };
  try {
    const local = Embed.createEmbedder({ type: 'local-endpoint', url: 'http://[::1]:11434/v1/embeddings' });
    assert.deepEqual(await local.embed('نص محلي عبر IPv6'), [1, 0]);
    assert.equal(calls, 1);
  } finally { global.fetch = originalFetch; }
});

test('remote embedding request timeout remains active until response body is read', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  });
  try {
    const remote = Embed.createEmbedder({
      type: 'remote', url: 'https://embed.test/v1/embeddings', consent: true, timeoutMs: 5
    });
    await assert.rejects(() => remote.embed('طلب بطيء'), /انتهت مهلة طلب embedding/);
  } finally { global.fetch = originalFetch; }
});
