'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Runtime = require('../nova-runtime-client.js');

// Receipt produced by the NOVA reference implementation: x=40, y=2 -> sum 42.
const RECEIPT = JSON.stringify({
  format: 'nova.receipt/0.1', graph: 'main', inputs: { x: 40, y: 2 }, result: { sum: 42 },
  backends: ['interpreter', 'python'],
  module: { format: 'nova.graph/0.1', module: 'inputs_demo', graphs: [{ name: 'main', outputs: { sum: 's.value' }, nodes: [
    { id: 'x', op: 'core.input', version: 1, inputs: {}, outputs: { value: 'i32' }, attributes: {} },
    { id: 'y', op: 'core.input', version: 1, inputs: {}, outputs: { value: 'i32' }, attributes: {} },
    { id: 's', op: 'core.i32.add.checked', version: 1, inputs: { left: 'x.value', right: 'y.value' }, outputs: { value: 'i32' }, attributes: {} }
  ] }] },
  digests: {}
});

async function withDigests(text) {
  const mod = await import('../nova-verify.mjs');
  const r = JSON.parse(text);
  r.digests = {
    module: await mod.sha256Hex(mod.canonical(r.module)),
    inputs: await mod.sha256Hex(mod.canonical(r.inputs)),
    result: await mod.sha256Hex(mod.canonical(r.result))
  };
  return r;
}

test('verifies a valid receipt in-process (no network)', async () => {
  const receipt = await withDigests(RECEIPT);
  const out = await Runtime.verify(JSON.stringify(receipt));
  assert.equal(out.status, 'verified');
});

test('rejects a tampered result even when its digest is recomputed', async () => {
  const receipt = await withDigests(RECEIPT);
  receipt.result.sum = 43;
  const forged = await withDigests(JSON.stringify(receipt));
  assert.equal((await Runtime.verify(JSON.stringify(forged))).status, 'failed');
});

test('floats are unsupported, never verified', async () => {
  const out = await Runtime.verify(RECEIPT.replace('"x":40', '"x":40.0'));
  assert.equal(out.status, 'unsupported');
});

test('rejects empty or oversized input before verifying', async () => {
  await assert.rejects(Runtime.verify(''), /مطلوب/);
  await assert.rejects(Runtime.verify('x'.repeat(1500001)), /الحد/);
});

test('verifyAndSave stores a record and never marks it as evidence-verified', async () => {
  const receipt = await withDigests(RECEIPT);
  const saved = [];
  const bridge = { save: async (record) => { saved.push(record); return { id: 'r1', evidenceLevel: 'raw-or-unverified' }; } };
  const res = await Runtime.verifyAndSave({ receiptText: JSON.stringify(receipt), bridge });
  assert.equal(res.outcome.status, 'verified');
  assert.equal(saved[0].kind, 'nova-run');
  assert.equal(saved[0].status, 'verified');
  assert.equal(saved[0].metadata.claim, 'reproducible-only');
  await assert.rejects(Runtime.verifyAndSave({ receiptText: JSON.stringify(receipt) }), /جسر/);
});

test('no local HTTP bridge code remains', () => {
  assert.equal(typeof Runtime.health, 'undefined');
  assert.equal(typeof Runtime.run, 'undefined');
});
