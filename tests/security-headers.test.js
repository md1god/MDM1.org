'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'edge', 'security-headers-worker.js'), 'utf8');

test('security worker sets baseline transport and content headers', () => {
  assert.match(worker, /'X-Content-Type-Options': 'nosniff'/);
  assert.match(worker, /'X-DNS-Prefetch-Control': 'off'/);
  assert.match(worker, /'Referrer-Policy': 'no-referrer'/);
  assert.match(worker, /'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'/);
});

test('device features are restricted to same-origin pages, not disabled globally', () => {
  assert.match(worker, /'Permissions-Policy': 'camera=\(self\), microphone=\(self\), geolocation=\(self\), payment=\(\), usb=\(\)'/);
});

test('worker explicitly documents that it must be deployed and routed', () => {
  assert.match(worker, /route mdm1\.org\/\* to it/);
});

test('worker keeps the live HSTS value and never adds preload on its own', async () => {
  const mod = { exports: null };
  let upstream = {};
  new Function('module', 'fetch', worker.replace('export default', 'module.exports ='))(
    mod, async () => new Response('ok', { headers: upstream }));
  const hsts = async () => (await mod.exports.fetch({ url: 'https://mdm1.org/' })).headers.get('strict-transport-security');
  assert.equal(await hsts(), 'max-age=15552000');
  upstream = { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains; preload' };
  assert.equal(await hsts(), 'max-age=15552000; includeSubDomains; preload');
});
