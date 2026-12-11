/* Core Code World — Google sign-in.
   Uses the same public Supabase Auth project as the Office (PKCE, no secret in
   the browser). Only the publishable key is present; it is public by design. */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://fksjltytevcmpjxzamhp.supabase.co';
  var PUBLISHABLE_KEY = 'sb_publishable_fFnLwsu5bB3w-WRSsYoPWw_M3iLhDS-';
  var AUTH_BASE = SUPABASE_URL + '/auth/v1';
  var STORAGE_KEY = 'mdm1_world_auth';
  var PKCE_KEY = 'mdm1_world_auth_pkce';

  var state = { session: null, loading: true };
  var btn = null;

  function safeJson(text, fallback) { try { return JSON.parse(text); } catch (e) { return fallback; } }
  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function bytesOfB64u(value) {
    var s = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function readStored() { try { return safeJson(localStorage.getItem(STORAGE_KEY), null); } catch (e) { return null; } }
  function storeSession(session) {
    try {
      if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* private mode: keep the session in memory only */ }
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = { apikey: PUBLISHABLE_KEY, 'content-type': 'application/json' };
    if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
    var init = { method: opts.method || 'GET', headers: headers };
    if (opts.body) init.body = JSON.stringify(opts.body);
    return fetch(AUTH_BASE + path, init).then(function (r) {
      return r.text().then(function (text) {
        var data = safeJson(text, {});
        if (!r.ok) {
          var msg = data.msg || data.message || data.error_description || data.error || ('HTTP ' + r.status);
          var err = new Error(String(msg)); err.status = r.status; throw err;
        }
        return data;
      });
    });
  }
  function randomVerifier() {
    var bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return b64url(bytes);
  }
  function challengeOf(verifier) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(function (buf) {
      return b64url(new Uint8Array(buf));
    });
  }
  function redirectTo() {
    return location.origin + '/world/';
  }
  function cleanupUrl() {
    try {
      var u = new URL(location.href);
      ['code', 'error', 'error_code', 'error_description'].forEach(function (k) { u.searchParams.delete(k); });
      u.hash = '';
      history.replaceState(history.state, '', u.toString());
    } catch (e) { /* ignore */ }
  }

  function adoptSession(session) {
    if (!session || !session.access_token) return Promise.reject(new Error('لم تُرجع Supabase جلسة صالحة.'));
    var now = Math.floor(Date.now() / 1000);
    var expiresAt = Number(session.expires_at) || (now + (Number(session.expires_in) || 3600));
    state.session = {
      access_token: session.access_token,
      refresh_token: session.refresh_token || (state.session && state.session.refresh_token) || '',
      token_type: session.token_type || 'bearer',
      expires_in: Number(session.expires_in) || Math.max(0, expiresAt - now),
      expires_at: expiresAt
    };
    storeSession(state.session);
    return Promise.resolve(state.session);
  }

  function loadUser() {
    if (!state.session || !state.session.access_token) return Promise.resolve(null);
    return api('/user', { token: state.session.access_token }).then(function (user) {
      state.user = user || null;
      return user;
    }).catch(function (e) {
      if (e.status === 401 || e.status === 403) { state.session = null; state.user = null; storeSession(null); }
      return null;
    });
  }

  function ensureToken() {
    if (!state.session) return Promise.reject(new Error('سجّل الدخول أولاً.'));
    var until = Number(state.session.expires_at) * 1000 - Date.now();
    if (until > 60000 || !state.session.refresh_token) return Promise.resolve(state.session.access_token);
    return api('/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: state.session.refresh_token } })
      .then(function (s) { return adoptSession(s); })
      .then(function (s) { return s.access_token; });
  }

  function signIn() {
    var verifier = randomVerifier();
    try { localStorage.setItem(PKCE_KEY, verifier); } catch (e) { return Promise.reject(new Error('التخزين المحلي مطلوب لإتمام تسجيل الدخول.')); }
    return challengeOf(verifier).then(function (challenge) {
      var params = new URLSearchParams({
        provider: 'google',
        prompt: 'select_account',
        redirect_to: redirectTo(),
        code_challenge: challenge,
        code_challenge_method: 's256',
        apikey: PUBLISHABLE_KEY
      });
      location.assign(AUTH_BASE + '/authorize?' + params.toString());
    });
  }

  function signOut() {
    var token = state.session && state.session.access_token;
    state.session = null; state.user = null;
    storeSession(null);
    render();
    if (!token) return Promise.resolve();
    return api('/logout?scope=local', { method: 'POST', token: token }).catch(function () {});
  }

  function handleCallback() {
    var u = new URL(location.href);
    var code = u.searchParams.get('code');
    if (!code && !u.searchParams.get('error_description')) return Promise.resolve(false);
    if (u.searchParams.get('error') || u.searchParams.get('error_description')) {
      var msg = u.searchParams.get('error_description') || u.searchParams.get('error') || 'فشل تسجيل الدخول.';
      cleanupUrl();
      showNote('❌ ' + msg);
      return Promise.resolve(false);
    }
    var verifier = '';
    try { verifier = localStorage.getItem(PKCE_KEY) || ''; } catch (e) { verifier = ''; }
    cleanupUrl();
    if (!verifier) { showNote('انتهت جلسة الدخول المؤقتة — جرّب مرة أخرى.'); return Promise.resolve(false); }
    try { localStorage.removeItem(PKCE_KEY); } catch (e) { /* ignore */ }
    return api('/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: verifier } })
      .then(function (s) { return adoptSession(s); })
      .then(function () { return loadUser(); })
      .then(function () { return true; })
      .catch(function (e) { showNote('❌ ' + e.message); return false; });
  }

  function showNote(text) {
    var el = document.getElementById('world-auth-note');
    if (!el) {
      el = document.createElement('span');
      el.id = 'world-auth-note';
      el.style.cssText = 'font-size:.8rem;color:#f0c060;margin-inline-start:8px;';
      if (btn && btn.parentNode) btn.parentNode.insertBefore(el, btn.nextSibling);
    }
    el.textContent = text || '';
    if (!text) return;
    setTimeout(function () { if (el.textContent === text) el.textContent = ''; }, 9000);
  }

  function render() {
    if (!btn) return;
    var user = state.user || {};
    var label = user.email || (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || '';
    if (state.session && label) {
      btn.textContent = '👤 ' + label;
      btn.title = 'مسجّل عبر Google — اضغط لتسجيل الخروج';
      btn.setAttribute('aria-label', 'الحساب المسجّل: ' + label + ' — تسجيل الخروج');
    } else {
      btn.innerHTML = '<img src="https://www.google.com/s2/favicons?domain=accounts.google.com&sz=64" alt="" width="20" height="20"> تسجيل الدخول عبر Google';
      btn.title = 'تسجيل الدخول عبر Google';
      btn.setAttribute('aria-label', 'تسجيل الدخول عبر Google');
    }
  }

  function restore() {
    var saved = readStored();
    if (!saved || !saved.access_token) { state.loading = false; render(); return Promise.resolve(false); }
    state.session = saved;
    var until = Number(saved.expires_at) * 1000 - Date.now();
    var chain = until <= 60000 && saved.refresh_token ? ensureToken() : Promise.resolve();
    return chain.then(function () { return loadUser(); }).then(function () { state.loading = false; render(); return true; });
  }

  function boot() {
    btn = document.getElementById('world-google-login');
    if (!btn) return;
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      if (state.session) { if (window.confirm('تسجيل الخروج من حساب Google في Core Code World؟')) signOut(); return; }
      signIn().catch(function (e) { showNote('❌ ' + e.message); });
    });
    handleCallback().then(function (handled) {
      if (handled) return restore();
      return restore();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.MDM1WorldAuth = {
    signIn: signIn,
    signOut: signOut,
    status: function () {
      var user = state.user || {};
      return {
        loading: state.loading,
        signedIn: Boolean(state.session && state.session.access_token),
        email: user.email || '',
        name: (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || ''
      };
    }
  };
})();
