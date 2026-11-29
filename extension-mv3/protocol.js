/* MDM1 Browser Agent — signed command protocol (Phase 4).
   Pure module: no chrome APIs at load time so node:test can exercise it. */
(function () {
  'use strict';
  var ACTIONS = ['open_tab', 'read_visible_text', 'click', 'type', 'fill_credential', 'screenshot_local'];
  var OFFICE_ORIGIN = 'https://mdm1.org';
  var encoder = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;

  function encode(text) {
    if (encoder) return encoder.encode(text);
    return Uint8Array.from(Buffer.from(String(text), 'utf8'));
  }
  function canon(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
  }
  function validAction(action) { return ACTIONS.indexOf(String(action || '')) !== -1; }
  function checkEnvelope(envelope, now) {
    var e = envelope || {};
    if (!e.capabilityId || !e.nonce || !validAction(e.action)) return { ok: false, code: 'INVALID_ENVELOPE' };
    if (typeof e.exp !== 'number' || !(e.exp > (now == null ? Date.now() : now))) return { ok: false, code: 'EXPIRED' };
    return { ok: true };
  }
  function sign(envelope, privateKey, subtle) {
    var s = subtle || (typeof crypto !== 'undefined' && crypto.subtle);
    if (!s) return Promise.reject(new Error('WebCrypto unavailable'));
    return s.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, encode(canon(envelope)));
  }
  function verify(envelope, signature, publicKey, subtle) {
    var s = subtle || (typeof crypto !== 'undefined' && crypto.subtle);
    if (!s) return Promise.reject(new Error('WebCrypto unavailable'));
    return s.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, encode(canon(envelope)), signature);
  }
  function generatePair(subtle) {
    var s = subtle || (typeof crypto !== 'undefined' && crypto.subtle);
    return s.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  }
  function exportPublic(publicKey, subtle) {
    var s = subtle || (typeof crypto !== 'undefined' && crypto.subtle);
    return s.exportKey('jwk', publicKey);
  }
  function allowedOrigin(origin) { return String(origin || '') === OFFICE_ORIGIN; }
  function replaySeen(nonce, seen) {
    var set = seen || (typeof Set !== 'undefined' ? new Set() : null);
    if (!set) return false;
    if (set.has(nonce)) return true;
    set.add(nonce);
    return false;
  }

  var api = {
    ACTIONS: ACTIONS, canon: canon, validAction: validAction, checkEnvelope: checkEnvelope,
    sign: sign, verify: verify, generatePair: generatePair, exportPublic: exportPublic,
    allowedOrigin: allowedOrigin, replaySeen: replaySeen
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof self !== 'undefined') self.MDM1ExtensionProtocol = api;
})();
