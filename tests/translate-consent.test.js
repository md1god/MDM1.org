'use strict';
/* Machine translation was removed: nothing on the site may load Google Translate again. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('lang.js loads no script and no translator', () => {
  const src = read('js/lang.js');
  assert.doesNotMatch(src, /translate_a|translate\.google|createElement\(["']script/);
});

test('no shipped HTML hard-codes the Google Translate script', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (e.name.endsWith('.html') && fs.readFileSync(p, 'utf8').includes('translate_a/element.js')) offenders.push(path.relative(ROOT, p));
    }
  };
  walk(ROOT);
  assert.deepEqual(offenders, []);
});
