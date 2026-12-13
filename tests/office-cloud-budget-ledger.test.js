'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('fs'); const path=require('path');
test('cloud budget ledger migration has atomic reserve/settle/release RPCs', () => {
  const sql = fs.readFileSync(path.join(__dirname,'..','supabase','migrations','030_office_cloud_budget_ledger.sql'),'utf8');
  assert.match(sql, /create table if not exists public\.office_budget_ledger/);
  assert.match(sql, /create table if not exists public\.office_budget_reservations/);
  assert.match(sql, /create or replace function public\.office_reserve_budget/);
  assert.match(sql, /create or replace function public\.office_settle_budget/);
  assert.match(sql, /create or replace function public\.office_release_budget/);
  assert.match(sql, /for update/);
  assert.match(sql, /idempotent/);
  assert.match(sql, /monthly_budget_exceeded/);
});
