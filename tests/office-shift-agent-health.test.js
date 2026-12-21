'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'office/standalone-ui.part.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'office/app.js'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'shift-agent/src/index.js'), 'utf8');
const config = fs.readFileSync(path.join(root, 'shift-agent/wrangler.toml'), 'utf8');

test('Office cloud monitor reads live Shift Agent health and aggregate activity endpoints', () => {
  assert.ok(ui.includes('https://shift-agent.dido599999.workers.dev/health'));
  assert.ok(ui.includes('https://shift-agent.dido599999.workers.dev/public-summary'));
  assert.ok(ui.includes('shiftAgentPromise'));
  assert.ok(ui.includes('shiftAgent: shiftAgent'));
});

test('Office shows heartbeat, approval backlog and the last research cycle', () => {
  assert.ok(app.includes('عامل Shift Agent السحابي'));
  assert.ok(app.includes('Cron مضبوط كل 15 دقيقة'));
  assert.ok(app.includes('shift.checkedAt'));
  assert.ok(app.includes('آخر بحث'));
  assert.ok(app.includes('تنتظر الموافقة'));
  assert.ok(app.includes('public-summary'));
});

test('the public health route exposes capability flags only', () => {
  const start = worker.indexOf("url.pathname === '/health'");
  const end = worker.indexOf("url.pathname === '/public-summary'", start);
  assert.ok(start >= 0 && end > start, 'public health route must exist');
  const route = worker.slice(start, end);
  for (const field of ['service:', 'ai:', 'telegram:', 'telegramNotify:', 'sitecheckEmail:']) {
    assert.ok(route.includes(field), 'health response must expose ' + field);
  }
  for (const field of ['leadText', 'emailBody', 'messageText', 'tokenValue']) {
    assert.ok(!route.includes(field), 'health response must not expose ' + field);
  }
});

test('the public summary route is present and cron includes the minute-12 sitecheck slot', () => {
  assert.ok(worker.includes("url.pathname === '/public-summary'"));
  assert.ok(worker.includes('buildPublicSummary'));
  assert.ok(config.includes('"*/15 * * * *"'), '15-minute worker cadence must remain');
  assert.ok(config.includes('"12 * * * *"'), 'hourly sitecheck minute 12 must actually trigger');
});
