const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/037_ads_report_rate_limit_serialization.sql'),
  'utf8',
).toLowerCase();
const identityMigration = fs.readFileSync(
  path.join(root, 'supabase/migrations/033_ads_report_identity_hardening.sql'),
  'utf8',
).toLowerCase();

test('serializes report rate-limit check and insert per derived identity', () => {
  const lock = migration.indexOf('pg_advisory_xact_lock(hashtextextended(identity, 0))');
  const hourCount = migration.indexOf('select count(*) into hour_count');
  const dayCount = migration.indexOf('select count(*) into day_count');
  const insert = migration.indexOf('insert into public.ad_reports');
  assert.ok(lock >= 0, 'transaction-scoped identity lock is required');
  assert.ok(hourCount > lock, 'hour counter must run after the lock');
  assert.ok(dayCount > hourCount, 'day counter must run after the hour counter');
  assert.ok(insert > dayCount, 'report insert must run after both counters');
});

test('reporting remains scoped to active ads and never hides an ad automatically', () => {
  assert.match(migration, /where id = p_ad_id and status = 'active' and expires_at > now\(\)/);
  assert.match(migration, /on conflict \(ad_id, reporter_id\) do nothing/);
  assert.doesNotMatch(migration, /update public\.ads/);
});

test('existing public report RPC grants remain intentional and explicit', () => {
  assert.match(identityMigration, /grant execute on function public\.report_ad\(uuid, text, text\) to anon, authenticated/);
  assert.match(identityMigration, /revoke all on public\.ad_reports from anon, authenticated/);
});
