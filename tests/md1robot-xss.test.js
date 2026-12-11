'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'md1robot.html'), 'utf8');

test('robot dashboard renders remote API text without HTML injection', () => {
  assert.match(html, /const theories = Array\.isArray\(data\.theories\) \? data\.theories : \[\]/);
  assert.match(html, /document\.createElement\('li'\)/);
  assert.match(html, /statement = document\.createTextNode\(/);
  assert.match(html, /details\.textContent =/);
  assert.match(html, /list\.replaceChildren\(\)/);
  assert.doesNotMatch(html, /list\.innerHTML\s*=/);
  assert.doesNotMatch(html, /\$\{\s*theory\.statement\s*\}/);
});

test('robot dashboard bounds remote list rendering and tolerates invalid numeric fields', () => {
  assert.match(html, /theories\.slice\(0, 100\)/);
  assert.match(html, /Number\.isFinite\(number\)/);
  assert.match(html, /Number\.isFinite\(confidence\)/);
  assert.match(html, /Number\.isFinite\(evidence\)/);
});
