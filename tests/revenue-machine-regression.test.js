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
