'use strict';
/* End-to-end: real granted folder via secure bridge + per-project KB + incremental + delete + report saved locally. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawn } = require('child_process');
const Store = require('../store.js'); const { KB } = require('../kb.js'); const Embed = require('../embed.js');
const Projects = require('../projects.js').Projects; const Research = require('../research.js'); const Report = require('../report.js');
const { BridgeFS } = require('../fsaccess.js');

const BRIDGE = path.join(__dirname, '..', '..', 'bridge', 'mufassir-bridge.js');

test('real local folder: link -> index -> search -> modify reindex -> delete removes -> report saved locally', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-e2e-'));
  fs.mkdirSync(path.join(root, 'Quran')); fs.mkdirSync(path.join(root, 'Tafsir')); fs.mkdirSync(path.join(root, 'Reports'));
  fs.writeFileSync(path.join(root, 'Quran', 'quran.txt'), 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nالحمد لله رب العالمين', 'utf8');
  fs.writeFileSync(path.join(root, 'Tafsir', 'notes.md'), '# تفسير\n\nالرحمة أساس الدين.', 'utf8');
  const port = 24000 + Math.floor(Math.random() * 5000);
  const child = spawn(process.execPath, [BRIDGE, '--root', root, '--port', String(port), '--no-app'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let token = null; await new Promise(res => {
    const timer = setTimeout(res, 8000);
    const done = () => { clearTimeout(timer); res(); };
    child.stdout.on('data', d => { out += d; const m = out.match(/X-Mufassir-Token:\s*([a-f0-9]+)/); if (m && !token) { token = m[1]; done(); } });
    child.on('exit', done);
  });
  if (!token) throw new Error('bridge did not start: ' + out.slice(0, 800));
  try {
    const fsx = new BridgeFS(`http://127.0.0.1:${port}`, token, 'root0');
    // permission granted explicitly via bridge root
    assert.equal(await fsx.ensurePermission(), true);
    // project linked to local folder
    const store = new Store.Store(new Store.MemoryBackend()); const projects = new Projects(store);
    const project = await projects.create({ name: 'Quran Research', localPath: root, workspaceType: 'local' });
    const kb = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
    const pid = project.id;

    // index real folder contents via bridge
    let quranImportResult = null;
    async function scan(dir) { const entries = await fsx.list(dir); for (const e of entries) { if (e.symlink) continue; if (e.kind === 'directory') { await scan(e.path); continue; } if (!KB.INDEXABLE[ext(e.name)]) continue; const bytes = await fsx.readBytes(e.path); const result = await kb.indexDocument(pid, { name: e.name, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), sourceKey: e.path, path: e.path }); if (e.name === 'quran.txt') quranImportResult = result; } }
    await scan('');
    // Quran is handled by the dedicated Quran module; it is not added to the generic KB.
    assert.equal(quranImportResult.status, 'requires-quran-import');
    assert.equal(quranImportResult.doc, undefined);
    let docs = await kb.listDocs(pid); assert.equal(docs.length, 1); assert.ok((await kb.listChunks(pid)).length >= 1);
    assert.ok(docs.some(d => d.name === 'notes.md'));
    assert.ok(!docs.some(d => d.name === 'quran.txt'));
    assert.equal((await kb.listChunks(pid)).filter(c => c.file === 'quran.txt').length, 0);
    const noteDoc = docs.find(d => d.name === 'notes.md'); assert.ok(noteDoc);
    const noteDocId = noteDoc.id;

    // search
    const hits = await kb.search(pid, 'الرحمة', { mode: 'hybrid', k: 5 }); assert.ok(hits.length >= 1);

    // research + report saved LOCALLY inside granted root
    const result = await Research.research(kb, pid, 'ما معنى الرحمة؟', { mode: 'hybrid', k: 5 });
    const report = Report.buildReport(result, {});
    const saved = await Report.saveLocal(fsx, report, 'md', { confirm: true, dir: 'Reports' });
    assert.ok(fs.existsSync(path.join(root, 'Reports', saved.filename || path.basename(saved.savedPath))) || fs.existsSync(path.join(root, saved.savedPath)));
    // find saved file
    const savedFile = saved.savedPath.startsWith('Reports/') ? path.join(root, saved.savedPath) : path.join(root, 'Reports', saved.filename);
    assert.ok(fs.existsSync(savedFile), savedFile); assert.ok(fs.readFileSync(savedFile, 'utf8').includes('# '));

    // modify a source -> reindex changed only
    fs.writeFileSync(path.join(root, 'Tafsir', 'notes.md'), '# تفسير\n\nالرحمة أساس الدين. والصبر أساس العزيمة.', 'utf8');
    await kb.indexDocument(pid, { name: 'notes.md', bytes: await fsx.readBytes('Tafsir/notes.md'), sourceKey: 'Tafsir/notes.md', path: 'Tafsir/notes.md' });
    const afterHits = await kb.search(pid, 'العزيمة', { mode: 'keyword', k: 5 }); assert.ok(afterHits.length >= 1);   // update reflected

    // delete source -> chunks removed
    await kb.removeDocument(pid, noteDocId); assert.equal((await kb.listChunks(pid)).filter(c => c.docId === noteDocId).length, 0);

    // writing outside granted root rejected
    await assert.rejects(async () => { await fsx.writeBytes('../escape.txt', new Uint8Array([1]), { confirm: true }); }, { code: 'PATH_TRAVERSAL' });
    // delete requires confirm
    await assert.rejects(() => fsx.remove('Quran/quran.txt', { confirm: false }), { code: 'CONFIRM_REQUIRED' });
    assert.ok(fs.existsSync(path.join(root, 'Quran', 'quran.txt')));
  } finally {
    // Windows: killing the bridge while its stdio handles are still closing can
    // trip a libuv assertion at process exit, failing an otherwise passing test.
    child.kill();
    await new Promise((resolve) => { let done = false; const finish = () => { if (!done) { done = true; resolve(); } }; child.once('exit', finish); setTimeout(finish, 3000); });
    try { child.stdout && child.stdout.destroy(); child.stderr && child.stderr.destroy(); } catch (e) {}
    try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {}
  }
});
function ext(n) { const m = String(n).toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }
