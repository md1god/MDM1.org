'use strict';
/* Tests for the Office security-header auditor.
 * These exercise the real file in a VM with a mocked fetch, so the path,
 * method, header casing and failure-state logic are the shipped ones. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync('office/security-auditor.js', 'utf8');

function response(status, headers, body) {
  const map = {};
  Object.keys(headers || {}).forEach((k) => { map[k] = headers[k]; });
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      forEach(cb) { Object.keys(map).forEach((k) => cb(map[k], k)); }
    },
    text: async () => body == null ? '' : body
  };
}

function load(router) {
  const calls = [];
  const store = new Map();
  const window = {
    setInterval: () => 1,
    dispatchEvent: () => true
  };
  const ctx = {
    window,
    document: {
      readyState: 'loading',
      addEventListener: () => {},
      getElementById: () => null
    },
    location: { origin: 'https://mdm1.org', pathname: '/office/', protocol: 'https:', href: 'https://mdm1.org/office/' },
    localStorage: {
      getItem: (k) => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v))
    },
    fetch: async (url, opts) => {
      calls.push({ url, opts });
      return router(url, opts);
    },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
    console
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'security-auditor.js' });
  return { api: window.MDM1SecurityAuditor, calls, store };
}

const FULL = {
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=()',
  'Cross-Origin-Opener-Policy': 'same-origin'
};

test('audits the current Office path with GET, not the bare origin with HEAD', async () => {
  const { api, calls } = load(() => response(200, FULL, '<html></html>'));
  const result = await api.auditUrl('https://mdm1.org/office/', 'test');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://mdm1.org/office/');
  assert.equal(calls[0].opts.method, 'GET');
  assert.equal(calls[0].opts.cache, 'no-store');
  assert.equal(result.method, 'GET');
  assert.equal(result.url, 'https://mdm1.org/office/');
  assert.equal(result.status, 'passed');
  assert.equal(result.missing.length, 0);
});

test('header lookup is case-insensitive', async () => {
  const mixed = {
    'strict-transport-security': 'max-age=1',
    'CONTENT-SECURITY-POLICY': "default-src 'self'",
    'X-content-TYPE-options': 'nosniff',
    'x-FRAME-options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'PERMISSIONS-POLICY': 'camera=()',
    'cross-origin-opener-policy': 'same-origin'
  };
  const { api } = load(() => response(200, mixed, ''));
  const result = await api.auditUrl('https://mdm1.org/office/', 'test');
  assert.equal(result.missing.length, 0);
  assert.equal(result.headers['content-security-policy'], "default-src 'self'");
});

test('network failure is unreachable, not seven missing headers', async () => {
  const { api } = load(() => { throw new TypeError('Failed to fetch'); });
  const result = await api.auditUrl('https://mdm1.org/office/', 'test');
  assert.equal(result.reachable, false);
  assert.equal(result.status, 'unreachable');
  assert.match(result.networkError, /Failed to fetch/);
  assert.deepEqual([...result.missing], []);
});

test('non-2xx response is reported as an HTTP error with the real status', async () => {
  const { api } = load(() => response(404, { 'Strict-Transport-Security': 'max-age=1' }, 'not found'));
  const result = await api.auditUrl('https://mdm1.org/office/', 'test');
  assert.equal(result.reachable, true);
  assert.equal(result.httpStatus, 404);
  assert.equal(result.status, 'http-error');
  assert.equal(result.error, 'HTTP 404');
  /* Only the headers that are truly absent are listed. */
  assert.ok(result.missing.includes('CSP'));
  assert.ok(!result.missing.includes('HSTS'));
});

test('CSP delivered only by <meta http-equiv> is reported as meta, not as a header', async () => {
  const headers = { ...FULL };
  delete headers['Content-Security-Policy'];
  const html = '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"></head></html>';
  const { api } = load(() => response(200, headers, html));
  const result = await api.auditUrl('https://mdm1.org/office/', 'test');
  assert.equal(result.headers['content-security-policy'], undefined);
  assert.equal(result.metaCsp, "default-src 'self'");
  assert.equal(result.cspSource, 'meta');
  assert.ok(result.missing.includes('CSP'));
});

test('run() audits /office/ and compares it with the site root separately', async () => {
  const office = { ...FULL };
  delete office['Cross-Origin-Opener-Policy']; // Office missing COOP
  const router = (url) => {
    if (url === 'https://mdm1.org/') return response(200, FULL, '<html></html>');
    if (url === 'https://mdm1.org/office/') return response(200, office, '<html></html>');
    throw new Error('unexpected ' + url);
  };
  const { api } = load(router);
  const result = await api.run('test');
  assert.equal(result.url, 'https://mdm1.org/office/');
  assert.equal(result.status, 'review');
  assert.deepEqual([...result.missing], ['COOP']);
  assert.equal(result.compare.url, 'https://mdm1.org/');
  assert.deepEqual([...result.compare.missing], []);
});

test('an unreachable check keeps the last successful result, marked as saved', async () => {
  let online = true;
  const { api, store } = load(() => {
    if (!online) throw new TypeError('Failed to fetch');
    return response(200, FULL, '<html></html>');
  });
  const first = await api.run('test');
  online = false;
  await api.run('test');
  const second = await api.run('test');
  assert.equal(second.status, 'unreachable');
  assert.equal(second.lastGood.checkedAt, first.checkedAt);
  assert.equal(JSON.parse(store.get('office.securityHeaderAudit.v2')).lastGood.status, 'passed');
});
