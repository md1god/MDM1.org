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
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  /* Strict static-site CSP: no unsafe-eval, no wss, no https: scheme wildcard.
     connect-src is restricted to same-origin plus the known public backends;
     self-hosters adding other providers must widen connect-src deliberately. */
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' https://fksjltytevcmpjxzamhp.supabase.co https://opencode.ai https://api.groq.com https://openrouter.ai https://esm.run https://huggingface.co https://*.hf.co",
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ')
};

export default {
  async fetch(request) {
    const upstream = await fetch(request);
    const headers = new Headers(upstream.headers);
    Object.entries(SECURITY_HEADERS).forEach(([name, value]) => headers.set(name, value));
    headers.delete('Server');
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }
};
