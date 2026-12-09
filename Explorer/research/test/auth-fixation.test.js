'use strict';
/* A token planted in the URL hash must not log the user in unless this browser started the sign-in. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(file, hash, pending) {
  const store = {};
  if (pending) store['mdm1_office_v2_auth_pkce'] = 'verifier';
  const fetched = [];
  const win = {
    OFFICE_CONFIG: { auth: { supabaseUrl: 'https://x.supabase.co', publishableKey: 'pk' } },
    fetch: (url) => { fetched.push(String(url)); return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); },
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
  test('hash access_token without a pending sign-in is ignored (' + file + ')', async () => {
    const env = load(file, '#access_token=attacker.jwt.token&refresh_token=r&expires_in=3600', false);
    await env.win.MDM1Auth.ready;
    assert.equal(env.win.MDM1Auth.status().signedIn, false);
    assert.ok(!Object.keys(env.store).some((k) => k.endsWith('_auth') && env.store[k]), 'no session stored');
    assert.equal(env.fetched.length, 0, 'the planted token was never sent anywhere');
    assert.ok(!/access_token/.test(env.location.href), 'token removed from the address bar');
  });
}
