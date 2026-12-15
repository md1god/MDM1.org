'use strict';
/* Every public page carries the shared contact bar (both emails + official
   social links), injected by scripts/inject_contact_bar.py and baked into
   the generator templates so regenerations keep it. The private Office app
   (/office/) is excluded by design. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const REQUIRED = [
  'mailto:info@mdm1.org',
  'mailto:info@md1usd.com',
  'https://x.com/MDm111000000',
  'https://www.facebook.com/profile.php?id=61591437517455',
  'https://www.instagram.com/dido5999999/',
  'https://www.threads.com/@dido5999999',
  'https://t.me/Mdm111000000',
  'https://youtube.com/@md-m1',
  'https://www.tiktok.com/@md1usd',
  'https://discord.gg/ZmGBApH48',
  'https://www.pinterest.com/dido599999/',
  'https://www.reddit.com/user/mdm111000000/',
  'https://github.com/md1god/MDM1.org',
  '/css/contact-bar.css',
  'data-mdm1-contact-bar',
];

const SAMPLES = [
  'index.html',
  'contact.html',
  'apps/watt-harbor.html',
  'apps/ai-social-publisher.html',
  'tools/index.html',
  'games.html',
  'hub.html',
  'whitepaper.html',
];

for (const rel of SAMPLES) {
  test(rel + ' carries the full contact bar', () => {
    const html = read(rel);
    for (const needle of REQUIRED) {
      assert.ok(html.includes(needle), rel + ' missing ' + needle);
    }
  });
}

test('the Office app stays free of the marketing contact bar', () => {
  assert.ok(!read('office/index.html').includes('data-mdm1-contact-bar'));
});

test('injector is idempotent and excludes the Office app and Explorer', () => {
  const py = read('scripts/inject_contact_bar.py');
  assert.match(py, /EXCLUDE_DIRS = \{'office', 'Explorer'/);
  assert.match(py, /data-mdm1-contact-bar/);
  assert.match(py, /--check/);
});

test('generator templates bake the contact bar into future pages', () => {
  for (const rel of [
    'scripts/build_catalog_pages.py',
    'scripts/intl_tools.py',
    'scripts/trend_pages.py',
    'scripts/build-academy.js',
    'scripts/build-i18n.js',
    'scripts/page-index.js',
    'scripts/build_game_pages.py',
  ]) {
    const src = read(rel);
    assert.ok(src.includes('data-mdm1-contact-bar'), rel + ' template missing contact bar');
    assert.ok(src.includes('/css/contact-bar.css'), rel + ' template missing contact css');
  }
});

test('contact stylesheet exists and styles the bar', () => {
  const css = read('css/contact-bar.css');
  assert.match(css, /\.mdm1-contact-bar/);
});
