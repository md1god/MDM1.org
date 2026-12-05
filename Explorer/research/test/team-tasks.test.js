'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Store = require('../store.js');
const { KB } = require('../kb.js');
const Embed = require('../embed.js');
const { Tasks, STATUS } = require('../tasks.js');
const { Team, SUGGESTED_ROLES, makeAgent } = require('../team.js');

function fresh() { const s = new Store.Store(new Store.MemoryBackend()); const tasks = new Tasks(s); const kb = new KB(s, Embed.createEmbedder({ type: 'builtin' })); return { store: s, tasks, kb, team: new Team(s, tasks) }; }
const enc = (s) => new TextEncoder().encode(s);

test('dynamic team: no fixed count; add/remove/customize; full agent fields', async () => {
  const { team } = fresh(); const pid = 'p';
  const seed = await team.ensureSeed(pid); assert.ok(seed.length >= 1);
  const count = (await team.list(pid)).length;
  const a = await team.add(pid, { name: 'مخصص', specialty: 'x', skills: ['s'], allowedTasks: ['research'], accessibleSources: ['project-kb'], tools: ['kb.search'], permissions: { read: true, write: true }, outputFormat: 'md', handoff: 'manager', model: 'm', provider: 'p' });
  assert.equal((await team.list(pid)).length, count + 1);
  for (const f of ['name', 'specialty', 'skills', 'allowedTasks', 'accessibleSources', 'tools', 'permissions', 'outputFormat', 'handoff']) assert.ok(f in a, f);
  await team.remove(a.id); assert.equal((await team.list(pid)).length, count);
  assert.ok(SUGGESTED_ROLES.length >= 1); assert.ok(SUGGESTED_ROLES.some(r => r.key === 'reviewer'));
});

test('makeAgent safe defaults: no external write/send by default', () => {
  const a = makeAgent({ name: 'x' });
  assert.equal(a.permissions.externalSend, false); assert.equal(a.permissions.externalPublish, false); assert.equal(a.permissions.write, false); assert.equal(a.permissions.delete, false); assert.equal(a.permissions.read, true);
});

test('manager splits, dispatches, collects, compares, sends to INDEPENDENT reviewer', async () => {
  const { team, kb } = fresh(); const pid = 'p';
  await kb.indexDocument(pid, { name: 's.txt', bytes: enc('الرحمة أساس. الصبر أساس. العدل أساس.'), sourceKey: 's' });
  const r = await team.runResearch(pid, 'ما الأساسيات؟', { kb, k: 4 });
  assert.ok(r.subtasks.length >= 1);
  assert.ok(r.managerTaskId); assert.ok(r.reviewTaskId);
  assert.ok(r.reviewer); assert.notEqual(r.reviewer, 'مدير البحث العلمي');
  assert.ok(r.draft.review); assert.ok(typeof r.draft.verified === 'boolean');
  assert.ok(r.teamSize >= 1);

  // No independent model is configured here: deterministic review runs, AI review is honestly not executed.
  const reviewerTask = await team.tasks.get(r.reviewTaskId);
  assert.equal(reviewerTask.status, 'not_executed');
  assert.equal(reviewerTask.finalResult.reason, 'لم يُضبط نموذج للمراجع');
  assert.equal(r.draft.review.aiReview.status, 'not_executed');
  assert.equal(r.draft.machineReviewPassed, false);
  assert.equal(r.draft.approved, false);
  assert.equal(r.draft.verified, false);
  assert.equal(r.approved, false);
});

test('tasks: no fake success; failed stays failed; bounded retries; no duplicate; real outputs', async () => {
  const { tasks } = fresh();
  const t = await tasks.create({ projectId: 'p', agent: 'x', title: 'demo', maxRetries: 2 });
  // success
  const ok = await tasks.run(t.id, async () => ({ value: 42 }));
  assert.equal(ok.status, STATUS.SUCCEEDED); assert.deepEqual(ok.finalResult, { value: 42 }); assert.equal(ok.attempts.length, 1);
  // no duplicate unnecessary run
  let calls = 0; const again = await tasks.run(t.id, async () => { calls++; return {}; }); assert.equal(calls, 0); assert.equal(again.status, STATUS.SUCCEEDED);

  // failure
  const f = await tasks.create({ projectId: 'p', agent: 'x', title: 'boom', maxRetries: 2 });
  let attempts = 0; const failed = await tasks.run(f.id, async () => { attempts++; throw new Error('nope'); });
  assert.equal(failed.status, STATUS.FAILED); assert.equal(attempts, 3); assert.ok(failed.error); assert.equal(failed.finalResult, null);   // NOT fake success
  // task log fields
  for (const k of ['id', 'projectId', 'agent', 'created', 'status', 'inputs', 'outputs', 'error', 'retries', 'finalResult']) assert.ok(k in failed, k);
});

test('onRetry changes approach before retrying', async () => {
  const { tasks } = fresh(); const t = await tasks.create({ projectId: 'p', title: 'x', maxRetries: 1 }); let n = 0; const seen = [];
  const r = await tasks.run(t.id, async () => { n++; if (n === 1) throw new Error('first'); return 'ok'; }, { onRetry: async (task) => { seen.push(task.attempts.length); } });
  assert.equal(r.status, 'succeeded'); assert.equal(seen.length, 1);
});
