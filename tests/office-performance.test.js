'use strict';
/* Regression guards for the phone-slowness fixes:
   - the Office service worker serves static assets stale-while-revalidate
     (it used to wait for the network on every load);
   - state persistence is debounced and flushed on hide;
   - the vault is recalled on the device by default (one-time migration), so
     updates do not ask for the vault password and provider keys again;
   - an expired/rotated Google access token refreshes once instead of
     discarding the signed-in session;
   - daily promo packs carry a real product image shown in the panel. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('office service worker serves cached statics immediately and revalidates', () => {
  const sw = read('office/sw.js');
  const at = sw.indexOf("event.waitUntil(network.catch");
  assert.ok(at > 0, 'background revalidation scheduled');
  assert.match(sw, /if \(hit\) \{\s*event\.waitUntil\(network\.catch/);
  assert.match(sw, /return hit;/);
  /* Daily JSON reports stay network-first, never served stale. */
  assert.match(sw, /url\.pathname\.indexOf\('\/data\/'\) !== -1/);
});

test('state saves are coalesced and flushed when the page hides', () => {
  const core = read('office/standalone-core.part.js');
  const at = core.indexOf('function saveState()');
  const block = core.slice(at, at + 1600);
  assert.match(block, /\}, 600\);/, '600ms debounce coalesces save bursts');
  assert.match(block, /function flushPendingSave\(\)/);
  assert.match(block, /visibilitychange/);
  assert.match(block, /pagehide/);
});

test('vault device-recall defaults on in config with a one-time migration', () => {
  const cfg = read('office/office-config.js');
  assert.match(cfg, /vault: \{ rememberDevice: true \}/);
  const core = read('office/standalone-core.part.js');
  assert.match(core, /vaultRememberMigrated: false/);
  assert.match(core, /settings\.vaultRemember === false && !settings\.vaultRememberMigrated && defaultSettings\.vaultRemember === true/);
  assert.match(core, /settings\.vaultRememberMigrated = true;/);
});

test('Google session refreshes once on a 401 instead of being discarded', () => {
  const auth = read('office/office-auth.js');
  const at = auth.indexOf('function loadUser()');
  const block = auth.slice(at, at + 2600);
  assert.match(block, /loadUserRetried/);
  assert.match(block, /grant_type=refresh_token/);
  assert.match(block, /adoptSession\(s, true\)/);
});

test('promo items carry and show a real product image', () => {
  const promo = read('office/standalone-promo.part.js');
  assert.match(promo, /image: 'https:\/\/mdm1\.org\/images\/og-card\.jpg'/, 'games fallback image');
  assert.match(promo, /itemImage/);
  assert.match(promo, /صورة المنشور/);
  const gen = read('scripts/daily_promo.py');
  assert.match(gen, /og:image/);
  assert.match(gen, /"image": image/);
});
