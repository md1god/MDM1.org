/* MDM1.org security headers edge worker
 * Deploy this file as a Cloudflare Worker (or equivalent response proxy) and
 * route mdm1.org/* to it. GitHub Pages cannot activate response headers from
 * repository files alone.
 */
const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Device features are allowed only where the site actually uses them:
  // camera + microphone (camera/dictation apps), geolocation (maps), display-capture
  // (screen recorder), fullscreen (games/viewers), clipboard-write (copy buttons),
  // screen-wake-lock (navigation/office sessions). Everything else is switched off.
  'Permissions-Policy': [
    'camera=(self)',
    'microphone=(self)',
    'geolocation=(self)',
    'display-capture=(self)',
    'fullscreen=(self)',
    'clipboard-write=(self)',
    'screen-wake-lock=(self)',
    'payment=()',
    'usb=()',
    'midi=()',
    'serial=()',
    'hid=()',
    'bluetooth=()',
    'idle-detection=()',
    'accelerometer=()',
    'gyroscope=()',
    'magnetometer=()',
    'ambient-light-sensor=()',
    'battery=()',
    'encrypted-media=()',
    'interest-cohort=()'
  ].join(', '),
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  // Deliberately broad enough for the current static site and its HTTPS AI/media providers.
  // Tighten script/connect/frame sources after a CSP report-only observation period.
  'Content-Security-Policy': [
    "default-src 'self' https:",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
    "style-src 'self' 'unsafe-inline' https:",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' https: wss:",
    "frame-src 'self' https:",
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
