import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const env = {
  TELEGRAM_BOT_TOKEN: 'TEST_TELEGRAM_TOKEN',
  TELEGRAM_OWNER_CHAT_ID: '12345',
  MDM1_NOTIFY_SECRET: 'notify-secret',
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

function notifyRequest(body, secret = 'notify-secret') {
  return new Request('https://mdm1-mcp.example.workers.dev/notify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mdm1-notify-secret': secret },
    body: JSON.stringify(body),
  });
}

test('a wrong notify secret is rejected before anything is sent', async (t) => {
  const calls = mockFetch(t, () => json({ ok: true, result: {} }));
  const res = await worker.fetch(notifyRequest({ action: 'send', text: 'hi' }, 'wrong'), env);
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test('Arabic text is relayed as UTF-8 JSON and arrives intact', async (t) => {
  const arabic = 'تنبيه بالعربية السليمة — المزامنة تعمل ✅';
  const calls = mockFetch(t, (url) => {
    assert.ok(url.includes('/sendMessage'), url);
    return json({ ok: true, result: { message_id: 55 } });
  });
  const res = await worker.fetch(notifyRequest({ action: 'send', text: arabic }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.result.message_id, 55);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.text, arabic, 'never ??? after a console codepage');
  assert.equal(body.chat_id, '12345');
  assert.match(calls[0].init.headers['content-type'], /application\/json; charset=utf-8/);
});

test('the me action proves the bot answers without exposing the token', async (t) => {
  mockFetch(t, () => json({ ok: true, result: { username: 'mdm1_bot' } }));
  const res = await worker.fetch(notifyRequest({ action: 'me' }), env);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.result.username, 'mdm1_bot');
  assert.ok(!JSON.stringify(data).includes('TEST_TELEGRAM_TOKEN'));
});

test('webhook_info returns only the URL', async (t) => {
  mockFetch(t, () => json({ ok: true, result: { url: 'https://shift-agent.example.workers.dev/telegram/webhook' } }));
  const res = await worker.fetch(notifyRequest({ action: 'webhook_info' }), env);
  const data = await res.json();
  assert.equal(data.result.url, 'https://shift-agent.example.workers.dev/telegram/webhook');
});
