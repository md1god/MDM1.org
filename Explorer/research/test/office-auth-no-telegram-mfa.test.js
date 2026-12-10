'use strict';
/* Product hardening regression: no Telegram/WhatsApp channel linking; no two-factor/TOTP. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'office-auth.js'), 'utf8');

test('Telegram and WhatsApp channel linking are removed from account identity and OTP', () => {
  assert.doesNotMatch(source, /telegram|t\.me\/|tg:\/\/|تيليجرام|تليجرام/i);
  assert.doesNotMatch(source, /whatsapp|wa\.me|واتساب/i);
  assert.doesNotMatch(source, /mdm1OtpChannel|mdm1OtpSend|mdm1OtpVerify|mdm1OtpPhone|mdm1OtpDial|mdm1OtpCode/);
  assert.doesNotMatch(source, /otp_send|otp_verify/);
  // Google sign-in and linked-identity display remain.
  assert.match(source, /function signInWithGoogle\(\)/);
  assert.match(source, /id="mdm1AuthGoogle"/);
  assert.match(source, /relay\('identity_get'/);
  assert.match(source, /pkceKey/);
});

test('optional two-factor / TOTP / MFA is removed', () => {
  for (const banned of [
    'enrollTotp', 'verifyTotp', 'requiresTotp', 'verifiedFactors',
    'mdm1AuthEnroll', 'mdm1AuthVerify', 'mdm1TotpCode',
    'aal2', 'nextLevel', 'factor_type', 'challenge_id',
    'Google Authenticator', 'Authy', 'TOTP', 'المصادقة الثنائية'
  ]) assert.ok(!source.includes(banned), 'must not contain ' + banned);
  assert.doesNotMatch(source, /\/factors(?:\/|')/, 'no Supabase MFA factors calls');
  assert.doesNotMatch(source, /factor_type\s*:\s*'totp'/i);
});
