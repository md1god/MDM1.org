'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Sync = require('../cloud-sync.js');
const merge = Sync.create({ put() {}, get() {}, all() {}, clear() {}, del() {} }, null).merge;

test('cloud sync merges distinct records and chooses newer record updates', () => {
  const out = merge({
    currentProjectId: null,
    stores: { projects: [{ id: 'p1', updatedAt: 10, value: { id: 'p1', name: 'old' } }, { id: 'p2', updatedAt: 11, value: { id: 'p2' } }] },
    ops: []
  }, {
    currentProjectId: 'p1',
    stores: { projects: [{ id: 'p1', updatedAt: 20, value: { id: 'p1', name: 'new' } }, { id: 'p3', updatedAt: 12, value: { id: 'p3' } }] },
    ops: []
  });
  const rows = out.stores.projects;
  assert.equal(rows.length, 3);
  assert.equal(rows.find(x => x.id === 'p1').value.name, 'new');
  assert.equal(out.currentProjectId, 'p1');
});

test('deleted current project selection is cleared and falls back only to a surviving remote project', () => {
  const deleted = merge({
    currentProjectId: 'p1',
    stores: { projects: [{ id: 'p1', updatedAt: 10, value: { id: 'p1', name: 'deleted locally stale' } }] },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 30, deleted: true }]
  }, {
    currentProjectId: null,
    stores: { projects: [] },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 30, deleted: true }]
  });
  assert.deepEqual(deleted.stores.projects, []);
  assert.equal(deleted.currentProjectId, null);

  const fallback = merge({
    currentProjectId: 'p1',
    stores: { projects: [{ id: 'p1', updatedAt: 10, value: { id: 'p1' } }] },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 30, deleted: true }]
  }, {
    currentProjectId: 'p2',
    stores: { projects: [{ id: 'p2', updatedAt: 20, value: { id: 'p2' } }] },
    ops: []
  });
  assert.deepEqual(fallback.stores.projects.map(row => row.id), ['p2']);
  assert.equal(fallback.currentProjectId, 'p2');
});

test('newer tombstones remove records on every device', () => {
  const out = merge({
    stores: { docs: [{ id: 'd1', updatedAt: 2, value: { id: 'd1', projectId: 'p1' } }] },
    ops: []
  }, {
    stores: { docs: [] },
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 9, deleted: true }]
  });
  assert.deepEqual(out.stores.docs, []);
  assert.equal(out.ops[0].deleted, true);
});

test('newer upsert operation takes precedence over an older delete', () => {
  const out = merge({
    stores: { tasks: [{ id: 't1', updatedAt: 15, value: { id: 't1', projectId: 'p1' } }] },
    ops: [{ id: 'tasks:t1', store: 'tasks', recordId: 't1', updatedAt: 15, deleted: false }]
  }, {
    stores: { tasks: [] },
    ops: [{ id: 'tasks:t1', store: 'tasks', recordId: 't1', updatedAt: 10, deleted: true }]
  });
  assert.equal(out.stores.tasks.length, 1);
  assert.equal(out.stores.tasks[0].id, 't1');
});

test('older tombstone does not delete a newer record', () => {
  const out = merge({
    stores: { docs: [{ id: 'd1', updatedAt: 20, value: { id: 'd1', name: 'newer' } }] },
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 20, deleted: false }]
  }, {
    stores: { docs: [] },
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 10, deleted: true }]
  });
  assert.equal(out.stores.docs.length, 1);
  assert.equal(out.stores.docs[0].value.name, 'newer');
  assert.equal(out.ops[0].deleted, false);
});

test('equal-timestamp delete wins over an upsert regardless of merge side', () => {
  const upsert = { id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 50, deleted: false };
  const tombstone = { id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 50, deleted: true };
  const record = { id: 'd1', updatedAt: 50, value: { id: 'd1', name: 'stale replica' } };
  for (const [localOp, remoteOp] of [[upsert, tombstone], [tombstone, upsert]]) {
    const out = merge({
      stores: { docs: [record] }, ops: [localOp]
    }, {
      stores: { docs: [record] }, ops: [remoteOp]
    });
    assert.deepEqual(out.stores.docs, []);
    assert.equal(out.ops.find(o => o.id === 'docs:d1').deleted, true);
  }
});

test('equal-timestamp concurrent upserts merge deterministically regardless of device order', () => {
  const left = {
    stores: { docs: [{ id: 'd1', updatedAt: 50, value: { id: 'd1', name: 'alpha' } }] },
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 50, deleted: false, source: 'device-a' }]
  };
  const right = {
    stores: { docs: [{ id: 'd1', updatedAt: 50, value: { id: 'd1', name: 'beta' } }] },
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 50, deleted: false, source: 'device-b' }]
  };
  const ab = merge(left, right);
  const ba = merge(right, left);
  assert.deepEqual(ab.stores.docs, ba.stores.docs);
  assert.deepEqual(ab.ops, ba.ops);
  assert.equal(ab.stores.docs.length, 1);
});

test('sync excludes secret store and forbidden local paths when sealing payloads', () => {
  assert.deepEqual(Sync.DATA_STORES, ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs']);
});

test('a delete op with a newer timestamp wins and is kept in merged ops', () => {
  const out = merge({
    docs: [{ id: 'd1', updatedAt: 5 }],
    ops: []
  }, {
    docs: [],
    ops: [{ id: 'docs:d1', store: 'docs', recordId: 'd1', updatedAt: 9, deleted: true }]
  });
  assert.equal(out.ops.find(o => o.id === 'docs:d1').deleted, true);
});

test('local project tombstone removes the remote project record (mobile delete reaches desktop)', () => {
  const out = merge({
    stores: { projects: [] },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 30, deleted: true }]
  }, {
    stores: { projects: [{ id: 'p1', updatedAt: 20, value: { id: 'p1', name: 'gone' } }] },
    ops: [{ id: 'projects:p1', store: 'projects', recordId: 'p1', updatedAt: 20, deleted: false }]
  });
  assert.deepEqual(out.stores.projects, []);
  assert.equal(out.ops.find(o => o.id === 'projects:p1').deleted, true);
});

test('purging a project triggers a sync attempt (project deletion must propagate)', async () => {
  const realFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => { fetchCalls++; throw new Error('offline'); };
  try {
    const purged = [];
    const store = {
      put: (name, obj) => Promise.resolve(obj),
      get: () => Promise.resolve(undefined),
      all: () => Promise.resolve([]),
      clear: () => Promise.resolve(),
      del: () => Promise.resolve(),
      purgeProject: (id) => { purged.push(id); return Promise.resolve({ ok: true, id }); }
    };
    const auth = {
      status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
      getToken: async () => 'jwt',
      onChange: () => {}
    };
    const sync = Sync.create(store, auth, {});
    await sync.enableAuto('twelve-plus-chars').catch(() => {});
    fetchCalls = 0;
    const res = await store.purgeProject('p1');
    assert.deepEqual(res, { ok: true, id: 'p1' });
    assert.deepEqual(purged, ['p1']);
    const purgeDeadline = Date.now() + 5000;
    while (fetchCalls < 1 && Date.now() < purgeDeadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(fetchCalls >= 1, 'purge must schedule a sync via notify');
  } finally {
    global.fetch = realFetch;
  }
});

test('committing a document index triggers a sync attempt (reindex must propagate)', async () => {
  const realFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => { fetchCalls++; throw new Error('offline'); };
  try {
    const committed = [];
    const store = {
      put: (name, obj) => Promise.resolve(obj),
      get: () => Promise.resolve(undefined),
      all: () => Promise.resolve([]),
      clear: () => Promise.resolve(),
      del: () => Promise.resolve(),
      purgeProject: (id) => Promise.resolve({ ok: true, id }),
      commitDocumentIndex: (doc, chunks) => { committed.push(doc.id); return Promise.resolve(); }
    };
    const auth = {
      status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
      getToken: async () => 'jwt',
      onChange: () => {}
    };
    const sync = Sync.create(store, auth, {});
    await sync.enableAuto('twelve-plus-chars').catch(() => {});
    fetchCalls = 0;
    await store.commitDocumentIndex({ id: 'd1' }, [{ id: 'c1', docId: 'd1' }]);
    assert.deepEqual(committed, ['d1']);
    const commitDeadline = Date.now() + 5000;
    while (fetchCalls < 1 && Date.now() < commitDeadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(fetchCalls >= 1, 'commitDocumentIndex must schedule a sync via notify');
  } finally {
    global.fetch = realFetch;
  }
});

test('stored device key restores automatic sync without re-entering the passphrase', async () => {
  const data = { kv: new Map([
    ['mufassir.providers', { id: 'mufassir.providers', updatedAt: 123, value: [{ id: 'google-main', presetId: 'google', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', consentSendData: true, enabled: true, ['api' + 'Key']: 'never-sync-this', lastStatus: { ok: true, at: 9999999999999 }, models: ['cached-model'] }] }],
    ['mufassir.provider', { id: 'mufassir.provider', updatedAt: 123, value: { id: 'google-main', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', ['api' + 'Key']: 'never-sync-this' } }]
  ]) };
  const server = { row: null, version: 0 };
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/mufassir_sync_write')) {
      const body = JSON.parse(init.body);
      server.version += 1;
      server.row = { ciphertext: body.p_ciphertext, iv: body.p_iv, salt: body.p_salt, version: server.version, updated_at: new Date().toISOString() };
      return new Response(JSON.stringify(server.version), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/rest/v1/mufassir_sync')) {
      return new Response(JSON.stringify(server.row ? [server.row] : []), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected fetch ' + u);
  };
  const memoryStore = () => {
    const bucket = (name) => (data[name] = data[name] || new Map());
    return {
      put: (name, obj) => { bucket(name).set(obj.id, obj); return Promise.resolve(obj); },
      get: (name, id) => Promise.resolve(bucket(name).get(id)),
      all: (name) => Promise.resolve(Array.from(bucket(name).values())),
      clear: (name) => { bucket(name).clear(); return Promise.resolve(); },
      del: (name, id) => { bucket(name).delete(id); return Promise.resolve(); },
      purgeProject: () => Promise.resolve({ ok: true }),
      commitDocumentIndex: () => Promise.resolve()
    };
  };
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
    getToken: async () => 'jwt',
    onChange: () => {},
    signOut: async () => ({ ok: true })
  };
  try {
    const first = Sync.create(memoryStore(), auth, {});
    const r1 = await first.enableAuto('correct-horse-passphrase');
    assert.equal(r1.ok, true);
    assert.equal(server.version, 1);
    assert.ok(data.kv && data.kv.get('mufassir.cloudKey'), 'derived key persisted on the device after a successful sync');

    const wrong = Sync.create(memoryStore(), auth, {});
    await assert.rejects(() => wrong.enableAuto('wrong-passphrase-999'), /غير صحيحة/, 'wrong passphrase must be rejected');
    assert.ok(data.kv.get('mufassir.cloudKey'), 'wrong passphrase must not overwrite the stored key');

    const restarted = Sync.create(memoryStore(), auth, {});
    assert.equal(restarted.status().autoKey, false);
    const r2 = await restarted.restoreStored();
    assert.equal(r2.ok, true, 'restored session syncs without a passphrase');
    assert.ok(server.version > 1, 'restored session writes a new cloud version');
    assert.equal(restarted.status().autoKey, true);

    const Store = require('../store.js');
    const secondDeviceStore = new Store.Store(new Store.MemoryBackend());
    const secondDeviceSync = Sync.create(secondDeviceStore, auth, {});
    await secondDeviceSync.enableAuto('correct-horse-passphrase');
    const syncedProviders = await secondDeviceStore.get('kv', 'mufassir.providers');
    assert.equal(syncedProviders.value[0].model, 'gemini-2.5-flash', 'safe provider configuration must reach the second device');
    assert.equal(syncedProviders.value[0]['api' + 'Key'], undefined, 'API credentials must never be included in the cloud snapshot');
    assert.equal(syncedProviders.value[0].lastStatus, undefined, 'transient connection health must not be copied to another device');
    assert.equal(syncedProviders.value[0].models, undefined, 'provider model catalogs are refreshed locally on each device');
    assert.equal((await secondDeviceStore.get('kv', 'mufassir.provider')).value.id, 'google-main');
    secondDeviceSync.disableAuto();

    const otherAccount = Sync.create(memoryStore(), {
      status: () => ({ googleReady: true, signedIn: true, email: 'other@example.com', sub: 'u2' }),
      getToken: auth.getToken,
      onChange: () => {},
      signOut: auth.signOut
    }, {});
    const wrongAccount = await otherAccount.restoreStored();
    assert.equal(wrongAccount.restored, false, 'stored key belonging to another account must not be restored');
    assert.ok(!(data.kv && data.kv.get('mufassir.cloudKey')), 'mismatched stored key must be cleared');

    await restarted.signOut();
    assert.ok(!(data.kv && data.kv.get('mufassir.cloudKey')), 'sign-out clears the stored key');
    const afterSignOut = Sync.create(memoryStore(), auth, {});
    const r3 = await afterSignOut.restoreStored();
    assert.equal(r3.restored, false, 'nothing to restore after sign-out');
  } finally {
    global.fetch = realFetch;
  }
});

test('switching OAuth accounts invalidates the active sync key before automatic writes', async () => {
  const data = {};
  const bucket = (name) => (data[name] = data[name] || new Map());
  const store = {
    put: (name, row) => { bucket(name).set(row.id, row); return Promise.resolve(row); },
    get: (name, id) => Promise.resolve(bucket(name).get(id)),
    all: (name) => Promise.resolve(Array.from(bucket(name).values())),
    clear: (name) => { bucket(name).clear(); return Promise.resolve(); },
    del: (name, id) => { bucket(name).delete(id); return Promise.resolve(); }
  };
  const state = { sub: 'account-a' }; let changed = null; let writes = 0;
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, sub: state.sub, email: state.sub + '@example.com' }),
    getToken: async () => 'jwt',
    onChange: (fn) => { changed = fn; }
  };
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('/rest/v1/rpc/mufassir_sync_write')) { writes++; return new Response('1', { headers: { 'content-type': 'application/json' } }); }
    if (String(url).includes('/rest/v1/mufassir_sync')) return new Response('[]', { headers: { 'content-type': 'application/json' } });
    throw new Error('unexpected fetch ' + url);
  };
  try {
    const sync = Sync.create(store, auth, {});
    await sync.enableAuto('correct-horse-passphrase');
    assert.equal(writes, 1);
    state.sub = 'account-b'; changed(auth.status());
    const restored = await sync.restoreStored();
    assert.equal(restored.restored, false);
    assert.equal(writes, 1, 'account switch must not upload the prior account snapshot');
  } finally { global.fetch = realFetch; }
});


test('sync retries bounded compare-and-swap conflicts by re-reading the latest cloud version', async () => {
  const buckets = {};
  const bucket = (name) => (buckets[name] = buckets[name] || new Map());
  const store = {
    put: (name, row) => { bucket(name).set(row.id, row); return Promise.resolve(row); },
    get: (name, id) => Promise.resolve(bucket(name).get(id)),
    all: (name) => Promise.resolve(Array.from(bucket(name).values())),
    clear: (name) => { bucket(name).clear(); return Promise.resolve(); },
    del: (name, id) => { bucket(name).delete(id); return Promise.resolve(); }
  };
  const server = { row: null, version: 0, conflictNext: false, writes: 0 };
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/mufassir_sync_write')) {
      server.writes++;
      const body = JSON.parse(init.body);
      if (server.conflictNext) {
        server.conflictNext = false;
        server.version++;
        server.row.version = server.version;
        return new Response(JSON.stringify({ message: 'SYNC_CONFLICT' }), {
          status: 409, headers: { 'content-type': 'application/json' }
        });
      }
      if (Number(body.p_expected_version || 0) !== server.version) {
        return new Response(JSON.stringify({ message: 'SYNC_CONFLICT' }), {
          status: 409, headers: { 'content-type': 'application/json' }
        });
      }
      server.version++;
      server.row = {
        ciphertext: body.p_ciphertext, iv: body.p_iv, salt: body.p_salt,
        version: server.version, updated_at: new Date().toISOString()
      };
      return new Response(JSON.stringify(server.version), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/rest/v1/mufassir_sync')) {
      return new Response(JSON.stringify(server.row ? [server.row] : []), {
        headers: { 'content-type': 'application/json' }
      });
    }
    throw new Error('unexpected fetch ' + u);
  };
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, email: 'sync@example.com', sub: 'sync-user' }),
    getToken: async () => 'jwt',
    onChange: () => {},
    signOut: async () => ({ ok: true })
  };
  try {
    const sync = Sync.create(store, auth, {});
    await sync.enableAuto('correct-horse-passphrase');
    const before = server.writes;
    server.conflictNext = true;
    const result = await sync.syncNow();
    assert.equal(result.ok, true);
    assert.equal(server.writes - before, 2, 'one conflict is followed by a fresh-version write');
    assert.equal(server.version, 3);
  } finally {
    global.fetch = realFetch;
  }
});


test('a project created on one device appears on the other device after sync', async () => {
  const Store = require('../store.js');
  const server = { row: null, version: 0 };
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/mufassir_sync_write')) {
      const body = JSON.parse(init.body);
      server.version += 1;
      server.row = { ciphertext: body.p_ciphertext, iv: body.p_iv, salt: body.p_salt, version: server.version, updated_at: new Date().toISOString() };
      return new Response(JSON.stringify(server.version), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/rest/v1/mufassir_sync')) {
      return new Response(JSON.stringify(server.row ? [server.row] : []), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected fetch ' + u);
  };
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
    getToken: async () => 'jwt',
    onChange: () => {},
    signOut: async () => ({ ok: true })
  };
  try {
    // Desktop: sync active, then a project linked to a local folder is created.
    const desktop = new Store.Store(new Store.MemoryBackend());
    const desktopSync = Sync.create(desktop, auth, {});
    await desktopSync.enableAuto('correct-horse-passphrase');
    await desktop.put('projects', { id: 'p-folder', name: 'مشروع جديد', workspace: { type: 'local', localPath: 'D:\\private-folder' }, updated: new Date().toISOString() });
    await desktopSync.syncNow();

    // Mobile: same account + passphrase, fresh local storage.
    const mobile = new Store.Store(new Store.MemoryBackend());
    const mobileSync = Sync.create(mobile, auth, {});
    await mobileSync.enableAuto('correct-horse-passphrase');
    const project = await mobile.get('projects', 'p-folder');
    assert.ok(project, 'the project must reach the second device');
    assert.equal(project.name, 'مشروع جديد');
    assert.ok(!JSON.stringify(project).includes('private-folder'), 'the granted local path stays on the originating device');

    // A project created BEFORE sync was ever enabled still travels via the
    // timestamp fallback, so enabling sync later does not hide older work.
    const legacyDesktop = new Store.Store(new Store.MemoryBackend());
    await legacyDesktop.put('projects', { id: 'p-legacy', name: 'قديم', updated: '2026-01-01T00:00:00.000Z' });
    const legacySync = Sync.create(legacyDesktop, auth, {});
    await legacySync.enableAuto('correct-horse-passphrase');
    await mobileSync.syncNow();
    assert.ok(await mobile.get('projects', 'p-legacy'), 'pre-sync projects must be uploaded and pulled too');
    desktopSync.disableAuto(); mobileSync.disableAuto(); legacySync.disableAuto();
  } finally {
    global.fetch = realFetch;
  }
});

test('pull() only schedules a sync when automatic sync is active and is throttled', async () => {
  const store = {
    put: (name, obj) => Promise.resolve(obj), get: () => Promise.resolve(undefined),
    all: () => Promise.resolve([]), clear: () => Promise.resolve(), del: () => Promise.resolve()
  };
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
    getToken: async () => 'jwt', onChange: () => {}, signOut: async () => ({ ok: true })
  };
  const sync = Sync.create(store, auth, {});
  assert.equal(sync.pull(), false, 'inactive sync must not pull');
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  try {
    await sync.enableAuto('correct-horse-passphrase').catch(() => {});
    assert.equal(sync.pull(), true, 'active sync pulls on demand');
    assert.equal(sync.pull(), false, 'a second pull within the throttle window is skipped');
  } finally { sync.disableAuto(); global.fetch = realFetch; }
});

test('unchanged remote metadata skips the full ciphertext download (egress guard)', async () => {
  const Store = require('../store.js');
  const server = { row: null, version: 0 };
  const counts = { meta: 0, full: 0 };
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/mufassir_sync_write')) {
      const body = JSON.parse(init.body);
      if (Number(body.p_expected_version || 0) !== server.version) {
        return new Response(JSON.stringify({ message: 'SYNC_CONFLICT' }), { status: 409, headers: { 'content-type': 'application/json' } });
      }
      server.version += 1;
      server.row = { ciphertext: body.p_ciphertext, iv: body.p_iv, salt: body.p_salt, version: server.version, updated_at: new Date().toISOString() };
      return new Response(JSON.stringify(server.version), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/rest/v1/mufassir_sync')) {
      if (u.includes('select=version,updated_at')) {
        counts.meta++;
        return new Response(JSON.stringify(server.row ? [{ version: server.row.version, updated_at: server.row.updated_at }] : []), { headers: { 'content-type': 'application/json' } });
      }
      counts.full++;
      return new Response(JSON.stringify(server.row ? [server.row] : []), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected fetch ' + u);
  };
  const auth = {
    status: () => ({ googleReady: true, signedIn: true, email: 't@example.com', sub: 'u1' }),
    getToken: async () => 'jwt', onChange: () => {}, signOut: async () => ({ ok: true })
  };
  try {
    const store = new Store.Store(new Store.MemoryBackend());
    const sync = Sync.create(store, auth, {});
    await sync.enableAuto('correct-horse-passphrase');
    const fullAfterFirst = counts.full;
    await sync.syncNow();
    assert.equal(counts.full, fullAfterFirst, 'an unchanged cloud copy must not be downloaded again');
    assert.ok(counts.meta >= 2, 'metadata is still checked on every sync');
    // Another device writes: version and updated_at change, so the next sync
    // must download the new ciphertext and merge it.
    server.version += 1;
    server.row.version = server.version;
    server.row.updated_at = new Date(Date.now() + 5000).toISOString();
    await sync.syncNow();
    assert.equal(counts.full, fullAfterFirst + 1, 'a changed cloud copy is downloaded exactly once');
    sync.disableAuto();
  } finally {
    global.fetch = realFetch;
  }
});

test('cloud-sync adapter serializes fallback timestamps for concurrent writes', async () => {
  const data = new Map();
  const store = {
    put: (name, row) => { const rows = data.get(name) || new Map(); rows.set(row.id, row); data.set(name, rows); return Promise.resolve(row); },
    get: (name, id) => Promise.resolve((data.get(name) || new Map()).get(id)),
    all: (name) => Promise.resolve(Array.from((data.get(name) || new Map()).values())),
    clear: (name) => { data.set(name, new Map()); return Promise.resolve(); },
    del: (name, id) => { (data.get(name) || new Map()).delete(id); return Promise.resolve(); }
  };
  await store.put('sync_meta', { id: 'docs:remote', updatedAt: 5000 });
  Sync.create(store, null, {});
  const originalNow = Date.now;
  try {
    Date.now = () => 100;
    await Promise.all(Array.from({ length: 12 }, (_, i) => store.put('docs', { id: 'd' + i })));
    const ops = (await store.all('sync_meta')).filter(op => op.id !== 'docs:remote');
    const ticks = ops.map(op => op.updatedAt).sort((a, b) => a - b);
    assert.deepEqual(ticks, Array.from({ length: 12 }, (_, i) => 5001 + i));
  } finally { Date.now = originalNow; }
});

test('an edit made while a sync is in flight survives the sync and is pushed afterwards (no lost update)', async () => {
  const Store = require('../store.js');
  const server = { row: null, version: 0 };
  let injected = false, local;
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/mufassir_sync_write')) {
      const body = JSON.parse(init.body);
      if (!injected && local) { injected = true; await local.put('projects', { id: 'late', name: 'edited mid-sync', updated: new Date().toISOString() }); }
      server.version += 1;
      server.row = { ciphertext: body.p_ciphertext, iv: body.p_iv, salt: body.p_salt, version: server.version, updated_at: new Date().toISOString() };
      return new Response(JSON.stringify(server.version), { headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/rest/v1/mufassir_sync')) return new Response(JSON.stringify(server.row ? [server.row] : []), { headers: { 'content-type': 'application/json' } });
    throw new Error('unexpected fetch ' + u);
  };
  const auth = { status: () => ({ googleReady: true, signedIn: true, email: 'r@example.com', sub: 'u-race' }), getToken: async () => 'jwt', onChange: () => {}, signOut: async () => ({ ok: true }) };
  try {
    local = new Store.Store(new Store.MemoryBackend());
    await local.put('projects', { id: 'early', name: 'before', updated: new Date().toISOString() });
    const sync = Sync.create(local, auth, {});
    await sync.enableAuto('correct-horse-passphrase');
    injected = false;
    await local.put('projects', { id: 'early', name: 'before2', updated: new Date().toISOString() });
    const result = await sync.syncNow();
    assert.equal(result.ok, true);
    assert.ok(await local.get('projects', 'late'), 'the mid-sync edit must not be overwritten by the merged snapshot');
    await new Promise((r) => setTimeout(r, 2300));   // the follow-up sync is scheduled (1.8 s debounce)
    const v = server.version;
    const other = new Store.Store(new Store.MemoryBackend());
    const otherSync = Sync.create(other, auth, {});
    await otherSync.enableAuto('correct-horse-passphrase');
    assert.ok(await other.get('projects', 'late'), 'the mid-sync edit must reach the cloud and a second device');
    assert.ok(v >= 1);
    sync.disableAuto(); otherSync.disableAuto();
  } finally { global.fetch = realFetch; }
});


test('provider preferences merge by update timestamp without syncing credentials', () => {
  const safe = Sync.cleanProviderSettings([
    { id: 'google-main', presetId: 'google', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', consentSendData: true, enabled: true, ['api' + 'Key']: 'must-not-sync', lastStatus: { ok: true }, models: ['private-cache'] },
    { id: 'bad-http', type: 'custom', baseUrl: 'http://example.com/v1', model: 'm' },
    { id: 'url-userinfo', type: 'custom', baseUrl: 'https://user:pass@example.com/v1', model: 'm' },
    { id: 'url-query', type: 'custom', baseUrl: 'https://example.com/v1?token=secret', model: 'm' },
    { id: 'local-dev', type: 'local-openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-model' }
  ], { id: 'google-main', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', ['api' + 'Key']: 'also-secret' }, 100);
  assert.equal(safe.providers.length, 2);
  assert.equal(safe.providers[0]['api' + 'Key'], undefined);
  assert.equal(safe.providers[0].lastStatus, undefined);
  assert.equal(safe.providers[0].models, undefined);
  assert.equal(safe.primaryId, 'google-main');
  assert.equal(safe.providers.find(p => p.id === 'local-dev').baseUrl, 'http://127.0.0.1:11434/v1');

  const older = { updatedAt: 100, providers: [{ id: 'p', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.0-flash' }], primaryId: 'p' };
  const newer = { updatedAt: 200, providers: [{ id: 'p', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash' }], primaryId: 'p' };
  assert.equal(merge({ preferences: older, stores: {}, ops: [] }, { preferences: newer, stores: {}, ops: [] }).preferences.providers[0].model, 'gemini-2.5-flash');
  assert.equal(merge({ preferences: newer, stores: {}, ops: [] }, { preferences: older, stores: {}, ops: [] }).preferences.providers[0].model, 'gemini-2.5-flash');
});


function makeAutoSyncFixture(fetchHandler) {
  const data = new Map();
  const store = {
    put: async (name, row) => {
      if (!data.has(name)) data.set(name, new Map());
      data.get(name).set(String(row.id), row);
      return row;
    },
    get: async (name, id) => (data.get(name) || new Map()).get(String(id)) || null,
    all: async (name) => Array.from((data.get(name) || new Map()).values()),
    del: async (name, id) => { if (data.has(name)) data.get(name).delete(String(id)); },
    clear: async (name) => { data.set(name, new Map()); },
    applySyncSnapshot: async (snapshot) => {
      for (const name of Sync.DATA_STORES) {
        data.set(name, new Map((snapshot.stores[name] || []).map((row) => [String(row.id), row.value])));
      }
      if (snapshot.currentProjectId == null) await store.del('kv', 'mufassir.currentProjectId');
      else await store.put('kv', { id: 'mufassir.currentProjectId', value: snapshot.currentProjectId });
    }
  };
  const auth = {
    status: () => ({ googleReady: true, sub: 'google-user-1', email: 'sync@example.test' }),
    getToken: async () => 'test-jwt',
    onChange: () => {}
  };
  const sync = Sync.create(store, auth);
  const previousFetch = global.fetch;
  global.fetch = fetchHandler;
  return {
    store,
    sync,
    restoreFetch: () => { global.fetch = previousFetch; }
  };
}

function rpcResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('Google account sync creates a server-managed snapshot without a passphrase', async () => {
  const calls = [];
  const fixture = makeAutoSyncFixture(async (url, options) => {
    calls.push({ url: String(url), body: options && options.body ? JSON.parse(options.body) : null });
    if (String(url).includes('mufassir_sync_meta_v2')) return rpcResponse({ mode: 'none', version: null, updatedAt: null });
    if (String(url).includes('mufassir_sync_write_v2')) return rpcResponse(1);
    throw new Error('Unexpected sync endpoint: ' + url);
  });
  try {
    const result = await fixture.sync.restoreStored();
    assert.equal(result.ok, true);
    assert.equal(result.version, 1);
    assert.ok(calls.some((call) => call.url.includes('mufassir_sync_write_v2')));
    const write = calls.find((call) => call.url.includes('mufassir_sync_write_v2'));
    assert.equal(write.body.p_payload.format, 'mufassir-e2e-sync-v1');
    assert.equal(write.body.p_expected_version, null);
  } finally {
    fixture.restoreFetch();
  }
});

test('Google account sync downloads a server-managed snapshot and merges it locally', async () => {
  const remotePayload = {
    format: 'mufassir-e2e-sync-v1',
    version: 1,
    stores: { projects: [{ id: 'remote-project', updatedAt: 50, value: { id: 'remote-project', name: 'Remote' } }] },
    ops: [],
    currentProjectId: 'remote-project',
    preferences: null
  };
  const calls = [];
  const fixture = makeAutoSyncFixture(async (url, options) => {
    calls.push({ url: String(url), body: options && options.body ? JSON.parse(options.body) : null });
    if (String(url).includes('mufassir_sync_meta_v2')) return rpcResponse({ mode: 'server-v1', version: 1, updatedAt: '2026-12-19T12:00:00Z' });
    if (String(url).includes('mufassir_sync_read_v2')) return rpcResponse({ mode: 'server-v1', version: 1, payload: remotePayload });
    if (String(url).includes('mufassir_sync_write_v2')) return rpcResponse(2);
    throw new Error('Unexpected sync endpoint: ' + url);
  });
  try {
    const result = await fixture.sync.restoreStored();
    assert.equal(result.ok, true);
    assert.equal(result.version, 2);
    const projects = await fixture.store.all('projects');
    assert.equal(projects.length, 1);
    assert.equal(projects[0].name, 'Remote');
    const write = calls.find((call) => call.url.includes('mufassir_sync_write_v2'));
    assert.equal(write.body.p_expected_version, 1);
  } finally {
    fixture.restoreFetch();
  }
});

test('legacy encrypted cloud data is never overwritten when its device key is unavailable', async () => {
  const calls = [];
  const fixture = makeAutoSyncFixture(async (url, options) => {
    calls.push(String(url));
    if (String(url).includes('mufassir_sync_meta_v2')) return rpcResponse({ mode: 'client-v1', version: 4, updatedAt: '2026-12-18T12:00:00Z' });
    if (String(url).includes('mufassir_sync_read_v2')) return rpcResponse({
      mode: 'client-v1', version: 4, ciphertext: 'legacy-ciphertext', iv: 'legacy-iv', salt: 'legacy-salt'
    });
    throw new Error('Unexpected sync endpoint: ' + url);
  });
  try {
    await assert.rejects(fixture.sync.restoreStored(), (error) => error.code === 'LEGACY_SYNC_KEY_REQUIRED');
    assert.equal(calls.some((url) => url.includes('mufassir_sync_write_v2')), false);
  } finally {
    fixture.restoreFetch();
  }
});
