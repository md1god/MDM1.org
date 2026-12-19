import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchReddit } from '../src/sources.js';

test('a reddit 403 stops at the first request and is reported once', async () => {
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response('blocked', { status: 403 });
  };
  try {
    await assert.rejects(
      () => fetchReddit(new Date('2026-12-18T09:00:00Z')),
      /reddit unavailable: forhire: 403/,
    );
    assert.equal(calls.length, 1, 'no retry for the other subreddits or the old.reddit mirror');
  } finally {
    globalThis.fetch = oldFetch;
  }
});
