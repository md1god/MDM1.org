'use strict';
/* Ad reports: identity must come from the server (auth.uid / request hash),
   never from a client name, and abuse limits must not need new storage. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const sql = read('supabase/migrations/033_ads_report_identity_hardening.sql');
const market = read('js/market.js');

test('signed-in identity comes from auth.uid and the client name is not trusted', () => {
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /identity := 'u:' \|\| uid::text/);
  /* p_reporter is only a hash component in the visitor branch, never the identity. */
  assert.match(sql, /identity := 'v:' \|\| left\(encode\(sha256/);
  assert.doesNotMatch(sql, /identity := .*p_reporter/);
  assert.match(sql, /insert into public\.ad_reports\(ad_id, reporter_id, reason\)\s*select p_ad_id, identity/);
});

test('the visitor path uses request headers (ip + user agent) with a token fallback', () => {
  assert.match(sql, /current_setting\('request\.headers', true\)/);
  assert.match(sql, /x-forwarded-for/);
  assert.match(sql, /user-agent/);
  /* A missing header block must not break reporting (SQL editor / old clients). */
  assert.match(sql, /exception when others then/);
  assert.match(sql, /elsif char_length\(token\) >= 8 then/);
  assert.match(sql, /v:t:/);
});

test('duplicates and flooding are limited from existing rows only (free plan)', () => {
  assert.match(sql, /on conflict \(ad_id, reporter_id\) do nothing/);
  assert.match(sql, /interval '1 hour'/);
  assert.match(sql, /interval '1 day'/);
  assert.match(sql, /hour_count >= 5/);
  assert.match(sql, /day_count >= 20/);
  assert.match(sql, /create index if not exists ad_reports_reporter_time_idx/);
  assert.doesNotMatch(sql, /create table/i, 'no new table: the free plan and storage limit stay untouched');
});

test('a report never changes ad visibility and admin moderation is preserved', () => {
  assert.doesNotMatch(sql, /update\s+public\.ads/i);
  assert.doesNotMatch(sql, /delete\s+from\s+public\.ads/i);
  assert.match(sql, /grant execute on function public\.report_ad\(uuid, text, text\) to anon, authenticated/);
  assert.match(sql, /revoke all on function public\.report_ad\(uuid, text, text\) from public/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = public/);
  assert.match(sql, /returns boolean/);
});

test('the frontend keeps the same RPC signature and its per-tab privacy design', () => {
  assert.match(market, /sb\.rpc\('report_ad',\s*\{[^}]*p_ad_id: a\.id, p_reporter: clientId\(\)/);
  assert.match(market, /sessionStorage\.getItem\('mdm1_cid'\)/);
  assert.match(market, /localStorage\.removeItem\('mdm1_cid'\)/);
  assert.doesNotMatch(market, /localStorage\.setItem\('mdm1_visitor'/, 'no persistent identifier is written');
  assert.match(market, /لم يُسجَّل بلاغ جديد/, 'a refused report is not shown as success');
});

test('the migration is registered in the apply script with a real verification', () => {
  const apply = read('scripts/apply_supabase_migrations.py');
  assert.match(apply, /033_ads_report_identity_hardening\.sql/);
  assert.match(apply, /'report_ad_identity'/);
  assert.match(apply, /uses_auth_uid/);
  assert.match(apply, /rate_limited/);
});
