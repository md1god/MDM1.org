/* MDM1.org security headers edge worker
 * Deploy this file as a Cloudflare Worker (or equivalent response proxy) and
 * route mdm1.org/* to it. GitHub Pages cannot activate response headers from
 * repository files alone.
 */
const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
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
   keeps the two in step. Other pages load other origins, so they only get
   clickjacking protection until each has an audited policy of its own. */
const OFFICE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://esm.run https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "frame-src 'none'",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://fksjltytevcmpjxzamhp.supabase.co https://esm.run https://huggingface.co https://*.hf.co https://cdn-lfs.huggingface.co https://raw.githubusercontent.com https://opencode.ai https://api.groq.com https://openrouter.ai http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');
const SITE_CSP = "frame-ancestors 'self'";

export default {
  async fetch(request) {
    const upstream = await fetch(request);
    const headers = new Headers(upstream.headers);
    Object.entries(SECURITY_HEADERS).forEach(([name, value]) => headers.set(name, value));
    const path = new URL(request.url).pathname;
    headers.set('Content-Security-Policy', path === '/office' || path.startsWith('/office/') ? OFFICE_CSP : SITE_CSP);
    headers.delete('Server');
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }
};
