'use strict';
/* The synced blob is gzip'd before encryption: the live relay refused the real
   Office state with "blob too large" (6 MiB limit). Old payloads must still open. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
const start = core.indexOf('function bytesToB64u');
const end = core.indexOf('function syncableState');
assert.ok(start > 0 && end > start, 'sync crypto block found');
const body = core.slice(start, end) + '\nthis.encryptState = encryptState; this.decryptState = decryptState; this.syncKey = syncKey;';

const ctx = {
  secret: () => 'correct horse battery staple',
  SYNC_SALT: new TextEncoder().encode('mdm1-office-sync-v1'),
  crypto: globalThis.crypto,
  btoa, atob, Blob, Response, TextEncoder, TextDecoder,
  CompressionStream, DecompressionStream,
  b64urlToBytes: (s) => new Uint8Array(Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
  safeJson: (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } },
};
vm.createContext(ctx);
vm.runInContext(body, ctx);

test('state round-trips through gzip + AES-GCM and is much smaller', async () => {
  const state = { tasks: [], notes: 'ملاحظة '.repeat(200), rows: Array.from({ length: 4000 }, (_, i) => ({ id: 'row-' + i, status: 'done', title: 'عنصر متكرر ' + (i % 10) })) };
  const plainSize = JSON.stringify(state).length;
  const payload = await ctx.encryptState(state);
  assert.match(payload, /\.gz$/);
  assert.ok(payload.length < plainSize / 4, `compressed ${payload.length} vs plain ${plainSize}`);
  const back = await ctx.decryptState(payload);
  assert.deepEqual(back, state);
});

test('a legacy payload without .gz still decrypts', async () => {
  const state = { hello: 'world', n: 3 };
  const key = await ctx.syncKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(state)));
  const bytesToB64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const legacy = bytesToB64u(iv) + '.' + bytesToB64u(cipher);
  assert.deepEqual(await ctx.decryptState(legacy), state);
});

test('a wrong secret or a tampered payload returns null, never throws', async () => {
  const payload = await ctx.encryptState({ a: 1 });
  const parts = payload.split('.');
  const tampered = parts[0] + '.' + parts[1].slice(0, -4) + 'AAAA.gz';
  assert.equal(await ctx.decryptState(tampered), null);
  assert.equal(await ctx.decryptState('garbage'), null);
  assert.equal(await ctx.decryptState(''), null);
});
