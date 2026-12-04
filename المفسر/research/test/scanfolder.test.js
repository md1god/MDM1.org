'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');

test('kb.scanFolder: add + modify reindexed only, delete removed, unchanged skipped', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-scan-'));
  try {
    fs.mkdirSync(path.join(root, 'Quran')); fs.writeFileSync(path.join(root, 'Quran', 'q.txt'), 'الحمد لله', 'utf8'); fs.writeFileSync(path.join(root, 'n.md'), '# x\n\nالرحمة', 'utf8');
    const store = new Store.Store(new Store.MemoryBackend()); const kb = new KB(store, Embed.createEmbedder({ type: 'builtin' })); const pid = 'p';
    const fsx = {
      async list(dir) { const abs = path.join(root, dir || ''); return fs.readdirSync(abs, { withFileTypes: true }).map(e => ({ name: e.name, kind: e.isDirectory() ? 'directory' : 'file', path: dir ? dir + '/' + e.name : e.name, symlink: e.isSymbolicLink() })); },
      async readBytes(p) { return new Uint8Array(fs.readFileSync(path.join(root, p))); }
    };
    let r = await kb.scanFolder(fsx, pid, ''); assert.ok(r.total >= 2); assert.equal(r.removed, 0); const c1 = r.changed;
    r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.changed, 0);                 // nothing changed
    // add
    fs.writeFileSync(path.join(root, 'new.txt'), 'نص جديد فريد', 'utf8'); r = await kb.scanFolder(fsx, pid, ''); assert.ok(r.changed >= 1);
    assert.ok((await kb.search(pid, 'فريد', { mode: 'keyword' })).length >= 1);
    // modify
    fs.writeFileSync(path.join(root, 'n.md'), '# x\n\nالرحمة والعدل', 'utf8'); r = await kb.scanFolder(fsx, pid, ''); assert.ok(r.changed >= 1); assert.ok((await kb.search(pid, 'العدل', { mode: 'keyword' })).length >= 1);
    // delete
    fs.rmSync(path.join(root, 'new.txt')); r = await kb.scanFolder(fsx, pid, ''); assert.ok(r.removed >= 1); assert.equal((await kb.search(pid, 'فريد', { mode: 'keyword' })).length, 0);
    assert.ok(c1 >= 1);
  } finally { try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {} }
});
