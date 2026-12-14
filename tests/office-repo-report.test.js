'use strict';
/* The weekly repository health snapshot becomes exactly one approval-gated
   draft task; the browser never merges, deletes or dismisses anything. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const a = src.indexOf('function runRepoWeeklyReport()');
const b = src.indexOf('/* Keep cloud worker queue semantics explicit');
assert.ok(a > 0 && b > a, 'runRepoWeeklyReport source found');
const reportSrc = src.slice(a, b);

function sandbox(responses) {
  const tasks = [];
  const audits = [];
  const ctx = {
    location: { origin: 'https://mdm1.org' },
    nativeFetch: (url) => {
      const key = Object.keys(responses).find((k) => String(url).includes(k));
      const r = responses[key];
      if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      if (r === 404) return Promise.resolve({ ok: false, status: 404 });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
    },
    state: { repoReportSeen: {} },
    assignTask: (agentId, title, description, requiresApproval, source) => {
      tasks.push({ agentId, title, description, requiresApproval, source });
      return Promise.resolve({ task: { id: 'tsk-test' } });
    },
    logAudit: (...args) => audits.push(args),
    saveState: () => {},
    nowIso: () => '2026-12-14T06:05:00.000Z',
    num: (x, d) => (Number.isFinite(Number(x)) ? Number(x) : (d || 0)),
    JSON, Date, Promise, String, Number, Boolean, Object, Array, Error, TypeError
  };
  vm.createContext(ctx);
  vm.runInContext(reportSrc + '\nthis.run = runRepoWeeklyReport;', ctx);
  return { run: ctx.run, tasks, audits, state: ctx.state };
}

const snapshot = (over) => Object.assign({
  generated_at: '2026-12-14T06:00:00Z',
  repo: 'md1god/MDM1.org',
  summary: { code_scanning_open: 1, branches_ahead: 2, open_prs: 1, failed_workflows: 1, monitor_issues: 1 },
  code_scanning_open: [{ number: 5000, severity: 'high', path: 'apps/x.html', line: 12 }],
  branches_ahead: [{ name: 'feat/y', ahead_by: 3, behind_by: 4 }],
  open_prs: [{ number: 600, title: 'A pending change', draft: true }],
  failed_workflows: [{ name: 'Some workflow', branch: 'main', url: 'https://github.com/md1god/MDM1.org/actions/runs/1' }],
  monitor_issues: [{ number: 566, title: '🛡️ GitHub Monitor: repository health alert' }]
}, over || {});

test('one snapshot becomes exactly one approval-gated draft task', async () => {
  const s = sandbox({ 'repo-health.json': snapshot() });
  const res = await s.run();
  assert.equal(s.tasks.length, 1);
  assert.equal(s.tasks[0].agentId, 'operations-manager');
  assert.equal(s.tasks[0].requiresApproval, true);
  assert.equal(s.tasks[0].source, 'repo-health-weekly');
  assert.match(s.tasks[0].description, /تنبيهات أمنية مفتوحة: 1/);
  assert.match(s.tasks[0].description, /#5000/);
  assert.match(s.tasks[0].description, /فرع feat\/y: \+3 \/ -4/);
  assert.match(s.tasks[0].description, /PR #600 \(مسودة\)/);
  assert.match(s.tasks[0].description, /تذكرة المراقب #566/);
  assert.match(s.tasks[0].description, /القرار بيدك/);
  assert.equal(res.stamp, '2026-12-14T06:00:00Z');
  assert.equal(s.audits.length, 1);
});

test('the same snapshot never becomes a second task', async () => {
  const s = sandbox({ 'repo-health.json': snapshot() });
  await s.run();
  const second = await s.run();
  assert.equal(s.tasks.length, 1);
  assert.equal(second.skipped, 'seen');
});

test('a missing report is skipped without a task or a fake success', async () => {
  const s = sandbox({ 'repo-health.json': 404 });
  const res = await s.run();
  assert.equal(s.tasks.length, 0);
  assert.equal(res.skipped, 'no-report');
  assert.equal(res.http, 404);
});

test('a report without a timestamp is refused instead of deduplicated blindly', async () => {
  const s = sandbox({ 'repo-health.json': snapshot({ generated_at: '' }) });
  const res = await s.run();
  assert.equal(s.tasks.length, 0);
  assert.equal(res.skipped, 'no-stamp');
});

test('a stale snapshot never becomes a task (it describes a repository that no longer exists)', async () => {
  const s = sandbox({ 'repo-health.json': snapshot({ generated_at: '2026-11-30T06:00:00Z' }) });
  const res = await s.run();
  assert.equal(s.tasks.length, 0);
  assert.equal(res.skipped, 'stale-report');
  assert.equal(res.stamp, '2026-11-30T06:00:00Z');
  assert.equal(s.audits.length, 1);
  assert.match(s.audits[0][2], /قديم/);
});

test('an unparseable timestamp is treated like a missing one', async () => {
  const s = sandbox({ 'repo-health.json': snapshot({ generated_at: 'not-a-date' }) });
  const res = await s.run();
  assert.equal(s.tasks.length, 0);
  assert.equal(res.skipped, 'no-stamp');
});
