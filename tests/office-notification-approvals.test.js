'use strict';
/* Regression guards for the owner-reported Office failures:
   - device notifications that opened nothing when tapped on mobile;
   - marketing approvals that only flipped a status without producing work;
   - a revenue button buried under a wizard plus duplicate-binding errors. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sw = read('office/sw.js');
const shift = read('office/standalone-shift.part.js');
const api = read('office/standalone-api.part.js');
const core = read('office/standalone-core.part.js');
const revenue = read('office/standalone-revenue.part.js');
const app = read('office/app.js');
const domActions = read('office/dom-actions.part.js');
const workspaceV2 = read('office/workspace-v2.js');

test('the service worker handles notification clicks and deep-links into the office', () => {
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /clients\.openWindow\(target\)/);
  assert.match(sw, /mdm1-office-open-tab/);
  assert.match(sw, /client\.focus\(\)/);
});

test('device notifications carry a working icon and a tab target', () => {
  assert.match(shift, /icon: '\.\/icon-512\.webp'/);
  assert.doesNotMatch(shift, /icons\/icon-192\.png/);
  assert.match(shift, /data: \{ url: '\/office\/\?tab=' \+ tab, tab: tab \}/);
  assert.match(shift, /switchTab\(tab\)/);
});

test('new-approval notifications use the service worker and land on approvals', () => {
  assert.match(app, /showNotification\('⏳ موافقة جديدة',\s*opts\)/);
  assert.match(app, /data:\s*\{\s*url:\s*'\/office\/\?tab=approvals',\s*tab:\s*'approvals'\s*\}/);
  assert.match(app, /e\.data\.type\s*===\s*'mdm1-office-open-tab'/);
  assert.match(app, /switchTab\(t\)/);
});

test('approving a marketing request produces a real publish package', () => {
  assert.match(core, /function downloadTextFile\(filename,text\)/);
  const at = api.indexOf("item.actionType === 'publish_marketing'");
  assert.ok(at > 0, 'publish branch must exist');
  const branch = api.slice(at, at + 2200);
  /* The approved text is produced inside the request and downloaded only on
     demand. Forcing a download on the approval click breaks on mobile and was
     removed deliberately (see office-approval-outcomes.test.js). */
  assert.match(branch, /item\.packageText = pkgText/);
  assert.match(branch, /lastContactedAt/);
  assert.doesNotMatch(branch, /downloadTextFile\('mdm1-publish-/);
  assert.doesNotMatch(branch, /أرسله إلى قناة النشر أو تيليجرام/);
});

test('approving a research report keeps its text and a project decision queues real work', () => {
  const reportAt = api.indexOf("item.actionType === 'research_report'");
  const report = api.slice(reportAt, reportAt + 700);
  assert.match(report, /item\.packageText = '📊 '/);
  assert.doesNotMatch(report, /downloadTextFile\('mdm1-report-/);
  const decisionAt = api.indexOf("item.actionType === 'project_decision'");
  const decision = api.slice(decisionAt, decisionAt + 1400);
  assert.match(decision, /decisionTask/);
  assert.match(decision, /shouldStartTaskRunner = true/);
});

test('ordinary approvals can be approved in bulk through the same decide route', () => {
  assert.match(app, /async function decideAllApprovals\(decision\)/);
  assert.match(app, /data-act="decideAllApprovals"/);
  assert.match(app, /i\.status==='pending'&&i\.risk!=='high'/);
  assert.match(domActions, /decideAllApprovals: callGlobal\('decideAllApprovals'\)/);
});

test('the revenue machine is silent on duplicate runs and opens the vault when locked', () => {
  assert.doesNotMatch(revenue, /rmReject\('ماكينة الإيرادات تعمل بالفعل/);
  assert.match(revenue, /busy: true/);
  assert.match(revenue, /showVaultGate\(\)/);
  assert.match(revenue, /r\.needs === 'provider'/);
  assert.match(revenue, /id="rmKeys"/);
});

test('workspace v2 no longer replaces the revenue buttons with a wizard', () => {
  assert.doesNotMatch(workspaceV2, /guard\('quickRevenueBtn'/);
  assert.doesNotMatch(workspaceV2, /guard\('oneClickEverythingBtn'/);
});
