/* MDM1 Office — deterministic credential-release gate (Phase 3).
   Pure functions only: no DOM at load time, no crypto here, no secrets.
   Used by standalone-core.part.js and by node:test fixtures. */
(function () {
  'use strict';
  var ALLOWED = ['https://mdm1.org', 'https://www.mdm1.org'];

  function validHandle(handle) {
    return /^cred:[a-z]+:[A-Za-z0-9_-]{1,60}$/.test(String(handle || ''));
  }

  function allowedOrigin(origin) {
    return ALLOWED.indexOf(String(origin || '')) !== -1;
  }

  /* Reject punycode/confusable lookalikes: only an exact allowlisted origin
     passes; a Unicode host that IDNA-normalises to mdm1.org does not. */
  function isLookalike(origin) {
    var s = String(origin || '');
    if (allowedOrigin(s)) return false;
    var host = s;
    try { host = new URL(s).hostname; } catch (e) { /* keep raw string */ }
    var lower = host.toLowerCase();
    if (/mdm1/i.test(lower) || /[^\x00-\x7F]/.test(lower) || /^xn--/i.test(lower)) return true;
    return false;
  }

  function verifyRelease(input) {
    var i = input || {};
    if (!validHandle(i.handle)) return { ok: false, code: 'INVALID_HANDLE' };
    if (i.presenceConfirmed !== true) return { ok: false, code: 'PRESENCE_REQUIRED' };
    if (!allowedOrigin(i.origin)) return { ok: false, code: isLookalike(i.origin) ? 'LOOKALIKE_ORIGIN' : 'ORIGIN_NOT_ALLOWED' };
    /* The secret value is never read or returned. */
    return { ok: true, handle: String(i.handle) };
  }

  var api = { validHandle: validHandle, allowedOrigin: allowedOrigin, isLookalike: isLookalike, verifyRelease: verifyRelease };
  if (typeof window !== 'undefined') window.MDM1VaultGatePure = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
