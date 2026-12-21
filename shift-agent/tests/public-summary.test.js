import test from 'node:test';
import assert from 'node:assert/strict';
import { _internals } from '../src/index.js';

test('public summary exposes aggregate activity only, not lead or email content', async () => {
  const summary = await _internals.buildPublicSummary({
    async stats() {
      return { leads: 12, needsOwner: 3, queued: 1, posted: 2, sites: 4, checks: 80, emailsDrafted: 2, emails: 9 };
    },
    async lastRuns() {
      return [{ at: '2026-12-21T12:00:00Z', found: 5, drafted: 3, queued: 1, needs_owner: 2, errors: '' }];
    },
    async listHealth() {
      return [{ service: 'github', status: 'ok', checked_at: '2026-12-21T12:30:00Z', error: 'do not expose' }];
    },
  });
  assert.deepEqual(summary.stats, {
    leads: 12, needsOwner: 3, queued: 1, posted: 2, sites: 4, checks: 80, emailsDrafted: 2,
  });
  assert.deepEqual(summary.lastScout, {
    at: '2026-12-21T12:00:00Z', found: 5, drafted: 3, queued: 1, needsOwner: 2, hasErrors: false,
  });
  assert.deepEqual(summary.health, [{ service: 'github', status: 'ok', checkedAt: '2026-12-21T12:30:00Z' }]);
  const json = JSON.stringify(summary);
  assert.doesNotMatch(json, /do not expose|email@example|lead title|token|https:\/\//i);
});

