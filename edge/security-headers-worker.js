/* MDM1.org security headers edge worker
 * Deploy this file as a Cloudflare Worker (or equivalent response proxy) and
 * route mdm1.org/* to it. GitHub Pages cannot activate response headers from
 * repository files alone.
 */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
};

/* Analytics hosts are left out on purpose (strict tracker blocking).
   /office/ gets the same policy as its <meta> CSP (browsers enforce both, so a
   narrower header would break WASM, Workers and WebLLM). It also covers worker
   scripts, which take their CSP from their own response. tests/office-csp.test.js
   keeps the two in step. The homepage gets an audited, self-first resource CSP.
   Other non-office pages keep frame-ancestors only to avoid breaking pages that
   have not been individually audited for external connect/script requirements. */
const OFFICE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://esm.run https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "frame-src 'none'",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://fksjltytevcmpjxzamhp.supabase.co https://esm.run https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co https://cdn-lfs.huggingface.co https://raw.githubusercontent.com https://opencode.ai https://api.groq.com https://openrouter.ai http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');
const HOME_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "frame-src 'none'",
  "media-src 'self' blob: data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');
const SITE_CSP = "frame-ancestors 'self'";

/* HSTS belongs to the zone setting. Keep whatever the origin already sends;
   only fill a gap, without includeSubDomains/preload (those are hard to undo
   and need every subdomain checked first). */
const HSTS_FALLBACK = 'max-age=15552000';

export default {
  async fetch(request) {
    const upstream = await fetch(request);
    const headers = new Headers(upstream.headers);
    Object.entries(SECURITY_HEADERS).forEach(([name, value]) => headers.set(name, value));
    if (!headers.has('Strict-Transport-Security')) headers.set('Strict-Transport-Security', HSTS_FALLBACK);
    const path = new URL(request.url).pathname;
    const isOffice = path === '/office' || path.startsWith('/office/');
    const isHome = path === '/' || path === '/index.html';
    headers.set('Content-Security-Policy', isOffice ? OFFICE_CSP : (isHome ? HOME_CSP : SITE_CSP));
    headers.delete('Server');
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }
};
