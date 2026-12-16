'use strict';
/* The auto-fix guard: untrusted alerts/logs may only cause small, in-scope,
   non-privileged edits, and skipped tests are never success. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const G = require('../scripts/autofix/guard.js');

const ROOT = path.join(__dirname, '..');
const io = (files) => ({
  before: (p) => (Object.prototype.hasOwnProperty.call(files, p) ? files[p].before : null),
  after: (p) => (Object.prototype.hasOwnProperty.call(files, p) ? files[p].after : null),
});

test('related paths come from alerts and from real files named in the failure log', () => {
  const alerts = JSON.stringify({ number: 1, rule: 'js/xss', path: 'js/market.js', line: 10, message: 'XSS' }) + '\n';
  const log = 'Error in scripts/daily_promo.py line 3\nmade-up/path.js should not resolve\n.github/workflows/deploy.yml failed';
  const related = G.relatedPaths(alerts, log);
  assert.ok(related.includes('js/market.js'));
  assert.ok(related.includes('scripts/daily_promo.py'));
  assert.ok(!related.includes('made-up/path.js'), 'only files that exist in the repo');
  assert.ok(related.includes('.github/workflows/deploy.yml'), 'a path named by the log is related…');
});

test('a workflow file is still forbidden even when the failure names it', () => {
  const changes = [{ status: 'M', path: '.github/workflows/deploy.yml' }];
  const res = G.checkPolicy(changes, ['.github/workflows/deploy.yml'], io({ '.github/workflows/deploy.yml': { before: 'a', after: 'b' } }));
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => /forbidden path/.test(v.why)));
});

test('out-of-scope, test and secret edits are rejected', () => {
  const changes = [
    { status: 'M', path: 'js/other.js' },
    { status: 'M', path: 'tests/office-social-growth.test.js' },
    { status: 'M', path: 'office/office-config.js' },
    { status: 'M', path: 'supabase/my-secret-notes.txt' },
  ];
  const files = {};
  for (const c of changes) files[c.path] = { before: 'x', after: 'y' };
  const res = G.checkPolicy(changes, ['js/market.js'], io(files));
  assert.equal(res.ok, false);
  const why = res.violations.map((v) => v.path + ':' + v.why).join('\n');
  assert.match(why, /js\/other\.js:outside the scope/);
  assert.match(why, /tests\/office-social-growth\.test\.js:forbidden path/);
  assert.match(why, /office-config\.js:outside the scope/);
  assert.match(why, /my-secret-notes\.txt:forbidden path/);
});

test('an in-scope fix passes and deletions are refused', () => {
  const okFiles = { 'js/market.js': { before: 'const a = userInput;', after: 'const a = esc(userInput);' } };
  assert.equal(G.checkPolicy([{ status: 'M', path: 'js/market.js' }], ['js/market.js'], io(okFiles)).ok, true);
  const del = G.checkPolicy([{ status: 'D', path: 'js/market.js' }], ['js/market.js'], io({ 'js/market.js': { before: 'x', after: null } }));
  assert.equal(del.ok, false);
  assert.match(del.violations[0].why, /deleting/);
});

test('added lines that disable or silence checks are rejected', () => {
  const cases = [
    "test.skip('x', () => {});",
    'it.only("x", () => {});',
    '// eslint-disable-next-line',
    '// @ts-ignore',
    '// codeql[js/xss]',
    '// # noqa',
    'await step({ continue-on-error: true });',
  ];
  for (const line of cases) {
    const res = G.checkPolicy([{ status: 'M', path: 'js/market.js' }], ['js/market.js'], io({ 'js/market.js': { before: '', after: line } }));
    assert.equal(res.ok, false, 'should reject: ' + line);
  }
  /* Unchanged existing lines are not re-flagged. */
  const same = G.checkPolicy([{ status: 'M', path: 'js/market.js' }], ['js/market.js'],
    io({ 'js/market.js': { before: "// eslint-disable-next-line\nconst a = 1;", after: "// eslint-disable-next-line\nconst a = 2;" } }));
  assert.equal(same.ok, true);
});

test('a huge change is rejected', () => {
  const after = Array.from({ length: 900 }, (_, i) => 'line ' + i).join('\n');
  const res = G.checkPolicy([{ status: 'M', path: 'js/market.js' }], ['js/market.js'], io({ 'js/market.js': { before: '', after } }));
  assert.equal(res.ok, false);
  assert.ok(res.violations.some((v) => /added lines/.test(v.why)));
});

test('relevant test files are selected by the changed file name', () => {
  const picked = G.selectTests(['scripts/daily_promo.py']);
  assert.ok(picked.includes('daily_promo_test.py'), picked.join(','));
  const none = G.selectTests(['archive/' + ['old', 'data'].join('-') + '.bin']);
  assert.deepEqual(none, []);
});

test('real results are parsed, and skipped-only is not a pass', () => {
  const node = '\nℹ tests 12\nℹ pass 10\nℹ fail 1\nℹ skipped 1\n';
  assert.deepEqual(G.parseResults(node), { pass: 10, fail: 1, skipped: 1, parsed: true });
  assert.equal(G.runVerdict(1, G.parseResults(node)), 'failed');
  const allSkipped = '\nℹ tests 3\nℹ pass 0\nℹ fail 0\nℹ skipped 3\n';
  assert.equal(G.runVerdict(0, G.parseResults(allSkipped)), 'no-tests-ran', 'skipped is not success');
  const py = '\nRan 7 tests in 0.2s\n\nOK (skipped=2)\n';
  const p = G.parseResults(py);
  assert.equal(p.skipped, 2);
  assert.equal(p.pass, 5);
  assert.equal(G.runVerdict(0, p), 'passed');
  assert.equal(G.runVerdict(0, G.parseResults('nothing here')), 'unparsed');
});
