'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
const start = source.indexOf('  function b64(buf) {');
const end = source.indexOf('  /* ── exports / knowledge', start);
assert.ok(start >= 0 && end > start, 'snapshot implementation boundaries must exist');
const snapshotSource = source.slice(start, end);

function loadSnapshotDomain() {
  const store = {};
  let sequence = 0;
  const ctx = {
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    Promise,
    Date,
    JSON,
    Math,
    Error,
    Blob,
    URL,
    btoa: value => Buffer.from(value, 'binary').toString('base64'),
    atob: value => Buffer.from(value, 'base64').toString('binary'),
    console: { warn() {}, error() {}, log() {} },
    document: { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } },
    state: {
      business: 'baseline-state',
      secretVault: { snapshotSecret: 'must-not-replace-live-vault' },
      snapshots: [],
      exportContents: {},
      exports: []
    },
    LS_SNAPS: 'office_snapshots',
    readLS(key, fallback) {
      if (!(key in store)) return fallback;
      try { return JSON.parse(store[key]); } catch (_) { return fallback; }
    },
    writeLS(key, value) {
      store[key] = JSON.stringify(value);
      return true;
    },
    clone(value) { return JSON.parse(JSON.stringify(value)); },
    nowIso() { return new Date().toISOString(); },
    uuid() { sequence += 1; return '00000000-0000-4000-8000-' + String(sequence).padStart(12, '0'); },
    initialState() { return { business: 'default', secretVault: null, snapshots: [], exportContents: {}, exports: [] }; },
    saveState() {},
    saveNow() {},
    dispatchVaultChange() {},
    logAudit() {},
    num(value, fallback) { const n = Number(value); return Number.isFinite(n) ? n : fallback; },
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(snapshotSource, ctx, { filename: 'office/standalone-domain.part.js#snapshots' });
  return { ctx, store };
}

test('encrypted snapshots round-trip and reject an incorrect passphrase', async () => {
  const { ctx } = loadSnapshotDomain();
  const record = await ctx.createSnapshot('baseline', 'correct-passphrase');
  assert.equal(record.alg, 'AES-256-GCM');
  assert.ok(record.salt, 'new snapshots must use a per-snapshot salt');
  assert.equal(record.version, '2.1.0');
  const plain = await ctx.decryptSnapshotRecord(record, 'correct-passphrase');
  const payload = JSON.parse(new TextDecoder().decode(plain));
  assert.equal(payload.business, 'baseline-state');
  assert.equal(payload.snapshots, undefined, 'snapshot history must not recursively embed itself');
  await assert.rejects(ctx.decryptSnapshotRecord(record, 'wrong-passphrase'));
});

test('a failed import never writes or replaces the existing snapshot store', async () => {
  const { ctx, store } = loadSnapshotDomain();
  const record = await ctx.createSnapshot('valid', 'correct-passphrase');
  const before = store.office_snapshots;
  await assert.rejects(ctx.importSnapshot(record, 'wrong-passphrase'), /فشل التحقق/);
  assert.equal(store.office_snapshots, before);
});

test('restore creates a rollback point and preserves the currently unlocked secret vault', async () => {
  const { ctx, store } = loadSnapshotDomain();
  const record = await ctx.createSnapshot('before-change', 'correct-passphrase');
  ctx.state.business = 'changed-after-snapshot';
  ctx.state.secretVault = { liveKey: 'keep-current-vault' };
  const result = await ctx.restoreSnapshot(record.id, 'correct-passphrase');
  assert.equal(result.restoredCount, 1);
  assert.equal(ctx.state.business, 'baseline-state');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.state.secretVault)), { liveKey: 'keep-current-vault' });
  assert.ok(JSON.parse(store.office_snapshots).some(item => item.id === result.rollbackId), 'rollback snapshot must be stored before restore');
});

test('legacy fixed-salt 120k snapshots remain decryptable', async () => {
  const { ctx } = loadSnapshotDomain();
  const key = await ctx.deriveKey('legacy-passphrase', null, 120000);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const payload = JSON.stringify({ business: 'legacy-state', __snapshot: { version: '1.0.0' } });
  const cipher = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(payload));
  const record = {
    id: 'snap-legacy',
    alg: 'AES-256-GCM',
    iv: Buffer.from(iv).toString('base64'),
    data: Buffer.from(cipher).toString('base64'),
    salt: null
  };
  const plain = await ctx.decryptSnapshotRecord(record, 'legacy-passphrase');
  assert.equal(JSON.parse(new TextDecoder().decode(plain)).business, 'legacy-state');
});
