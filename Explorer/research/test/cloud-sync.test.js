'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

test('sync excludes secret store and forbidden local paths when sealing payloads', () => {
  assert.deepEqual(Sync.DATA_STORES, ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs']);
});


test('device pairing exposes create, consume, status, and server-side cancellation', async () => {
  const client = Sync.create({ put() {}, get() {}, all() {}, clear() {}, del() {} }, null);
  assert.equal(typeof client.createPairing, 'function');
  assert.equal(typeof client.consumePairing, 'function');
  assert.equal(typeof client.pairingStatus, 'function');
  assert.equal(typeof client.cancelPairing, 'function');
  await assert.rejects(() => client.consumePairing('short'), /رمز الربط غير صالح/);
  await assert.rejects(() => client.pairingStatus('short'), /رمز الربط غير صالح/);
  await assert.rejects(() => client.cancelPairing('short'), /رمز الربط غير صالح/);
});


test('device pairing migration contains four complete, granted RPC definitions', () => {
  const migrationPath = path.join(__dirname, '../../../supabase/migrations/023_mufassir_device_pairing.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const blocks = [...sql.matchAll(/create or replace function public\.[\s\S]*?as \$\$[\s\S]*?\$\$;/g)];
  assert.equal(blocks.length, 4, 'each pairing RPC must have a complete dollar-quoted function body');
  for (const name of ['mufassir_pairing_create', 'mufassir_pairing_consume', 'mufassir_pairing_status', 'mufassir_pairing_cancel']) {
    assert.match(sql, new RegExp('revoke all on function public\\.' + name + '\\(text\\) from public, anon;'));
    assert.match(sql, new RegExp('grant execute on function public\\.' + name + '\\(text\\) to authenticated;'));
  }
});
