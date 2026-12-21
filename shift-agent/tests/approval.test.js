import test from 'node:test';
import assert from 'node:assert/strict';
import { _internals } from '../src/index.js';

function fakeStore({ source = 'forobeta', posted = 0, queued = 0, replyStatus = 'needs_owner' } = {}) {
  const lead = { id: 'lead-1', source, status: 'needs_owner', reason: '' };
  const reply = { id: 'reply-1', status: replyStatus };
  return {
    lead,
    reply,
    async getLead() { return lead; },
    async latestReplyForLead() { return reply; },
    async updateLead(_id, patch) { Object.assign(lead, patch); },
    async markReply(_id, status, detail) { reply.status = status; reply.detail = detail; },
    async countPostedToday() { return posted; },
    async countQueuedToday() { return queued; },
  };
}

test('a public reply enters the executor queue only after the owner approves it', async () => {
  const store = fakeStore();
  const result = await _internals.applyDecision(store, 'lead-1', 'approve');
  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  assert.equal(store.lead.status, 'queued');
  assert.equal(store.reply.status, 'queued');
});

test('skip permanently removes the draft from the posting queue', async () => {
  const store = fakeStore();
  const result = await _internals.applyDecision(store, 'lead-1', 'skip');
  assert.equal(result.ok, true);
  assert.equal(result.skipped, true);
  assert.equal(store.lead.status, 'skipped');
  assert.equal(store.reply.status, 'skipped');
});

test('the daily approved-post cap is enforced when the owner approves', async () => {
  const store = fakeStore({ posted: 5 });
  const result = await _internals.applyDecision(store, 'lead-1', 'approve');
  assert.equal(result.ok, false);
  assert.equal(result.error, 'daily cap reached');
  assert.equal(store.lead.status, 'needs_owner');
  assert.equal(store.reply.status, 'needs_owner');
});
