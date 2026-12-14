/* OAuth 2.1 (authorization code + PKCE + dynamic client registration) with
   GitHub as the identity provider. Only the allowed GitHub login can obtain a
   token. Stateless: every client id, authorization code and access token is an
   HMAC-signed payload, so no KV/D1/Durable Object is needed on the free plan. */
import { signPayload, verifyPayload, pkceChallenge } from './crypto.js';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
/* Long-lived by owner request (one year) because there is no refresh token.
   Revocation = rotate HMAC_SECRET (invalidates every issued token). */
const TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60;

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: Object.assign({}, JSON_HEADERS, extra) });
}

export function cfg(env, name, fallback = '') {
  return String((env && env[name]) || fallback || '').trim();
}

export function originOf(request) {
  return new URL(request.url).origin;
}

export function unauthorized(request) {
  const origin = originOf(request);
  return new Response(JSON.stringify({ error: 'unauthorized', error_description: 'Bearer token required.' }), {
    status: 401,
    headers: Object.assign({}, JSON_HEADERS, {
      'www-authenticate': 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource"'
    })
  });
}

/* Registration is open, and GitHub skips its prompt for an app the owner already
   approved, so a code may only be sent back to the known MCP clients. Otherwise a
   link sent to the owner would hand a token to whoever registered the client. */
const REDIRECT_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com'];
export function validateRedirectUri(uri) {
  let u;
  try { u = new URL(String(uri)); } catch { return false; }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === 'https:') return REDIRECT_HOSTS.includes(u.host);
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  return false;
}

export function protectedResourceMetadata(request) {
  const origin = originOf(request);
  return {
    resource: origin,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    resource_name: 'MDM1 MCP'
  };
}

export function authorizationServerMetadata(request) {
  const origin = originOf(request);
  return {
    issuer: origin,
    authorization_endpoint: origin + '/authorize',
    token_endpoint: origin + '/token',
    registration_endpoint: origin + '/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp']
  };
}

/* Dynamic client registration (required by Claude custom connectors and
   supported by ChatGPT developer mode). The returned client_id is signed, not
   stored; redirect_uris are embedded in it and re-validated at /authorize. */
export async function handleRegister(request, env) {
  if (request.method !== 'POST') return json({ error: 'invalid_request' }, 405, { allow: 'POST' });
  const secret = cfg(env, 'HMAC_SECRET');
  if (!secret) return json({ error: 'server_error', error_description: 'HMAC_SECRET is not configured' }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid_client_metadata' }, 400); }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 5 || !uris.every(validateRedirectUri)) {
    return json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must be 1-5 URLs on claude.ai, claude.com or chatgpt.com (http only for localhost).' }, 400);
  }
  const name = String(body.client_name || 'MCP client').slice(0, 100);
  const clientId = await signPayload(secret, {
    p: 'client', redirect_uris: uris, name,
    exp: Math.floor(Date.now() / 1000) + 365 * 24 * 3600
  });
  return json({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none'
  }, 201);
}

export async function handleAuthorize(request, env) {
  const url = new URL(request.url);
  const q = url.searchParams;
  const secret = cfg(env, 'HMAC_SECRET');
  const ghClient = cfg(env, 'GITHUB_OAUTH_CLIENT_ID');
  if (!secret || !ghClient) return json({ error: 'server_error', error_description: 'OAuth is not configured' }, 500);

  const client = await verifyPayload(secret, q.get('client_id'));
  if (!client || client.p !== 'client') return json({ error: 'invalid_client' }, 400);
  const redirectUri = String(q.get('redirect_uri') || '');
  if (!(client.redirect_uris || []).includes(redirectUri)) return json({ error: 'invalid_redirect_uri' }, 400);
  if (q.get('response_type') !== 'code') return redirectError(redirectUri, 'unsupported_response_type', q.get('state'));
  const challenge = String(q.get('code_challenge') || '');
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || (q.get('code_challenge_method') || 'S256') !== 'S256') {
    return redirectError(redirectUri, 'invalid_request', q.get('state'));
  }

  const state = await signPayload(secret, {
    p: 'gh_state',
    client_id: q.get('client_id'),
    redirect_uri: redirectUri,
    state: String(q.get('state') || '').slice(0, 500),
    code_challenge: challenge,
    exp: Math.floor(Date.now() / 1000) + 600
  });
  const gh = new URL('https://github.com/login/oauth/authorize');
  gh.searchParams.set('client_id', ghClient);
  gh.searchParams.set('redirect_uri', originOf(request) + '/github/callback');
  gh.searchParams.set('scope', 'read:user');
  gh.searchParams.set('state', state);
  gh.searchParams.set('allow_signup', 'false');
  return Response.redirect(gh.toString(), 302);
}

function redirectError(redirectUri, code, state) {
  const u = new URL(redirectUri);
  u.searchParams.set('error', code);
  if (state) u.searchParams.set('state', String(state));
  return Response.redirect(u.toString(), 302);
}

export async function handleGithubCallback(request, env) {
  const url = new URL(request.url);
  const secret = cfg(env, 'HMAC_SECRET');
  const state = await verifyPayload(secret, url.searchParams.get('state'));
  if (!state || state.p !== 'gh_state') return json({ error: 'invalid_state' }, 400);
  const code = String(url.searchParams.get('code') || '');
  if (!code) return redirectError(state.redirect_uri, 'access_denied', state.state);

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'mdm1-mcp' },
    body: new URLSearchParams({
      client_id: cfg(env, 'GITHUB_OAUTH_CLIENT_ID'),
      client_secret: cfg(env, 'GITHUB_OAUTH_CLIENT_SECRET'),
      code,
      redirect_uri: url.origin + '/github/callback'
    }).toString()
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenJson.access_token) return json({ error: 'github_token_exchange_failed' }, 502);

  const userRes = await fetch('https://api.github.com/user', {
    headers: { authorization: 'Bearer ' + tokenJson.access_token, accept: 'application/vnd.github+json', 'user-agent': 'mdm1-mcp' }
  });
  const user = await userRes.json().catch(() => ({}));
  const allowed = cfg(env, 'ALLOWED_GITHUB_LOGIN', 'md1god').toLowerCase();
  if (!user.login || String(user.login).toLowerCase() !== allowed) {
    return new Response('Forbidden: this MCP server is limited to the owner account.', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }

  const authCode = await signPayload(secret, {
    p: 'code',
    client_id: state.client_id,
    redirect_uri: state.redirect_uri,
    code_challenge: state.code_challenge,
    sub: user.login,
    exp: Math.floor(Date.now() / 1000) + 300
  });
  const target = new URL(state.redirect_uri);
  target.searchParams.set('code', authCode);
  if (state.state) target.searchParams.set('state', state.state);
  return Response.redirect(target.toString(), 302);
}

export async function handleToken(request, env) {
  if (request.method !== 'POST') return json({ error: 'invalid_request' }, 405, { allow: 'POST' });
  const secret = cfg(env, 'HMAC_SECRET');
  const form = new URLSearchParams(await request.text());
  if (form.get('grant_type') !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400);
  const code = await verifyPayload(secret, form.get('code'));
  if (!code || code.p !== 'code') return json({ error: 'invalid_grant' }, 400);
  if (form.get('client_id') !== code.client_id) return json({ error: 'invalid_client' }, 400);
  if (String(form.get('redirect_uri') || '') !== code.redirect_uri) return json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, 400);
  const verifier = String(form.get('code_verifier') || '');
  if (!verifier || (await pkceChallenge(verifier)) !== code.code_challenge) {
    return json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
  }
  const now = Math.floor(Date.now() / 1000);
  const accessToken = await signPayload(secret, {
    p: 'token', sub: code.sub, client_id: code.client_id, aud: originOf(request), iat: now, exp: now + TOKEN_TTL_SECONDS
  });
  return json({ access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS, scope: 'mcp' });
}

export async function requireOwner(request, env) {
  const header = request.headers.get('authorization') || '';
  const token = /^Bearer\s+(.+)$/i.exec(header);
  if (!token) return { error: unauthorized(request) };
  const claims = await verifyPayload(cfg(env, 'HMAC_SECRET'), token[1]);
  const allowed = cfg(env, 'ALLOWED_GITHUB_LOGIN', 'md1god');
  if (!claims || claims.p !== 'token' || String(claims.sub).toLowerCase() !== allowed.toLowerCase()) {
    return { error: unauthorized(request) };
  }
  return { user: claims.sub, claims };
}
