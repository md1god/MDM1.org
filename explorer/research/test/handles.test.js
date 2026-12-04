'use strict';
/* Phase-3: restore local folder links + permission handling. (mock store/handle; real browser uses IndexedDB structured clone) */
const test = require('node:test'); const assert = require('node:assert');
const H = require('../handles.js');

function mockStore() { const m = {}; return { put: (s, o) => { m[s + '|' + o.id] = o; return Promise.resolve(o); }, get: (s, id) => Promise.resolve(m[s + '|' + id]), del: (s, id) => { delete m[s + '|' + id]; return Promise.resolve(); }, _m: m }; }
function mockHandle(perm) { return { kind: 'directory', name: 'Quran-Research', queryPermission: async () => perm, requestPermission: async () => (perm === 'denied' ? 'denied' : 'granted'), getDirectoryHandle: async () => ({}), isSameEntry: async () => true }; }

test('save + restore handle; permission re-checked; not connected unless granted', async () => {
  const store = mockStore(); const pid = 'p';
  await H.saveHandle(store, pid, mockHandle('granted'));
  let r = await H.restoreHandle(store, pid, 'readwrite'); assert.equal(r.restored, true); assert.equal(r.permission, 'granted'); assert.equal(r.connected, true); assert.ok(r.handle);
  // prompt -> not connected
  const s2 = mockStore(); await H.saveHandle(s2, pid, mockHandle('prompt')); r = await H.restoreHandle(s2, pid, 'readwrite'); assert.equal(r.permission, 'prompt'); assert.equal(r.connected, false); assert.ok(!H.isGranted(r.permission));
});

test('no saved handle -> not connected', async () => { const store = mockStore(); const r = await H.restoreHandle(store, 'x', 'readwrite'); assert.equal(r.restored, false); assert.equal(r.connected, false); assert.equal(r.handle, null); });

test('permission lost -> ensureRestored requests; denied -> not connected', async () => {
  const store = mockStore(); const pid = 'p'; await H.saveHandle(store, pid, mockHandle('prompt'));
  let r = await H.ensureRestored(store, pid, 'readwrite', true); assert.equal(H.isGranted(r.permission), true); assert.equal(r.connected, true);     // re-request granted
  const s2 = mockStore(); await H.saveHandle(s2, pid, mockHandle('denied')); r = await H.ensureRestored(s2, pid, 'readwrite', true); assert.equal(r.connected, false); assert.equal(H.isGranted(r.permission), false);   // user rejected
});

test('unlink clears handle but keeps other data; per-project isolation', async () => {
  const store = mockStore(); await H.saveHandle(store, 'P1', mockHandle('granted')); await H.saveHandle(store, 'P2', mockHandle('granted'));
  await H.clearHandle(store, 'P1'); assert.equal(await H.getHandle(store, 'P1'), undefined); assert.ok(await H.getHandle(store, 'P2'));             // P2 unaffected
});

test('bridge link persistence (no token stored here; secure separately); restore', async () => {
  const store = mockStore(); const pid = 'p'; await H.saveBridgeLink(store, pid, { baseUrl: 'http://127.0.0.1:8787', rootId: 'root0', readonly: false });
  const link = await H.getBridgeLink(store, pid); assert.equal(link.baseUrl, 'http://127.0.0.1:8787'); assert.equal(link.rootId, 'root0'); assert.ok(!('token' in link));   // token NOT in kv
  await H.clearBridgeLink(store, pid); assert.equal(await H.getBridgeLink(store, pid), undefined);
});

test('path text alone is not permission', async () => { const store = mockStore(); const r = await H.ensureRestored(store, 'p', 'readwrite', false); assert.equal(r.connected, false); assert.equal(H.isGranted(r.permission), false); });
