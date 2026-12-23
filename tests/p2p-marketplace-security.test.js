'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/migrations/035_p2p_reports_insert_hardening.sql'),
  'utf8'
);

test('P2P report insertion cannot forge moderation status', () => {
  assert.match(migration, /status\s*=\s*'open'/i);
  assert.match(migration, /reporter_id\s*=\s*\(select auth\.uid\(\)\)/i);
});

test('P2P order reports are limited to actual order participants', () => {
  assert.match(migration, /(?:\\(\\s*select\\s+)?auth\\.uid\\(\\)\\s*\\)?\\s+in\\s*\\(o\\.buyer_id,\\s*o\\.seller_id\\)/i);
});

test('P2P reports target exactly one existing listing or participant order', () => {
  assert.match(migration, /listing_id\s+is\s+not\s+null\s+and\s+order_id\s+is\s+null/i);
  assert.match(migration, /listing_id\s+is\s+null\s+and\s+order_id\s+is\s+not\s+null/i);
  assert.match(migration, /exists\s*\(\s*select\s+1\s+from\s+public\.p2p_listings/i);
  assert.match(migration, /exists\s*\(\s*select\s+1\s+from\s+public\.p2p_orders/i);
});
