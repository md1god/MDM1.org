'use strict';
/* Every approval must either run a real action or say clearly that it is a
   manual step; the manager must not claim work started without a task. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../office/decision-policy.js');

test('every literal approval actionType has an explicit outcome', () => {
  const files = fs.readdirSync('office').filter((f) => /^(standalone-.*\.part\.js|app\.js)$/.test(f)).map((f) => path.join('office', f));
  const types = new Set();
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/actionType\s*:\s*'([a-z_]+)'/g)) types.add(m[1]);
    for (const m of src.matchAll(/actionType\s*[!=]==\s*'([a-z_]+)'/g)) types.add(m[1]);
  }
  assert.ok(types.size > 5, 'found approval types in the source');
  for (const type of types) {
    const outcome = policy.approvalOutcome(type);
    assert.notEqual(outcome.label, 'لا يوجد تنفيذ تلقائي لهذا النوع؛ راجع الطلب ونفّذ الخطوة الخارجية بنفسك',
      type + ' must be classified explicitly, not by the unknown default');
    assert.ok(['task', 'action', 'manual'].includes(outcome.kind), type + ' has a valid kind');
  }
});

test('approvals that create work are marked as tasks', () => {
  for (const type of ['request_execution', 'assistant_plan', 'task_execution', 'project_decision']) {
    assert.equal(policy.approvalOutcome(type).kind, 'task', type);
  }
});

test('external or unhandled approvals are manual, not pretend-executed', () => {
  for (const type of ['publish_marketing', 'launch_paid_campaign', 'agent_proposal', 'not_a_known_type']) {
    assert.equal(policy.approvalOutcome(type).kind, 'manual', type);
  }
  assert.match(policy.approvalOutcomeShort('publish_marketing'), /^✋ يدوي:/);
  assert.match(policy.approvalOutcomeShort('project_decision'), /^🧩 مهمة:/);
});

test('the Office UI previews the outcome and the API does not claim execution for manual types', () => {
  const app = fs.readFileSync('office/app.js', 'utf8');
  const api = fs.readFileSync('office/standalone-api.part.js', 'utf8');
  assert.match(app, /function approvalOutcomeLine\(actionType\)/);
  assert.match(app, /approvalOutcomeLine\(i\.actionType\)/);
  assert.match(app, /بعد الموافقة:/);
  assert.match(api, /approvalOutcome\(item\.actionType\)/);
  assert.match(api, /خطوة يدوية مطلوبة/);
  assert.match(api, /اعتماد فقط — خطوة يدوية مطلوبة/);
  assert.doesNotMatch(api, /'تم تنفيذ: ' \+ item\.title/);
});

test('approving never forces a file download; the package stays in the request', () => {
  const api = fs.readFileSync('office/standalone-api.part.js', 'utf8');
  const app = fs.readFileSync('office/app.js', 'utf8');
  assert.doesNotMatch(api, /downloadTextFile\(/, 'no automatic download on approval');
  assert.match(api, /item\.packageText = pkgText/);
  assert.match(api, /item\.packageText = '📊 '/);
  assert.match(app, /downloadApprovalPackage/);
  assert.match(app, /data-act="downloadApprovalPackage"/);
  assert.match(app, /Blob\(\['\\uFEFF'\+item\.packageText\]/, 'Arabic text downloads keep the BOM Windows editors need');
});
