'use strict';
/* Per-app PWA: own manifest per app page + own install/download button. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const builder = require(path.join(ROOT, 'scripts', 'build-app-manifests.js'));
const button = fs.readFileSync(path.join(ROOT, 'js', 'app-pwa.js'), 'utf8');
const injector = fs.readFileSync(path.join(ROOT, 'scripts', 'inject_menu_and_card.py'), 'utf8');

const SAMPLE = '<!doctype html><html lang="ar"><head><title>حاسبة الفاتورة | MDM1</title>' +
  '<meta name="description" content="حاسبة فاتورة سريعة تعمل داخل المتصفح بدون تسجيل."></head><body></body></html>';

test('every app gets its own manifest identity, not the shared site one', () => {
  const a = builder.manifestFor('apps/invoice-calc.html', SAMPLE);
  const b = builder.manifestFor('apps/local-shop-cart.html', SAMPLE);
  assert.equal(a.id, 'https://mdm1.org/apps/invoice-calc.html');
  assert.equal(a.start_url, '/apps/invoice-calc.html');
  assert.equal(a.scope, '/apps/');
  assert.notEqual(a.id, b.id, 'two apps must not share one installed identity');
  assert.equal(a.name, 'حاسبة الفاتورة | MDM1');
  assert.ok(a.icons.length >= 2 && a.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(a.display, 'standalone');
  assert.equal(a.dir, 'rtl');
  assert.ok(builder.cleanTitle('أداة MDM1 | MDM1.org') === 'أداة MDM1');
  assert.equal(builder.slugFor('apps/invoice-calc.html'), 'apps-invoice-calc');
});

test('the per-app button installs this app or downloads an offline copy', () => {
  assert.match(button, /beforeinstallprompt/);
  assert.match(button, /deferred\.prompt\(\)/);
  assert.match(button, /data-app-name/);
  assert.match(button, /data-app-url/);
  assert.match(button, /downloadOfflineCopy/);
  assert.match(button, /fetch\(appUrl/);
  assert.doesNotMatch(button, /eval\(|new Function\(/);
});

test('the per-app button writes app text with textContent, never as HTML', () => {
  assert.match(button, /title\.textContent = appName/);
  assert.doesNotMatch(button, /innerHTML\s*=\s*[a-zA-Z_$]/);
});

test('the deploy injector wires each app manifest and its own button', () => {
  assert.match(injector, /app-manifests\.json/);
  assert.match(injector, /<link rel="manifest" href=/);
  assert.match(injector, /APP_PWA_RE\.sub\(tag/);
  assert.match(injector, /per-app PWA on/);
});
