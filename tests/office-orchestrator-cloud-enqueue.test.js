'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
function read(rel) { return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'); }

test('orchestrator mode setting defaults to local with daily budget', () => {
  const core = read('office/standalone-core.part.js');
  assert.match(core, /orchestratorMode:\s*'local'/);
  assert.match(core, /dailyBudgetUsd:\s*0/);
  assert.match(core, /settings\.orchestratorMode\s*=\s*settings\.orchestratorMode === 'cloud' \? 'cloud' : 'local'/);
});

test('cloud enqueue calls the Supabase RPC with the signed-in user JWT', () => {
  const domain = read('office/standalone-domain.part.js');
  assert.match(domain, /function cloudEnqueuePlan\(plan\)/);
  assert.match(domain, /office_ceo_enqueue_plan/);
  assert.match(domain, /googleIdentity\(\)/);
  assert.match(domain, /authorization:\s*'Bearer ' \+ token/);
  assert.match(domain, /p_idempotency_key:\s*'office:' \+ plan\.id/);
  assert.match(domain, /payload_hash:\s*chainHash\(/);
  assert.match(domain, /cloudEnqueued = true/);
  // Local runner must never duplicate a cloud-managed plan.
  assert.match(domain, /cloudManaged/);
});

test('approve endpoint enqueues in cloud mode and falls back locally on failure', () => {
  const api = read('office/standalone-api.part.js');
  assert.match(api, /\/api\/orchestrator\/mode/);
  assert.match(api, /orchestratorMode\(\) === 'cloud'/);
  assert.match(api, /cloudEnqueuePlan\(ap\.plan\)/);
  assert.match(api, /cloudError/);
  assert.match(api, /plan\.cloudEnqueued === true/);
});

test('UI exposes the mode selector and daily budget field', () => {
  const html = read('office/index.html');
  const app = read('office/app.js');
  const ui = read('office/standalone-ui.part.js');
  assert.match(html, /id="orcModeSel"/);
  assert.match(html, /value="cloud"/);
  assert.match(app, /\/api\/orchestrator\/mode/);
  assert.match(app, /cloudEnqueued/);
  assert.match(ui, /ocDailyBudgetUsd/);
});

test('AI center Arabic UI strings are not corrupted placeholders', () => {
  const html = read('office/index.html');
  const app = read('office/app.js');
  assert.ok(!html.includes('????'), 'index.html must not contain corrupted Arabic placeholders');
  assert.ok(!app.includes('????'), 'app.js must not contain corrupted Arabic placeholders');
});
