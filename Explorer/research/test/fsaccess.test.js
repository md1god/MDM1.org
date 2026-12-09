'use strict';
const test = require('node:test');
const assert = require('node:assert');
const FS = require('../fsaccess.js');

test('HandleFS.list falls back to an async entries() iterator (no for-await TypeError)', async () => {
  const dir = {
    name: 'root',
    entries: async function* () {
      yield ['b.txt', { kind: 'file' }];
      yield ['Sub', { kind: 'directory' }];
      yield ['node_modules', { kind: 'directory' }];
    }
  };
  const fsx = new FS.HandleFS(dir);
  const rows = await fsx.list('');
  assert.deepEqual(rows.map(r => r.name), ['Sub', 'b.txt'].sort((a, b) => a.localeCompare(b)));
  assert.ok(rows.some(r => r.name === 'b.txt' && r.kind === 'file'));
  assert.ok(!rows.some(r => r.name === 'node_modules'), 'skip dirs are ignored');
});

test('HandleFS.list uses dir.values() when available', async () => {
  const dir = {
    name: 'root',
    values: async function* () { yield { name: 'a.txt', kind: 'file' }; }
  };
  const rows = await new FS.HandleFS(dir).list('');
  assert.deepEqual(rows.map(r => r.name), ['a.txt']);
});

test('HandleFS.readBytes refuses files over the read cap without reading them', async () => {
  assert.equal(FS.MAX_READ_BYTES, 64 * 1024 * 1024);
  let readAttempted = false;
  const dir = {
    name: 'root',
    getFileHandle: async () => ({
      getFile: async () => ({
        size: FS.MAX_READ_BYTES + 1,
        arrayBuffer: async () => { readAttempted = true; return new ArrayBuffer(0); }
      })
    })
  };
  const fsx = new FS.HandleFS(dir);
  await assert.rejects(() => fsx.readBytes('big.txt'), (e) => e.code === 'TOO_LARGE' && /كبير جداً/.test(e.message));
  assert.equal(readAttempted, false, 'oversized file must be refused before arrayBuffer()');
});

test('BridgeFS refuses to send its token to a non-loopback host', async () => {
  for (const host of ['https://evil.example', 'http://127.0.0.1.evil.example:8787', 'http://127.evil.example:8787', 'http://localhost.evil.example:8787', 'http://0.0.0.0:8787']) {
    const bridge = new FS.BridgeFS(host, 'secret-token', 'root0');
    await assert.rejects(() => bridge.list(''), (e) => e.code === 'BRIDGE_NOT_LOCAL', host);
    await assert.rejects(() => bridge.readBytes('a.txt'), (e) => e.code === 'BRIDGE_NOT_LOCAL', host);
  }
  // A closed loopback port still proves the token was allowed to leave for a local address only.
  const local = new FS.BridgeFS('http://127.0.0.1:9', 'secret-token', 'root0');
  await assert.rejects(() => local.list(''), (e) => e.code !== 'BRIDGE_NOT_LOCAL');
});

test('BridgeFS.remove refuses root and requires explicit confirmation', async () => {
  const bridge = new FS.BridgeFS('http://127.0.0.1:8787', 'tok', 'root0');
  await assert.rejects(() => bridge.remove('a.txt'), (e) => e.code === 'CONFIRM_REQUIRED');
  await assert.rejects(() => bridge.remove('', { confirm: true, recursive: true }), (e) => e.code === 'PATH_ROOT');
  assert.throws(() => bridge.remove('/', { confirm: true, recursive: true }), (e) => e.code === 'PATH_ABSOLUTE' || e.code === 'PATH_ROOT');
});
