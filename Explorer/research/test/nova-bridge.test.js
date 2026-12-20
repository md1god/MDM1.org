'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Bridge = require('../nova-bridge.js');

function memoryStore() {
  const rows = new Map();
  return {
    rows,
    put: async (name, row) => { assert.equal(name, 'reports'); rows.set(row.id, structuredClone(row)); return row; },
    all: async (name) => { assert.equal(name, 'reports'); return Array.from(rows.values()).map((x) => structuredClone(x)); },
    get: async (name, id) => { assert.equal(name, 'reports'); return rows.has(id) ? structuredClone(rows.get(id)) : undefined; },
    del: async (name, id) => { rows.delete(id); }
  };
}

test('saves raw experiment data scoped to an Explorer project', async () => {
  const store = memoryStore();
  const bridge = Bridge.create({ store, projectId: 'p1', now: () => '2026-12-20T00:00:00.000Z' });
  const row = await bridge.save({ kind: 'observation', title: 'Plant signal', payload: { samples: [0.1, 0.2], unit: 'mV' } });
  assert.equal(row.projectId, 'p1');
  assert.equal(row.evidenceLevel, 'raw-or-unverified');
  assert.deepEqual((await bridge.list()).map(x => x.id), [row.id]);
  assert.equal(await Bridge.create({ store, projectId: 'p2' }).get(row.id), null);
});

test('rejects non-finite values, unsupported kinds and oversized payloads', async () => {
  const bridge = Bridge.create({ store: memoryStore(), projectId: 'p1' });
  assert.throws(() => bridge.save({ payload: { x: NaN } }), /محدودة/);
  assert.throws(() => bridge.save({ kind: 'magic' }), /غير معروف/);
  assert.throws(() => bridge.save({ payload: { text: 'x'.repeat(Bridge.MAX_BYTES) } }), /2 ميغابايت/);
});

test('requires confirmation before deletion', async () => {
  const bridge = Bridge.create({ store: memoryStore(), projectId: 'p1' });
  const row = await bridge.save({ payload: { raw: true } });
  await assert.rejects(bridge.remove(row.id, false), /تأكيداً/);
  assert.equal(await bridge.remove(row.id, true), true);
  assert.equal(await bridge.get(row.id), null);
});
