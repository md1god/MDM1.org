'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const util = require('../util.js');

// Fake, non-functional sample tokens built at runtime so no real-looking secret sits in the repo.
const fake = {
  or: 'sk-or-v1-' + 'a1b2c3d4'.repeat(6),
  oc: 'oc_sk_' + 'Ab12Cd34'.repeat(4),
  groq: 'gsk_' + 'Zx9Yw8Vu'.repeat(4),
  google: 'AIza' + 'Q1w2E3r4'.repeat(5)
};

test('redactSecrets masks provider keys and password lines', () => {
  const src = 'openrouter ' + fake.or + ' و ' + fake.oc + ' و ' + fake.groq + ' و ' + fake.google + '\nPassword_X: Hunter2Hunter2';
  const r = util.redactSecrets(src);
  assert.ok(r.count >= 5);
  Object.values(fake).forEach(v => assert.equal(r.text.includes(v), false));
  assert.equal(r.text.includes('Hunter2Hunter2'), false);
});

test('redactSecrets leaves ordinary Arabic text and verse references alone', () => {
  const src = 'قال تعالى: بسم الله الرحمن الرحيم (الفاتحة 1:1) وفي سورة 18 آية 9';
  const r = util.redactSecrets(src);
  assert.equal(r.count, 0); assert.equal(r.text, src);
});

test('KB never stores a secret found inside an indexed source', async () => {
  const Store = require('../store.js'), Embed = require('../embed.js'), { KB } = require('../kb.js');
  const store = new Store.Store(new Store.MemoryBackend()); const kb = new KB(store, Embed.createEmbedder({ type: 'builtin' }));
  await kb.indexDocument('p', { name: 'keys.txt', text: 'مفتاح الخدمة ' + fake.or + ' نهاية النص مع كلام كافٍ ليُفهرس بشكل سليم هنا' });
  const chunks = (await store.all('chunks')).filter(c => c.projectId === 'p');
  assert.ok(chunks.length >= 1);
  chunks.forEach(c => assert.equal(String(c.text).includes(fake.or), false));
});

test('secret redaction stays linear on adversarial input (repeated eyJ prefixes no longer hang) and still masks real JWTs', () => {
  const U = require('../util.js');
  const t0 = Date.now();
  U.redactSecrets('eyJ'.repeat(300000));
  U.redactSecrets('eyJ' + 'a.'.repeat(300000));
  assert.ok(Date.now() - t0 < 3000, 'must not be quadratic');
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sig = Buffer.from('not-a-real-signature-for-tests-0123456789').toString('base64url');
  const jwt = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ sub: 'test-user', name: 'Test' }) + '.' + sig; // built at runtime, never a literal token
  const out = U.redactSecrets('token is ' + jwt + ' end');
  assert.equal(out.count, 1);
  assert.ok(!out.text.includes(sig));
});
