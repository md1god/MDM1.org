'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../i18n.js');

test('t() only returns own translation keys (no Object.prototype leak)', () => {
  assert.equal(I.t('toString'), 'toString');
  assert.equal(I.t('constructor'), 'constructor');
  assert.equal(I.t('__proto__'), '__proto__');
  assert.equal(typeof I.t('home'), 'string');
  assert.ok(I.t('home').length > 0);
});

test('ar and en expose the same key set (no silent Arabic fallback in English UI)', () => {
  const ar = Object.keys(I.STRINGS.ar).sort();
  const en = Object.keys(I.STRINGS.en).sort();
  assert.deepEqual(en.filter((k) => !ar.includes(k)), [], 'keys only in en');
  assert.deepEqual(ar.filter((k) => !en.includes(k)), [], 'keys only in ar');
});

test('language toggle switches ar/en and always has a fallback', () => {
  try {
    I.setLang('ar');
    assert.equal(I.dir(), 'rtl');
    const ar = I.t('home');
    I.setLang('en');
    assert.equal(I.dir(), 'ltr');
    assert.equal(I.getLang(), 'en');
    const en = I.t('home');
    assert.ok(en.length > 0);
    assert.notEqual(en, ar);
    // unknown key falls back to the key itself, never undefined
    assert.equal(I.t('a-key-that-does-not-exist'), 'a-key-that-does-not-exist');
  } finally { I.setLang('ar'); }
});
