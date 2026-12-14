import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRedirectUri, handleRegister, handleToken, requireOwner } from '../src/oauth.js';
import { signPayload, pkceChallenge } from '../src/crypto.js';

const SECRET = 'unit-test-secret-not-a-real-key';
const env = { HMAC_SECRET: SECRET, ALLOWED_GITHUB_LOGIN: 'md1god' };

test('redirect URI validation accepts https and localhost only', () => {
  assert.equal(validateRedirectUri('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(validateRedirectUri('https://chatgpt.com/connector/oauth/cb'), true);
  assert.equal(validateRedirectUri('http://localhost:3333/cb'), true);
  assert.equal(validateRedirectUri('http://127.0.0.1:3333/cb'), true);
  assert.equal(validateRedirectUri('http://example.com/cb'), false);
  assert.equal(validateRedirectUri('javascript:alert(1)'), false);
  assert.equal(validateRedirectUri('https://ok.example/cb#fragment'), false);
  assert.equal(validateRedirectUri('not a url'), false);
});

test('dynamic registration returns a signed client_id for valid redirects', async () => {
  const req = new Request('https://mcp.test/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' })
  });
  const res = await handleRegister(req, env);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(body.client_id);
  assert.deepEqual(body.redirect_uris, ['https://claude.ai/api/mcp/auth_callback']);
  assert.equal(body.token_endpoint_auth_method, 'none');
});

test('dynamic registration rejects dangerous or missing redirects', async () => {
  for (const payload of [
    {},
    { redirect_uris: [] },
    { redirect_uris: ['http://evil.example/cb'] },
    { redirect_uris: ['javascript:alert(1)'] },
    { redirect_uris: Array.from({ length: 6 }, (_, i) => 'https://ok' + i + '.example/cb') }
  ]) {
    const req = new Request('https://mcp.test/register', { method: 'POST', body: JSON.stringify(payload) });
    assert.equal((await handleRegister(req, env)).status, 400, JSON.stringify(payload).slice(0, 60));
  }
});

test('authorization code + PKCE exchanges for an owner token', async () => {
  const verifier = 'a'.repeat(64);
  const code = await signPayload(SECRET, {
    p: 'code', client_id: 'client-1', redirect_uri: 'https://claude.ai/cb',
    code_challenge: await pkceChallenge(verifier), sub: 'md1god', exp: Math.floor(Date.now() / 1000) + 300
  });
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, client_id: 'client-1', redirect_uri: 'https://claude.ai/cb', code_verifier: verifier });
  const res = await handleToken(new Request('https://mcp.test/token', { method: 'POST', body: form.toString() }), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.token_type, 'Bearer');
  assert.equal(body.expires_in, 365 * 24 * 60 * 60, 'owner-approved one-year access token');
  assert.ok(body.access_token);

  const req = new Request('https://mcp.test/mcp', { headers: { authorization: 'Bearer ' + body.access_token } });
  const auth = await requireOwner(req, env);
  assert.equal(auth.user, 'md1god');
  assert.equal(auth.error, undefined);
});

test('a wrong PKCE verifier, client or redirect is rejected', async () => {
  const verifier = 'b'.repeat(64);
  const code = await signPayload(SECRET, {
    p: 'code', client_id: 'client-1', redirect_uri: 'https://claude.ai/cb',
    code_challenge: await pkceChallenge(verifier), sub: 'md1god', exp: Math.floor(Date.now() / 1000) + 300
  });
  const mk = (over) => new Request('https://mcp.test/token', {
    method: 'POST',
    body: new URLSearchParams(Object.assign({ grant_type: 'authorization_code', code, client_id: 'client-1', redirect_uri: 'https://claude.ai/cb', code_verifier: verifier }, over)).toString()
  });
  assert.equal((await handleToken(mk({ code_verifier: 'c'.repeat(64) }), env)).status, 400);
  assert.equal((await handleToken(mk({ client_id: 'other' }), env)).status, 400);
  assert.equal((await handleToken(mk({ redirect_uri: 'https://evil.example/cb' }), env)).status, 400);
});

test('requireOwner rejects missing, forged and non-owner tokens', async () => {
  assert.ok((await requireOwner(new Request('https://mcp.test/mcp'), env)).error);
  const forged = await signPayload('other-secret', { p: 'token', sub: 'md1god', exp: Math.floor(Date.now() / 1000) + 600 });
  assert.ok((await requireOwner(new Request('https://mcp.test/mcp', { headers: { authorization: 'Bearer ' + forged } }), env)).error);
  const other = await signPayload(SECRET, { p: 'token', sub: 'someone-else', exp: Math.floor(Date.now() / 1000) + 600 });
  assert.ok((await requireOwner(new Request('https://mcp.test/mcp', { headers: { authorization: 'Bearer ' + other } }), env)).error);
});

test('a redirect to any other site is rejected', async () => {
  const { validateRedirectUri } = await import('../src/oauth.js');
  assert.equal(validateRedirectUri('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(validateRedirectUri('https://evil.example/cb'), false);
  assert.equal(validateRedirectUri('https://claude.ai.evil.example/cb'), false);
});
