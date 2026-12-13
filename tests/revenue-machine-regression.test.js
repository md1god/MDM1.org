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
  /* Confirmed collections are separate from recorded revenue; the old
     "محصّل فعلياً" claim treated every ledger entry as received money. */
  assert.match(src, /محصّل مؤكد/);
  assert.match(src, /مسجّل/);
  assert.doesNotMatch(src, /محصّل فعلياً/);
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
  assert.match(src, /var clean = done > 0 && failed === 0 && waiting === 0 && Boolean\(exp\)/);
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

test('saving a provider key refreshes its catalogue and runs a real generation probe', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-ui.part.js'), 'utf8');
  assert.match(src, /providerId = field === 'groqKey'[\s\S]*field === 'openrouterKey'[\s\S]*field === 'zenKey'/);
  assert.match(src, /clearChatHealth\(providerId\)/);
  assert.match(src, /listFn\(true\)/);
  assert.match(src, /liveProbe\(providerId, listing\)/);
  assert.match(src, /نجح اختبار توليد رد فعلي/);
  assert.match(src, /التوليد لم يثبت/);
});

test('revenue machine does not create an approval without real business inputs', () => {
  const src = fs.readFileSync(path.join(office, 'standalone-revenue.part.js'), 'utf8');
  assert.match(src, /var hasRealInputs = f\.analyzedPages > 0 \|\| f\.prospects > 0 \|\| f\.customers > 0 \|\| f\.dueFollowUps > 0 \|\| f\.ledgerEntries > 0/);
  assert.match(src, /if \(!hasRealInputs\)[\s\S]*r\.experiment = null[\s\S]*return null/);
  assert.match(src, /var clean = done > 0 && failed === 0 && waiting === 0 && Boolean\(exp\)/);
  assert.match(src, /var skipped = rows\.filter/);
});
