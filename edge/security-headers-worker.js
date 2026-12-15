/* MDM1.org security headers edge worker
 * Deploy this file as a Cloudflare Worker (or equivalent response proxy) and
 * route mdm1.org/* to it. GitHub Pages cannot activate response headers from
 * repository files alone.
 *
 * Explorer pages carry a strict <meta> CSP without 'unsafe-inline'. Cloudflare
 * JavaScript Detections still injects a per-request inline snippet into HTML
 * responses (its ray/timestamp change every request, so it cannot be hashed),
 * and browsers enforce the meta policy, so the snippet is refused. Per
 * Cloudflare's CSP guidance, detection nonces are taken from the CSP response
 * header, so for Explorer shell pages this worker mints one nonce per request,
 * sends it in the header CSP, stamps the same nonce into the served <meta>
 * CSP, and stamps it onto the detections snippet when the snippet is already
 * present upstream. No 'unsafe-inline' is granted anywhere. */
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
  "script-src 'self' 'wasm-unsafe-eval' https://esm.run https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "frame-src 'none'",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://fksjltytevcmpjxzamhp.supabase.co https://esm.run https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co https://cdn-lfs.huggingface.co https://raw.githubusercontent.com https://opencode.ai https://api.groq.com https://openrouter.ai https://api.openai.com https://generativelanguage.googleapis.com https://api.github.com https://md1usd.com https://mdm1.org https://office-relay.dido599999.workers.dev https://r.jina.ai https://api.duckduckgo.com http://localhost:* http://127.0.0.1:*",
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
  "connect-src 'self' https://fksjltytevcmpjxzamhp.supabase.co",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');
const SITE_CSP = "frame-ancestors 'self'";

/* Cloudflare JavaScript Detections injects a per-request inline snippet into
   HTML responses. The Office CSP deliberately refuses inline scripts (privacy,
   no fingerprinting), so the snippet only produced a console CSP error. It is
   removed for Office pages instead of being allowed. */
const DETECTIONS_SNIPPET_RE = /<script>\(function\(\)\{function c\(\)\{var b=a\.contentDocument[\s\S]*?<\/script>\s*/;

/* Explorer header policy paired with the rewritten meta policy. Only
 * script-src is repeated here (with the per-request nonce); every other
 * directive still comes from the page <meta>. frame-ancestors cannot be
 * delivered by <meta>, so it stays in the header as on every other page. */
function explorerCsp(nonce) {
  return "script-src 'self' 'nonce-" + nonce + "' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; frame-ancestors 'self'";
}

function makeNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function cspWithNonce(content, nonce) {
  const clean = content.replace(/'nonce-[^']*'\s*/g, '');
  const token = "'nonce-" + nonce + "'";
  if (/script-src\s+'self'(\s+|$)/i.test(clean)) {
    return clean.replace(/script-src\s+'self'(\s+|$)/i, "script-src 'self' " + token + ' ');
  }
  if (/script-src\s+/i.test(clean)) {
    return clean.replace(/script-src\s+/i, 'script-src ' + token + ' ');
  }
  return clean.replace(/\s*$/, '') + '; script-src ' + token;
}

function stampDetectionsSnippet(html, nonce) {
  return html.replace(/<script([^>]*)>(?=\(function\(\)\{function c\(\)\{var b=a\.contentDocument)/g, (tag, attrs) => {
    if (/\bnonce\s*=/.test(attrs)) {
      return '<script' + attrs.replace(/\bnonce\s*=\s*"[^"]*"|\bnonce\s*=\s*'[^']*'/, 'nonce="' + nonce + '"') + '>';
    }
    return '<script' + attrs + ' nonce="' + nonce + '">';
  });
}

async function rewriteExplorerHtml(upstream, headers, nonce) {
  let html = await upstream.text();
  html = html.replace(/(<meta\b[^>]*\bhttp-equiv\s*=\s*"Content-Security-Policy"[^>]*\bcontent\s*=\s*")([^"]*)/i,
    (whole, prefix, content) => prefix + cspWithNonce(content, nonce));
  html = html.replace(/(<meta\b[^>]*\bcontent\s*=\s*")([^"]*)("[^>]*\bhttp-equiv\s*=\s*"Content-Security-Policy")/i,
    (whole, prefix, content, suffix) => prefix + cspWithNonce(content, nonce) + suffix);
  html = stampDetectionsSnippet(html, nonce);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('etag');
  return html;
}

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
    const isExplorerShell = path === '/explorer' || path === '/explorer/' || path === '/explorer/index.html';
    const method = ((request.method || 'GET') + '').toUpperCase();
    const contentType = headers.get('content-type') || '';
    if (isExplorerShell && method === 'GET' && upstream.status === 200 && contentType.indexOf('text/html') !== -1) {
      const nonce = makeNonce();
      headers.set('Content-Security-Policy', explorerCsp(nonce));
      headers.delete('Server');
      const body = await rewriteExplorerHtml(upstream, headers, nonce);
      return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers });
    }
    headers.set('Content-Security-Policy', isOffice ? OFFICE_CSP : (isHome ? HOME_CSP : SITE_CSP));
    headers.delete('Server');
    if (isOffice && method === 'GET' && upstream.status === 200 && contentType.indexOf('text/html') !== -1) {
      /* Drop the CF detections snippet the strict Office CSP would block. */
      const html = (await upstream.text()).replace(DETECTIONS_SNIPPET_RE, '');
      headers.delete('content-length');
      headers.delete('content-encoding');
      headers.delete('etag');
      return new Response(html, { status: upstream.status, statusText: upstream.statusText, headers });
    }
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }
};
