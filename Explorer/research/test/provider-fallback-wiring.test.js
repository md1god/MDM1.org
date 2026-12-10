'use strict';
/* Regression: a single failing model must not disable the sound or muqattaat reading agents. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('sound and muqattaat reading agents use the multi-provider fallback', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'mufassir.js'), 'utf8');
  assert.doesNotMatch(source, /var profile = state\.provider;[\s\S]{0,300}?Providers\.generate\(profile/,
    'reading agents must not call a single profile directly');
  const fallbackUses = [...source.matchAll(/runWithProviders\(list, \{ system: system, prompt: prompt/g)];
  assert.ok(fallbackUses.length >= 2, 'both reading agents must use the fallback chain');
  assert.match(source, /var list = providerList\(\)\.filter\(usable\);/);
});
