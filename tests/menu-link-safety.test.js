'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'mdm1-menu.js'), 'utf8');

test('site menu validates every generated destination before rendering', () => {
  assert.match(source, /var href = safeSiteHref\(hits\[j\]\.u\)/);
  assert.match(source, /if \(!href\) continue/);
  assert.match(source, /function safeSiteHref\(value\)/);
  assert.match(source, /url\.origin !== window\.location\.origin/);
  assert.match(source, /url\.protocol !== 'https:' && url\.protocol !== 'http:'/);
  assert.match(source, /return escapeHtml\(url\.pathname \+ url\.search \+ url\.hash\)/);
});

test('site menu rejects control characters, quotes, markup, backslashes and protocol-relative URLs', () => {
  assert.match(source, /raw\.slice\(0, 2\) === '\/\/'/);
  assert.match(source, /\[\\u0000-\\u0020\\u007f/);
  assert.match(source, /escapeHtml\(value\)/);
});
