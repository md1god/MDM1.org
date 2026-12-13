'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'office', 'standalone-model.part.js'), 'utf8');

test('automatic provider fallback includes every configured provider in priority order', () => {
  /* The configured priority stays Zen, Groq, OpenRouter, OpenAI; autoProviderOrder() includes all configured providers and only promotes a
     provider that recently proved it can chat, so a refused provider no longer goes first. */
  assert.match(source, /function autoProviderOrder\(\) \{\s*var base = \['zen', 'groq', 'openrouter', 'openai'\];/, 'base priority must remain Zen, Groq, OpenRouter, OpenAI');
  const start = source.indexOf('var order = autoProviderOrder();', source.indexOf('function aiGenerateRaw'));
  assert.notEqual(start, -1, 'auto routing must use autoProviderOrder()');
  const block = source.slice(start, start + 900);
  assert.match(block, /var autoChain = order\.filter\(function \(m\) \{ return providerConfigured\(m\) && chatUsable\(m\); \}\);/);
  assert.doesNotMatch(block, /providerCache\[m\]\.connected/, 'a cached model-list result must not gate fallback eligibility');
});
