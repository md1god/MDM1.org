'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('service page is discoverable and has consistent public-service metadata', () => {
  const html = fs.readFileSync('services/index.html', 'utf8');
  assert.match(html, /name="robots" content="index,follow"/);
  assert.match(html, /rel="canonical" href="https:\/\/mdm1\.org\/services\//);
  assert.match(html, /name="description"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /"@type": "Service"/);
  assert.doesNotMatch(html, /noindex|غير منشورة/);
  assert.match(html, /href="#orderForm"/);
});


test('service landing page states an offer, a price and honest limits', () => {
  const html = fs.readFileSync('services/index.html', 'utf8');
  assert.match(html, /تشخيص وإصلاح موقع/);
  assert.match(html, /يبدأ من \$49/);
  assert.match(html, /لا نضمن زيادة مبيعات/);
  assert.match(html, /لا تُستخدم MD1USD كوسيلة دفع/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/, 'no inline script');
});

test('the PayPal payment link is a safe external link and the page asks for no card data', () => {
  const html = fs.readFileSync('services/index.html', 'utf8');
  const m = html.match(/<a[^>]+href="(https:\/\/www\.paypal\.com\/ncp\/payment\/[A-Z0-9]+)"[^>]*>/);
  assert.ok(m, 'PayPal payment link present');
  assert.match(m[0], /rel="noopener noreferrer"/);
  assert.match(m[0], /target="_blank"/);
  assert.doesNotMatch(html, /<input[^>]+(card|ccv|cvc|expiry)/i, 'no card fields on our page');
  assert.match(html, /تُخصم من السعر النهائي/);
});

test('order intake qualifies the request and requires customer authorization without transmitting data', () => {
  const html = fs.readFileSync('services/index.html', 'utf8');
  const js = fs.readFileSync('services/order.js', 'utf8');
  assert.match(html, /id="issueType"/);
  assert.match(html, /id="timeline"/);
  assert.match(html, /id="authorization" type="checkbox" required/);
  assert.match(html, /لا ترسل كلمات مرور أو مفاتيح API/);
  assert.match(js, /var issueType = val\('issueType'\)/);
  assert.match(js, /var timeline = val\('timeline'\)/);
  assert.match(js, /authorization\.checked/);
  assert.match(js, /new URL\(site\)/);
  assert.match(js, /encodeURIComponent\(body\)/);
  assert.doesNotMatch(js, /fetch\(|localStorage|XMLHttpRequest/, 'the order is not sent or stored automatically');
});

test('order form prepares a mailto message and never posts customer data', () => {
  const html = fs.readFileSync('services/index.html', 'utf8');
  const js = fs.readFileSync('services/order.js', 'utf8');
  assert.doesNotMatch(html, /<form[^>]+action=/i, 'no server form action');
  assert.match(js, /mailto:' \+ EMAIL/);
  assert.match(js, /encodeURIComponent\(subject\)/);
  assert.match(js, /encodeURIComponent\(body\)/);
  assert.doesNotMatch(js, /fetch\(|localStorage|XMLHttpRequest/, 'the order is not sent or stored automatically');
});

test('asset monitor workflow is read-only and scheduled', () => {
  const yml = fs.readFileSync('.github/workflows/office-asset-monitor.yml', 'utf8');
  assert.match(yml, /cron:/);
  assert.match(yml, /permissions:\s*\n\s*contents: read/);
  assert.doesNotMatch(yml, /contents: write|pull-requests: write|issues: write/);
  assert.doesNotMatch(yml, /wrangler|gh-pages|git push/);
  assert.match(yml, /node scripts\/asset-monitor\.mjs/);
});
