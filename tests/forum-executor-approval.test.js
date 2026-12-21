'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/forum-executor.yml'), 'utf8');
const script = fs.readFileSync(path.join(root, 'scripts/forum_reply_executor.py'), 'utf8');
const scout = fs.readFileSync(path.join(root, 'shift-agent/src/scout.js'), 'utf8');

test('forum executor has no unattended schedule and requires a manual approval input', () => {
  assert.doesNotMatch(workflow, /schedule:/);
  assert.match(workflow, /owner_approved:/);
  assert.match(workflow, /if: inputs\.owner_approved == true \|\| inputs\.dry_run == true/);
  assert.match(workflow, /OWNER_APPROVED:/);
});

test('the posting script refuses to send unless explicitly approved', () => {
  assert.match(script, /OWNER_APPROVED/);
  assert.match(script, /Owner approval is required/);
});

test('scouting creates review drafts and never auto-queues a public reply', () => {
  assert.match(scout, /status = 'needs_owner'/);
  assert.match(scout, /waiting for explicit owner approval/);
  assert.doesNotMatch(scout, /status = 'queued';\s*\n\s*reason = 'public help request/);
});
