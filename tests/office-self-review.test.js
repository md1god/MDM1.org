'use strict';
/* The daily self-review must surface real problems as ONE approval, never
   delete the owner's tasks or approvals, and never claim a fix it did not do. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const a = src.indexOf('function runSelfReview()');
const b = src.indexOf('/* Keep cloud worker queue semantics explicit');
assert.ok(a > 0 && b > a, 'runSelfReview source found');
const reviewSrc = src.slice(a, b);

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();

function sandbox(over) {
  const approvals = [];
  const audits = [];
  const state = {
    tasks: [],
    approvals: [],
    schedules: [],
    selfReview: null
  };
  const ctx = Object.assign({
    state,
    addApproval: (x) => { approvals.push(x); return { id: 'apr-' + approvals.length, status: 'pending' }; },
    logAudit: (...args) => audits.push(args),
    saveState: () => {},
    nowIso: () => '2026-12-14T20:00:00.000Z',
    num: (x, d) => (Number.isFinite(Number(x)) ? Number(x) : (d || 0)),
    navigator: { storage: { estimate: () => Promise.resolve({ usage: 10, quota: 100 }) } },
    JSON, Date, Promise, String, Number, Boolean, Object, Array, Error, Math, isFinite
  }, over || {});
  vm.createContext(ctx);
  vm.runInContext(reviewSrc + '\nthis.run = runSelfReview;', ctx);
  return { run: ctx.run, approvals, audits, state };
}

test('real problems become exactly one approval that promises no deletion', async () => {
  const s = sandbox();
  s.state.tasks = [
    { id: 't1', status: 'failed', title: 'مهمة فشلت' },
    { id: 't2', status: 'working', title: 'مهمة عالقة', createdAt: hoursAgo(7) },
    { id: 't3', status: 'done', title: 'مهمة ناجحة' }
  ];
  s.state.approvals = [{ id: 'a1', status: 'blocked' }, { id: 'a2', status: 'pending' }];
  s.state.schedules = [{ id: 'daily-x', lastStatus: 'فشل: timeout' }];
  const before = JSON.stringify({ tasks: s.state.tasks, approvals: s.state.approvals });
  const res = await s.run();
  assert.equal(s.approvals.length, 1);
  assert.match(s.approvals[0].title, /مراجعة ذاتية/);
  assert.match(s.approvals[0].details, /مهام فاشلة: 1/);
  assert.match(s.approvals[0].details, /عالقة.*1/);
  assert.match(s.approvals[0].details, /منعتها السياسة: 1/);
  assert.match(s.approvals[0].details, /daily-x/);
  assert.match(s.approvals[0].details, /لن يحذف المكتب/);
  assert.ok(res.issues >= 4);
  assert.equal(JSON.stringify({ tasks: s.state.tasks, approvals: s.state.approvals }), before, 'the review must not change tasks or approvals');
  assert.ok(s.state.selfReview && s.state.selfReview.issues === res.issues);
});

test('a healthy office creates no approval and still records the review', async () => {
  const s = sandbox();
  const res = await s.run();
  assert.equal(s.approvals.length, 0);
  assert.equal(res.issues, 0);
  assert.equal(s.state.selfReview.issues, 0);
  assert.match(s.audits[0][2], /لا أعطال/);
});

test('high storage usage is reported, not silently ignored', async () => {
  const s = sandbox({ navigator: { storage: { estimate: () => Promise.resolve({ usage: 92, quota: 100 }) } } });
  const res = await s.run();
  assert.equal(res.storagePct, 92);
  assert.match(s.approvals[0].details, /التخزين.*92%/);
});

test('a locked vault and a missing provider are listed as waiting states', async () => {
  const s = sandbox({ vaultLocked: () => true, apModelReady: () => false });
  await s.run();
  assert.match(s.approvals[0].details, /الخزنة مقفلة/);
  assert.match(s.approvals[0].details, /لا يوجد مزود نماذج جاهز/);
});

test('a browser without the storage estimate still works', async () => {
  const s = sandbox({ navigator: {} });
  const res = await s.run();
  assert.equal(res.issues, 0);
  assert.equal(res.storagePct, null);
});

test('a task exactly at the six-hour mark is not called stuck', async () => {
  const s = sandbox();
  s.state.tasks = [{ id: 't', status: 'working', createdAt: hoursAgo(5.5) }];
  const res = await s.run();
  assert.equal(res.issues, 0);
});
