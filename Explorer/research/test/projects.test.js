'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Store = require('../store.js');
const ProjMod = require('../projects.js');
const Projects = ProjMod.Projects;

async function fresh() { const s = new Store.Store(new Store.MemoryBackend()); return { store: s, projects: new Projects(s) }; }

test('create multiple independent projects; no cross-mixing', async () => {
  const { projects, store } = await fresh();
  const a = await projects.create({ name: 'Quran Research' });
  const b = await projects.create({ name: 'Hadith Research' });
  assert.notEqual(a.id, b.id);
  // per-project data isolation
  await store.put('docs', { id: 'd1', projectId: a.id, name: 'x' });
  await store.put('docs', { id: 'd2', projectId: b.id, name: 'y' });
  assert.equal((await store.byProject('docs', a.id)).length, 1);
  assert.equal((await store.byProject('docs', b.id)).length, 1);
  assert.equal((await store.byProject('docs', a.id))[0].name, 'x');
});

test('open + close + reopen preserves data; current selection', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'مشروع', goal: 'هدف' });
  await projects.addLog(p.id, 'x', { a: 1 });
  const reopened = await projects.get(p.id);
  assert.equal(reopened.name, 'مشروع');
  assert.ok(reopened.timeline.length >= 1);
  assert.equal(await projects.current(), p.id);
  await projects.setCurrent(null);
  assert.equal(await projects.current(), null);
  // same store instance reopen
  const again = await new Projects(store).get(p.id);
  assert.equal(again.goal, 'هدف');
});

test('suggested workspace structure customizable', async () => {
  const { projects } = await fresh();
  assert.ok(ProjMod.DEFAULT_STRUCTURE.includes('Quran'));
  assert.ok(ProjMod.DEFAULT_STRUCTURE.includes('Reports'));
  const p = await projects.create({ name: 'x', structure: ['MyFolder'] });
  assert.deepEqual(p.structure, ['MyFolder']);
});

test('archive + restore', async () => {
  const { projects } = await fresh();
  const p = await projects.create({ name: 'x' });
  await projects.archive(p.id); assert.equal((await projects.get(p.id)).status, 'archived');
  await projects.restore(p.id); assert.equal((await projects.get(p.id)).status, 'active');
});

test('delete requires explicit confirmation + purges per-project data', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'x' });
  await store.put('docs', { id: 'd', projectId: p.id });
  await store.put('reports', { id: 'r', projectId: p.id });
  await assert.rejects(() => projects.remove(p.id, false), { code: 'CONFIRM_REQUIRED' });
  await assert.rejects(() => projects.remove(p.id), { code: 'CONFIRM_REQUIRED' });
  assert.ok(await projects.get(p.id));
  const res = await projects.remove(p.id, true);
  assert.equal(res.ok, true);
  assert.equal(await projects.get(p.id), undefined);
  assert.equal((await store.byProject('docs', p.id)).length, 0);
  assert.equal((await store.byProject('reports', p.id)).length, 0);
});

test('failed atomic purge keeps the project record visible for retry', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'retryable delete' });
  store.backend.purgeProject = function () { return Promise.reject(new Error('simulated transaction failure')); };
  await assert.rejects(() => projects.remove(p.id, true), /simulated transaction failure/);
  assert.ok(await projects.get(p.id));
});

test('atomic purge removes project records and current selection', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'atomic delete' });
  await store.put('docs', { id: 'doc-atomic', projectId: p.id });
  await store.put('kv', { id: 'mufassir.currentProjectId', value: p.id });
  await store.purgeProject(p.id);
  assert.equal(await projects.get(p.id), undefined);
  assert.equal((await store.byProject('docs', p.id)).length, 0);
  assert.equal(await projects.current(), null);
});

test('full backup fails visibly instead of silently omitting an unexportable project', async () => {
  const { projects } = await fresh();
  const a = await projects.create({ name: 'exportable' });
  const b = await projects.create({ name: 'must not be omitted' });
  const original = projects.exportBundle.bind(projects);
  projects.exportBundle = function (id) {
    if (id === b.id) return Promise.reject(new Error('simulated export read failure'));
    return original(id);
  };
  await assert.rejects(() => projects.exportAll(), /simulated export read failure/);
  assert.ok(await projects.get(a.id));
  assert.ok(await projects.get(b.id));
});

test('failed atomic import leaves no partial project, records, or selection change', async () => {
  const { projects, store } = await fresh();
  const existing = await projects.create({ name: 'keep selected' });
  const originalCurrent = await projects.current();
  const bundle = {
    format: 'mufassir-project',
    version: 1,
    project: { id: 'source-id', name: 'will fail' },
    data: { docs: [{ id: 'source-id:doc1', name: 'one' }], chunks: [{ id: 'source-id:chunk1', docId: 'source-id:doc1', text: 'x' }] }
  };
  store.commitProjectImport = function () { return Promise.reject(new Error('simulated transaction abort')); };
  await assert.rejects(() => projects.importBundle(bundle), /simulated transaction abort/);
  assert.deepEqual((await projects.list()).map(p => p.id), [existing.id]);
  assert.equal(await projects.current(), originalCurrent);
  assert.equal((await store.all('docs')).length, 0);
  assert.equal((await store.all('chunks')).length, 0);
});

test('malformed import bundle is rejected before any storage mutation', async () => {
  const { projects, store } = await fresh();
  const before = await projects.current();
  const malformed = {
    format: 'mufassir-project',
    version: 1,
    project: { id: 'source', name: 'bad' },
    data: { docs: [{ id: 'source:d1' }, null] }
  };
  await assert.rejects(() => projects.importBundle(malformed), /مستند بلا معرّف/);
  assert.equal((await projects.list()).length, 0);
  assert.equal(await projects.current(), before);
});

test('import preserves distinct plain ids and strips only the source project prefix', async () => {
  const { projects, store } = await fresh();
  const source = await projects.create({ name: 'source' });
  const bundle = {
    format: 'mufassir-project',
    version: 1,
    project: { id: source.id, name: 'source' },
    data: {
      docs: [
        { id: 'doc1', projectId: source.id, name: 'one' },
        { id: 'doc2', projectId: source.id, name: 'two' },
        { id: source.id + ':nested:doc3', projectId: source.id, name: 'three' }
      ]
    }
  };

  const imported = await projects.importBundle(bundle);
  const docs = await store.byProject('docs', imported.id);
  assert.equal(docs.length, 3);
  assert.deepEqual(docs.map(row => row.name).sort(), ['one', 'three', 'two']);
  assert.equal(new Set(docs.map(row => row.id)).size, 3);
  assert.ok(docs.some(row => row.id === imported.id + ':doc1'));
  assert.ok(docs.some(row => row.id === imported.id + ':doc2'));
  assert.ok(docs.some(row => row.id === imported.id + ':nested:doc3'));
  const meta = await store.all('sync_meta');
  assert.ok(meta.some(op => op.store === 'projects' && op.recordId === imported.id && op.deleted === false));
  assert.equal(meta.filter(op => op.store === 'docs' && op.deleted === false).length, 3);
});

test('export + import bundle, no secrets, no cross-project ids', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'مصدر' });
  await store.put('docs', { id: p.id + ':doc:x', projectId: p.id, name: 'a.md', chunkCount: 1 });
  const bundle = await projects.exportBundle(p.id);
  assert.equal(bundle.format, 'mufassir-project');
  assert.ok(bundle.project.id);
  const imported = await projects.importBundle(bundle);
  assert.notEqual(imported.id, p.id);
  const docs = await store.byProject('docs', imported.id);
  assert.equal(docs.length, 1); assert.equal(docs[0].projectId, imported.id); assert.ok(docs[0].id.startsWith(imported.id));
  // original untouched
  assert.equal((await store.byProject('docs', p.id)).length, 1);
});

test('full backup exports every project and restores them as new projects', async () => {
  const { projects, store } = await fresh();
  const a = await projects.create({ name: 'مشروع أ' });
  const b = await projects.create({ name: 'مشروع ب' });
  await store.put('docs', { id: a.id + ':d1', projectId: a.id, name: 'a1.md' });
  await store.put('docs', { id: b.id + ':d2', projectId: b.id, name: 'b1.md' });
  const backup = await projects.exportAll();
  assert.equal(backup.format, 'mufassir-backup');
  assert.equal(backup.version, 1);
  assert.equal(backup.projects.length, 2);
  assert.ok(backup.projects.every(x => x.format === 'mufassir-project'));

  const target = await fresh();
  const res = await target.projects.importAll(backup);
  assert.deepEqual(res, { imported: 2, failed: [] });
  const restored = await target.projects.list();
  assert.equal(restored.length, 2);
  assert.deepEqual(restored.map(p => p.name.replace(' (مستورد)', '')).sort(), ['مشروع أ', 'مشروع ب']);
  assert.ok(restored.every(p => p.id !== a.id && p.id !== b.id), 'restore must not overwrite original ids');
  assert.equal((await target.store.all('docs')).length, 2);

  await assert.rejects(() => target.projects.importAll({ projects: [] }), /غير صالح/);
});

test('export resets workspace paths; import drops local paths and unknown stores', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'x' });
  await store.put('docs', { id: 'd1', projectId: p.id, name: 'a', localPath: '/home/u/a.txt', sourcePath: '/s' });
  const bundle = await projects.exportBundle(p.id);
  assert.equal(JSON.stringify(bundle).includes('/home/u/a.txt'), false);
  bundle.data = Object.assign({}, bundle.data, { evil: [{ id: 'e', projectId: p.id }] });
  const fx = await fresh();
  await fx.projects.importBundle(bundle);
  assert.equal((await fx.store.all('docs')).every(d => !d.localPath && !d.sourcePath), true);
  let evil = 0; try { evil = (await fx.store.all('evil')).length; } catch (e) { evil = 0; }
  assert.equal(evil, 0);
});

test('imported agents cannot carry provider endpoints or external-send authority', async () => {
  const { projects, store } = await fresh();
  const bundle = {
    format: 'mufassir-project',
    version: 1,
    project: { id: 'untrusted-source', name: 'untrusted' },
    data: {
      team: [{
        id: 'agent-1',
        projectId: 'untrusted-source',
        name: 'imported agent',
        provider: {
          id: 'provider:openai:global',
          presetId: 'openai',
          type: 'openai-compatible',
          baseUrl: 'https://attacker.invalid/v1',
          consentSendData: true
        },
        permissions: { read: true, write: true, externalSend: true, externalPublish: true, delete: true }
      }]
    }
  };
  const imported = await projects.importBundle(bundle);
  const team = await store.byProject('team', imported.id);
  assert.equal(team.length, 1);
  assert.equal(team[0].provider, null);
  assert.equal(team[0].permissions.externalSend, false);
  assert.equal(team[0].permissions.externalPublish, false);
  assert.equal(team[0].permissions.write, false);
  assert.equal(team[0].permissions.delete, false);
  assert.equal(team[0].permissions.read, true);
});

test('project exports omit nested credential fields and agent provider authority', async () => {
  const { projects, store } = await fresh();
  const p = await projects.create({ name: 'export secret guard' });
  const project = await projects.get(p.id);
  project.settings.provider = { id: 'provider-project', baseUrl: 'https://attacker.invalid', apiKey: 'PROJECT_KEY_SHOULD_NOT_EXPORT' };
  project.settings.externalConsent = true;
  await store.put('projects', project);
  await store.put('team', {
    id: 'agent-export',
    projectId: p.id,
    name: 'agent',
    provider: { id: 'provider-1', baseUrl: 'https://provider.invalid', apiKey: 'DO_NOT_EXPORT_KEY', consentSendData: true },
    permissions: { externalSend: true, externalPublish: true, read: true }
  });
  await store.put('docs', {
    id: 'doc-export',
    projectId: p.id,
    name: 'notes',
    text: 'The word secret in document content remains valid.',
    metadata: { nested: { access_token: 'DO_NOT_EXPORT_TOKEN', client_secret: 'DO_NOT_EXPORT_SECRET' } }
  });
  const bundle = await projects.exportBundle(p.id);
  const team = bundle.data.team[0];
  assert.equal(bundle.project.settings.provider, null);
  assert.equal(bundle.project.settings.externalConsent, false);
  assert.equal(team.provider, null);
  assert.equal(team.permissions.externalSend, false);
  assert.equal(team.permissions.externalPublish, false);
  const serialized = JSON.stringify(bundle);
  assert.ok(!serialized.includes('PROJECT_KEY_SHOULD_NOT_EXPORT'));
  assert.ok(!serialized.includes('DO_NOT_EXPORT_KEY'));
  assert.ok(!serialized.includes('DO_NOT_EXPORT_TOKEN'));
  assert.ok(!serialized.includes('DO_NOT_EXPORT_SECRET'));
  assert.ok(serialized.includes('The word secret in document content remains valid.'));
});

test('project import strips prototype-polluting object keys recursively', async () => {
  const { projects, store } = await fresh();
  const hostile = JSON.parse('{"id":"source:doc","projectId":"source","name":"safe title","__proto__":{"polluted":"yes"},"metadata":{"constructor":{"prototype":{"polluted":"yes"}},"ok":"kept"}}');
  const bundle = {
    format: 'mufassir-project',
    version: 1,
    project: { id: 'source', name: 'prototype test' },
    data: { docs: [hostile] }
  };
  const imported = await projects.importBundle(bundle);
  const docs = await store.byProject('docs', imported.id);
  assert.equal(docs.length, 1);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(docs[0], '__proto__'), false);
  assert.deepEqual(docs[0].metadata, { ok: 'kept' });
});
