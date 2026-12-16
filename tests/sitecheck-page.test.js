import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(join(root, 'sitecheck/index.html'), 'utf8');
const script = readFileSync(join(root, 'sitecheck/sitecheck.js'), 'utf8');

test('the site-check page states the real price and the live subscription link', () => {
  assert.match(page, /9\$ شهريًا/);
  assert.match(page, /paypal\.com\/webapps\/billing\/plans\/subscribe\?plan_id=P-2KL08273S3919471ANMRKHYY/, 'the real $9/month PayPal plan link');
  assert.match(page, /اشترك الآن/);
});

test('the structured data is valid JSON and offers the $9 plan', () => {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page);
  assert.ok(m, 'ld+json block exists');
  const data = JSON.parse(m[1]);
  assert.equal(data['@type'], 'Service');
  assert.equal(data.offers.price, '9');
  assert.equal(data.offers.priceCurrency, 'USD');
});

test('the page can only talk to its own worker and loads no third-party code', () => {
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(page);
  assert.ok(csp);
  assert.match(csp[1], /connect-src 'self' https:\/\/shift-agent\.dido599999\.workers\.dev/);
  const srcs = [...page.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ['./sitecheck.js']);
  assert.ok(!/<script(?![^>]*src)[^>]*>[^<]/.test(page.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')), 'no inline script besides JSON-LD');
});

test('the form asks for url, email and explicit consent, and offers no password field', () => {
  for (const id of ['checkForm', 'siteUrl', 'siteEmail', 'siteConsent', 'checkSubmit', 'checkOut']) {
    assert.ok(page.includes(`id="${id}"`), 'missing ' + id);
  }
  assert.ok(!/type="password"/i.test(page));
  assert.ok(!/name="pass/i.test(page));
});

test('the client script posts only to the worker and never uses eval', () => {
  assert.match(script, /https:\/\/shift-agent\.dido599999\.workers\.dev\/sitecheck\/subscribe/);
  assert.ok(!/\beval\s*\(|new Function|document\.write|localStorage/.test(script));
  assert.match(script, /consent: true/);
});

test('the service page links to the new site-check page', () => {
  const services = readFileSync(join(root, 'services/index.html'), 'utf8');
  assert.ok(services.includes('/sitecheck/'));
});
