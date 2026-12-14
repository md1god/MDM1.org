import test from 'node:test';
import assert from 'node:assert/strict';
import { sendDailyReminder } from '../src/reminder.js';

const env = {
  TELEGRAM_BOT_TOKEN: 'TEST_TELEGRAM_TOKEN',
  TELEGRAM_OWNER_CHAT_ID: '12345',
  SUPABASE_URL: 'https://sb.test',
  SUPABASE_SERVICE_ROLE_KEY: 'TEST_SUPABASE_KEY'
};

function mockFetch(t, handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return handler(String(url), init || {});
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

test('the daily reminder reads agent_bridge and messages the owner chat', async (t) => {
  const calls = mockFetch(t, (url) => {
    if (url.includes('/rest/v1/agent_bridge')) return json([{ id: 8 }, { id: 9 }, { id: 11 }]);
    if (new URL(url).hostname === 'api.telegram.org') return json({ ok: true, result: { message_id: 99 } });
    return json({}, 404);
  });
  const result = await sendDailyReminder(env);
  assert.equal(result.ok, true);
  assert.equal(result.messageId, 99);
  assert.equal(result.pending, 3);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/sb\.test\/rest\/v1\/agent_bridge\?/);
  assert.equal(calls[0].init.method, undefined, 'read-only select, no write');
  const body = JSON.parse(calls[1].init.body);
  assert.equal(body.chat_id, '12345');
  assert.match(body.text, /agent_bridge/);
  assert.match(body.text, /3/);
});

test('a Supabase failure still sends the reminder', async (t) => {
  const calls = mockFetch(t, (url) => {
    if (url.includes('/rest/v1/agent_bridge')) return json({ message: 'boom' }, 500);
    return json({ ok: true, result: { message_id: 100 } });
  });
  const result = await sendDailyReminder(env);
  assert.equal(result.pending, null);
  assert.equal(result.messageId, 100);
  assert.equal(calls.length, 2);
});

test('missing Telegram secrets fail closed', async () => {
  await assert.rejects(() => sendDailyReminder({}), /Telegram secrets/);
  await assert.rejects(() => sendDailyReminder({ ...env, TELEGRAM_OWNER_CHAT_ID: '' }), /Telegram secrets/);
});

test('a network failure never echoes the bot token', async (t) => {
  mockFetch(t, (url) => {
    if (url.includes('/rest/v1/agent_bridge')) return json([]);
    return Promise.reject(new TypeError('Failed to fetch'));
  });
  await assert.rejects(async () => {
    try { await sendDailyReminder(env); } catch (e) { throw e; }
  }, (e) => {
    assert.doesNotMatch(String(e.message), /TEST_TELEGRAM_TOKEN/);
    return /Telegram request failed/.test(String(e.message));
  });
});
