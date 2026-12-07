'use strict';
/* Static regression guards for the Explorer deployment shell. The live HTML is
 * produced by scripts/inject_menu_and_card.py, so a source-only check of
 * Explorer/index.html cannot catch an injected inline script or autoplay. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const injector = fs.readFileSync(path.join(ROOT, 'scripts/inject_menu_and_card.py'), 'utf8');

test('injected site menu loads an external same-origin handler', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'mdm1-menu.js')), 'js/mdm1-menu.js must exist');
  assert.match(injector, /EXTERNAL_MENU_SCRIPT = '<script src="\/js\/mdm1-menu\.js" defer><\/script>'/);
  assert.ok(!/block = \(.*menu\["script"\]/.test(injector), 'injector must not inline the menu script');
});

test('Explorer CSP keeps script-src free of unsafe-inline', () => {
  const html = fs.readFileSync(path.join(ROOT, 'Explorer', 'index.html'), 'utf8');
  const match = html.match(/Content-Security-Policy" content="([^"]+)"/i);
  assert.ok(match, 'Explorer CSP must be present');
  const scriptSrc = (match[1].split(';').map((p) => p.trim()).find((p) => /^script-src\b/.test(p)) || '');
  assert.ok(scriptSrc.includes("'self'"));
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'strict CSP must not be weakened');
});

test('Explorer app pages do not receive autoplaying background music', () => {
  assert.match(injector, /skip_music=\("Explorer" in p\.parts\)/);
});
