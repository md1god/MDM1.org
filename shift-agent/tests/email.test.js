import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRawEmail, classifyEmail, redactSnippet, processEmail, replySubjectOf } from '../src/email.js';
import { _internals } from '../src/index.js';

class FakeEmailStore {
  constructor() { this.rows = new Map(); }
  async insertEmail(row) {
    if (this.rows.has(row.id)) return 'duplicate';
    this.rows.set(row.id, { ...row, telegram_notified: 0, detail: '' });
    return 'inserted';
  }
  async getEmail(id) { return this.rows.get(id) || null; }
  async updateEmail(id, patch) { Object.assign(this.rows.get(id), patch); }
}

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }
function qp(s) {
  return [...Buffer.from(s, 'utf8')].map((b) => '=' + b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

test('parses a plain message with an encoded-word Arabic subject', () => {
  const subject = 'أحتاج إصلاح موقعي بسرعة';
  const raw = [
    'From: Sara <sara@example.com>',
    'To: info@mdm1.org',
    `Subject: =?utf-8?B?${b64(subject)}?=`,
    'Message-ID: <m1@example.com>',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'مرحبا، موقعي على ووردبريس لا يعمل منذ أمس وأحتاج مساعدة. الميزانية 200 دولار.',
  ].join('\n');
  const msg = parseRawEmail(raw);
  assert.equal(msg.from, 'sara@example.com');
  assert.equal(msg.fromName, 'Sara');
  assert.equal(msg.subject, subject);
  assert.ok(msg.body.includes('ووردبريس'));
});

test('decodes quoted-printable Arabic in a multipart body and ignores the HTML part', () => {
  const plain = 'أحتاج مساعدة في موقعي، توقف عن العمل اليوم.';
  const raw = [
    'From: omar@example.com',
    'To: info@mdm1.org',
    'Subject: Website help',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="BOUND"',
    '',
    '--BOUND',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    qp(plain),
    '--BOUND',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>HTML MARKER SHOULD NOT WIN</p>',
    '--BOUND--',
  ].join('\n');
  const msg = parseRawEmail(raw);
  assert.ok(msg.body.includes('أحتاج مساعدة'), msg.body);
  assert.ok(!msg.body.includes('HTML MARKER'));
});

test('decodes a base64 text part', () => {
  const raw = [
    'From: a@b.example',
    'Subject: hi',
    'Content-Type: multipart/mixed; boundary="B2"',
    '',
    '--B2',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64('Budget is 150 USD, please fix my WordPress site.'),
    '--B2--',
  ].join('\n');
  const msg = parseRawEmail(raw);
  assert.ok(msg.body.includes('150 USD'));
});

test('classification covers security, platform, newsletter, reply, client, other', () => {
  const base = { from: 'x@example.com', subject: '', body: '', inReplyTo: '', references: '', listUnsubscribe: false };
  assert.equal(classifyEmail({ ...base, subject: 'Your verification code', body: 'code 481516' }).category, 'security');
  assert.equal(classifyEmail({ ...base, from: 'no-reply@workana.com', subject: 'You received a proposal', body: 'client sent you a message' }).category, 'platform');
  assert.equal(classifyEmail({ ...base, from: 'news@shop.example', subject: 'Weekly newsletter', body: 'deals', listUnsubscribe: true }).category, 'newsletter');
  assert.equal(classifyEmail({ ...base, subject: 'Re: Your offer', body: 'thanks, sounds good', inReplyTo: '<m1@x>' }).category, 'reply');
  assert.equal(classifyEmail({ ...base, subject: 'Fix my site', body: 'My WordPress website is broken, budget $200, need help please' }).category, 'client');
  assert.equal(classifyEmail({ ...base, subject: 'شكرًا', body: 'شكرًا لكم على الخدمة' }).category, 'other');
});

test('snippets redact long digit codes and security bodies are never kept', () => {
  const snippet = redactSnippet('my code is 123456 and budget 500 dollars', 'client');
  assert.ok(!snippet.includes('123456'));
  assert.ok(snippet.includes('500'));
  assert.equal(redactSnippet('anything at all 9999', 'security'), '');
});

test('a client inquiry is drafted, stored short, and notified with approve/skip', async () => {
  const store = new FakeEmailStore();
  const sent = [];
  const msg = {
    from: 'sara@example.com', fromName: 'Sara', to: 'info@mdm1.org',
    subject: 'WordPress site broken', body: 'My WordPress site is broken since yesterday, budget $200, please help.',
    date: '2026-12-16T10:00:00Z', messageId: '<client-1@example.com>', inReplyTo: '', references: '', listUnsubscribe: false, headers: {},
  };
  const out = await processEmail(msg, {
    store, ai: null,
    notify: async (text, keyboard) => { sent.push({ text, keyboard }); return { ok: true }; },
  });
  assert.equal(out.category, 'client');
  assert.equal(out.drafted, true);
  assert.equal(out.notified, true);
  const row = store.rows.get(out.id);
  assert.equal(row.status, 'drafted');
  assert.ok(row.draft.includes('49'));
  assert.match(row.draft, /(^|\s)https:\/\/mdm1\.org\/services\/(\s|$)/);
  assert.ok(row.snippet.length <= 300);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].keyboard[0][0].callback_data.startsWith('ea:'));
  assert.ok(sent[0].keyboard[0][1].callback_data.startsWith('es:'));

  const again = await processEmail(msg, { store, ai: null, notify: async () => { sent.push({}); return { ok: true }; } });
  assert.equal(again.duplicate, true);
  assert.equal(sent.length, 1, 'a duplicate message never notifies twice');
});

test('security mail alerts at once but stores no body and no draft', async () => {
  const store = new FakeEmailStore();
  const sent = [];
  const msg = {
    from: 'security@accounts.example.com', fromName: '', to: 'info@mdm1.org',
    subject: 'Your verification code is 481516', body: 'Use code 481516 within 10 minutes.',
    date: '2026-12-16T10:00:00Z', messageId: '<sec-1@example.com>', inReplyTo: '', references: '', listUnsubscribe: false, headers: {},
  };
  const out = await processEmail(msg, { store, ai: null, notify: async (t) => { sent.push(t); return { ok: true }; } });
  assert.equal(out.category, 'security');
  assert.equal(out.drafted, false);
  const row = store.rows.get(out.id);
  assert.equal(row.snippet, '');
  assert.equal(row.draft, '');
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].includes('481516'), 'the code itself is never forwarded to Telegram');
});

test('newsletters are stored silently', async () => {
  const store = new FakeEmailStore();
  let notified = 0;
  const msg = {
    from: 'news@shop.example', fromName: '', to: 'info@mdm1.org',
    subject: 'Weekly deals newsletter', body: 'unsubscribe from deals',
    date: '2026-12-16T10:00:00Z', messageId: '<n1@example.com>', inReplyTo: '', references: '', listUnsubscribe: true, headers: {},
  };
  const out = await processEmail(msg, { store, ai: null, notify: async () => { notified++; return { ok: true }; } });
  assert.equal(out.category, 'newsletter');
  assert.equal(notified, 0);
});

test('approval without a sending provider never marks the mail sent', async () => {
  const store = new FakeEmailStore();
  const msg = {
    from: 'sara@example.com', fromName: 'Sara', to: 'info@mdm1.org',
    subject: 'WordPress site broken', body: 'My WordPress website is broken, budget $200, need help.',
    date: '2026-12-16T10:00:00Z', messageId: '<client-2@example.com>', inReplyTo: '', references: '', listUnsubscribe: false, headers: {},
  };
  const out = await processEmail(msg, { store, ai: null, notify: async () => ({ ok: true }) });
  const res = await _internals.decideEmail({}, store, out.id, 'approve');
  assert.equal(res.ok, false);
  assert.equal(store.rows.get(out.id).status, 'drafted', 'still waiting, not sent');
  const skip = await _internals.decideEmail({}, store, out.id, 'skip');
  assert.equal(skip.ok, true);
  assert.equal(store.rows.get(out.id).status, 'skipped');
});

test('reply subjects keep a single Re prefix', () => {
  assert.equal(replySubjectOf('Fix my site'), 'Re: Fix my site');
  assert.equal(replySubjectOf('Re: Fix my site'), 'Re: Fix my site');
  assert.equal(replySubjectOf(''), 'Re: (بدون موضوع)');
});

test('robots and platform marketing never get a draft; forwarding confirmations are security', () => {
  const base = { from: 'x@example.com', subject: '', body: '', inReplyTo: '', references: '', listUnsubscribe: false };
  const fwd = classifyEmail({ ...base, from: 'forwarding-noreply@google.com', subject: '(Gmail Forwarding confirmation', body: 'has requested to automatically forward mail. please click the link below to confirm the request' });
  assert.equal(fwd.category, 'security');
  assert.equal(fwd.draftable, false);
  const nudge = classifyEmail({ ...base, from: 'upwork@email.upwork.com', subject: 'Polish your profile and snag the spotlight', body: 'optimize your profile' });
  assert.equal(nudge.category, 'platform');
  assert.equal(nudge.draftable, false);
  assert.equal(nudge.activity, false);
  const reply = classifyEmail({ ...base, from: 'admin@forobeta.com', subject: 'Se solicita - Ayuda - Nueva respuesta al tema seguido', body: 'respondió' });
  assert.equal(reply.draftable, false);
  assert.equal(reply.activity, true);
  const robot = classifyEmail({ ...base, from: 'notifications@somewhere.example', subject: 'Your invoice', body: 'hello' });
  assert.equal(robot.draftable, false);
});

test('links in snippets are reduced to their host so one-time tokens never reach Telegram', () => {
  const s = redactSnippet('confirm: https://mail-settings.google.com/mail/vf-ANGjdJ9gfBQ29NUkCUUDqkaGARuaC4M done', 'client');
  assert.ok(!s.includes('ANGjdJ9'));
  assert.ok(s.includes('mail-settings.google.com'));
});
