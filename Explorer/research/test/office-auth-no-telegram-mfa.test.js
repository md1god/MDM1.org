'use strict';
/* Product hardening regression: no Telegram channel linking; no two-factor/TOTP. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'office-auth.js'), 'utf8');

test('Telegram linking is removed from account identity and OTP channels', () => {
  assert.doesNotMatch(source, /telegram|t\.me\/|tg:\/\/|تيليجرام|تليجرام/i);
  assert.doesNotMatch(source, /<option value="telegram"|value="telegram"[^>]*تليجرام/);
  const channels = /<select id="mdm1OtpChannel">([\s\S]*?)<\/select>/.exec(source);
  assert.ok(channels, 'OTP channel picker still exists for WhatsApp + Google');
  assert.doesNotMatch(channels[1], /telegram/i);
  assert.match(channels[1], /value="whatsapp"/);
  assert.match(channels[1], /value="google"/);
  assert.match(source, /if \(i\.whatsapp\)/, 'WhatsApp linked identity remains');
  assert.doesNotMatch(source, /if \(i\.telegram\)/, 'no Telegram linked identity');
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
  // OTP for WhatsApp/Google remains; login-fixation/PKCE Google sign-in remains.
  assert.match(source, /relay\('otp_send'/);
  assert.match(source, /relay\('otp_verify'/);
  assert.match(source, /relay\('identity_get'/);
  assert.match(source, /function signInWithGoogle\(\)/);
  assert.match(source, /pkceKey/);
});
