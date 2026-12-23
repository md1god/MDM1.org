'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const repoRoot = path.join(__dirname, '..');

const migration = fs.readFileSync(
  path.join(repoRoot, 'supabase/migrations/035_p2p_reports_insert_hardening.sql'),
  'utf8'
);

test('P2P report insertion cannot forge moderation status', () => {
  assert.match(migration, /status\s*=\s*'open'/i);
  assert.match(migration, /reporter_id\s*=\s*\(select auth\.uid\(\)\)/i);
});

test('P2P order reports are limited to actual order participants', () => {
  assert.match(migration, /auth\.uid\(\)\)\s+in\s*\(o\.buyer_id,\s*o\.seller_id\)/i);
});

test('P2P reports target exactly one existing listing or participant order', () => {
  assert.match(migration, /listing_id\s+is\s+not\s+null\s+and\s+order_id\s+is\s+null/i);
  assert.match(migration, /listing_id\s+is\s+null\s+and\s+order_id\s+is\s+not\s+null/i);
  assert.match(migration, /exists\s*\(\s*select\s+1\s+from\s+public\.p2p_listings/i);
  assert.match(migration, /exists\s*\(\s*select\s+1\s+from\s+public\.p2p_orders/i);
});

const marketplace = fs.readFileSync(
  path.join(repoRoot, 'js/pilot-marketplace.js'),
  'utf8'
);

test('P2P listing images are restricted to the seller-owned public storage folder', () => {
  assert.match(marketplace, /sb\.storage\.from\('p2p-product-images'\)/);
  assert.match(marketplace, /u\.origin!==probe\.origin/);
  assert.match(marketplace, /x\.seller_id\+'\//);
  assert.match(marketplace, /referrerPolicy='no-referrer'/);
  assert.doesNotMatch(marketplace, /im\.src=x\.image_paths\[0\]/);
  assert.equal((marketplace.match(/let image=safeImage\(x\)/g) || []).length, 2);
});

test('P2P review insert policy binds seller_id to the completed order seller', () => {
  const migration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/038_p2p_review_seller_binding.sql'),
    'utf8',
  ).toLowerCase();
  assert.match(migration, /o\.seller_id\s*=\s*p2p_reviews\.seller_id/);
  assert.match(migration, /o\.buyer_id\s*=\s*\(select auth\.uid\(\)\)/);
  assert.match(migration, /o\.status\s*=\s*'completed'/);
  assert.doesNotMatch(migration, /o\.seller_id\s*=\s*o\.seller_id/);
});
