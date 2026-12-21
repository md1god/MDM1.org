'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/office-ai-task-worker-scheduled.yml'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'scripts/office_ai_worker.py'), 'utf8');

test('Office AI queue has a real 15-minute schedule and a manual recovery trigger', () => {
  assert.match(workflow, /schedule:\s*\n\s+- cron: '\*\/15 \* \* \* \*'/);
  assert.match(workflow, /workflow_dispatch:/);
});

test('the scheduled worker targets the current Cloudflare Relay, not the deleted Supabase function', () => {
  assert.match(workflow, /office-relay\.dido599999\.workers\.dev/);
  assert.match(worker, /DEFAULT_RELAY = "https:\/\/office-relay\.dido599999\.workers\.dev"/);
  assert.doesNotMatch(workflow + worker, /fksjltytevcmpjxzamhp\.supabase\.co\/functions\/v1\/office-relay/);
});

test('preflight verifies the worker secret with an invalid owner and cannot claim a real task', () => {
  assert.match(workflow, /00000000-0000-4000-8000-000000000000/);
  assert.match(workflow, /Cloudflare OFFICE_AI_WORKER_SECRET does not match/);
  assert.match(workflow, /steps\.preflight\.outputs\.ready == 'true'/);
});

test('cloud worker drafts are review-only and have no external side effects', () => {
  assert.match(worker, /"taskStatus": "needs_review"/);
  assert.match(worker, /no external tool or side effect was executed/);
});
