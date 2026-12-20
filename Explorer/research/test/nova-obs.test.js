'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const StoreApi = require('../store.js');
const Bridge = require('../nova-obs.js');
const LabBridge = require('../nova-bridge.js');

function makeStore() { return new StoreApi.Store(new StoreApi.MemoryBackend()); }

test('NOVA bridge saves raw observations into the selected Explorer project', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p1', name: 'مختبر الإشارات' });
  await store.put('kv', { id: 'mufassir.currentProjectId', value: 'p1' });
  Bridge.configureStore(store);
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
  assert.equal(rows[0].type, 'nova-experiment');
  assert.equal(rows[0].kind, 'observation');
  assert.equal(rows[0].metadata.format, Bridge.FORMAT);
  assert.equal(rows[0].metadata.reviewStatus, 'unreviewed');
  assert.deepEqual(rows[0].payload.raw.samples, [0.12, 0.14, 0.13]);
});

test('archived observations share one history with the NOVA lab', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p6', name: 'سجل واحد' });
  Bridge.configureStore(store);
  const lab = LabBridge.create({ store, projectId: 'p6' });
  await lab.save({ kind: 'observation', title: 'ملاحظة يدوية', source: 'manual-observation', payload: { signal: [1] } });
  await Bridge.saveObservation({ projectId: 'p6', title: 'تحليل تلقائي', raw: { signal: [2] } });
  const labList = await lab.list();
  assert.equal(labList.length, 2, 'the lab sees both the manual and the automatic record');
  const archived = await Bridge.listObservations('p6');
  assert.equal(archived.length, 1, 'only NOVA-OBS envelopes are part of the archive');
  assert.equal(archived[0].title, 'تحليل تلقائي');
});

test('NOVA bridge can save a discovery result with explicit provenance', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p2', name: 'مقارنة النماذج' });
  Bridge.configureStore(store);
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
});

test('NOVA bridge exports a portable archive and clearly marks it as non-executable', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p3', name: 'أرشيف' });
  Bridge.configureStore(store);
  await Bridge.saveObservation({ projectId: 'p3', raw: { signal: [1, 2, 3] } });
  const archive = await Bridge.exportProject('p3');
  assert.equal(archive.format, Bridge.ARCHIVE_FORMAT);
  assert.equal(archive.recordCount, 1);
  assert.equal(archive.observations[0].raw.signal[2], 3);
  assert.equal(archive.compatibility.novaCoreGraph, false);
});

test('records stored before the layers were unified are still listed and exported', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p7', name: 'قديم وجديد' });
  Bridge.configureStore(store);
  await store.put('reports', {
    id: 'nova-observation-legacy', projectId: 'p7', type: 'nova-observation', format: Bridge.FORMAT,
    title: 'سجل قديم', created: '2026-12-20T02:00:00.000Z', updated: '2026-12-20T02:00:00.000Z', status: 'unreviewed',
    payload: { id: 'nova-observation-legacy', format: Bridge.FORMAT, kind: 'observation', raw: { old: true } }
  });
  await store.put('reports', { id: 'plain-report', projectId: 'p7', title: 'تقرير عادي', created: '2026-12-20T03:00:00.000Z' });
  await Bridge.saveObservation({ projectId: 'p7', title: 'سجل جديد', raw: { old: false } });
  const rows = await Bridge.listObservations('p7');
  assert.equal(rows.length, 2, 'ordinary reports are not archive records');
  assert.deepEqual(rows.map(r => r.legacy).sort(), [false, true]);
  const archive = await Bridge.exportProject('p7');
  assert.equal(archive.recordCount, 2);
  assert.ok(archive.observations.some(o => o.raw.old === true));
});

test('NOVA bridge rejects missing projects, non-finite values, and oversized records', async () => {
  const store = makeStore();
  Bridge.configureStore(store);
  await assert.rejects(() => Bridge.saveObservation({ projectId: 'missing' }), /غير موجود/);
  await store.put('projects', { id: 'p4', name: 'اختبار' });
  await assert.rejects(() => Bridge.saveObservation({ projectId: 'p4', raw: { value: Infinity } }), /منتهية/);
  await assert.rejects(() => Bridge.saveObservation({ projectId: 'p4', raw: { text: 'x'.repeat(Bridge.MAX_RECORD_BYTES + 10) } }), /1 MiB/);
});

test('NOVA bridge rejects cyclic and non-JSON live objects instead of silently corrupting them', async () => {
  const store = makeStore();
  await store.put('projects', { id: 'p5', name: 'اختبار' });
  Bridge.configureStore(store);
  const cyclic = {}; cyclic.self = cyclic;
  await assert.rejects(() => Bridge.saveObservation({ projectId: 'p5', raw: cyclic }));
  await assert.rejects(() => Bridge.saveObservation({ projectId: 'p5', raw: { date: new Date() } }), /مرجع ملف/);
});
