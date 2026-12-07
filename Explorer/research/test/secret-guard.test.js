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
