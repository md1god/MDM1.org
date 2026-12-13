'use strict';
/* Recorded revenue must never be presented as collected money. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync('office/app.js', 'utf8');
const api = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const engine = fs.readFileSync('office/standalone-engine.part.js', 'utf8');
const shift = fs.readFileSync('office/standalone-shift.part.js', 'utf8');

test('the Today card separates confirmed collections from recorded revenue', () => {
  assert.match(app, /const collected=ledger\.filter\(e=>e\.type==='revenue'&&\(e\.collected===true\|\|e\.source==='stripe_webhook'/);
  assert.match(app, /محصّل مؤكد \$\$\{collected\.toFixed\(2\)\} من \$\$\{revenue\.toFixed\(2\)\} مسجّل/);
  assert.match(app, /صافي الفرق الحسابي/);
  assert.match(app, /مسجّل \(ليس نقدًا محصلًا\)/);
  assert.doesNotMatch(app, /محصّل فعلياً/, 'old claim that every ledger entry is collected money');
});

test('only verified Stripe webhook entries are marked collected', () => {
  assert.match(api, /collected: true, source: 'stripe_webhook'/);
  assert.match(engine, /collected: false, source: 'project_acceptance'/);
  assert.match(shift, /collectedRev \+= v/);
});

test('the P&L report states collected versus recorded revenue', () => {
  assert.match(api, /var collectedRevenue = valid\.filter/);
  assert.match(api, /منها محصّل مؤكد/);
  assert.match(api, /القيود اليدوية أو عند قبول التسليم ليست نقدًا محصلًا/);
});
