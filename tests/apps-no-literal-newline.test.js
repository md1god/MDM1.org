'use strict';
/* Generated apps once shipped join('\\n') / split('\\n'), which is a literal
   backslash + n instead of a line break. Keep that pattern out of apps/. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'apps');
test('apps do not use an escaped backslash before n in join/split', () => {
  const bad = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    if (/(?:join|split)\('\\\\n'\)/.test(text)) bad.push(name);
  }
  assert.deepStrictEqual(bad, []);
});
