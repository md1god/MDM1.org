'use strict';
/* A token planted in the URL hash must not log the user in unless this browser started the sign-in. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(file, hash, pending, initialSession, fetchImpl) {
  const store = {};
  if (pending) store['mdm1_office_v2_auth_pkce'] = 'verifier';
  if (initialSession) store['mdm1_office_v2_auth'] = JSON.stringify(initialSession);
  const fetched = [];
  const win = {
    OFFICE_CONFIG: { auth: { supabaseUrl: 'https://x.supabase.co', publishableKey: 'pk' } },
    fetch: (url, options) => {
      fetched.push(String(url));
      if (fetchImpl) return fetchImpl(String(url), options);
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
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
  return { win, store, fetched, location };
}

for (const file of ['office-auth.js', '../office/office-auth.js']) {
  for (const pending of [false, true]) {
    test('hash access_token is rejected even when PKCE is pending (' + file + ', pending=' + pending + ')', async () => {
      const env = load(file, '#access_token=attacker.jwt.token&refresh_token=r&expires_in=3600', pending);
      await env.win.MDM1Auth.ready;
      assert.equal(env.win.MDM1Auth.status().signedIn, false);
      assert.ok(!Object.keys(env.store).some((k) => k.endsWith('_auth') && env.store[k]), 'no session stored');
      assert.equal(env.store['mdm1_office_v2_auth_pkce'], undefined, 'stale PKCE marker cleared');
      assert.equal(env.fetched.length, 0, 'the planted token was never sent anywhere');
      assert.ok(!/access_token/.test(env.location.href), 'token removed from the address bar');
    });
  }
}


test('sign-out during token refresh cannot resurrect the previous session', async () => {
  let completeRefresh;
  const env = load('office-auth.js', '', false, {
    access_token: 'old',
    refresh_token: 'old-r',
    expires_in: 30,
    expires_at: Math.floor(Date.now() / 1000) + 30,
    token_type: 'bearer'
  }, (url) => {
    if (url.includes('/token?grant_type=refresh_token')) {
      return new Promise((resolve) => { completeRefresh = resolve; });
    }
    if (url.includes('/logout?scope=local')) {
      return Promise.resolve({ ok: true, status: 204, text: () => Promise.resolve('') });
    }
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });

  // init() starts restore() in the next microtask after the script loads.
  await Promise.resolve();
  assert.equal(typeof completeRefresh, 'function', 'session restore started a refresh request');
  await env.win.MDM1Auth.signOut();
  completeRefresh({
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({
      access_token: 'new',
      refresh_token: 'new-r',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer'
    }))
  });
  await env.win.MDM1Auth.ready;

  assert.equal(env.win.MDM1Auth.status().signedIn, false, 'stale refresh must not restore signed-in state');
  assert.equal(env.store['mdm1_office_v2_auth'], undefined, 'signed-out session must stay absent from storage');
});

test('sign-out during user lookup cannot restore stale identity data', async () => {
  let completeUser;
  const env = load('office-auth.js', '', false, {
    access_token: 'active',
    refresh_token: 'active-r',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer'
  }, (url) => {
    if (url.includes('/user')) return new Promise(resolve => { completeUser = resolve; });
    if (url.includes('/logout?scope=local')) return Promise.resolve({ ok: true, status: 204, text: () => Promise.resolve('') });
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });

  await Promise.resolve();
  assert.equal(typeof completeUser, 'function', 'restore started the user lookup');
  await env.win.MDM1Auth.signOut();
  completeUser({
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ id: 'stale-user', email: 'stale@example.invalid', app_metadata: { provider: 'google' } }))
  });
  await env.win.MDM1Auth.ready;

  assert.equal(env.win.MDM1Auth.status().signedIn, false);
  assert.equal(env.win.MDM1Auth.status().email, '', 'stale lookup must not restore identity details');
  assert.equal(env.store['mdm1_office_v2_auth'], undefined);
});

test('sign-out during PKCE code exchange cannot adopt a late session', async () => {
  let completeCodeExchange;
  const env = load('office-auth.js', '?code=authorization-code', true, null, (url) => {
    if (url.includes('/token?grant_type=pkce')) return new Promise(resolve => { completeCodeExchange = resolve; });
    if (url.includes('/logout?scope=local')) return Promise.resolve({ ok: true, status: 204, text: () => Promise.resolve('') });
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });

  await Promise.resolve();
  assert.equal(typeof completeCodeExchange, 'function', 'PKCE code exchange started');
  await env.win.MDM1Auth.signOut();
  completeCodeExchange({
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({
      access_token: 'late-access',
      refresh_token: 'late-refresh',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer'
    }))
  });
  await env.win.MDM1Auth.ready;

  assert.equal(env.win.MDM1Auth.status().signedIn, false, 'late PKCE response must not recreate a signed-out session');
  assert.equal(env.store['mdm1_office_v2_auth'], undefined);
});

test('Office source ignores a stale refresh after sign-out', async () => {
  let completeRefresh;
  const env = load('../office/office-auth.js', '', false, {
    access_token: 'office-old', refresh_token: 'office-old-r', expires_in: 30,
    expires_at: Math.floor(Date.now() / 1000) + 30, token_type: 'bearer'
  }, (url) => {
    if (url.includes('/token?grant_type=refresh_token')) return new Promise(resolve => { completeRefresh = resolve; });
    if (url.includes('/logout?scope=local')) return Promise.resolve({ ok: true, status: 204, text: () => Promise.resolve('') });
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });
  await Promise.resolve();
  assert.equal(typeof completeRefresh, 'function');
  await env.win.MDM1Auth.signOut();
  completeRefresh({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    access_token: 'office-stale', refresh_token: 'office-stale-r', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer'
  })) });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, false);
  assert.equal(env.store['mdm1_office_v2_auth'], undefined);
});

test('Office source ignores a stale user lookup after sign-out', async () => {
  let completeUser;
  const env = load('../office/office-auth.js', '', false, {
    access_token: 'office-active', refresh_token: 'office-active-r', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer'
  }, (url) => {
    if (url.includes('/user')) return new Promise(resolve => { completeUser = resolve; });
    if (url.includes('/logout?scope=local')) return Promise.resolve({ ok: true, status: 204, text: () => Promise.resolve('') });
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });
  await Promise.resolve();
  assert.equal(typeof completeUser, 'function');
  await env.win.MDM1Auth.signOut();
  completeUser({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    id: 'stale-office-user', email: 'stale-office@example.invalid', app_metadata: { provider: 'google' }, factors: []
  })) });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, false);
  assert.equal(env.win.MDM1Auth.status().email, '');
});

test('Office source ignores a late PKCE response after sign-out', async () => {
  let completeCodeExchange;
  const env = load('../office/office-auth.js', '?code=office-code', true, null, (url) => {
    if (url.includes('/token?grant_type=pkce')) return new Promise(resolve => { completeCodeExchange = resolve; });
    return Promise.reject(new Error('Unexpected auth request: ' + url));
  });
  await Promise.resolve();
  assert.equal(typeof completeCodeExchange, 'function');
  await env.win.MDM1Auth.signOut();
  completeCodeExchange({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    access_token: 'office-late', refresh_token: 'office-late-r', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer'
  })) });
  await env.win.MDM1Auth.ready;
  assert.equal(env.win.MDM1Auth.status().signedIn, false);
  assert.equal(env.store['mdm1_office_v2_auth'], undefined);
});
