'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/office-night-shift.yml'), 'utf8');

test('a safety-gate rejection is distinguished from an accepted new app', () => {
  const reject = workflow.indexOf("grep -m1 '^handed-over app rejected:'");
  const status = workflow.indexOf('git status --porcelain -- apps data/apps.json sitemap-apps.xml robots.txt');
  assert.ok(reject >= 0, 'the publish step must recognize the explicit rejection marker');
  assert.ok(status > reject, 'the app status check must run only after rejection is handled');
  assert.doesNotMatch(workflow, /git status --porcelain\)/, 'unrelated report files must not be mistaken for a new app');
});

test('rejected app evidence is retained without a failed empty commit', () => {
  assert.match(workflow, /git add -f -- docs\/shift\/deferred-apps\.md/);
  assert.match(workflow, /git diff --cached --quiet \|\|/);
  assert.match(workflow, /result="رفض المصنع"/);
});

test('night shift requires explicit approval before opening PRs or sending Telegram', () => {
  assert.ok(workflow.includes('OFFICE_SHIFT_AUTOCREATE_PR_APPROVED'));
  assert.ok(workflow.includes('OFFICE_SHIFT_TELEGRAM_NOTIFICATIONS_APPROVED'));
  assert.ok(workflow.includes('approve_prs:'));
  assert.ok(workflow.includes('send_telegram:'));
  assert.ok(workflow.includes('default: false'));
  assert.ok(workflow.includes('if [ "$OFFICE_SHIFT_AUTOCREATE_PR_APPROVED" = "true" ]'));
  assert.ok(workflow.includes('if [ "$OFFICE_SHIFT_TELEGRAM_NOTIFICATIONS_APPROVED" = "true" ]'));
  assert.ok(workflow.includes('docs/shift/review'));
  assert.ok(workflow.includes('git push -q origin shift/log'));
  assert.ok(!workflow.includes('gh pr merge'));
});

test('the deferral record never dirties the tree before shift/log is checked out', () => {
  const gate = workflow.indexOf('ADD_APP_DEFER_FILE="$deferred"');
  const checkout = workflow.indexOf('git checkout -q -B shift/log FETCH_HEAD');
  const append = workflow.indexOf('>> docs/shift/deferred-apps.md');
  assert.ok(gate >= 0, 'the gate must write its refusal outside the working tree');
  assert.ok(workflow.includes('deferred="$RUNNER_TEMP/'));
  assert.ok(checkout > gate && append > checkout, 'append only after switching to shift/log');
  assert.ok(workflow.includes('|| app_rc=$?'), 'a gate crash must reach the report under bash -e');
});
