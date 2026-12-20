'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const StoreApi = require('../store.js');
const Bridge = require('../nova-bridge.js');

function makeBridgeStore() {
  const store = new StoreApi.Store(new StoreApi.MemoryBackend());
  return store;
}

test('NOVA bridge saves raw observations into the selected Explorer project', async () => {
  const store = makeBridgeStore();
  await store.put('projects', { id: 'p1', name: 'مختبر الإشارات' });
  await store.put('kv', { id: 'mufassir.currentProjectId', value: 'p1' });
  // Inject the in-memory store through the public Store.open seam for this test.
  const originalOpen = StoreApi.open;
  StoreApi.open = () => Promise.resolve(store);
  try {
    const saved = await Bridge.saveObservation({
      title: 'قراءة نباتية أولى',
      modality: ['electrical', 'temperature'],
      source: { subject: 'plant-01', sensor: 'test-sensor' },
      conditions: { light: 'indirect', roomC: 23 },
      raw: { samples: [0.12, 0.14, 0.13] },
      measurements: { voltageMv: [12.1, 12.4], temperatureC: 23.2 },
      hypothesis: { statement: 'فرضية أولية', status: 'untested' },
      limitations: ['لا تمثل القراءة معنى أو تواصلاً مثبتاً']
    });
    assert.equal(saved.saved, true);
    assert.equal(saved.projectId, 'p1');
    const rows = await store.byProject('reports', 'p1');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].format, Bridge.FORMAT);
    assert.deepEqual(rows[0].payload.raw.samples, [0.12, 0.14, 0.13]);
    assert.equal(rows[0].status, 'unreviewed');
  } finally {
    StoreApi.open = originalOpen;
  }
});

test('NOVA bridge can save a discovery result with explicit provenance', async () => {
  const store = makeBridgeStore();
  await store.put('projects', { id: 'p2', name: 'مقارنة النماذج' });
  const originalOpen = StoreApi.open;
  StoreApi.open = () => Promise.resolve(store);
  try {
    const saved = await Bridge.saveDiscoveryResult({
      projectId: 'p2',
      prompt: 'اختبار محايد',
      response: 'ناتج تجريبي',
      provenance: { provider: 'test', model: 'fixture-1' }
    });
    assert.equal(saved.saved, true);
    const rows = await Bridge.listObservations('p2');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].payload.kind, 'discovery-result');
    assert.deepEqual(rows[0].payload.provenance, { provider: 'test', model: 'fixture-1' });
  } finally {
    StoreApi.open = originalOpen;
  }
});

test('NOVA bridge exports a portable archive and clearly marks it as non-executable', async () => {
  const store = makeBridgeStore();
  await store.put('projects', { id: 'p3', name: 'أرشيف' });
  const originalOpen = StoreApi.open;
  StoreApi.open = () => Promise.resolve(store);
  try {
    await Bridge.saveObservation({ projectId: 'p3', raw: { signal: [1, 2, 3] } });
    const archive = await Bridge.exportProject('p3');
    assert.equal(archive.format, Bridge.ARCHIVE_FORMAT);
    assert.equal(archive.recordCount, 1);
    assert.equal(archive.observations[0].raw.signal[2], 3);
    assert.equal(archive.compatibility.novaCoreGraph, false);
  } finally {
    StoreApi.open = originalOpen;
  }
});

test('NOVA bridge rejects missing projects, non-finite values, and oversized records', async () => {
  const store = makeBridgeStore();
  const originalOpen = StoreApi.open;
  StoreApi.open = () => Promise.resolve(store);
  try {
    await assert.rejects(() => Bridge.saveObservation({ projectId: 'missing' }), /غير موجود/);
    await store.put('projects', { id: 'p4', name: 'اختبار' });
    await assert.rejects(() => Bridge.saveObservation({ projectId: 'p4', raw: { value: Infinity } }), /منتهية/);
    await assert.rejects(() => Bridge.saveObservation({ projectId: 'p4', raw: { text: 'x'.repeat(Bridge.MAX_RECORD_BYTES + 10) } }), /1 MiB/);
  } finally {
    StoreApi.open = originalOpen;
  }
});

test('NOVA bridge rejects cyclic and non-JSON live objects instead of silently corrupting them', async () => {
  const store = makeBridgeStore();
  await store.put('projects', { id: 'p5', name: 'اختبار' });
  const originalOpen = StoreApi.open;
  StoreApi.open = () => Promise.resolve(store);
  try {
    const cyclic = {}; cyclic.self = cyclic;
    await assert.rejects(() => Bridge.saveObservation({ projectId: 'p5', raw: cyclic }));
    await assert.rejects(() => Bridge.saveObservation({ projectId: 'p5', raw: { date: new Date() } }), /JSON/);
  } finally {
    StoreApi.open = originalOpen;
  }
});
