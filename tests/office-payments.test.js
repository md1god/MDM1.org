'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const api = fs.readFileSync(path.join(root, 'office', 'standalone-api.part.js'), 'utf8');
const relay = fs.readFileSync(path.join(root, 'supabase', 'functions', 'office-relay', 'index.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '012_office_payments.sql'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'deploy-office-relay.yml'), 'utf8');

test('manual payment entry is hard-blocked in favor of verified webhook', () => {
  assert.match(api, /PAYMENT_REQUIRES_VERIFIED_WEBHOOK/);
  assert.match(api, /تسجيل الدفعات اليدوي معطل/);
});

test('payment-link approval calls secure Relay and never records revenue', () => {
  assert.match(api, /secureRelay\('payment_link_create'/);
  assert.match(api, /checkoutUrl/);
  assert.match(api, /checkoutSessionId/);
  const linkRoute = api.slice(api.indexOf("path.match\(/^\\\/api\\\/customers\\/([^/]+)\\/payment-link/"));
  assert.doesNotMatch(linkRoute.slice(0, 3500), /financialLedger\.push/);
});

test('Stripe webhook verifies signature, paid status, and event idempotency', () => {
  assert.match(relay, /stripeSignatureValid/);
  assert.match(relay, /checkout\.session\.completed/);
  assert.match(relay, /payment_status === 'paid'/);
  assert.match(relay, /stripe_event_id=eq\./);
  assert.match(relay, /duplicate: true/);
  assert.match(relay, /office_payment_events/);
  assert.match(relay, /stripe\/webhook.*stripe-webhook/);
});

test('payment migration is service-role-only and unique per Stripe event', () => {
  assert.match(migration, /office_payment_links/);
  assert.match(migration, /office_payment_events/);
  assert.match(migration, /stripe_event_id text not null unique/);
  assert.match(migration, /revoke all on public\.office_payment_events from anon, authenticated/);
  assert.match(migration, /grant all on public\.office_payment_events to service_role/);
});

test('Relay workflow passes Stripe secrets and rejects partial configuration', () => {
  assert.match(workflow, /STRIPE_SECRET_KEY: \$\{\{ secrets\.STRIPE_SECRET_KEY \}\}/);
  assert.match(workflow, /STRIPE_WEBHOOK_SECRET: \$\{\{ secrets\.STRIPE_WEBHOOK_SECRET \}\}/);
  assert.match(workflow, /Stripe setup is partial/);
  assert.match(workflow, /STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET/);
  assert.match(workflow, /stripe-webhook/);
});
