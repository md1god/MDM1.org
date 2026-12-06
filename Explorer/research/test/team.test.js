'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');


test('pickAgent skips disabled agents and does not match "كم" inside words', () => {
  const T = require('../team.js');
  const mk = (k, en) => T.makeAgent({ roleKey: k, name: k, enabled: en });
  const team = [mk('manager', true), mk('hadith', false), mk('statistics', true), mk('quran-text', true)];
  assert.equal(T.pickAgent(team, 'ما حكم هذا الحديث').roleKey, 'manager');
  assert.equal(T.pickAgent(team, 'ما حكم الصلاة').roleKey, 'quran-text');
  assert.equal(T.pickAgent(team, 'كم مرة ذكرت الرحمة').roleKey, 'statistics');
});
