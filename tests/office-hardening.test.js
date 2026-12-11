'use strict';
/* Regression guards for the Office hardening pass:
 *  - jsAttr must be safe inside onclick="handler('...')" (escape for JS first,
 *    then for the HTML attribute);
 *  - safeUrl must refuse script/data/protocol-relative URLs;
 *  - stored state must never pollute the prototype;
 *  - the service worker must not cache OAuth callback URLs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const sanitizeSource = fs.readFileSync(path.join(ROOT, 'office', 'office-sanitize.js'), 'utf8');

function loadSanitizer() {
  const context = {
    window: {},
    location: { href: 'https://mdm1.org/office/', protocol: 'https:', origin: 'https://mdm1.org' },
    document: {},
    Node: {},
    NodeFilter: {},
    URL: URL
  };
  vm.runInNewContext(sanitizeSource, context);
  return context.window.MDM1Sanitize;
}

function decodeAttribute(value) {
  return String(value).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

test('jsAttr keeps a quote inside the generated JS string', () => {
  const S = loadSanitizer();
  const payload = "x');alert(document.cookie);//";
  const decoded = decodeAttribute(S.jsAttr(payload));
  /* The decoded attribute text is the body of a single-quoted JS string. */
  const evaluated = vm.runInNewContext("'" + decoded + "'");
  assert.equal(evaluated, payload, 'round-trip must keep the exact value');
});

test('jsAttr always renders safe values inside double-quoted attributes', () => {
  const S = loadSanitizer();
  const payload = 'a"b<c>d&e';
  const decoded = decodeAttribute(S.jsAttr(payload));
  const evaluated = vm.runInNewContext("(function () { return '" + decoded + "'; })()");
  assert.equal(evaluated, payload, 'round-trip through a JS function must keep the value');
  assert.ok(!decoded.includes('<') && !decoded.includes('>'), 'angle brackets must not survive raw');
});

test('safeUrl only releases intended schemes', () => {
  const S = loadSanitizer();
  assert.equal(S.safeUrl('javascript:alert(1)'), '');
  assert.equal(S.safeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(S.safeUrl('vbscript:msgbox(1)'), '');
  assert.equal(S.safeUrl('//evil.example/x'), '');
  assert.equal(S.safeUrl('http://evil.example/'), '');
  assert.equal(S.safeUrl('https://example.com/page'), 'https://example.com/page');
  assert.equal(S.safeUrl('/apps/x.html', { allowRelative: true }), 'https://mdm1.org/apps/x.html');
  assert.equal(S.safeUrl('/apps/x.html'), '');
  assert.equal(S.safeUrl('https://user:pass@example.com/'), '');
});

test('mergeState drops prototype keys before merging stored state', () => {
  const source = fs.readFileSync(path.join(ROOT, 'office', 'standalone-core.part.js'), 'utf8');
  const fn = source.slice(source.indexOf('function mergeState'), source.indexOf('function googleIdentity'));
  assert.match(fn, /__proto__/);
  assert.match(fn, /Object\.assign\(\{\}, saved\)/);
  assert.ok(fn.indexOf('__proto__') < fn.indexOf('Object.assign(base, saved)'), 'the guard must run before the merge');
});

test('service workers never cache OAuth callback navigations', () => {
  for (const rel of ['office/sw.js', 'Explorer/sw.js']) {
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(source, /sensitiveNav|sensitive/, rel + ' must detect OAuth callback params');
    assert.match(source, /access_token\|refresh_token|access_token\)\|\(refresh_token/, rel + ' must cover token params');
  }
});
