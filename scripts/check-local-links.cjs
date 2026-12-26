'use strict';
/* Repo-wide link check: every local href/src in every HTML file must resolve. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', '.github', '_site', 'archive', 'docs', 'node_modules', 'tests', 'vendor']);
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
function findTag(lower, name, from) {
  const needle = '<' + name;
  let at = lower.indexOf(needle, from);
  while (at !== -1) {
    const after = lower.charAt(at + needle.length);
    if (!after || /[\s/>]/.test(after)) return at;
    at = lower.indexOf(needle, at + 1);
  }
  return -1;
}
function stripRawTextElements(html) {
  const lower = html.toLowerCase();
  let out = '', i = 0;
  for (;;) {
    const script = findTag(lower, 'script', i);
    const style = findTag(lower, 'style', i);
    let next = -1, tag = '';
    if (script !== -1 && (style === -1 || script < style)) { next = script; tag = 'script'; }
    else if (style !== -1) { next = style; tag = 'style'; }
    if (next === -1) return out + html.slice(i);
    out += html.slice(i, next);
    const end = findTag(lower, '/' + tag, next + 1);
    if (end === -1) return out;
    const close = html.indexOf('>', end);
    if (close === -1) return out;
    i = close + 1;
  }
}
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
  const text = stripRawTextElements(raw);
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
for (const line of list.slice(0, 300)) console.log('  ' + line);
if (list.length > 300) console.log('  ... ' + (list.length - 300) + ' additional broken references omitted');
if (list.length) process.exitCode = 1;
