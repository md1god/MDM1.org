'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const office = path.join(__dirname, '..', 'office');

test('revenue machine reuses the same day experiment after approval state changes', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-revenue.part.js'), 'utf8');
  const guard = src.indexOf('One sales experiment per calendar day');
  const build = src.indexOf('function buildRevenueExperiment');
  const create = src.indexOf('var apr = addApproval', build);
  assert.ok(guard > build, 'daily idempotency guard must be inside the experiment builder');
  assert.ok(guard < create, 'daily idempotency guard must run before creating an approval');
  assert.match(src, /r\.experiment\.approvalStatus\s*=\s*existing\.status/);
});

test('today dashboard labels actual revenue separately from sales opportunities', () => {
  const src = fs.readFileSync(path.join(office, 'app.js'), 'utf8');
  assert.match(src, /قمع المبيعات/);
  assert.match(src, /محصّل فعلياً/);
  assert.match(src, /financialLedger/);
});

test('employee duty failures are returned as failed, never swallowed as success', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-shift.part.js'), 'utf8');
  const start = src.indexOf('function shiftExecute(d)');
  const end = src.indexOf('function shiftRunOne(force)', start);
  const execute = src.slice(start, end);
  assert.match(execute, /status:\s*'working'/);
  assert.match(execute, /source:\s*'employee-shift'/);
  assert.match(execute, /state\.liveBubbles\[ag\.id\] = 'أعمل على:/);
  assert.match(execute, /completeTask\(task\.id, 'done'/);
  assert.match(execute, /completeTask\(task\.id, 'failed'/);
  assert.match(execute, /status:\s*'failed'/);
  assert.match(execute, /return \{ id: d\.id, taskId: task\.id, agentId: ag\.id, status: 'done'/);
  assert.match(execute, /return \{ id: d\.id, taskId: task\.id, agentId: ag\.id, status: 'failed'/);
  assert.match(src, /result && result\.status === 'done'[\s\S]*status: 'failed'/);
});

test('revenue machine reports failed and waiting duties separately', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-revenue.part.js'), 'utf8');
  assert.match(src, /var failed = rows\.filter\(function \(x\) \{ return x\.status === 'failed'; \}\)\.length/);
  assert.match(src, /نجاح ' \+ done \+ '، فشل ' \+ failed \+ '، انتظار نموذج ' \+ waiting/);
  assert.match(src, /ok: failed === 0 && waiting === 0/);
});

test('autopilot does not treat a configured but chat-failing key as a ready model', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-autopilot.part.js'), 'utf8');
  assert.match(src, /providerConfigured\(m\) && \(typeof chatUsable !== 'function' \|\| chatUsable\(m\)\)/);
  assert.match(src, /اختبار المحادثة الفعلي للمزود فشل/);
});

test('employee shift and revenue machine do not report a busy run as success', () => {
  const shift = fs.readFileSync(path.join(office, 'standalone-shift.part.js'), 'utf8');
  const revenue = fs.readFileSync(path.join(office, 'standalone-revenue.part.js'), 'utf8');
  assert.match(shift, /if \(shiftBusy \|\| shiftBatch\) return Promise\.resolve\(\{ status: 'busy' \}\)/);
  assert.match(shift, /if \(shiftBusy \|\| shiftBatch\) return Promise\.resolve\(\{ ran: \[\], busy: true \}\)/);
  assert.match(revenue, /if \(res && res\.busy\)[\s\S]*busy: true[\s\S]*ok: false/);
});
