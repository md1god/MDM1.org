'use strict';
/* The daily product pipeline prepares new apps/tools for sale or subscription.
   It must read the real catalogue, dedupe by product, and only ever create one
   marketing approval that the owner decides on. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-revenue.part.js', 'utf8');
const a = src.indexOf('var PP_MAX = 3;');
assert.ok(a > 0, 'product pipeline source found');
const pipelineSrc = src.slice(a);

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function sandbox(responses) {
  const approvals = [];
  const audits = [];
  const hires = [];
  const ctx = {
    location: { origin: 'https://mdm1.org' },
    nativeFetch: (url) => {
      const key = Object.keys(responses).find((k) => String(url).includes(k));
      const r = responses[key];
      if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      if (r === 404) return Promise.resolve({ ok: false, status: 404 });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
    },
    state: { productPipelineSeen: {} },
    addApproval: (x) => { approvals.push(x); return { id: 'apr-' + approvals.length, status: 'pending' }; },
    hrWorkloadCheck: () => hires.push('checked'),
    logAudit: (...args) => audits.push(args),
    saveState: () => {},
    nowIso: () => '2026-12-14T11:00:00.000Z',
    JSON, Date, Promise, String, Number, Boolean, Object, Array, Error, TypeError
  };
  vm.createContext(ctx);
  vm.runInContext(pipelineSrc + '\nthis.run = runProductPipeline;', ctx);
  return { run: ctx.run, approvals, audits, hires, state: ctx.state };
}

const apps = (items) => ({ apps: items });
const tools = (items) => ({ enabled: true, tools: items });

test('new apps and tools become one approval with real links and both domains', async () => {
  const s = sandbox({
    'apps.json': apps([{ slug: 'brand-new-app', title: 'تطبيق جديد', description: 'وصف التطبيق', date: day(0) }]),
    'tools.json': tools([{ slug: 'brand-new-tool', title: 'أداة جديدة', description: 'وصف الأداة', date: day(-1) }])
  });
  const res = await s.run();
  assert.equal(s.approvals.length, 1);
  const apr = s.approvals[0];
  assert.equal(apr.agentId, 'product-manager');
  assert.equal(apr.actionType, 'publish_marketing');
  assert.match(apr.title, /2 منتج جديد/);
  assert.match(apr.details, /https:\/\/mdm1\.org\/apps\/brand-new-app\.html/);
  assert.match(apr.details, /https:\/\/mdm1\.org\/tools\/brand-new-tool\.html/);
  assert.match(apr.details, /اشتراك شهري/);
  assert.match(apr.details, /\$49/);
  assert.match(apr.details, /لا يُنشر/);
  assert.equal(apr.payload.products.length, 2);
  assert.equal(res.prepared, 2);
  assert.equal(s.hires.length, 1, 'HR workload is checked after preparing products');
  assert.equal(Object.keys(s.state.productPipelineSeen).length, 2);
});

test('the same catalogue is never prepared twice', async () => {
  const catalogue = {
    'apps.json': apps([{ slug: 'only-once', title: 'مرة واحدة', description: 'د', date: day(0) }]),
    'tools.json': tools([])
  };
  const s = sandbox(catalogue);
  await s.run();
  const second = await s.run();
  assert.equal(s.approvals.length, 1);
  assert.equal(second.skipped, 'nothing-new');
});

test('products older than a week are not treated as today news', async () => {
  const s = sandbox({
    'apps.json': apps([{ slug: 'old-app', title: 'قديم', description: 'د', date: day(-30) }]),
    'tools.json': tools([])
  });
  const res = await s.run();
  assert.equal(s.approvals.length, 0);
  assert.equal(res.skipped, 'nothing-new');
});

test('an unreadable catalogue is reported, not hidden', async () => {
  const s = sandbox({ 'apps.json': 404, 'tools.json': 'network' });
  const res = await s.run();
  assert.equal(s.approvals.length, 0);
  assert.equal(res.errors.length, 2);
  assert.match(res.errors.join(' '), /apps\.json: HTTP 404/);
  assert.match(res.errors.join(' '), /tools\.json/);
});

test('at most three products per run', async () => {
  const many = [1, 2, 3, 4, 5].map((n) => ({ slug: 'p' + n, title: 'منتج ' + n, description: 'د', date: day(0) }));
  const s = sandbox({ 'apps.json': apps(many), 'tools.json': tools([]) });
  const res = await s.run();
  assert.equal(res.prepared, 3);
  assert.equal(s.approvals[0].payload.products.length, 3);
});
