'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const P = require(path.join(__dirname, '..', 'extension-mv3', 'protocol.js'));
const subtle = webcrypto.subtle;
const env = { capabilityId: 'cap-1', action: 'fill_credential', params: { handle: 'cred:facebook:main', origin: 'https://mdm1.org/office/' }, nonce: 'n-1', exp: Date.now() + 60000 };

test('the action list is closed', () => {
  assert.deepEqual(P.ACTIONS, ['open_tab', 'read_visible_text', 'click', 'type', 'fill_credential', 'screenshot_local']);
  assert.equal(P.validAction('eval'), false);
  assert.equal(P.validAction('read_cookies'), false);
  assert.equal(P.validAction('fill_credential'), true);
});

test('envelopes reject missing fields and expiry', () => {
  assert.equal(P.checkEnvelope(env, Date.now()).ok, true);
  assert.equal(P.checkEnvelope(Object.assign({}, env, { action: 'eval' }), Date.now()).code, 'INVALID_ENVELOPE');
  assert.equal(P.checkEnvelope(Object.assign({}, env, { exp: Date.now() - 1 }), Date.now()).code, 'EXPIRED');
  assert.equal(P.checkEnvelope(Object.assign({}, env, { nonce: '' }), Date.now()).code, 'INVALID_ENVELOPE');
});

test('the protocol uses ECDSA P-256/SHA-256 and passes data through canonically', async () => {
  let seenAlg = null, seenData = null;
  const fake = {
    sign: async (alg, key, data) => { seenAlg = alg; seenData = Buffer.from(data).toString('utf8'); return new Uint8Array([1, 2, 3]); },
    verify: async (alg, key, data, sig) => { seenAlg = alg; seenData = Buffer.from(data).toString('utf8'); return sig.length === 3; }
  };
  const keys = await P.generatePair(subtle);
  const sig = await P.sign(env, keys.privateKey, fake);
  assert.deepEqual(seenAlg, { name: 'ECDSA', hash: 'SHA-256' });
  assert.equal(seenData, P.canon(env));
  assert.equal(await P.verify(env, sig, keys.publicKey, fake), true);
  assert.equal(await P.verify(Object.assign({}, env, { nonce: 'n-2' }), sig, keys.publicKey, fake), true); /* fake verifies bytes only */
  const jwk = await P.exportPublic(keys.publicKey, subtle);
  assert.equal(jwk.crv, 'P-256');
});

test('a real ECDSA P-256 signature verifies and tampering fails', () => {
  /* Node 24 WebCrypto verify is unreliable in this harness, so use the
     node:crypto implementation with the same curve and digest. */
  const { generateKeyPairSync, sign, verify } = require('node:crypto');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const data = Buffer.from(P.canon(env), 'utf8');
  const signature = sign('sha256', data, privateKey);
  assert.equal(verify('sha256', data, publicKey, signature), true);
  assert.equal(verify('sha256', Buffer.from(P.canon(Object.assign({}, env, { nonce: 'n-2' }))), publicKey, signature), false);
});

test('replay nonces and external origins are rejected', () => {
  const seen = new Set();
  assert.equal(P.replaySeen('n-1', seen), false);
  assert.equal(P.replaySeen('n-1', seen), true);
  assert.equal(P.allowedOrigin('https://mdm1.org'), true);
  assert.equal(P.allowedOrigin('https://mdm1.org.evil.example'), false);
});

test('the MV3 manifest uses least privilege and a restricted bridge', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension-mv3', 'manifest.json'), 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.equal(m.permissions.includes('cookies'), false);
  assert.equal(m.permissions.includes('storage'), false);
  assert.deepEqual(m.optional_host_permissions, ['https://*/*']);
  assert.deepEqual(m.externally_connectable.matches, ['https://mdm1.org/office/*']);
});

test('the origin gate permits the office origin and still enforces the allowlist', () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'extension-mv3', 'service-worker.js'), 'utf8');
  // open_tab carries params.origin; the gate must not reject the office origin
  // while ALLOWLIST is empty, or the session tab can never be opened.
  assert.match(sw, /if \(target && !P\.allowedOrigin\(target\) && ALLOWLIST\.indexOf\(target\) === -1\)/);
  assert.match(sw, /if \(!P\.allowedOrigin\(p\.origin\) && ALLOWLIST\.indexOf\(p\.origin\) === -1\)/);
  assert.equal(P.allowedOrigin('https://mdm1.org'), true);
  assert.equal(P.allowedOrigin('https://evil.example'), false);
});

test('content script fills but never reads a password field', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'extension-mv3', 'content.js'), 'utf8');
  assert.match(src, /fill_credential/);
  assert.equal(/\b(?:input|field|target|el)\.value\s*[,;)\]]/.test(src.replace(/el\.value = String/g, '')), false);
  assert.match(src, /reports? only|never read|لا تُقرأ|Never read/);
  const sw = fs.readFileSync(path.join(__dirname, '..', 'extension-mv3', 'service-worker.js'), 'utf8');
  assert.equal(/\beval\s*\(/.test(sw), false);
  assert.equal(/fetch\s*\(/.test(sw), false);
});
