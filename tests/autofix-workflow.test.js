'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/auto-fix-alerts.yml'), 'utf8');

test('Code Scanning API failures are visible and do not become a false zero-alert report', () => {
  assert.match(workflow, /api_ok=yes/);
  assert.match(workflow, /api_ok=no/);
  assert.match(workflow, /api_error=yes/);
  assert.match(workflow, /تعذر قراءة تنبيهات Code Scanning/);
});

test('the selected alert count is assigned before it is exported', () => {
  const assignment = workflow.indexOf('alerts=$(wc -l < .autofix/alerts.jsonl');
  const exportLine = workflow.indexOf('echo "alerts=$alerts"');
  assert.ok(assignment >= 0, 'alerts count must be assigned');
  assert.ok(exportLine > assignment, 'alerts output must follow its assignment');
});

test('scheduled auto-fix runs cannot open PRs, merge, dismiss alerts or send Telegram by default', () => {
  for (const input of ['open_pr:', 'approve_merge:', 'send_telegram:', 'dismiss_false_positives:']) {
    assert.ok(workflow.includes(input), 'manual approval input must exist: ' + input);
  }
  assert.ok(workflow.includes('inputs.open_pr == true'));
  assert.ok(workflow.includes('inputs.approve_merge'));
  assert.ok(workflow.includes('vars.AUTOFIX_AUTOMERGE') && workflow.includes('= "true"'));
  assert.ok(workflow.includes('SEND_TELEGRAM_APPROVED'));
  assert.ok(workflow.includes('inputs.dismiss_false_positives'));
  assert.ok(workflow.includes('vars.AUTOFIX_DISMISS') && workflow.includes('= "true"'));
  assert.ok(workflow.includes('actions/upload-artifact'));
  assert.ok(workflow.includes('if [ -s .autofix/alerts.err ]; then'), 'empty alert error file must not fail the doctor run');
  assert.ok(workflow.includes("paths:\n      - '.github/workflows/auto-fix-alerts.yml'"), 'doctor must run after its own workflow/policy is updated');
  assert.ok(workflow.includes('autofix-review-'));
  assert.ok(!workflow.includes('vars.AUTOFIX_AUTOMERGE }}" != "false"'));
  assert.ok(!workflow.includes('vars.AUTOFIX_DISMISS }}" != "false"'));
});

test('the doctor does not stack new auto-fix PRs while any prior one is open', () => {
  assert.ok(workflow.includes('--state open --label autofix --json number --jq \'length\''));
});
