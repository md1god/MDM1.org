'use strict';
/* The office must start analyzing the first crawled batch instead of waiting
   for the full site inventory, and must crawl sellable pages first. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-autopilot.part.js', 'utf8');
const engine = fs.readFileSync('office/autopilot-engine.js', 'utf8');

function slice(from, to) {
  const a = src.indexOf(from), b = src.indexOf(to);
  assert.ok(a > 0 && b > a, 'source markers found: ' + from);
  return src.slice(a, b);
}

const prioSrc = slice('function apUrlPriority', 'function apSiteInventoryUrls');
const contSrc = slice('function apContinueDiscovery', 'function apDiscover');

function sandbox(extra) {
  const ctx = Object.assign({
    URL, JSON, Date, Promise, Object, Array, String, Number, Boolean, Math, console, Error
  }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(engine + '\nthis.APEngine = this.MDM1AutopilotEngine;', ctx);
  vm.runInContext(prioSrc + '\n' + contSrc + '\nthis.api = { apPrioritizeInventory, apContinueDiscovery };', ctx);
  return ctx;
}

test('inventory prioritizes apps, tools, academy and services and drops translated copies', () => {
  const ctx = sandbox();
  const out = ctx.api.apPrioritizeInventory([
    'https://mdm1.org/blog/post-1',
    'https://mdm1.org/en/apps/translated.html',
    'https://mdm1.org/apps/alpha.html',
    'https://mdm1.org/tools/beta.html',
    'https://mdm1.org/academy/course.html',
    'https://mdm1.org/services/',
    'https://mdm1.org/',
    'https://mdm1.org/apps/alpha.html'
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(out.slice(0, 4))), [
    'https://mdm1.org/apps/alpha.html',
    'https://mdm1.org/tools/beta.html',
    'https://mdm1.org/academy/course.html',
    'https://mdm1.org/services/'
  ]);
  assert.equal(out.filter((u) => u.includes('/en/')).length, 0, 'translated duplicate skipped');
  assert.equal(new Set(out).size, out.length, 'no duplicates');
  assert.ok(out.indexOf('https://mdm1.org/') < out.indexOf('https://mdm1.org/blog/post-1'), 'home before blog');
});

test('the first crawled batch queues pages for analysis before the scan completes', async () => {
  const queue = [];
  for (let i = 0; i < 25; i++) queue.push('https://mdm1.org/pages/' + i + '.html');
  queue[0] = 'https://mdm1.org/apps/alpha.html';
  const a = {
    scan: { site: 'https://mdm1.org/', queue: queue.slice(), cursor: 0, failed: [], retryPass: 1, localeFiltered: true, records: [], pageCount: 0, complete: false },
    projects: [], analyzed: {}, everAnalyzed: {}
  };
  const ctx = sandbox({
    apState: () => a,
    apSiteOrigin: () => 'https://mdm1.org/',
    apLog: () => {},
    saveNow: () => {},
    apFinishDiscovery: () => { a.scan.complete = true; },
    fetchPage: (url) => Promise.resolve({
      url, title: 'App ' + url, description: 'app page', headings: ['App'], text: 'app page content', links: []
    }),
    num: (x, d) => (Number.isFinite(Number(x)) ? Number(x) : (d || 0)),
    state: { teamChat: [] }, uuid: () => 'u1', nowIso: () => '2026-12-14T00:00:00Z'
  });
  await ctx.api.apContinueDiscovery();
  assert.equal(a.scan.complete, false, 'scan is still running after the first batch');
  assert.ok(a.projects.length > 0, 'a candidate from the first batch is queued for analysis');
  assert.equal(a.projects[0].url, 'https://mdm1.org/apps/alpha.html');
});

test('apCycle analyzes a queued project before continuing the rest of the crawl (static order)', () => {
  const start = src.indexOf('function apCycle()');
  const todo = src.indexOf('else if (todo) job = apAnalyze(todo);', start);
  const scan = src.indexOf('else if (!a.scan.complete) job = apContinueDiscovery();', start);
  assert.ok(todo > start && scan > todo, 'analysis branch must come before the crawl-continue branch');
});
