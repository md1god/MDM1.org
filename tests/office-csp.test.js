'use strict';
/*
 * Step 4: Office CSP must only name hosts the code actually uses.
 * Guards against regressions that re-add analytics, ad or font hosts.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OFFICE = path.join(ROOT, 'office');

function csp(file) {
  const html = fs.readFileSync(path.join(OFFICE, file), 'utf8');
  const m = html.match(/Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, file + ' has no CSP meta');
  return m[1];
}
const directives = (value) => Object.fromEntries(value.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
  const [name, ...rest] = p.split(/\s+/);
  return [name, rest];
}));

for (const file of ['index.html', 'portal.html']) {
  test(file + ': no Google, analytics or font hosts remain', () => {
    const value = csp(file);
    for (const bad of ['translate.google', 'translate.googleapis', 'translate-pa', 'gstatic', 'googleapis', 'cloudflareinsights', 'googlesyndication', 'google-analytics']) {
      assert.ok(!value.includes(bad), file + ' CSP still allows ' + bad);
    }
  });

  test(file + ': frame-src is none and object-src/base-uri/form-action are hardened', () => {
    const d = directives(csp(file));
    assert.deepEqual(d['frame-src'], ["'none'"]);
    assert.deepEqual(d['object-src'], ["'none'"]);
    assert.deepEqual(d['base-uri'], ["'self'"]);
    assert.deepEqual(d['form-action'], ["'self'"]);
  });

  test(file + ': connect-src does not allow raw WebSockets', () => {
    const d = directives(csp(file));
    assert.ok(!(d['connect-src'] || []).includes('wss:'), 'wss: is unused in Office');
  });
}

test('portal fonts are self-hosted and the Google Fonts link is gone', () => {
  const html = fs.readFileSync(path.join(OFFICE, 'portal.html'), 'utf8');
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  for (const weight of [400, 600, 700, 800]) {
    assert.match(html, new RegExp('cairo-arabic-' + weight + '-normal\\.woff2'));
  }
});

test('office index loads the language script from the same origin', () => {
  const html = fs.readFileSync(path.join(OFFICE, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /src="https:\/\/mdm1\.org\/js\/lang\.js/);
  assert.match(html, /src="\.\.\/js\/lang\.js/);
});

test('only WebLLM hosts remain external in office/index.html script-src', () => {
  const d = directives(csp('index.html'));
  const hosts = (d['script-src'] || []).filter((v) => v.startsWith('https://')).sort();
  assert.deepEqual(hosts, ['https://cdn.jsdelivr.net', 'https://esm.run']);
});
