'use strict';
/* Static guards for the World Google sign-in: public config only, PKCE, no
 * token logging, and the shell loads/caches the module. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const auth = fs.readFileSync(path.join(ROOT, 'world', 'google-auth.js'), 'utf8');
const worldHtml = fs.readFileSync(path.join(ROOT, 'world', 'index.html'), 'utf8');
const worldSw = fs.readFileSync(path.join(ROOT, 'world', 'sw.js'), 'utf8');

test('World sign-in uses PKCE and the public Supabase project only', () => {
  assert.match(auth, /code_challenge_method: 's256'/);
  assert.match(auth, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(auth, /supabase\.co/);
  assert.match(auth, /sb_publishable_/);
  /* No service-role JWT or provider secret may ever reach the browser. */
  assert.doesNotMatch(auth, /service_role/);
  assert.doesNotMatch(auth, /client_secret|clientSecret/);
});

test('World sign-in redirects back to the World app and cleans the callback URL', () => {
  assert.match(auth, /location\.origin \+ '\/world\/'/);
  assert.match(auth, /\['code', 'error', 'error_code', 'error_description'\]/);
  assert.match(auth, /searchParams\.delete\(k\)/);
  assert.match(auth, /history\.replaceState/);
});

test('World sign-in never logs tokens', () => {
  assert.doesNotMatch(auth, /console\.(?:log|warn|error)\([^)]*(?:access_token|refresh_token|session)/);
});

test('World shell loads and caches the sign-in module', () => {
  assert.match(worldHtml, /<script src="\/world\/google-auth\.js" defer><\/script>/);
  assert.match(worldSw, /'\/world\/google-auth\.js'/);
});
