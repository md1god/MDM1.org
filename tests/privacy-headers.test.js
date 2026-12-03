'use strict';
/*
 * Step 5: privacy and security headers.
 *
 * The edge worker is the authoritative header layer (GitHub Pages cannot set
 * response headers); the meta tag covers static hosting. Both are checked here.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(ROOT, 'edge', 'security-headers-worker.js'), 'utf8');

test('edge worker sends the required privacy headers', () => {
  assert.match(worker, /'Referrer-Policy': 'strict-origin-when-cross-origin'/);
  assert.match(worker, /'X-Content-Type-Options': 'nosniff'/);
  assert.match(worker, /'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'/);
  assert.match(worker, /'Strict-Transport-Security'/);
});

test('Permissions-Policy keeps the device features the site uses', () => {
  for (const feature of ['camera=(self)', 'microphone=(self)', 'geolocation=(self)', 'display-capture=(self)', 'fullscreen=(self)']) {
    assert.ok(worker.includes(feature), 'missing ' + feature);
  }
});

test('Permissions-Policy switches off features the site never uses', () => {
  for (const feature of ['payment=()', 'usb=()', 'midi=()', 'serial=()', 'hid=()', 'bluetooth=()', 'battery=()']) {
    assert.ok(worker.includes(feature), 'missing ' + feature);
  }
});

test('edge worker keeps object-src none, base-uri self and form-action self', () => {
  assert.match(worker, /"object-src 'none'"/);
  assert.match(worker, /"base-uri 'self'"/);
  assert.match(worker, /"form-action 'self'"/);
  assert.doesNotMatch(worker, /form-action 'self' https:/);
});

test('every shipped HTML page declares the referrer policy', () => {
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.toLowerCase().endsWith('.html')) continue;
      if (!/name=["']referrer["'][^>]*content=["']strict-origin-when-cross-origin["']/i.test(fs.readFileSync(p, 'utf8'))) {
        missing.push(path.relative(ROOT, p));
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(missing, []);
});

test('page generators keep the referrer meta on future builds', () => {
  for (const f of ['build-pages.js', 'scripts/build-i18n.js', 'scripts/build_catalog_pages.py', 'scripts/build_game_pages.py', 'scripts/intl_tools.py', 'scripts/trend_pages.py']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(src, /name=["']referrer["']/, f + ' would drop the referrer meta');
  }
});
