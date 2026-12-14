'use strict';
/* Regression guards for the bundled Office runtime fixes (source-level because
   the runtime is one generated IIFE). scripts-check keeps Explorer mirrors equal. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'office', name), 'utf8');

test('autopilot finish uses an in-scope inventory count and retries from the start', () => {
  const src = read('standalone-autopilot.part.js');
  assert.ok(!src.includes('scan.inventoryCount = allUrls.length'));
  assert.match(src, /scan\.inventoryCount = Object\.keys\(scan\.queued \|\| \{\}\)\.length;/);
  assert.match(src, /startAt = 0; scan\.failed = \[\]; scan\.retryPass\+\+;/);
});

test('device notifications use the real settings object', () => {
  const src = read('standalone-shift.part.js');
  assert.doesNotMatch(src, /state\.settings\.(?:deviceNotify|telegramChatId)/);
  assert.match(src, /settings\.deviceNotify !== false/);
  assert.match(src, /settings\.deviceNotify = true; saveSettings\(\);/);
});

test('HR workload includes the real queued task status', () => {
  const src = read('standalone-domain.part.js');
  assert.ok(!src.includes("t.status !== 'working' && t.status !== 'pending'"));
  assert.match(src, /t\.status !== 'working' && t\.status !== 'queued'/);
});

test('unknown action types require approval instead of auto-allowing', () => {
  const src = read('standalone-core.part.js');
  assert.match(src, /if \(!need\) return \{ allowed: true, requiresApproval: true, capability: null, code: 'UNKNOWN_ACTION_REQUIRES_APPROVAL' \};/);
  assert.ok(!src.includes('if (!need) return { allowed: true, requiresApproval: false'));
});

test('approval override cannot bypass a policy denial', () => {
  const src = read('standalone-api.part.js');
  assert.ok(!src.includes('b.override !== true'));
  assert.match(src, /if \(!guardIntentCheck\.ok \|\| !guardPolicy\.allowed\)/);
});

test('approved task_execution is released and unhandled types do not claim execution', () => {
  const src = read('standalone-api.part.js');
  assert.match(src, /approvalTask\.executionMode = 'local';/);
  assert.match(src, /لا يوجد تنفيذ تلقائي إضافي لهذا النوع من الطلبات|خطوة يدوية مطلوبة/);
  assert.ok(!src.includes("var execResult = '✅ تم الاعتماد والتنفيذ في المكتب السحابي.'"));
});

test('promo links allowlist http(s) schemes', () => {
  const src = read('standalone-promo.part.js');
  assert.match(src, /itemUrl = \/\^https\?:\\\/\\\/\/i\.test/);
  assert.ok(!src.includes('<a href="\' + esc(item.url)'));
});
