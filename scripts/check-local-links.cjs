'use strict';
/* Repo-wide link check: every local href/src in every HTML file must resolve. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules', 'vendor']);
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.html')) files.push(p);
  }
})(ROOT);

const broken = new Map();
const attrRe = /\b(?:href|src|poster|data-url)\s*=\s*("([^"]*)"|'([^']*)')/gi;
const localeRoot = (url) => {
  const m = /^\/([a-z]{2,3}(?:-[a-z]{2})?)(?:\/|$)/.exec(url);
  if (!m) return null;
  for (const base of ['languages', 'intl']) {
    const dir = path.join(ROOT, base, m[1]);
    if (fs.existsSync(dir)) return true;
  }
  return null;
};
for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  /* Markup only: script/style bodies contain JS template fragments, not links. */
  const text = raw.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  let m;
  while ((m = attrRe.exec(text)) !== null) {
    let url = (m[2] != null ? m[2] : m[3] || '').trim();
    if (!url || url.startsWith('#') || /^(?:https?:|mailto:|tel:|javascript:|data:|blob:|about:)/i.test(url)) continue;
    url = url.split('#')[0].split('?')[0];
    if (!url) continue;
    if (url.startsWith('${') || /[{}]/.test(url)) continue; // template placeholders
    if (localeRoot(url)) continue; // generated at deploy from languages/ or intl/
    const target = url.startsWith('/') ? path.join(ROOT, decodeURIComponent(url)) : path.resolve(path.dirname(file), decodeURIComponent(url));
    const candidates = [target, target + '.html', path.join(target, 'index.html')];
    if (candidates.some((c) => fs.existsSync(c))) continue;
    const key = path.relative(ROOT, file) + ' -> ' + url;
    broken.set(key, true);
  }
}
const list = [...broken.keys()].sort();
console.log('html files scanned:', files.length);
console.log('broken local references:', list.length);
for (const line of list.slice(0, 80)) console.log('  ' + line);
