#!/usr/bin/env node
'use strict';
/* Per-app PWA manifests.
 *
 * Every app/tool page gets its own manifest (unique id + start_url + name) so
 * the browser installs it as a separate app instead of one shared site PWA.
 * The deploy injector reads data/app-manifests.json and adds the <link
 * rel="manifest"> plus the per-app download button to the matching page.
 *
 * Usage: node scripts/build-app-manifests.js
 * Output: apps/manifests/<slug>.webmanifest, tools/manifests/<slug>.webmanifest,
 *         data/app-manifests.json { updated, count, map: { "/apps/x.html": "/apps/manifests/..." } }
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://mdm1.org';
const DIRS = ['apps', 'tools'];
const OUT_MAP = path.join(ROOT, 'data', 'app-manifests.json');
const ICONS = [
  { src: '/world/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/world/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/world/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: '/world/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
];

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|#0*39|apos|quot);/g, (m, e) => e === 'amp' ? '&' : (e === 'quot' ? '"' : "'"))
    .replace(/\s+/g, ' ')
    .replace(/\s*[|\-–—]\s*MDM1(?:\.org)?\s*$/i, '')
    .trim();
}

function slugFor(rel) {
  return rel.replace(/\.html$/i, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

function manifestFor(rel, html) {
  const posix = rel.replace(/\\/g, '/');
  const title = cleanTitle((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]) || path.basename(posix, '.html');
  const description = ((/<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']*)/i.exec(html) || [])[1] || '').trim();
  const dir = posix.split('/')[0];
  return {
    id: SITE + '/' + posix,
    name: title + ' | MDM1',
    short_name: title.slice(0, 12) || 'MDM1',
    description: description.length >= 20 ? description.slice(0, 200) : title + ' — تطبيق من MDM1.org',
    start_url: '/' + posix,
    scope: '/' + dir + '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#070605',
    theme_color: '#070605',
    lang: 'ar',
    dir: 'rtl',
    categories: ['utilities', 'productivity'],
    icons: ICONS
  };
}

function main() {
  const map = {};
  let count = 0;
  for (const dir of DIRS) {
    const base = path.join(ROOT, dir);
    if (!fs.existsSync(base)) continue;
    const outDir = path.join(base, 'manifests');
    fs.mkdirSync(outDir, { recursive: true });
    for (const name of fs.readdirSync(base).sort()) {
      if (!name.endsWith('.html')) continue;
      const rel = dir + '/' + name;
      const html = fs.readFileSync(path.join(base, name), 'utf8');
      const manifest = manifestFor(rel, html);
      const slug = slugFor(rel);
      const file = path.join(outDir, slug + '.webmanifest');
      fs.writeFileSync(file, JSON.stringify(manifest, null, 1) + '\n');
      map['/' + rel] = '/' + dir + '/manifests/' + slug + '.webmanifest';
      count++;
    }
  }
  fs.writeFileSync(OUT_MAP, JSON.stringify({ updated: new Date().toISOString(), count, map }, null, 1) + '\n');
  console.log('app manifests: ' + count + ' -> ' + path.relative(ROOT, OUT_MAP));
}

module.exports = { cleanTitle, slugFor, manifestFor, ICONS };

if (require.main === module) main();
