'use strict';
/* Phase-2: automatic safe synchronization. */
const test = require('node:test'); const assert = require('node:assert');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');
const AutoSync = require('../autosync.js').create;

function freshKB() { const s = new Store.Store(new Store.MemoryBackend()); return { store: s, kb: new KB(s, Embed.createEmbedder({ type: 'builtin' })) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(pred, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await pred()) return true;
    await sleep(20);
  }
  return await pred();
}

function memfs(initial) {
  const files = Object.assign({}, initial); const changes = []; let seq = 0;
  return {
    files, changes, connected: true, seqGet() { return seq; },
    async list(dir) {
      if (!this.connected) throw new Error('fetch failed');
      const base = dir ? dir.replace(/\/+$/, '') + '/' : ''; const seen = {}; const out = [];
      for (const p of Object.keys(files)) { if (!p.startsWith(base)) continue; const rest = p.slice(base.length); if (!rest) continue; const seg = rest.split('/')[0]; const kind = rest.includes('/') ? 'directory' : 'file'; const k = seg + '|' + kind; if (seen[k]) continue; seen[k] = 1; out.push({ name: seg, kind, path: base + seg, symlink: false }); }
      return out;
    },
    async readBytes(p) { if (!this.connected) throw Object.assign(new Error('ECONNREFUSED fetch failed'), { code: 'BRIDGE_DOWN' }); if (!(p in files)) throw Object.assign(new Error('not found'), { code: 'NOT_FOUND' }); return new Uint8Array(Buffer.from(files[p], 'utf8')); },
    async changes(since) { if (!this.connected) throw new Error('fetch failed'); return { changes: changes.filter(c => c.seq > (since || 0)), seq }; },
    add(p, c) { files[p] = c; changes.push({ seq: ++seq, event: 'rename', name: p }); },
    modify(p, c) { files[p] = c; changes.push({ seq: ++seq, event: 'change', name: p }); },
    del(p) { delete files[p]; changes.push({ seq: ++seq, event: 'rename', name: p }); },
    rename(from, to) { files[to] = files[from]; delete files[from]; changes.push({ seq: ++seq, event: 'rename', name: from }); changes.push({ seq: ++seq, event: 'rename', name: to }); },
    setConnected(v) { this.connected = v; }
  };
}

test('BridgeFS.changes wired; honest mode; manual sync', async () => {
  const { kb } = freshKB(); const fsx = memfs({ 'a.txt': 'hello', 'Sub/b.txt': 'world' });
  const sync = AutoSync(fsx, kb, 'p', { pollMs: 50 }); sync.start(); await sleep(120); await sync.syncNow(); await sleep(50); sync.stop();
  assert.ok(['watch+poll', 'periodic-rescan+manual'].includes(sync.mode));
  assert.ok((await kb.listDocs('p')).length >= 2);
  assert.equal(sync.getState().active, false);
});

test('add + modify + delete + rename + sequential changes; no duplicate reindex; safe', async () => {
  const { kb } = freshKB(); const fsx = memfs({ 'a.txt': 'one', 'Sub/b.txt': 'two' });
  const sync = AutoSync(fsx, kb, 'p', { debounceMs: 20, pollMs: 30 }); sync.start(); await sleep(120);
  const base = (await kb.listDocs('p')).length;
  // add
  fsx.add('c.txt', 'three');
  assert.ok(await waitFor(async () => (await kb.listDocs('p')).some(d => d.sourcePath === 'c.txt')), 'added file must be indexed');
  // modify
  fsx.modify('a.txt', 'one CHANGED');
  assert.ok(await waitFor(async () => { const a = (await kb.listDocs('p')).find(d => d.sourcePath === 'a.txt'); return !!a && (await kb.listChunks('p')).some(c => c.docId === a.id && c.text.includes('CHANGED')); }), 'modified file must be reindexed');
  // no duplicate
  const n = (await kb.listDocs('p')).length; await sleep(120); assert.equal((await kb.listDocs('p')).length, n);
  // rename
  fsx.rename('c.txt', 'renamed.txt');
  assert.ok(await waitFor(async () => { const docs = await kb.listDocs('p'); return docs.some(d => d.sourcePath === 'renamed.txt') && !docs.some(d => d.sourcePath === 'c.txt'); }), 'rename must move the document');
  // delete
  fsx.del('renamed.txt');
  assert.ok(await waitFor(async () => !(await kb.listDocs('p')).some(d => d.sourcePath === 'renamed.txt')), 'deleted file must be removed');
  // sequential rapid changes collapse
  fsx.add('x.txt', '1'); fsx.modify('x.txt', '2'); fsx.modify('x.txt', '3');
  assert.ok(await waitFor(async () => { const x = (await kb.listDocs('p')).find(d => d.sourcePath === 'x.txt'); return !!x && (await kb.listChunks('p')).some(c => c.docId === x.id && c.text.includes('3')); }), 'rapid changes must collapse to the final content');
  sync.stop();
});

test('bridge down -> no delete; reconnect recovers safely; status shown', async () => {
  const { kb } = freshKB(); const fsx = memfs({ 'a.txt': 'one', 'b.txt': 'two' });
  const sync = AutoSync(fsx, kb, 'p', { debounceMs: 20, pollMs: 30 }); sync.start(); await sleep(120); const before = (await kb.listDocs('p')).length;
  fsx.setConnected(false); await sleep(120); assert.equal((await kb.listDocs('p')).length, before);            // not wiped
  assert.notEqual(sync.getState().status, 'ok', 'bridge down must not be reported as a successful sync');
  // reconnect
  fsx.setConnected(true); fsx.add('c.txt', 'three');
  assert.ok(await waitFor(async () => (await kb.listDocs('p')).some(d => d.sourcePath === 'c.txt')));
  sync.stop();
});

test('no mixing between projects', async () => {
  const { kb } = freshKB(); const fs1 = memfs({ 'a.txt': 'project one' }); const fs2 = memfs({ 'a.txt': 'project two' });
  const s1 = AutoSync(fs1, kb, 'P1', { debounceMs: 10, pollMs: 1000 }); const s2 = AutoSync(fs2, kb, 'P2', { debounceMs: 10, pollMs: 1000 });
  s1.start(); s2.start(); await sleep(120); s1.stop(); s2.stop();
  assert.ok((await kb.listDocs('P1')).every(d => d.projectId === 'P1')); assert.ok((await kb.listDocs('P2')).every(d => d.projectId === 'P2'));
  const p1chunks = await kb.listChunks('P1'); assert.ok((await kb.listDocs('P1')).some(d => p1chunks.some(c => c.docId === d.id && c.text.includes('one'))));
  assert.ok(!(await kb.listChunks('P1')).some(c => String(c.text || '').includes('project two')), 'no chunk of another project leaks into P1');
});

test('restarting during an in-flight scan never runs two scans concurrently', async () => {
  let running = 0, maxRunning = 0;
  const fsx = { list: async () => [], changes: async () => ({ changes: [], seq: 0 }) };
  const kb = { scanFolder: async () => { running++; maxRunning = Math.max(maxRunning, running); await sleep(150); running--; return { ok: true, changed: 0, unchanged: 0, removed: 0, processed: 0, ignored: 0, failed: [], errors: [] }; } };
  const sync = AutoSync(fsx, kb, 'p', { debounceMs: 5, pollMs: 1000 });
  sync.start(); await sleep(20); sync.stop(); sync.start(); await sleep(400); sync.stop();
  assert.equal(maxRunning, 1, 'stop()+start() must not overlap the previous scan');
});

test('stop halts watching', async () => {
  const { kb } = freshKB(); const fsx = memfs({ 'a.txt': 'x' }); const sync = AutoSync(fsx, kb, 'p', { debounceMs: 10, pollMs: 20 }); sync.start(); await sleep(80); sync.stop(); const n = (await kb.listDocs('p')).length; fsx.add('late.txt', 'late'); await sleep(80); assert.equal((await kb.listDocs('p')).length, n);
});
