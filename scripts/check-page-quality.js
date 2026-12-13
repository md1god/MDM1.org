#!/usr/bin/env node
// Fails (exit 1) if any published page has a leaked-reasoning / empty / placeholder title or description.
// Pages listed in data/excluded-pages.json, or marked noindex, are skipped (they are quarantined on purpose).
const fs = require('fs');
const path = require('path');
const { findProblems, PLACEHOLDER } = require('./page_quality');
const root = path.resolve(__dirname, '..');
const excludedFile = path.join(root, 'data/excluded-pages.json');
const excluded = new Set(fs.existsSync(excludedFile) ? JSON.parse(fs.readFileSync(excludedFile, 'utf8')).excluded.map(e => e.path) : []);
const dirs = ['pages', 'apps', 'tools', 'learn'];
const decode = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
let bad = 0, checked = 0;
for (const d of dirs) {
  const dir = path.join(root, d);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
    const rel = `${d}/${f}`;
    if (excluded.has(rel)) continue;
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/name="robots"[^>]*noindex/i.test(s)) continue;
    const title = (s.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const description = (s.match(/<meta name="description" content="([\s\S]*?)"\s*\/?>/i) || [])[1] || '';
    const problems = findProblems({ title: decode(title), description: decode(description) });
    checked++;
    if (problems.length) { bad++; console.error(`✗ ${rel}\n   ${problems.join('\n   ')}`); }
  }
}
// ---- pages-registry / timeline integrity ----
// Tool entries are markers for pages/index.html; they must not carry a page number,
// and their public titles must match the real tool names (no placeholders like "Plan <id>").
const regFile = path.join(root, 'pages-registry.json');
if (fs.existsSync(regFile)) {
  const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'));
  let tools = [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'data/tools.json'), 'utf8'));
    tools = Array.isArray(raw) ? raw : (raw.tools || []);
  } catch { /* tools.json missing: only the structural checks below apply */ }
  const toolH1 = new Map(tools.map(t => [t.slug, t.h1]));
  for (const e of reg) {
    const title = String(e.title || '');
    if (PLACEHOLDER.some(r => r.test(title))) {
      bad++; console.error(`✗ pages-registry.json: عنوان بديل ${JSON.stringify(title)} (slug: ${e.slug})`);
    }
    if (e.kind === 'tool') {
      if (e.number !== undefined) {
        bad++; console.error(`✗ pages-registry.json: إدخال أداة يحمل رقم صفحة (${e.slug})`);
      }
      const slug = String(e.slug || '').replace('../tools/', '').replace(/\.html$/, '');
      if (toolH1.has(slug) && toolH1.get(slug) !== e.title) {
        bad++; console.error(`✗ pages-registry.json: اسم الأداة قديم (${slug}: ${JSON.stringify(e.title)} بدل ${JSON.stringify(toolH1.get(slug))})`);
      }
    } else if (!/^\d+$/.test(String(e.number))) {
      bad++; console.error(`✗ pages-registry.json: رقم صفحة غير صالح ${JSON.stringify(e.number)} (slug: ${e.slug})`);
    }
  }
}
const indexFile = path.join(root, 'pages/index.html');
if (fs.existsSync(indexFile)) {
  const idx = fs.readFileSync(indexFile, 'utf8');
  const links = [...idx.matchAll(/href="(\.\.\/tools\/[^"]+\.html)"/g)].map(m => m[1]);
  const seen = new Map();
  for (const l of links) seen.set(l, (seen.get(l) || 0) + 1);
  for (const [l, n] of seen) {
    if (n > 1) { bad++; console.error(`✗ pages/index.html: الأداة مكرّرة ${n} مرات (${l})`); }
  }
  if (/صفحة #أداة/.test(idx)) {
    bad++; console.error('✗ pages/index.html: إدخال أداة معروض كصفحة مرقّمة (#أداة)');
  }
}

console.log(`فُحصت ${checked} صفحة، المخالفة: ${bad}`);
process.exit(bad ? 1 : 0);
