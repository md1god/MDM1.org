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
