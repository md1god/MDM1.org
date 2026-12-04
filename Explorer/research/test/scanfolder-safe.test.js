'use strict';
/* Phase-1 safety: scanFolder NEVER deletes on partial error; distinguishes failure kinds; safe scope. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');

function freshKB() { const s = new Store.Store(new Store.MemoryBackend()); return { store: s, kb: new KB(s, Embed.createEmbedder({ type: 'builtin' })) }; }
const enc = s => new TextEncoder().encode(s);

function realFs(root) {
  return {
    async list(dir) { const a = path.join(root, dir || ''); return fs.readdirSync(a, { withFileTypes: true }).map(e => ({ name: e.name, kind: e.isDirectory() ? 'directory' : 'file', path: (dir ? dir + '/' : '') + e.name, symlink: e.isSymbolicLink() })); },
    async readBytes(p) { return new Uint8Array(fs.readFileSync(path.join(root, p))); }
  };
}
function withHooks(base, hooks) { return Object.assign(Object.create(base), { async list(d) { if (hooks.listFail && hooks.listFail.has(norm(d))) throw hooks.listErr || new Error('permission denied'); return base.list(d); }, async readBytes(p) { if (hooks.bridgeDown) throw Object.assign(new Error('fetch failed'), { code: 'BRIDGE_DOWN' }); if (hooks.readFail && hooks.readFail.has(p)) throw new Error('read error'); return base.readBytes(p); } }); }
function norm(p) { return String(p || '').replace(/\\/g, '/'); }

async function seedProject(root, kb, pid) {
  fs.mkdirSync(path.join(root, 'Sub'), { recursive: true });
  fs.writeFileSync(path.join(root, 'root.md'), 'root doc', 'utf8');
  fs.writeFileSync(path.join(root, 'Sub', 'a.txt'), 'sub doc a', 'utf8');
  fs.writeFileSync(path.join(root, 'Sub', 'b.txt'), 'sub doc b', 'utf8');
  await kb.scanFolder(realFs(root), pid, '');                     // initial full scan
}

test('1. fail listing subdir -> old docs in subdir NOT removed; scan not ok', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const before = (await kb.listDocs(pid)).length; assert.ok(before >= 3);
    const fsx = withHooks(realFs(root), { listFail: new Set(['Sub']) });
    const r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.ok, false); assert.ok(r.errors.length >= 1); assert.equal(r.errors[0].kind, 'permission-denied');
    const docs = await kb.listDocs(pid); assert.ok(docs.some(d => d.sourcePath === 'Sub/a.txt')); assert.ok(docs.some(d => d.sourcePath === 'Sub/b.txt')); assert.equal(r.removed, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('2. fail reading a file -> old doc NOT removed; failed recorded', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const fsx = withHooks(realFs(root), { readFail: new Set(['Sub/a.txt']) });
    const r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.ok, false); assert.ok(r.failed.some(f => f.path === 'Sub/a.txt' && f.kind === 'read-error'));
    assert.ok((await kb.listDocs(pid)).some(d => d.sourcePath === 'Sub/a.txt')); assert.equal(r.removed, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('3. bridge down during indexing -> knowledge base NOT wiped', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const before = await kb.listDocs(pid); const chunksBefore = await kb.listChunks(pid);
    const fsx = withHooks(realFs(root), { bridgeDown: true });
    const r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.ok, false); assert.ok(r.failed.length + r.errors.length >= 1);
    assert.equal((await kb.listDocs(pid)).length, before.length); assert.equal((await kb.listChunks(pid)).length, chunksBefore.length); assert.equal(r.removed, 0);
    // classify bridge-down
    assert.ok(r.failed.some(f => f.kind === 'bridge-down') || r.errors.some(e => e.kind === 'bridge-down'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('4. permission lost -> no data deleted; kind permission-denied', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const n = (await kb.listDocs(pid)).length; const fsx = withHooks(realFs(root), { listFail: new Set(['']), listErr: Object.assign(new Error('EACCES permission denied'), { code: 'PERMISSION_DENIED' }) });
    const r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.ok, false); assert.equal((await kb.listDocs(pid)).length, n); assert.equal(r.removed, 0); assert.ok(r.errors.some(e => e.kind === 'permission-denied'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('5. real delete file -> chunks removed after successful scan', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); fs.rmSync(path.join(root, 'Sub', 'a.txt')); const r = await kb.scanFolder(realFs(root), pid, ''); assert.equal(r.ok, true); assert.ok(r.removed >= 1); assert.ok(!(await kb.listDocs(pid)).some(d => d.sourcePath === 'Sub/a.txt')); assert.ok(!(await kb.listChunks(pid)).some(c => c.sourcePath === 'Sub/a.txt' || (c.file === 'a.txt' && !c.docId.includes('b')))); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('6. real delete folder -> all its files removed after successful scan', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); fs.rmSync(path.join(root, 'Sub'), { recursive: true, force: true }); const r = await kb.scanFolder(realFs(root), pid, ''); assert.equal(r.ok, true); assert.ok(r.removed >= 2); assert.ok(!(await kb.listDocs(pid)).some(d => (d.sourcePath || '').startsWith('Sub/'))); assert.ok((await kb.listDocs(pid)).some(d => d.sourcePath === 'root.md')); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('7. root scan (rel=\'\') finds root files + subdirs', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const docs = await kb.listDocs(pid); assert.ok(docs.some(d => d.sourcePath === 'root.md')); assert.ok(docs.some(d => d.sourcePath === 'Sub/a.txt')); assert.ok(docs.some(d => d.sourcePath === 'Sub/b.txt')); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('8. subdir scan does NOT affect rest of project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); fs.rmSync(path.join(root, 'Sub', 'a.txt')); const r = await kb.scanFolder(realFs(root), pid, 'Sub'); assert.equal(r.ok, true); assert.ok(!(await kb.listDocs(pid)).some(d => d.sourcePath === 'Sub/a.txt')); assert.ok((await kb.listDocs(pid)).some(d => d.sourcePath === 'root.md')); assert.ok((await kb.listDocs(pid)).some(d => d.sourcePath === 'Sub/b.txt')); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('9. rescan no changes -> no reindex', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const r = await kb.scanFolder(realFs(root), pid, ''); assert.equal(r.ok, true); assert.equal(r.changed, 0); assert.ok(r.unchanged >= 3); assert.equal(r.removed, 0); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('10. partial failure -> unverified docs unchanged; scan not ok; no removal', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb } = freshKB(); const pid = 'p';
  try { await seedProject(root, kb, pid); const before = await kb.listDocs(pid); const fsx = withHooks(realFs(root), { readFail: new Set(['root.md']) }); const r = await kb.scanFolder(fsx, pid, ''); assert.equal(r.ok, false); assert.equal(r.removed, 0); const after = await kb.listDocs(pid); assert.equal(after.length, before.length); assert.ok(after.every(a => before.some(b => b.id === a.id))); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('scan result recorded in project timeline', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-')); const { kb, store } = freshKB(); const pid = 'p';
  try { await store.put('projects', { id: pid, name: 'p', timeline: [] }); await seedProject(root, kb, pid); const proj = await store.get('projects', pid); assert.ok(proj.timeline.some(x => x.type === 'scan.result')); const last = proj.timeline.filter(x => x.type === 'scan.result').slice(-1)[0]; assert.ok('ok' in last.data && 'removed' in last.data); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
