'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readMigration(name) {
  return fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', name), 'utf8');
}
function functionBody(sql, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sql.match(new RegExp(
    'create or replace function public\\.' + escaped + '[\\s\\S]*?as \\$\\$([\\s\\S]*?)\\$\\$;',
    'i'
  ));
  assert.ok(match, 'missing function ' + name);
  return match[1];
}

test('v1 cloud budget migration defines the original ledger and RPC surface', () => {
  const sql = readMigration('030_office_cloud_budget_ledger.sql');
  assert.match(sql, /create table if not exists public\\.office_budget_ledger/i);
  assert.match(sql, /create table if not exists public\\.office_budget_reservations/i);
  assert.match(sql, /create or replace function public\\.office_reserve_budget/i);
  assert.match(sql, /create or replace function public\\.office_settle_budget/i);
  assert.match(sql, /create or replace function public\\.office_release_budget/i);
});

test('monthly spend is aggregated from daily spend instead of per-day monthly snapshots', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  assert.match(sql, /create table if not exists public\\.office_budget_month_ledger/i);
  assert.match(sql, /primary key \\(tenant_id, period_month\\)/i);
  assert.match(sql, /sum\\(d\\.spent_day_usd\\)/i);
  assert.match(sql, /office_budget_month_ledger[\\s\\S]*spent_month_usd/i);
  assert.match(sql, /monthly_budget_exceeded/i);
});

test('reservation periods are backfilled in UTC and retained as non-null dates', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  assert.match(sql, /period_day = \\(created_at at time zone 'UTC'\\)::date/i);
  assert.match(sql, /period_month = date_trunc\\('month', created_at at time zone 'UTC'\\)::date/i);
  assert.match(sql, /alter column period_month set not null/i);
  assert.match(sql, /alter column period_day set not null/i);
  assert.match(sql, /request_fingerprint text/i);
});

test('settle and release update the exact month/day attached to the reservation', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const settle = functionBody(sql, 'office_budget_settle_internal');
  const release = functionBody(sql, 'office_budget_release_internal');
  for (const body of [settle, release]) {
    assert.match(body, /v_res\\.period_month/i);
    assert.match(body, /v_res\\.period_day/i);
    assert.doesNotMatch(body, /v_month date\\s*:=/i);
    assert.doesNotMatch(body, /v_day date\\s*:=/i);
  }
});

test('reservation IDs are idempotent only for the same canonical request fingerprint', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const reserve = functionBody(sql, 'office_budget_reserve_internal');
  assert.match(reserve, /md5\\(jsonb_build_object/i);
  for (const field of ['tenant_id', 'amount_usd', 'monthly_limit_usd', 'daily_limit_usd', 'plan_id', 'task_id', 'provider', 'model', 'meta']) {
    assert.ok(reserve.includes("'" + field + "'"), 'fingerprint must include ' + field);
  }
  assert.match(reserve, /request_fingerprint is distinct from v_fingerprint/i);
  assert.match(reserve, /idempotency_conflict/i);
});

test('concurrent reservations lock month before day before reservation lookup', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const reserve = functionBody(sql, 'office_budget_reserve_internal');
  const monthLock = reserve.indexOf('from public.office_budget_month_ledger');
  const dayLock = reserve.indexOf('from public.office_budget_ledger');
  const reservationRead = reserve.indexOf('from public.office_budget_reservations');
  assert.ok(monthLock >= 0 && dayLock > monthLock && reservationRead > dayLock);
  assert.match(reserve, /for update/i);
});

test('client RPCs derive the tenant from auth.uid; explicit-tenant RPCs are service-role-only', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  for (const name of ['office_reserve_budget', 'office_settle_budget', 'office_release_budget']) {
    assert.match(functionBody(sql, name), /auth\\.uid\\(\\)/i);
    assert.match(functionBody(sql, name), /auth\\.role\\(\\) is distinct from 'authenticated'/i);
  }
  for (const name of ['office_reserve_budget_service', 'office_settle_budget_service', 'office_release_budget_service']) {
    assert.match(functionBody(sql, name), /auth\\.role\\(\\) is distinct from 'service_role'/i);
  }
  assert.match(sql, /grant execute on function public\\.office_reserve_budget_service[\\s\\S]*?to service_role/i);
  assert.match(sql, /grant execute on function public\\.office_settle_budget_service[\\s\\S]*?to service_role/i);
  assert.match(sql, /grant execute on function public\\.office_release_budget_service[\\s\\S]*?to service_role/i);
});

test('internal helpers are not executable by API roles and table writes stay RPC-only', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  assert.match(sql, /office_budget_reserve_internal[\\s\\S]*?from public, anon, authenticated, service_role/i);
  assert.match(sql, /office_budget_settle_internal[\\s\\S]*?from public, anon, authenticated, service_role/i);
  assert.match(sql, /office_budget_release_internal[\\s\\S]*?from public, anon, authenticated, service_role/i);
  assert.match(sql, /revoke all on public\\.office_budget_month_ledger from public, anon, authenticated/i);
  assert.match(sql, /revoke all on public\\.office_budget_ledger from public, anon, authenticated/i);
  assert.match(sql, /revoke all on public\\.office_budget_reservations from public, anon, authenticated/i);
});
