'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const RC = require('../run-compare.js');

const A = { question: 'ما معنى الرحمة؟', created: '2026-12-01T00:00:00Z', modelFamilies: [{ family: 'openai' }, { family: 'google' }], nextTests: ['t1'],
  claims: [{ text: 'الرحمة صفة تتصل بالخلق والهداية', status: 'candidate', ayahRefs: ['1:1', '2:2'] }, { text: 'ادعاء خاص بالأول عن الميزان', status: 'candidate' }] };
const B = { question: 'ما معنى الرحمه', created: '2026-12-05T00:00:00Z', modelFamilies: [{ family: 'openai' }, { family: 'anthropic' }], nextTests: ['t1', 't2'],
  claims: [{ text: 'الرحمة صفة تتصل بالخلق و الهداية أيضا', status: 'supported', ayahRefs: ['1:1'] }, { text: 'ادعاء جديد تماما عن الصبر', status: 'candidate' }] };

test('matches similar claims, flags status and ref changes, lists unique ones', () => {
  const r = RC.compare(A, B);
  assert.equal(r.sameQuestion, true);
  assert.equal(r.shared.length, 1);
  assert.deepEqual(r.shared[0].statusChanged, { from: 'candidate', to: 'supported' });
  assert.deepEqual(r.shared[0].refsOnlyInA, ['2:2']);
  assert.equal(r.onlyInA.length, 1); assert.equal(r.onlyInB.length, 1);
  assert.deepEqual(r.families, { onlyInA: ['google'], onlyInB: ['anthropic'] });
  assert.deepEqual(r.nextTests.onlyInB, ['t2']);
});

test('prototype-named tokens are compared literally, not as inherited keys', () => {
  const a = { question: 'q', claims: [{ text: 'constructor' }], modelFamilies: ['constructor'], nextTests: ['constructor'] };
  const b = { question: 'q', claims: [{ text: 'toString' }], modelFamilies: ['toString'], nextTests: ['toString'] };
  const r = RC.compare(a, b);
  assert.equal(r.shared.length, 0, 'constructor must not match toString');
  assert.deepEqual(r.onlyInA, ['constructor']);
  assert.deepEqual(r.onlyInB, ['toString']);
  assert.deepEqual(r.families, { onlyInA: ['constructor'], onlyInB: ['toString'] });
  assert.deepEqual(r.nextTests, { onlyInA: ['constructor'], onlyInB: ['toString'] });
  assert.equal(RC.norm('constructor').length, 1);
});

test('empty or missing entries do not throw and markdown carries the caveat', () => {
  assert.doesNotThrow(() => RC.compare(null, undefined));
  const md = RC.toMarkdown(A, B, RC.compare(A, B));
  assert.ok(md.includes('التشابه لا يعني الصحة')); assert.ok(md.includes('ادعاءات مشتركة (1)'));
});
