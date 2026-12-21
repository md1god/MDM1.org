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
  assert.match(ui, /https:\/\/shift-agent\.dido599999\.workers\.dev\/health/);
  assert.match(ui, /https:\/\/shift-agent\.dido599999\.workers\.dev\/public-summary/);
  assert.match(ui, /shiftAgentPromise/);
  assert.match(ui, /shiftAgent: shiftAgent/);
});

test('Office shows heartbeat, approval backlog and the last research cycle', () => {
  assert.match(app, /عامل Shift Agent السحابي/);
  assert.match(app, /Cron مضبوط كل 15 دقيقة/);
  assert.match(app, /shift\.checkedAt/);
  assert.match(app, /آخر بحث/);
  assert.match(app, /تنتظر الموافقة/);
  assert.match(app, /public-summary/);
});

test('the public health route exposes capability flags only', () => {
  const route = worker.match(/url\.pathname === '\/health'[\s\S]*?\n\s*}\n/);
  assert.ok(route, 'public health route must exist');
  for (const field of ['service:', 'ai:', 'telegram:', 'telegramNotify:', 'sitecheckEmail:']) {
    assert.ok(route[0].includes(field), 'health response must expose ' + field);
  }
  assert.doesNotMatch(route[0], /lead|emailBody|messageText|tokenValue/i);
});

test('the public summary route is present and cron includes the minute-12 sitecheck slot', () => {
  assert.match(worker, /url\.pathname === '\/public-summary'/);
  assert.match(worker, /buildPublicSummary/);
  assert.ok(config.includes('"*/15 * * * *"'), '15-minute worker cadence must remain');
  assert.ok(config.includes('"12 * * * *"'), 'hourly sitecheck minute 12 must actually trigger');
});
