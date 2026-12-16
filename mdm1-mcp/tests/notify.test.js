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

function reportEnv(extra) {
  return { ...env, SUPABASE_SERVICE_ROLE_KEY: 'service-key-test', ...(extra || {}) };
}

test('a report row is written once to agent_bridge as UTF-8 and returns its id', async (t) => {
  const arabic = 'تقرير تفعيل الحسابات: Codeur موثّق، Workana مفعّل.';
  const calls = mockFetch(t, (url) => {
    assert.ok(url.endsWith('/rest/v1/agent_bridge'), url);
    return json([{ id: 77 }], 201);
  });
  const res = await worker.fetch(notifyRequest({ action: 'report', kind: 'report', status: 'done', platform: 'codeur+workana+paypal', body: arabic }), reportEnv());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.result.id, 77);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.match(calls[0].init.headers['content-type'], /charset=utf-8/);
  const row = JSON.parse(calls[0].init.body);
  assert.equal(row.kind, 'report');
  assert.equal(row.status, 'done');
  assert.equal(row.body, arabic);
  assert.ok(!('password' in row));
});

test('a report without the service key fails closed without any write', async (t) => {
  const calls = mockFetch(t, () => json([{ id: 1 }], 201));
  const res = await worker.fetch(notifyRequest({ action: 'report', body: 'x' }), env);
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

test('a report with an empty body is rejected before any write', async (t) => {
  const calls = mockFetch(t, () => json([{ id: 1 }], 201));
  const res = await worker.fetch(notifyRequest({ action: 'report', body: '   ' }), reportEnv());
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test('a read-back by id returns the stored row and writes nothing', async (t) => {
  const calls = mockFetch(t, (url) => {
    assert.match(url, /agent_bridge\?select=.*&id=eq\.13$/);
    return json([{ id: 13, kind: 'report', status: 'done', body: 'تقرير عربي سليم' }]);
  });
  const res = await worker.fetch(notifyRequest({ action: 'report', id: 13 }), reportEnv());
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.result.id, 13);
  assert.equal(data.result.body, 'تقرير عربي سليم');
  assert.equal(calls[0].init.method, undefined, 'read-back is a GET, never a POST');
});
