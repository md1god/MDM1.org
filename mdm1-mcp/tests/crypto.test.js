import test from 'node:test';
import assert from 'node:assert/strict';
import { signPayload, verifyPayload, pkceChallenge, b64url, b64urlDecode, timingSafeEqual } from '../src/crypto.js';

const SECRET = 'unit-test-secret-not-a-real-key';

test('signed payload round-trips and exposes its claims', async () => {
  const token = await signPayload(SECRET, { p: 'token', sub: 'md1god', exp: 4102444800 });
  const claims = await verifyPayload(SECRET, token);
  assert.equal(claims.sub, 'md1god');
  assert.equal(claims.p, 'token');
});

test('a tampered or foreign-signed payload is rejected', async () => {
  const token = await signPayload(SECRET, { p: 'token', sub: 'md1god', exp: 4102444800 });
  const [body] = token.split('.');
  assert.equal(await verifyPayload(SECRET, body + '.AAAA'), null);
  assert.equal(await verifyPayload('another-secret', token), null);
  assert.equal(await verifyPayload(SECRET, 'not-a-token'), null);
});

test('expired payloads are rejected', async () => {
  const token = await signPayload(SECRET, { p: 'code', exp: 1000 });
  assert.equal(await verifyPayload(SECRET, token, 1001), null);
  assert.equal((await verifyPayload(SECRET, token, 999)).p, 'code');
});

test('base64url helpers round-trip bytes', () => {
  const bytes = new Uint8Array([0, 1, 250, 255, 128]);
  assert.deepEqual(Array.from(b64urlDecode(b64url(bytes))), Array.from(bytes));
  assert.equal(b64url(bytes).includes('='), false);
});

test('timingSafeEqual compares without length shortcuts', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'ab'), false);
});

test('PKCE S256 matches the RFC 7636 vector', async () => {
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
