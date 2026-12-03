'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'office', 'standalone-model.part.js'), 'utf8');

test('automatic provider fallback includes every configured provider in priority order', () => {
  const start = source.indexOf('var order = [\'zen\', \'groq\', \'openrouter\'];', source.indexOf('function aiGenerateRaw'));
  assert.notEqual(start, -1, 'auto routing priority must remain Zen, Groq, OpenRouter');
  const block = source.slice(start, start + 900);
  assert.match(block, /var autoChain = order\.filter\(function \(m\) \{ return providerConfigured\(m\) && chatUsable\(m\); \}\);/);
  assert.doesNotMatch(block, /providerCache\[m\]\.connected/, 'a cached model-list result must not gate fallback eligibility');
});
