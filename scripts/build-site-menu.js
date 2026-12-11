#!/usr/bin/env node
/* MDM1 — builds data/site-menu.json, the compact search index behind the
 * floating site menu. It lists every app, every tool and every page so the
 * menu button covers the whole site without hard-coding hundreds of links.
 *
 * Run from the repo root:  node scripts/build-site-menu.js
 * Output: data/site-menu.json  { updated, counts, groups: { apps, tools, pages } }
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'site-menu.json');

function decode(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cleanTitle(raw, fallback) {
  let t = decode(raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*\|\s*MDM1(?:\.org)?\s*$/i, '').trim();
  return t || fallback;
}

function readDir(dirName, urlPrefix) {
  const dir = path.join(ROOT, dirName);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.html') || name === 'index.html' || name.startsWith('_')) continue;
    const file = path.join(dir, name);
    let html;
    try { html = fs.readFileSync(file, 'utf8'); } catch (_) { continue; }
    const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const slug = name.replace(/\.html$/, '');
    out.push({
      u: urlPrefix + name,
      t: cleanTitle(m && m[1], slug.replace(/-/g, ' ')),
      s: slug,
    });
  }
  return out;
}

/* Recursive variant for sections that organise pages in folders (the academy
 * has one folder per track). Entries keep the same shape as readDir. */
function readTree(dirName, urlPrefix) {
  const dir = path.join(ROOT, dirName);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  (function walk(current, rel) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) { walk(full, rel + entry.name + '/'); continue; }
      if (!entry.name.endsWith('.html')) continue;
      let html;
      try { html = fs.readFileSync(full, 'utf8'); } catch (_) { continue; }
      const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
      const slug = entry.name.replace(/\.html$/, '');
      const isIndex = entry.name === 'index.html';
      out.push({
        u: urlPrefix + rel + (isIndex ? '' : entry.name),
        t: cleanTitle(m && m[1], slug.replace(/-/g, ' ')),
        s: isIndex ? (rel.split('/').filter(Boolean).pop() || 'academy') : slug,
      });
    }
  })(dir, '');
  return out;
}

function main() {
  const groups = {
    apps: readDir('apps', '/apps/'),
    tools: readDir('tools', '/tools/'),
    pages: readDir('pages', '/pages/').concat(readTree('academy', '/academy/')),
  };
  const payload = {
    updated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    counts: {
      apps: groups.apps.length,
      tools: groups.tools.length,
      pages: groups.pages.length,
      total: groups.apps.length + groups.tools.length + groups.pages.length,
    },
    groups,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(payload) + '\n', 'utf8');
  console.log(
    'site-menu: apps=' + payload.counts.apps +
    ' tools=' + payload.counts.tools +
    ' pages=' + payload.counts.pages +
    ' total=' + payload.counts.total +
    ' bytes=' + fs.statSync(OUT).size
  );
}

main();
