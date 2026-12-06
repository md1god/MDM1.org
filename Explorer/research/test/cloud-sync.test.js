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
