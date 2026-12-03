'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'edge', 'security-headers-worker.js'), 'utf8');

test('security worker sets baseline transport and content headers', () => {
  assert.match(worker, /'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'/);
  assert.match(worker, /'X-Content-Type-Options': 'nosniff'/);
  assert.match(worker, /'X-DNS-Prefetch-Control': 'off'/);
  assert.match(worker, /'Referrer-Policy': 'strict-origin-when-cross-origin'/);
  assert.match(worker, /'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'/);
});

test('device features are restricted to same-origin pages, not disabled globally', () => {
  assert.match(worker, /'Permissions-Policy': 'camera=\(self\), microphone=\(self\), geolocation=\(self\), payment=\(\), usb=\(\)'/);
});

test('worker explicitly documents that it must be deployed and routed', () => {
  assert.match(worker, /route mdm1\.org\/\* to it/);
});
