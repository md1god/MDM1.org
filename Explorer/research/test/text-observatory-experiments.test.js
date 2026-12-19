'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const Registry = require('../text-observatory-experiments.js');
const ExperimentUI = require('../text-observatory-experiment-ui.js');

const base = {
  corpusId: 'fixture-corpus',
  corpusVersion: 'fixture-v1',
  corpusSnapshot: { surahs: [{ number: 1, ayahs: [{ number: 1, text: 'alpha beta' }] }] },
  appVersion: 'test-build',
  createdAt: '2026-12-19T12:00:00.000Z',
  plan: {
    engineId: 'fixed-margin-switch',
    engineVersion: '1.0.0',
    testId: 'term-pair-association',
    hypothesis: 'اختبار اقتران مفردتين',
    nullHypothesis: 'لا يزيد التشارك على المتوقع',
    alternativeHypothesis: 'يزيد التشارك على المتوقع',
    parameters: { permutations: 999, burnIn: 1000 },
    seed: 17,
    repetitions: 999,
    selection: { terms: ['alpha', 'beta'], minLength: 2 },
    normalization: { form: 'NFC', caseFold: true },
    multiplicity: { method: 'Benjamini-Hochberg', family: 'all-selected-pairs' },
    unitOfAnalysis: 'ayah-term-presence'
  },
  result: { observed: 1, pValue: 0.02, qValue: 0.02 }
};

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] || null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

test('canonical serialization ignores object insertion order', () => {
  assert.equal(Registry.canonical({ b: 2, a: 1 }), Registry.canonical({ a: 1, b: 2 }));
  assert.notEqual(Registry.canonical([1, 2]), Registry.canonical([2, 1]));
});

test('record fingerprints are deterministic and cover corpus, plan and result', async () => {
  const a = await Registry.createRecord(base, webcrypto);
  const b = await Registry.createRecord(base, webcrypto);
  assert.equal(a.id, b.id);
  assert.equal(a.recordFingerprint, b.recordFingerprint);
  assert.equal((await Registry.validateRecord(a, webcrypto)).valid, true);
  assert.equal((await Registry.verifyCorpus(a, base.corpusSnapshot, webcrypto)).matches, true);
});

test('corpus, engine version, parameters and results alter the corresponding fingerprints', async () => {
  const original = await Registry.createRecord(base, webcrypto);
  const changedCorpusSnapshot = { surahs: [] };
  const changedCorpus = await Registry.createRecord({ ...base, corpusSnapshot: changedCorpusSnapshot }, webcrypto);
  const changedEngine = await Registry.createRecord({ ...base, plan: { ...base.plan, engineVersion: '1.0.1' } }, webcrypto);
  const changedParameters = await Registry.createRecord({ ...base, plan: { ...base.plan, parameters: { permutations: 1999 } } }, webcrypto);
  const changedResult = await Registry.createRecord({ ...base, result: { observed: 2, pValue: 0.01, qValue: 0.02 } }, webcrypto);
  assert.notEqual(original.corpus.fingerprint, changedCorpus.corpus.fingerprint);
  assert.notEqual(original.planFingerprint, changedEngine.planFingerprint);
  assert.notEqual(original.planFingerprint, changedParameters.planFingerprint);
  assert.notEqual(original.resultFingerprint, changedResult.resultFingerprint);
  assert.equal((await Registry.verifyCorpus(original, changedCorpusSnapshot, webcrypto)).matches, false);
});

test('tampered plan or result is rejected during validation', async () => {
  const record = await Registry.createRecord(base, webcrypto);
  const badPlan = { ...record, plan: { ...record.plan, seed: 99 } };
  const badResult = { ...record, result: { ...record.result, pValue: 0.9 } };
  assert.equal((await Registry.validateRecord(badPlan, webcrypto)).reason, 'plan_fingerprint_mismatch');
  assert.equal((await Registry.validateRecord(badResult, webcrypto)).reason, 'result_fingerprint_mismatch');
});

test('export and import preserve the complete verified record', async () => {
  const record = await Registry.createRecord(base, webcrypto);
  const imported = await Registry.importRecord(Registry.serialize(record), webcrypto);
  assert.deepEqual(imported, record);
});

test('comparison distinguishes replay-compatible setup from changed setup', async () => {
  const first = await Registry.createRecord(base, webcrypto);
  const samePlanNewResult = await Registry.createRecord({ ...base, result: { observed: 1, pValue: 0.03, qValue: 0.03 }, createdAt: '2026-12-19T12:05:00.000Z' }, webcrypto);
  const changed = await Registry.createRecord({ ...base, plan: { ...base.plan, seed: 18 } }, webcrypto);
  assert.equal(Registry.compareRecords(first, samePlanNewResult).replayCompatible, true);
  assert.equal(Registry.compareRecords(first, samePlanNewResult).resultChanged, true);
  assert.equal(Registry.compareRecords(first, changed).replayCompatible, false);
  assert.ok(Registry.compareRecords(first, changed).differences.some(item => item.field === 'planFingerprint'));
});

test('replay verifies the source corpus and creates a linked immutable child record', async () => {
  const original = await Registry.createRecord(base, webcrypto);
  const replayed = await ExperimentUI.replay(Registry, original, base.corpusSnapshot,
    async plan => ({ ...original.result, pValue: plan.seed === 17 ? 0.03 : 0.9 }),
    { appVersion: 'test-build' }, webcrypto);
  assert.equal(replayed.parentRecordId, original.id);
  assert.equal(replayed.planFingerprint, original.planFingerprint);
  assert.equal(Registry.compareRecords(original, replayed).replayCompatible, true);
  assert.equal(Registry.compareRecords(original, replayed).resultChanged, true);
  assert.equal((await Registry.validateRecord(replayed, webcrypto)).valid, true);
});

test('replay refuses a different corpus before invoking the executor', async () => {
  const original = await Registry.createRecord(base, webcrypto);
  let called = false;
  await assert.rejects(() => ExperimentUI.replay(Registry, original, { surahs: [] }, async () => {
    called = true; return original.result;
  }, { appVersion: 'test-build' }, webcrypto), /corpus fingerprint mismatch/);
  assert.equal(called, false);
});

test('replay refuses a tampered record before invoking the executor', async () => {
  const original = await Registry.createRecord(base, webcrypto);
  const tampered = { ...original, result: { observed: 99 } };
  let called = false;
  await assert.rejects(() => ExperimentUI.replay(Registry, tampered, base.corpusSnapshot, async () => {
    called = true; return original.result;
  }, { appVersion: 'test-build' }, webcrypto), /result_fingerprint_mismatch/);
  assert.equal(called, false);
});

test('local store saves records immutably and refuses overwrites', async () => {
  const storage = memoryStorage();
  const store = Registry.createStore(storage);
  const record = await Registry.createRecord(base, webcrypto);
  assert.equal(await store.save(record, webcrypto), record.id);
  assert.deepEqual(await store.get(record.id, webcrypto), record);
  await assert.rejects(() => store.save(record, webcrypto), /immutable/);
  assert.equal(store.list().length, 1);
});

test('import into local store validates integrity and refuses an existing record id', async () => {
  const store = Registry.createStore(memoryStorage());
  const record = await Registry.createRecord(base, webcrypto);
  assert.equal(await store.import(Registry.serialize(record), webcrypto), record.id);
  await assert.rejects(() => store.import(Registry.serialize(record), webcrypto), /immutable/);
  const altered = JSON.parse(Registry.serialize(record));
  altered.result.pValue = 0.99;
  await assert.rejects(() => store.import(JSON.stringify(altered), webcrypto), /rejected/);
});

test('new records can link to a parent without replacing the earlier record', async () => {
  const first = await Registry.createRecord(base, webcrypto);
  const second = await Registry.createRecord({ ...base, parentRecordId: first.id,
    createdAt: '2026-12-19T12:10:00.000Z', plan: { ...base.plan, seed: 18 } }, webcrypto);
  assert.equal(second.parentRecordId, first.id);
  assert.notEqual(second.id, first.id);
});

test('non-finite values are rejected before fingerprinting', async () => {
  await assert.rejects(() => Registry.createRecord({ ...base, result: { pValue: NaN } }, webcrypto), /Non-finite/);
});
