'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const relay = fs.readFileSync(path.join(root, 'supabase/functions/office-relay/index.ts'), 'utf8');
const stripe = fs.readFileSync(path.join(root, 'supabase/functions/office-relay/stripe.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/012_office_stripe_transactions.sql'), 'utf8');
const product = fs.readFileSync(path.join(root, 'apps/madar-flatfile-studio.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'office/app.js'), 'utf8');
const officeIndex = fs.readFileSync(path.join(root, 'office/index.html'), 'utf8');

test('Stripe secrets are server-side and Checkout is created with a fixed product price', () => {
  assert.match(stripe, /STRIPE_SECRET_KEY/);
  assert.match(relay, /STRIPE_PAGEFOUNDRY_PRICE_ID/);
  assert.match(stripe, /mode: 'payment'/);
  assert.match(stripe, /metadata\[user_id\]/);
  assert.doesNotMatch(product, /STRIPE_SECRET_KEY|sk_live_|sk_test_/);
});

test('webhook verifies the raw body and records only accepted payment events', () => {
  assert.match(relay, /await req\.text\(\)/);
  assert.match(relay, /stripeSignatureValid\(payload, signature/);
  assert.match(relay, /checkout\.session\.completed/);
  assert.match(relay, /checkout\.session\.async_payment_succeeded/);
  assert.match(relay, /office_stripe_record_event/);
  assert.match(migration, /unique\(order_id\)/);
  assert.match(migration, /stripe_event_id text unique/);
});

test('browser return is not treated as payment proof and the ledger is user scoped', () => {
  assert.match(product, /office\/\?product=pagefoundry&amp;start=checkout/);
  assert.match(product, /يؤكَّد الطلب فقط بعد وصول إشعار Stripe/);
  assert.match(app, /stripe_transactions/);
  assert.match(officeIndex, /Stripe webhook فقط/);
});
