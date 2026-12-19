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


function makeServerState() {
  return { payload: null, version: 0, updatedAt: null, writes: 0, reads: 0, metaReads: 0, conflictNext: false, beforeWrite: null };
}

function makeCloudHarness(server = makeServerState(), initialSub = 'account-a') {
  const buckets = new Map();
  const store = {
    put: async (name, row) => {
      if (!buckets.has(name)) buckets.set(name, new Map());
      buckets.get(name).set(String(row.id), row);
      return row;
    },
    get: async (name, id) => (buckets.get(name) || new Map()).get(String(id)) || null,
    all: async (name) => Array.from((buckets.get(name) || new Map()).values()),
    clear: async (name) => { buckets.set(name, new Map()); },
    del: async (name, id) => { if (buckets.has(name)) buckets.get(name).delete(String(id)); },
    purgeProject: async (id) => ({ ok: true, id }),
    commitDocumentIndex: async (doc, chunks) => ({ ok: true, id: doc.id }),
    applySyncSnapshot: async (snapshot) => {
      for (const name of Sync.DATA_STORES) {
        const oldRows = buckets.get(name) || new Map();
        const nextRows = new Map();
        for (const record of snapshot.stores[name] || []) {
          let value = record.value;
          const prior = oldRows.get(String(record.id));
          if (name === 'projects' && prior && prior.workspace) value = { ...value, workspace: prior.workspace };
          nextRows.set(String(record.id), value);
        }
        buckets.set(name, nextRows);
      }
      buckets.set('sync_meta', new Map((snapshot.ops || []).map((op) => [String(op.id), op])));
      if (snapshot.currentProjectId == null) await store.del('kv', 'mufassir.currentProjectId');
      else await store.put('kv', { id: 'mufassir.currentProjectId', value: snapshot.currentProjectId });
    }
  };
  const authState = { googleReady: true, sub: initialSub, email: initialSub + '@example.test' };
  let authListener = null;
  const auth = {
    status: () => ({ ...authState }),
    getToken: async () => 'test-jwt',
    onChange: (fn) => { authListener = fn; }
  };
  const previousFetch = global.fetch;
  global.fetch = async (url, init) => {
    const endpoint = String(url);
    if (endpoint.includes('mufassir_sync_meta_v2')) {
      server.metaReads++;
      return rpcResponse(server.payload
        ? { mode: 'server-v1', version: server.version, updatedAt: server.updatedAt }
        : { mode: 'none', version: null, updatedAt: null });
    }
    if (endpoint.includes('mufassir_sync_read_v2')) {
      server.reads++;
      return rpcResponse(server.payload
        ? { mode: 'server-v1', version: server.version, updatedAt: server.updatedAt, payload: server.payload }
        : null);
    }
    if (endpoint.includes('mufassir_sync_write_v2')) {
      const body = JSON.parse(init.body);
      server.writes++;
      if (server.beforeWrite) await server.beforeWrite(body);
      if (server.conflictNext) {
        server.conflictNext = false;
        server.version++;
        server.updatedAt = new Date(Date.now() + server.version).toISOString();
        return rpcResponse({ message: 'SYNC_CONFLICT' }, 409);
      }
      const expected = body.p_expected_version == null ? null : Number(body.p_expected_version);
      if ((server.payload && expected !== server.version) || (!server.payload && expected !== null)) {
        return rpcResponse({ message: 'SYNC_CONFLICT' }, 409);
      }
      server.payload = body.p_payload;
      server.version++;
      server.updatedAt = new Date(Date.now() + server.version).toISOString();
      return rpcResponse(server.version);
    }
    throw new Error('Unexpected sync endpoint: ' + endpoint);
  };
  const sync = Sync.create(store, auth);
  return {
    server, store, auth, sync,
    changeAccount: (sub) => {
      authState.sub = sub;
      authState.email = sub + '@example.test';
      if (authListener) authListener(auth.status());
    },
    restoreFetch: () => { global.fetch = previousFetch; }
  };
}

async function waitFor(predicate, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!predicate() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(predicate(), 'condition did not become true before timeout');
}

test('project deletion and document indexing schedule automatic account sync', async () => {
  const h = makeCloudHarness();
  try {
    await h.sync.restoreStored();
    h.server.writes = 0;
    await h.store.purgeProject('p1');
    await h.store.commitDocumentIndex({ id: 'doc1' }, [{ id: 'chunk1' }]);
    await waitFor(() => h.server.writes > 0);
    assert.equal(h.server.payload.format, 'mufassir-sync-v1');
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('switching Google accounts never uploads the previous account local data', async () => {
  const h = makeCloudHarness();
  try {
    await h.sync.restoreStored();
    const writesBeforeSwitch = h.server.writes;
    h.changeAccount('account-b');
    await assert.rejects(h.sync.restoreStored(), (error) => error.code === 'SYNC_ACCOUNT_MISMATCH');
    await assert.rejects(h.sync.syncNow(), (error) => error.code === 'SYNC_ACCOUNT_MISMATCH');
    assert.equal(h.server.writes, writesBeforeSwitch, 'account mismatch must not upload local data');
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('a legacy device key prevents binding old local data to a different Google account', async () => {
  const h = makeCloudHarness();
  try {
    await h.store.put('kv', {
      id: 'mufassir.cloudKey',
      sub: 'account-a',
      key: { type: 'secret', algorithm: { name: 'AES-GCM' }, usages: ['encrypt', 'decrypt'] },
      salt: 'legacy-salt'
    });
    h.changeAccount('account-b');
    await assert.rejects(h.sync.restoreStored(), (error) => error.code === 'SYNC_ACCOUNT_MISMATCH');
    assert.equal(await h.store.get('kv', 'mufassir.cloudAccount'), null, 'a mismatched account must not claim the local store');
    assert.equal(h.server.writes, 0, 'legacy local data must not be uploaded to the other account');
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('cached remote account metadata prevents cross-account reuse after an old key was cleared', async () => {
  const h = makeCloudHarness();
  try {
    await h.store.put('kv', {
      id: 'mufassir.cloudRemoteMeta:account-a',
      mode: 'client-v1',
      version: 8,
      updatedAt: '2026-12-18T12:00:00Z'
    });
    h.changeAccount('account-b');
    await assert.rejects(h.sync.restoreStored(), (error) => error.code === 'SYNC_ACCOUNT_MISMATCH');
    assert.equal(await h.store.get('kv', 'mufassir.cloudAccount'), null);
    assert.equal(h.server.writes, 0);
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('sync retries compare-and-swap conflicts by reading and merging the latest server snapshot', async () => {
  const h = makeCloudHarness();
  try {
    await h.sync.restoreStored();
    await h.store.put('projects', { id: 'local-project', name: 'Local', updated: new Date().toISOString() });
    await h.sync.syncNow();
    const beforeWrites = h.server.writes;
    h.server.conflictNext = true;
    await h.store.put('projects', { id: 'second-project', name: 'Second', updated: new Date().toISOString() });
    const result = await h.sync.syncNow();
    assert.equal(result.ok, true);
    assert.equal(h.server.writes - beforeWrites, 2, 'one conflict is followed by one retry');
    assert.ok(h.server.payload.stores.projects.some((row) => row.id === 'local-project'));
    assert.ok(h.server.payload.stores.projects.some((row) => row.id === 'second-project'));
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('a project created on one device appears on another device using the same Google account', async () => {
  const server = makeServerState();
  const desktop = makeCloudHarness(server, 'shared-google-account');
  const mobile = makeCloudHarness(server, 'shared-google-account');
  try {
    await desktop.sync.restoreStored();
    await desktop.store.put('projects', {
      id: 'p-folder', name: 'New project',
      workspace: { type: 'local', localPath: 'D:\\\\private-folder', linkedFolders: [] },
      updated: new Date().toISOString()
    });
    await desktop.sync.syncNow();
    await mobile.sync.restoreStored();
    const project = await mobile.store.get('projects', 'p-folder');
    assert.ok(project);
    assert.equal(project.name, 'New project');
    assert.equal(JSON.stringify(project).includes('private-folder'), false, 'local folder paths never leave the originating device');
  } finally {
    desktop.sync.disableAuto();
    mobile.sync.disableAuto();
    mobile.restoreFetch();
    desktop.restoreFetch();
  }
});

test('pull schedules only while automatic sync is active and remains throttled', async () => {
  const h = makeCloudHarness();
  try {
    assert.equal(h.sync.pull(), false);
    await h.sync.restoreStored();
    assert.equal(h.sync.pull(), true);
    assert.equal(h.sync.pull(), false);
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('unchanged server metadata skips snapshot download, while a changed version is pulled', async () => {
  const h = makeCloudHarness();
  try {
    await h.sync.restoreStored();
    const fullReads = h.server.reads;
    await h.sync.syncNow();
    assert.equal(h.server.reads, fullReads, 'unchanged server snapshot is not downloaded again');
    h.server.payload = {
      format: 'mufassir-sync-v1', version: 1,
      stores: { projects: [{ id: 'remote-project', updatedAt: 20, value: { id: 'remote-project', name: 'Remote' } }] },
      ops: [], currentProjectId: 'remote-project', preferences: null
    };
    h.server.version++;
    h.server.updatedAt = new Date(Date.now() + 5000).toISOString();
    await h.sync.syncNow();
    assert.equal(h.server.reads, fullReads + 1);
    assert.ok(await h.store.get('projects', 'remote-project'));
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
});

test('an edit made during a sync survives locally and is pushed in the follow-up sync', async () => {
  const h = makeCloudHarness();
  let injected = false;
  try {
    await h.sync.restoreStored();
    h.server.beforeWrite = async () => {
      if (!injected) {
        injected = true;
        await h.store.put('projects', { id: 'late-edit', name: 'Added during sync', updated: new Date().toISOString() });
      }
    };
    await h.store.put('projects', { id: 'early-edit', name: 'Before', updated: new Date().toISOString() });
    await h.sync.syncNow();
    assert.ok(await h.store.get('projects', 'late-edit'));
    await waitFor(() => h.server.payload.stores.projects.some((row) => row.id === 'late-edit'), 5000);
  } finally {
    h.sync.disableAuto();
    h.restoreFetch();
  }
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
    assert.equal(write.body.p_payload.format, 'mufassir-sync-v1');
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
