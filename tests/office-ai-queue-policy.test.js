const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const migration = fs.readFileSync('supabase/migrations/008_office_ai_task_worker.sql', 'utf8');
const relay = fs.readFileSync('supabase/functions/office-relay/index.ts', 'utf8');

test('AI queue is a separate RLS-protected table with no direct client access', () => {
  assert.match(migration, /create table if not exists public\.office_ai_task_queue/i);
  assert.match(migration, /alter table public\.office_ai_task_queue enable row level security/i);
  assert.match(migration, /revoke all on public\.office_ai_task_queue from anon, authenticated/i);
  assert.match(migration, /grant all on public\.office_ai_task_queue to service_role/i);
  assert.match(migration, /unique \(user_id, task_ref\)/i);
});

test('AI task claim is restricted to one owner and uses row locks', () => {
  const start = migration.indexOf('create or replace function public.office_ai_task_claim');
  const end = migration.indexOf('create or replace function public.office_ai_task_finish', start);
  assert.ok(start >= 0 && end > start, 'claim function exists');
  const fn = migration.slice(start, end);
  assert.match(fn, /q\.user_id = p_user_id/i);
  assert.match(fn, /q\.status = 'pending'/i);
  assert.match(fn, /for update skip locked/i);
  assert.match(fn, /interval '15 minutes'/i);
});

test('AI task finish cannot complete another owner\'s or non-running row', () => {
  const start = migration.indexOf('create or replace function public.office_ai_task_finish');
  assert.ok(start >= 0, 'finish function exists');
  const fn = migration.slice(start);
  assert.match(fn, /q\.id = p_id and q\.user_id = p_user_id/i);
  assert.match(fn, /q\.status = 'running'/i);
  assert.match(fn, /p_status not in \('done', 'failed', 'pending'\)/i);
});

test('relay inserts tasks under the verified Google identity, not a caller-supplied user ID', () => {
  const start = relay.indexOf('async function handleAiTaskAdd');
  const end = relay.indexOf('async function handleAiTaskList', start);
  assert.ok(start >= 0 && end > start, 'AI enqueue handler exists');
  const fn = relay.slice(start, end);
  assert.match(fn, /user_id: user\.id/i);
  assert.doesNotMatch(fn, /body\.userId/i);
});

test('AI worker endpoints require their own secret and the configured owner UUID', () => {
  assert.match(relay, /OFFICE_AI_WORKER_SECRET/);
  assert.match(relay, /OFFICE_AI_OWNER_USER_ID/);
  assert.match(relay, /x-office-ai-worker-secret/);
  assert.match(relay, /ownerId !== configuredOwner/);
});

test('Supabase relay never reads provider API keys', () => {
  assert.doesNotMatch(relay, /env\(['"](?:OPENCODE_API_KEY|GROQ_API_KEY|OPENROUTER_API_KEY)['"]\)/);
});
