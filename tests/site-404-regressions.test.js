'use strict';
/* Regressions from the full-site audit: every internal target that returned
 * a real 404 must stay fixed. (JS template fragments and data-action names
 * are runtime dispatch, not URLs, and are intentionally not asserted here.) */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('the English intl tools hub exists so ../tools/ links resolve', () => {
  const hub = read('intl/en/tools/index.html');
  assert.match(hub, /href="https:\/\/mdm1\.org\/intl\/en\/tools\/"/);
  assert.match(hub, /href="\/intl\/en\/tools\/tone-frequency-generator\.html"/);
  assert.match(hub, /href="\/intl\/en\/tools\/url-tracking-cleaner\.html"/);
  for (const tool of ['tone-frequency-generator.html', 'url-tracking-cleaner.html']) {
    assert.match(read('intl/en/tools/' + tool), /href="\.\/"/, tool + ' links back to the hub');
  }
});

test('the taste-check sample no longer embeds a nonexistent x.png', () => {
  const src = read('apps/landing-page-taste-check.html');
  assert.doesNotMatch(src, /src="x\.png"/);
  assert.match(src, /src="\/images\/og-card\.jpg"/);
});

test('the homepage carries no dead script reference, even in comments', () => {
  assert.doesNotMatch(read('index.html'), /js\/index\.js/);
});
