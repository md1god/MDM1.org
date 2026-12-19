'use strict';
/* Site-wide Google/account sign-in button (injected on regular pages, not standalone Explorer). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const button = fs.readFileSync(path.join(ROOT, 'js', 'mdm1-auth-button.js'), 'utf8');
const supabase = fs.readFileSync(path.join(ROOT, 'js', 'supabase-client.js'), 'utf8');
const injector = fs.readFileSync(path.join(ROOT, 'scripts', 'inject_menu_and_card.py'), 'utf8');

test('the deploy injector adds the sign-in button to regular pages but excludes Explorer', () => {
  assert.match(injector, /mdm1-auth-button\\\.js/);
  assert.match(injector, /if not is_explorer and auth_v and not HAS_AUTH\.search\(text\)/);
  assert.match(injector, /HAS_AUTH/);
  assert.match(injector, /asset_version\(root, "js\/mdm1-auth-button\.js"\)/);
  assert.match(injector, /mdm1-auth-button\.js\?v=\{auth_v\}/);
});

test('the dialog offers Google plus email, and the account button mirrors the session', () => {
  assert.match(button, /data-p="google"/);
  assert.match(button, /data-f="email"/);
  assert.match(button, /function provider\(name\)/);
  assert.match(button, /root\.querySelectorAll\("\[data-p\]"\)/);
  assert.match(button, /classList\.toggle\("in", !!signedEmail\)/);
  assert.match(button, /data-signout/);
});

test('OAuth providers that are disabled in Supabase are hidden instead of failing', () => {
  assert.match(supabase, /window\.oauthProviderEnabled = providerEnabled/);
  assert.match(button, /ensureBackend\(\)\.then\(syncProviders\)/);
  assert.match(button, /function providerOn\(name\)/);
  assert.match(button, /oauthProviderEnabled\(name\)/);
  assert.match(button, /c\.supabaseUrl \+ "\/auth\/v1\/settings"/);
  assert.match(button, /providerOn\(pair\[1\]\)/);
  assert.match(button, /b\.style\.display = on \? "" : "none"/);
  assert.match(button, /providersSynced/);
});

test('the button loads only the self-hosted Supabase library, never a third-party CDN', () => {
  assert.match(button, /\/js\/vendor\/supabase\.js/);
  assert.doesNotMatch(button, /jsdelivr|unpkg|cdn\.jsdelivr|esm\.sh/);
  assert.doesNotMatch(supabase, /(?:service_role|sb_secret)[^\n]{0,40}=\s*["'][A-Za-z0-9_-]{20,}/);
  assert.match(supabase, /sb_publishable_/);
});


test('site sign-out is local and cannot revoke other device sessions', () => {
  assert.match(button, /c\.auth\.signOut\(\{\s*scope:\s*["']local["']\s*\}\)/);
});
