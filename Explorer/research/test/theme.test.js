'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
test('appearance: manual light/dark override, auto stays default, page declares both schemes', () => {
  const css = fs.readFileSync(path.join(root, 'research', 'mufassir.css'), 'utf8');
  assert.match(css, /:root\[data-theme="light"\]\{[^}]*--text:#2c2213/);
  assert.match(css, /:root:not\(\[data-theme="dark"\]\)\{[^}]*--text:#2c2213/);
  assert.match(css, /:root\[data-theme="dark"\]\{color-scheme:dark\}/);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<meta name="color-scheme" content="dark light"/);
  const js = fs.readFileSync(path.join(root, 'research', 'mufassir.js'), 'utf8');
  assert.match(js, /data-theme-pick/); assert.match(js, /mufassir\.theme/);
});
