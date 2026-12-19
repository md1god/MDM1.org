'use strict';
/* A token planted in the URL hash must not log the user in unless this browser started the sign-in. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(file, hash, pending, options = {}) {
  const store = {};
  const storageKey = file === 'office-auth.js' ? 'mdm1_mufassir_v1' : 'mdm1_office_v2';
  if (pending) store[storageKey + '_auth_pkce'] = 'verifier';
  if (options.initialSession) store[storageKey + '_auth'] = JSON.stringify(options.initialSession);
  const fetched = [];
  const win = {
    OFFICE_CONFIG: { storageKey, auth: { supabaseUrl: 'https://x.supabase.co', publishableKey: 'pk' } },
    fetch: (url, init) => {
      fetched.push({ url: String(url), init: init || {} });
      if (options.fetchHandler) return Promise.resolve(options.fetchHandler(String(url), init || {}));
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}), text: () => Promise.resolve('{}') });
    },
    MutationObserver: function () { this.observe = function () {}; }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}
  };
  const location = { href: 'https://mdm1.org/explorer/' + hash, origin: 'https://mdm1.org', pathname: '/explorer/', assign() {} };
  const ctx = {
    window: win, location, history: { state: null, replaceState(s, t, u) { location.href = u; } },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: {}, head: { appendChild() {}, querySelector: () => null }, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {}, classList: { add() {}, remove() {} } } },
    URL, URLSearchParams, console, crypto: require('crypto').webcrypto, TextEncoder, MutationObserver: function () { this.observe = function () {}; }, btoa, atob, setTimeout, clearTimeout, Promise, JSON, Date, Math, Uint8Array, encodeURIComponent
  };
  ctx.self = win; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8'), ctx);
  return { win, store, fetched, location, storageKey };
}

for (const file of ['office-auth.js', '../office/office-auth.js']) {
  test('hash access_token without a pending sign-in is ignored (' + file + ')', async () => {
    const env = load(file, '#access_token=attacker.jwt.token&refresh_token=r&expires_in=3600', false);
    await env.win.MDM1Auth.ready;
    assert.equal(env.win.MDM1Auth.status().signedIn, false);
    assert.ok(!Object.keys(env.store).some((k) => k.endsWith('_auth') && env.store[k]), 'no session stored');
    assert.equal(env.fetched.length, 0, 'the planted token was never sent anywhere');
    assert.ok(!/access_token/.test(env.location.href), 'token removed from the address bar');
  });
}


function response(status, body) {
  return { ok: status >= 200 && status < 300, status, text: () => Promise.resolve(JSON.stringify(body)) };
}
function jwtFor(sub) {
  const payload = Buffer.from(JSON.stringify({ sub })).toString('base64url');
  return 'header.' + payload + '.signature';
}
function savedSession(expiresIn = 3600) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: jwtFor('google-user'),
    refresh_token: 'refresh-old',
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    token_type: 'bearer'
  };
}

test('Explorer refreshes an access token once after a user lookup returns 401', async () => {
  let userCalls = 0, refreshCalls = 0;
  const env = load('office-auth.js', '', false, {
    initialSession: savedSession(3600),
    fetchHandler: (url) => {
      if (url.includes('/user')) {
        userCalls++;
        return response(userCalls === 1 ? 401 : 200, userCalls === 1
          ? { msg: 'expired access token' }
          : { id: 'google-user', email: 'user@example.test', app_metadata: { provider: 'google', providers: ['google'] } });
      }
      if (url.includes('/token?grant_type=refresh_token')) {
        refreshCalls++;
        return response(200, {
          access_token: jwtFor('google-user'),
          refresh_token: 'refresh-new',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: 'bearer'
        });
      }
      return response(404, {});
    }
  });
  await env.win.MDM1Auth.ready;
  assert.equal(userCalls, 2);
  assert.equal(refreshCalls, 1);
  assert.equal(env.win.MDM1Auth.status().googleReady, true);
  assert.equal(JSON.parse(env.store[env.storageKey + '_auth']).refresh_token, 'refresh-new');
});

test('Explorer preserves the saved session when token refresh fails because the network is unavailable', async () => {
  const env = load('office-auth.js', '', false, {
    initialSession: savedSession(30),
    fetchHandler: (url) => url.includes('/token?grant_type=refresh_token')
      ? Promise.reject(new Error('Network unavailable'))
      : response(404, {})
  });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, true);
  assert.ok(env.store[env.storageKey + '_auth'], 'the refresh token remains available for retry');
  assert.match(env.win.MDM1Auth.status().error, /الاتصال/);
});

test('Explorer clears the session when Supabase rejects the refresh token', async () => {
  const env = load('office-auth.js', '', false, {
    initialSession: savedSession(30),
    fetchHandler: (url) => url.includes('/token?grant_type=refresh_token')
      ? response(400, { msg: 'Invalid Refresh Token' })
      : response(404, {})
  });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, false);
  assert.equal(env.store[env.storageKey + '_auth'], undefined);
  assert.match(env.win.MDM1Auth.status().error, /انتهت جلسة الحساب/);
});


test('Explorer treats server errors during refresh as temporary and keeps the session', async () => {
  const env = load('office-auth.js', '', false, {
    initialSession: savedSession(30),
    fetchHandler: (url) => url.includes('/token?grant_type=refresh_token')
      ? response(503, { msg: 'Service unavailable' })
      : response(404, {})
  });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, true);
  assert.ok(env.store[env.storageKey + '_auth']);
  assert.match(env.win.MDM1Auth.status().error, /الاتصال/);
});
