'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readMigration(name) {
  return fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', name), 'utf8');
}
function functionBody(sql, name) {
  const start = sql.indexOf('create or replace function public.' + name + '(');
  assert.notEqual(start, -1, 'missing function ' + name);
  const bodyStart = sql.indexOf('as $$', start);
  assert.notEqual(bodyStart, -1, 'missing function body for ' + name);
  const bodyEnd = sql.indexOf('$$;', bodyStart + 5);
  assert.notEqual(bodyEnd, -1, 'unterminated function body for ' + name);
  return sql.slice(bodyStart + 5, bodyEnd);
}

test('v1 cloud budget migration defines the original ledger and RPC surface', () => {
  const sql = readMigration('030_office_cloud_budget_ledger.sql');
  assert.ok(sql.includes('create table if not exists public.office_budget_ledger'));
  assert.ok(sql.includes('create table if not exists public.office_budget_reservations'));
  assert.ok(sql.includes('create or replace function public.office_reserve_budget'));
  assert.ok(sql.includes('create or replace function public.office_settle_budget'));
  assert.ok(sql.includes('create or replace function public.office_release_budget'));
});

test('monthly spend is aggregated from daily spend instead of per-day monthly snapshots', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  assert.ok(sql.includes('create table if not exists public.office_budget_month_ledger'));
  assert.ok(sql.includes('primary key (tenant_id, period_month)'));
  assert.ok(sql.includes('sum(d.spent_day_usd)'));
  assert.ok(sql.includes('monthly_budget_exceeded'));
  assert.ok(sql.includes('office_budget_month_ledger'));
});

test('reservation periods are backfilled in UTC and retained as non-null dates', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  assert.ok(sql.includes("period_day = (created_at at time zone 'UTC')::date"));
  assert.ok(sql.includes("period_month = date_trunc('month', created_at at time zone 'UTC')::date"));
  assert.ok(sql.includes('alter column period_month set not null'));
  assert.ok(sql.includes('alter column period_day set not null'));
  assert.ok(sql.includes('request_fingerprint text'));
});

test('settle and release update the exact month/day attached to the reservation', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const settle = functionBody(sql, 'office_budget_settle_internal');
  const release = functionBody(sql, 'office_budget_release_internal');
  for (const body of [settle, release]) {
    assert.ok(body.includes('v_res.period_month'));
    assert.ok(body.includes('v_res.period_day'));
    assert.ok(!body.includes('v_month date :='));
    assert.ok(!body.includes('v_day date :='));
  }
});

test('reservation IDs are idempotent only for the same canonical request fingerprint', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const reserve = functionBody(sql, 'office_budget_reserve_internal');
  assert.ok(reserve.includes('md5(jsonb_build_object'));
  for (const field of ['tenant_id', 'amount_usd', 'monthly_limit_usd', 'daily_limit_usd', 'plan_id', 'task_id', 'provider', 'model', 'meta']) {
    assert.ok(reserve.includes("'" + field + "'"), 'fingerprint must include ' + field);
  }
  assert.ok(reserve.includes('request_fingerprint is distinct from v_fingerprint'));
  assert.ok(reserve.includes('idempotency_conflict'));
});

test('concurrent reservations lock month before day before reservation lookup', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  const reserve = functionBody(sql, 'office_budget_reserve_internal');
  const monthLock = reserve.indexOf('from public.office_budget_month_ledger');
  const dayLock = reserve.indexOf('from public.office_budget_ledger');
  const reservationRead = reserve.indexOf('from public.office_budget_reservations');
  assert.ok(monthLock >= 0 && dayLock > monthLock && reservationRead > dayLock);
  assert.ok(reserve.includes('for update'));
});

test('client RPCs derive the tenant from auth.uid; explicit-tenant RPCs are service-role-only', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql');
  for (const name of ['office_reserve_budget', 'office_settle_budget', 'office_release_budget']) {
    const body = functionBody(sql, name).toLowerCase();
    assert.ok(body.includes('auth.uid()'));
    assert.ok(body.includes("auth.role() is distinct from 'authenticated'"));
  }
  for (const name of ['office_reserve_budget_service', 'office_settle_budget_service', 'office_release_budget_service']) {
    const body = functionBody(sql, name).toLowerCase();
    assert.ok(body.includes("auth.role() is distinct from 'service_role'"));
  }
  assert.ok(sql.includes('to service_role;'));
});

test('internal helpers are not executable by API roles and table writes stay RPC-only', () => {
  const sql = readMigration('031_office_cloud_budget_ledger_hardening.sql').toLowerCase();
  assert.ok(sql.includes('from public, anon, authenticated, service_role'));
  assert.ok(sql.includes('revoke all on public.office_budget_month_ledger from public, anon, authenticated'));
  assert.ok(sql.includes('revoke all on public.office_budget_ledger from public, anon, authenticated'));
  assert.ok(sql.includes('revoke all on public.office_budget_reservations from public, anon, authenticated'));
});
