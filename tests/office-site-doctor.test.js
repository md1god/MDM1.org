'use strict';
/* Site Doctor must turn real report problems or unreadable reports into a
   visible CEO approval, not silently skip them. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const a = src.indexOf('function runSiteDoctor()');
const b = src.indexOf('/* Keep cloud worker queue semantics explicit');
assert.ok(a > 0 && b > a, 'runSiteDoctor source found');
const doctorSrc = src.slice(a, b);

function sandbox(responses) {
  const approvals = [];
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
    state: { siteDoctorSeen: {} },
    addApproval: (x) => approvals.push(x),
    logAudit: (...args) => audits.push(args),
    saveState: () => {},
    nowIso: () => '2026-12-13T00:00:00.000Z',
    num: (x, d) => (Number.isFinite(Number(x)) ? Number(x) : (d || 0)),
    JSON, Date, Promise, String, Number, Boolean, Object, Array, Error, TypeError
  };
  vm.createContext(ctx);
  vm.runInContext(doctorSrc + '\nthis.run = runSiteDoctor;', ctx);
  return { run: ctx.run, approvals, audits, state: ctx.state };
}

const steward = (over) => ({ items: [Object.assign({ id: 'stamp-1', at: '2026-12-13T01:00:00Z', pages_checked: 10, pages_with_issues: 2, findings: [] }, over)] });

test('a report with issues but no findings still opens an approval with the fix evidence', async () => {
  const s = sandbox({ 'site-steward.json': steward(), 'auto-fix-report.json': { ok: true, files_changed: 1 } });
  const res = await s.run();
  assert.equal(s.approvals.length, 1);
  assert.match(s.approvals[0].details, /لم يرفق تفاصيل/);
  assert.match(s.approvals[0].details, /تقرير الإصلاح: ok=true/);
  assert.equal(res.problems, 2);
});

test('an unreadable report is surfaced instead of silently skipping the doctor', async () => {
  const s = sandbox({ 'site-steward.json': 'network', 'auto-fix-report.json': 'network' });
  const res = await s.run();
  assert.equal(s.approvals.length, 1);
  assert.match(s.approvals[0].title, /تعذر قراءة/);
  assert.match(s.approvals[0].details, /site-steward\.json/);
  assert.equal(res.readErrors.length, 2);
});

test('the same steward stamp is handled once', async () => {
  const s = sandbox({ 'site-steward.json': steward({ pages_with_issues: 1 }), 'auto-fix-report.json': {} });
  await s.run();
  const second = await s.run();
  assert.equal(s.approvals.length, 1);
  assert.equal(second.skipped, 'seen');
});
