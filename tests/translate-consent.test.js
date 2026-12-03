'use strict';
/*
 * Google Translate must never load before an explicit, informed choice.
 *
 * The widget is the only third-party script that receives page text. These
 * checks fail if a future change auto-loads it or hard-wires it into a
 * private page (Office / client portal).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const GT = 'translate.' + 'google.com';

test('lang.js needs a stored consent flag before it creates the widget script', () => {
  const src = read('js/lang.js');
  assert.match(src, /mdm1_translate_consent/, 'consent key missing');
  assert.match(src, /if \(!consented\(\)\) \{ clearCookie\(\); return; \}/, 'load() must bail out without consent');
  const loader = src.indexOf('translate_a/element.js');
  const guard = src.indexOf('if (!consented()) { clearCookie(); return; }');
  assert.ok(guard > 0 && loader > guard, 'the widget URL must appear after the consent guard');
});

test('Office never translates private workspace text', () => {
  const src = read('js/lang.js');
  assert.match(src, /if \(OFFICE\) \{\s*\/\/ private workspace: never send page text to Google/, 'Office guard missing');
  const html = read('office/index.html');
  assert.doesNotMatch(html, /translate_a\/element\.js/, 'Office must not embed the translate widget');
});

test('no shipped HTML hard-codes the Google Translate script', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.html')) continue;
      if (fs.readFileSync(p, 'utf8').includes('translate_a/element.js')) offenders.push(path.relative(ROOT, p));
    }
  };
  walk(ROOT);
  assert.deepEqual(offenders, []);
});

test('the consent dialog names Google and what it receives', () => {
  const src = read('js/lang.js');
  assert.match(src, /الترجمة عبر Google/);
  assert.match(src, /عنوان IP/);
  assert.match(src, /نص هذه الصفحة/);
});

test('portal and office pages do not load the language widget', () => {
  for (const f of ['office/index.html', 'office/portal.html']) {
    const html = read(f);
    assert.doesNotMatch(html, new RegExp(GT.replace(/\./g, '\\.') + '/translate_a'), f + ' loads the widget');
  }
});
