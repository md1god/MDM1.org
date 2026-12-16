import test from 'node:test';
import assert from 'node:assert/strict';
import { sendMessage, parseCallback, emailVerdictKeyboard, telegramConfigured } from '../src/telegram.js';

async function withFetchStub(fn, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return fn(String(url), init, calls);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const okTelegram = async () => ({
  ok: true,
  json: async () => ({ ok: true, result: { message_id: 7 } }),
});

test('direct telegram sends explicit UTF-8 JSON and Arabic arrives intact', async () => {
  const arabic = 'اختبار عربي سليم — المزامنة تعمل ✅';
  await withFetchStub(okTelegram, async (calls) => {
    const env = { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_CHAT_ID: '42' };
    const out = await sendMessage(env, arabic);
    assert.equal(out.ok, true);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes('/sendMessage'));
    assert.match(calls[0].init.headers['content-type'], /application\/json; charset=utf-8/);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.text, arabic, 'Arabic text must round-trip byte-for-byte, never ???');
    assert.equal(body.chat_id, '42');
  });
});

test('without a direct token the mdm1-mcp notify proxy is used with its secret', async () => {
  await withFetchStub(okTelegram, async (calls) => {
    const env = { MDM1_NOTIFY_URL: 'https://mdm1-mcp.example.workers.dev/notify', MDM1_NOTIFY_SECRET: 'shared-secret' };
    assert.equal(telegramConfigured(env), true);
    const out = await sendMessage(env, 'تنبيه بالعربية', [[{ text: 'موافقة', callback_data: 'ea:0123456789abcdef' }]]);
    assert.equal(out.ok, true);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes('/notify'));
    assert.equal(calls[0].init.headers['x-mdm1-notify-secret'], 'shared-secret');
    assert.match(calls[0].init.headers['content-type'], /charset=utf-8/);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.action, 'send');
    assert.equal(body.text, 'تنبيه بالعربية');
    assert.deepEqual(body.reply_markup.inline_keyboard[0][0].callback_data, 'ea:0123456789abcdef');
  });
});

test('no transport means a skipped no-op and no fetch at all', async () => {
  await withFetchStub(okTelegram, async (calls) => {
    const out = await sendMessage({}, 'hello');
    assert.equal(out.ok, false);
    assert.match(out.skipped || '', /not configured/);
    assert.equal(calls.length, 0);
  });
});

test('the service binding is preferred over the public workers.dev URL', async () => {
  await withFetchStub(async () => { throw new Error('public fetch must not be used'); }, async (calls) => {
    let bound = null;
    const env = {
      MDM1_NOTIFY_SECRET: 'shared-secret',
      MDM1_NOTIFY: {
        fetch: async (req) => {
          bound = req;
          return { ok: true, json: async () => ({ ok: true, result: { message_id: 9 } }) };
        },
      },
    };
    const out = await sendMessage(env, 'عبر الرابط الداخلي');
    assert.equal(out.ok, true);
    assert.ok(bound, 'binding fetch was used');
    assert.equal(bound.headers.get('x-mdm1-notify-secret'), 'shared-secret');
    assert.match(bound.headers.get('content-type'), /charset=utf-8/);
    const body = JSON.parse(await bound.text());
    assert.equal(body.action, 'send');
    assert.equal(body.text, 'عبر الرابط الداخلي');
    assert.equal(calls.length, 0, 'global fetch untouched');
  });
});

test('callback parsing keeps lead shapes and adds email shapes', () => {
  const id = '0123456789abcdef';
  assert.deepEqual(parseCallback('a:' + id), { action: 'approve', leadId: id });
  assert.deepEqual(parseCallback('s:' + id), { action: 'skip', leadId: id });
  assert.deepEqual(parseCallback('ea:' + id), { action: 'approve', emailId: id, kind: 'email' });
  assert.deepEqual(parseCallback('es:' + id), { action: 'skip', emailId: id, kind: 'email' });
  assert.equal(parseCallback('ea:not-hex'), null);
  assert.equal(parseCallback('x:' + id), null);
  const kb = emailVerdictKeyboard({ id });
  assert.equal(kb.length, 1);
  for (const btn of kb[0]) assert.ok(Buffer.byteLength(btn.callback_data) <= 64);
});
