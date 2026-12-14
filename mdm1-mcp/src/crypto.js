/* Small, dependency-free crypto helpers for the MDM1 MCP worker.
   Everything uses Web Crypto (available in Cloudflare Workers and Node 18+)
   so the same code is testable outside the Worker. */

const enc = new TextEncoder();

export function b64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return b64url(new Uint8Array(sig));
}

/* Token format: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
   Stateless so the free Workers plan needs no KV/D1/DO. */
export async function signPayload(secret, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return body + '.' + (await hmac(secret, body));
}

export async function verifyPayload(secret, token, nowSec) {
  const raw = String(token || '');
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const body = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = await hmac(secret, body);
  if (!timingSafeEqual(sig, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
  } catch {
    return null;
  }
  const now = nowSec == null ? Math.floor(Date.now() / 1000) : nowSec;
  if (payload && payload.exp && now > payload.exp) return null;
  return payload;
}

/* RFC 7636 S256 code challenge. */
export async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(verifier)));
  return b64url(new Uint8Array(digest));
}

export function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return b64url(buf);
}
