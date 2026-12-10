'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ST = require('../store.js');

test('store schema exposes the stores cloud-sync expects and no unknown store', () => {
  for (const s of ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'kv', 'conversations', 'logs', 'sync_meta']) {
    assert.ok(ST.STORES.includes(s), 'missing store ' + s);
  }
  assert.equal(new Set(ST.STORES).size, ST.STORES.length);
});

test('clone preserves live handles (non-plain objects) and isolates plain data', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  function DirectoryHandle() { this.name = 'picked'; }
  const handle = new DirectoryHandle();
  const record = { id: 'p1', projectId: 'p1', name: 'proj', workspace: { type: 'local', handle: handle } };
  await store.put('projects', record);
  const got = await store.get('projects', 'p1');
  assert.strictEqual(got.workspace.handle, handle, 'live handle must survive cloning');
  got.name = 'mutated';
  got.workspace.type = 'cloud';
  const again = await store.get('projects', 'p1');
  assert.equal(again.name, 'proj');
  assert.equal(again.workspace.type, 'local');
});

test('byProject isolates records per project', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('docs', { id: 'd1', projectId: 'a' });
  await store.put('docs', { id: 'd2', projectId: 'b' });
  assert.deepEqual((await store.byProject('docs', 'a')).map(x => x.id), ['d1']);
});

test('purgeProject removes project data + local kv keys and leaves tombstones', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('projects', { id: 'p', name: 'P' });
  await store.put('docs', { id: 'd', projectId: 'p' });
  await store.put('chunks', { id: 'c', projectId: 'p' });
  await store.put('kv', { id: 'mufassir.fs.p', projectId: 'p', value: {} });
  await store.put('kv', { id: 'mufassir.bridge.p', projectId: 'p', value: {} });
  await store.put('kv', { id: 'unrelated', value: 1 });

  await store.purgeProject('p');

  assert.equal((await store.all('docs')).length, 0);
  assert.equal((await store.all('chunks')).length, 0);
  assert.equal(await store.get('kv', 'mufassir.fs.p'), undefined);
  assert.equal(await store.get('kv', 'mufassir.bridge.p'), undefined);
  assert.ok(await store.get('kv', 'unrelated'), 'unrelated kv key must be preserved');

  const meta = await store.all('sync_meta');
  assert.ok(meta.some(m => m.store === 'docs' && m.recordId === 'd' && m.deleted === true));
  assert.ok(meta.some(m => m.store === 'chunks' && m.recordId === 'c' && m.deleted === true));
  assert.ok(meta.some(m => m.store === 'projects' && m.recordId === 'p' && m.deleted === true));
});

test('applySyncSnapshot atomically replaces cloud data, preserves local workspace handles, and updates sync metadata', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  class LocalHandle { constructor() { this.marker = 'local-handle'; } }
  const handle = new LocalHandle();
  await store.put('projects', { id: 'p1', name: 'old', workspace: { type: 'local', localPath: 'D:/Quran-Research', bridgeRoot: 'device-root', linkedFolders: ['Quran'], handle } });
  await store.put('docs', { id: 'stale', projectId: 'p1' });
  await store.put('kv', { id: 'unrelated-setting', value: true });
  const result = await store.applySyncSnapshot({
    stores: {
      projects: [{ id: 'p1', updatedAt: 20, value: { id: 'p1', name: 'cloud', workspace: { type: 'inapp', localPath: null, bridgeRoot: null, linkedFolders: [] } } }],
      docs: [{ id: 'd1', updatedAt: 20, value: { id: 'd1', projectId: 'p1' } }]
    },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 20, deleted: false }],
    currentProjectId: 'p1'
  });
  assert.equal(result.ok, true);
  assert.equal((await store.get('projects', 'p1')).name, 'cloud');
  const syncedProject = await store.get('projects', 'p1');
  assert.equal(syncedProject.workspace.type, 'local');
  assert.equal(syncedProject.workspace.localPath, 'D:/Quran-Research');
  assert.equal(syncedProject.workspace.bridgeRoot, 'device-root');
  assert.deepEqual(syncedProject.workspace.linkedFolders, ['Quran']);
  assert.strictEqual(syncedProject.workspace.handle, handle);
  assert.equal(await store.get('docs', 'stale'), undefined);
  assert.ok(await store.get('docs', 'd1'));
  assert.equal((await store.get('kv', 'unrelated-setting')).value, true);
  assert.equal((await store.get('kv', 'mufassir.currentProjectId')).value, 'p1');
  assert.deepEqual(await store.all('sync_meta'), [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 20, deleted: false }]);
});

test('applySyncSnapshot rejects malformed snapshots without partially mutating memory storage', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('projects', { id: 'keep', name: 'local' });
  await store.put('docs', { id: 'keep-doc', projectId: 'keep' });
  await assert.rejects(() => store.applySyncSnapshot({
    stores: {
      projects: [{ id: 'new', updatedAt: 1, value: { id: 'new' } }],
      docs: [{ id: 'wrong-id', updatedAt: 1, value: { id: 'different-id' } }]
    },
    ops: [],
    currentProjectId: 'new'
  }), /لقطة مزامنة غير صالحة/);
  assert.equal((await store.get('projects', 'keep')).name, 'local');
  assert.ok(await store.get('docs', 'keep-doc'));
  assert.equal(await store.get('projects', 'new'), undefined);
});

test('commitProjectImport validates all keys before mutating memory storage', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('docs', { id: 'taken', projectId: 'existing' });
  await store.put('kv', { id: 'mufassir.currentProjectId', value: 'existing' });
  const project = { id: 'new-project', name: 'new' };
  await assert.rejects(() => store.commitProjectImport(project, [
    { store: 'docs', row: { id: 'new-project:ok', projectId: project.id } },
    { store: 'docs', row: { id: 'taken', projectId: project.id } }
  ]), /تعارض معرّف/);
  assert.equal(await store.get('projects', project.id), undefined);
  assert.equal(await store.get('docs', 'new-project:ok'), undefined);
  assert.equal((await store.get('kv', 'mufassir.currentProjectId')).value, 'existing');
  assert.equal((await store.all('sync_meta')).length, 0);
});

test('commitDocumentIndex never removes another project chunks with a colliding document id', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('chunks', { id: 'a-old', docId: 'shared-doc-id', projectId: 'project-A' });
  await store.put('chunks', { id: 'b-keep', docId: 'shared-doc-id', projectId: 'project-B' });

  await store.commitDocumentIndex(
    { id: 'shared-doc-id', projectId: 'project-A', name: 'replacement' },
    [{ id: 'a-new', docId: 'shared-doc-id', projectId: 'project-A' }]
  );

  const rows = await store.all('chunks');
  assert.deepEqual(rows.map(row => row.id).sort(), ['a-new', 'b-keep']);
  assert.equal(rows.find(row => row.id === 'b-keep').projectId, 'project-B');
  // A preserved chunk from another project must not be tombstoned either:
  // a later cloud merge would otherwise delete it on every device.
  const meta = await store.all('sync_meta');
  assert.ok(!meta.some(op => op.store === 'chunks' && op.recordId === 'b-keep' && op.deleted), 'no tombstone for another project chunk');
});

test('commitDocumentIndex tombstones replaced chunks and refreshes doc/chunk ops', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('docs', { id: 'd1', projectId: 'p' });
  await store.put('chunks', { id: 'c-old', docId: 'd1', projectId: 'p' });
  await store.put('chunks', { id: 'c-keep', docId: 'd1', projectId: 'p' });
  await store.put('chunks', { id: 'c-other', docId: 'd2', projectId: 'p' });

  await store.commitDocumentIndex({ id: 'd1', projectId: 'p', name: 'v2' }, [
    { id: 'c-keep', docId: 'd1', projectId: 'p' },
    { id: 'c-new', docId: 'd1', projectId: 'p' }
  ]);

  assert.deepEqual((await store.all('chunks')).map(c => c.id).sort(), ['c-keep', 'c-new', 'c-other']);
  const meta = await store.all('sync_meta');
  const op = (storeName, id) => meta.find(m => m.store === storeName && m.recordId === id);
  assert.equal(op('chunks', 'c-old').deleted, true, 'replaced chunk must be tombstoned so merges cannot resurrect it');
  assert.equal(op('chunks', 'c-keep').deleted, false);
  assert.equal(op('chunks', 'c-new').deleted, false);
  assert.equal(op('docs', 'd1').deleted, false);
  assert.ok(!op('chunks', 'c-other'), 'chunks of other documents stay untouched');
  assert.ok(op('docs', 'd1').updatedAt >= op('chunks', 'c-old').updatedAt);
});


test('nextSyncTimestamp advances beyond a future timestamp observed from another device', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  await store.put('sync_meta', { id: 'docs:remote', store: 'docs', recordId: 'remote', updatedAt: 9000, deleted: true });
  const originalNow = Date.now;
  try {
    Date.now = () => 100;
    assert.equal(await store.nextSyncTimestamp(), 9001, 'local clock skew must not issue an operation older than an observed remote tombstone');
  } finally {
    Date.now = originalNow;
  }
});


test('nextSyncTimestamp serializes concurrent local clock ticks', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  const originalNow = Date.now;
  try {
    Date.now = () => 500;
    const ticks = await Promise.all(Array.from({ length: 32 }, () => store.nextSyncTimestamp()));
    assert.equal(new Set(ticks).size, 32, 'concurrent operations must receive unique logical ticks');
    assert.deepEqual(ticks, Array.from({ length: 32 }, (_, i) => 501 + i));
  } finally {
    Date.now = originalNow;
  }
});

test('store boundary strips prototype-mutating keys from imported and synchronized records', async () => {
  const store = new ST.Store(new ST.MemoryBackend());
  const hostile = JSON.parse('{"id":"d1","projectId":"p","__proto__":{"polluted":"yes"},"metadata":{"constructor":{"prototype":{"polluted":"yes"}},"safe":"kept"}}');
  await store.put('docs', hostile);
  const saved = await store.get('docs', 'd1');
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(saved, '__proto__'), false);
  assert.deepEqual(saved.metadata, { safe: 'kept' });

  const remote = JSON.parse('{"id":"d2","projectId":"p","__proto__":{"polluted":"yes"},"metadata":{"prototype":{"polluted":"yes"},"safe":"remote"}}');
  await store.applySyncSnapshot({
    stores: { projects: [], docs: [{ id: 'd2', updatedAt: 1, value: remote }] },
    ops: [],
    currentProjectId: null
  });
  const synced = await store.get('docs', 'd2');
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(synced, '__proto__'), false);
  assert.deepEqual(synced.metadata, { safe: 'remote' });
});
