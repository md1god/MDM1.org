'use strict';
/* The daily demand scan turns real market requests into approval-gated
   proposal drafts and an honest daily report. Approvals and posts are never
   counted as income. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-revenue.part.js', 'utf8');
const a = src.indexOf('var DEMAND_WINDOW_DAYS');
const b = src.indexOf('/* ── daily product pipeline');
assert.ok(a > 0 && b > a, 'demand scan source found');
const demandSrc = src.slice(a, b);

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const TOOL = 'https://mdm1.org/apps/voice-to-text-commands.html';

function sandbox(responses, over) {
  const approvals = [];
  const audits = [];
  const ctx = Object.assign({
    location: { origin: 'https://mdm1.org' },
    nativeFetch: (url) => {
      const key = Object.keys(responses).find((k) => String(url).includes(k));
      const r = responses[key];
      if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      if (r === 404) return Promise.resolve({ ok: false, status: 404 });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
    },
    state: {
      demandSeen: {},
      approvals: [],
      agentBridgeOutbox: [],
      demandReplies: [],
      demandDailyReport: null
    },
    addApproval: (x) => { approvals.push(x); const row = { id: 'apr-' + approvals.length, status: 'pending' }; Object.assign(x, row); ctx.state.approvals.push(x); return x; },
    logAudit: (...args) => audits.push(args),
    saveState: () => {},
    nowIso: () => '2026-12-14T12:00:00.000Z',
    num: (x, d) => (Number.isFinite(Number(x)) ? Number(x) : (d || 0)),
    ledgerNumbers: () => ({ collectedRev: 120, rev: 500, exp: 0, n: 3 }),
    hrWorkloadCheck: () => {},
    JSON, Date, Promise, String, Number, Boolean, Object, Array, Error, TypeError
  }, over || {});
  vm.createContext(ctx);
  vm.runInContext(demandSrc + '\nthis.run = runDemandScan;', ctx);
  return { run: ctx.run, approvals, audits, state: ctx.state };
}

const request = (over) => Object.assign({
  id: 'req-1', url: 'https://mostaql.com/project/123', platform: 'مستقل',
  title: 'مطلوب تخصيص أداة تحويل صوت إلى نص', posted_at: day(0), budget: '500 SAR',
  status: 'open', matches: [TOOL]
}, over || {});
const feed = (requests) => ({ generated_at: '2026-12-14T06:00:00Z', source: 'browser-scan', requests });

test('a fresh matched request becomes one approval and one agent_bridge draft row', async () => {
  const s = sandbox({ 'demand-requests.json': feed([request()]) });
  const res = await s.run();
  assert.equal(s.approvals.length, 1);
  const apr = s.approvals[0];
  assert.equal(apr.agentId, 'proposal-writer');
  assert.equal(apr.actionType, 'send_customer_message');
  assert.match(apr.details, new RegExp(TOOL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(apr.details, /https:\/\/mdm1\.org\//);
  assert.match(apr.details, /عرض مبدئي غير ملزم/);
  assert.equal(s.state.agentBridgeOutbox.length, 1);
  assert.equal(s.state.agentBridgeOutbox[0].status, 'draft');
  assert.equal(s.state.agentBridgeOutbox[0].created_by, 'office');
  assert.match(s.state.agentBridgeOutbox[0].body, /mostaql\.com\/project\/123/);
  assert.ok(s.state.demandSeen['req-1']);
  assert.equal(res.found, 1);
  assert.equal(res.drafted, 1);
});

test('the daily report separates drafts, approvals and real collected income', async () => {
  const s = sandbox({ 'demand-requests.json': feed([request()]) });
  const res = await s.run();
  const rep = res.report;
  assert.equal(rep.requestsFound, 1);
  assert.equal(rep.proposalsDrafted, 1);
  assert.equal(rep.proposalsApproved, 0, 'a pending proposal is not approved');
  assert.equal(rep.proposalsPending, 1);
  assert.equal(rep.replies, 0);
  assert.equal(rep.collectedUsd, 120, 'only collected money counts');
  assert.match(rep.note, /ليست إيرادًا/);
  assert.equal(s.state.demandDailyReport, rep);
});

test('the same request is never drafted twice', async () => {
  const s = sandbox({ 'demand-requests.json': feed([request()]) });
  await s.run();
  await s.run();
  assert.equal(s.approvals.length, 1);
  assert.equal(s.state.agentBridgeOutbox.length, 1);
});

test('requests older than seven days or closed are ignored', async () => {
  const s = sandbox({ 'demand-requests.json': feed([request({ id: 'old', posted_at: day(-10) }), request({ id: 'closed', status: 'closed' })]) });
  const res = await s.run();
  assert.equal(s.approvals.length, 0);
  assert.equal(res.found, 0);
});

test('a request without a real mdm1.org match is skipped, never matched by invention', async () => {
  const s = sandbox({ 'demand-requests.json': feed([request({ matches: ['https://example.com/other-tool.html'] })]) });
  const res = await s.run();
  assert.equal(s.approvals.length, 0);
  assert.equal(res.found, 1);
  assert.equal(res.drafted, 0);
  assert.equal(res.skippedUnmatched, 1);
});

test('an unreadable feed is reported instead of faked', async () => {
  const s = sandbox({ 'demand-requests.json': 404 });
  const res = await s.run();
  assert.equal(res.skipped, 'no-feed');
  assert.equal(res.http, 404);
  assert.equal(s.approvals.length, 0);
});

test('at most three proposals per run', async () => {
  const many = [1, 2, 3, 4, 5].map((n) => request({ id: 'r' + n, url: 'https://mostaql.com/project/' + n }));
  const s = sandbox({ 'demand-requests.json': feed(many) });
  const res = await s.run();
  assert.equal(res.found, 5);
  assert.equal(res.drafted, 3);
  assert.equal(s.approvals.length, 3);
});
