#!/usr/bin/env node
/* Link generated card PNG + logo into every apps/*.html and tools/*.html page.
 *
 *   node scripts/link-card-images.js [--src apps,tools] [--out images/apps] [--origin https://mdm1.org]
 *
 * Inserts into <head> (NOTHING ELSE is changed; replace existing tags):
 *   <meta property="og:image" content="<origin>/images/apps/<key>-card.png">
 *   <meta name="twitter:image" content="<origin>/images/apps/<key>-card.png">
 *   <meta name="twitter:card" content="summary_large_image">
 *   <link rel="icon" type="image/svg+xml" href="<origin>/images/apps/<key>-logo.svg">
 *   <link rel="apple-touch-icon" href="<origin>/images/apps/<key>-logo.svg">
 * Keys come from images/apps/manifest.json. index.html and pages without a
 * generated card are left untouched. Idempotent. No secrets.
 *
 * Read of build-pages.js: it only regenerates `pages/` (daily pages); it never
 * rewrites apps/*.html or tools/*.html. scripts/seo-meta.js seoHead uses a
 * site-wide OG_IMAGE only for `pages/`, so per-page card tags here are not
 * clobbered. scripts/seo-backfill.js only touches pages/<number>.html.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i > -1 ? args[i + 1] : d; };
const SRC = opt('src', 'apps,tools').split(',');
const OUT = opt('out', 'images/apps');
const ORIGIN = (opt('origin', 'https://mdm1.org')).replace(/\/+$/, '');
const ROOT = opt('root', '.');

const manifestPath = path.join(ROOT, OUT, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function stripExisting(html) {
  return html
    .replace(/\n?[ \t]*<meta[^>]+property=["']og:image["'][^>]*>/gi, '')
    .replace(/\n?[ \t]*<meta[^>]+name=["']twitter:image["'][^>]*>/gi, '')
    .replace(/\n?[ \t]*<meta[^>]+name=["']twitter:card["'][^>]*>/gi, '')
    .replace(/\n?[ \t]*<link[^>]+rel=["']icon["'][^>]*>/gi, '')
    .replace(/\n?[ \t]*<link[^>]+rel=["']apple-touch-icon["'][^>]*>/gi, '');
}

function headClose(html) {
  const i = html.search(/<\/head\s*>/i);
  return i >= 0 ? i : -1;
}

let pages = 0, linked = 0, skippedNoCard = 0, noHead = 0;
for (const dir of SRC) {
  const d = path.join(ROOT, dir);
  if (!fs.existsSync(d)) { console.warn('skip (missing):', dir); continue; }
  for (const f of fs.readdirSync(d)) {
    if (!f.endsWith('.html') || f === 'index.html') continue;
    const key = dir + '/' + f;
    const entry = manifest[key];
    if (!entry || !entry.card) { skippedNoCard++; continue; }
    pages++;
    const p = path.join(d, f);
    let html = fs.readFileSync(p, 'utf8');
    const closeIdx = headClose(html);
    if (closeIdx < 0) { noHead++; continue; }

    // og:image + twitter:image + twitter:card + rel=icon + apple-touch-icon.
    // PNG card for social (og:image requires a raster); logo svg for icon.
    const cardPng = entry.card.replace(/\.svg$/, '.png');
    const cardAbs = ORIGIN + cardPng;                    // manifest card + `.png`
    const logoAbs = ORIGIN + (entry.logo || '');
    const tags = [
      `<meta property="og:image" content="${esc(cardAbs)}">`,
      `<meta name="twitter:image" content="${esc(cardAbs)}">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      logoAbs ? `<link rel="icon" type="image/svg+xml" href="${esc(logoAbs)}">` : '',
      logoAbs ? `<link rel="apple-touch-icon" href="${esc(logoAbs)}">` : '',
    ].filter(Boolean).map(t => '  ' + t).join('\n') + '\n';

    const cleaned = stripExisting(html);
    const idx = headClose(cleaned);
    const next = cleaned.slice(0, idx) + tags + cleaned.slice(idx);
    if (next !== html) { fs.writeFileSync(p, next, 'utf8'); }
    linked++;
  }
}
console.log(`scanned ${pages} pages; linked ${linked}; skipped(no card) ${skippedNoCard}; no-head ${noHead}`);
