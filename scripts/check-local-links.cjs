'use strict';
/* Repo-wide link check: every local href/src in every HTML file must resolve. */
const fs = require('fs');
const path = require('path');
const rootArg = process.argv.indexOf('--root');
const ROOT = path.resolve(rootArg >= 0 && process.argv[rootArg + 1] ? process.argv[rootArg + 1] : path.resolve(__dirname, '..'));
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
const LINK_ATTRS = new Set(['href', 'src', 'poster', 'data-url']);

function tagEnd(html, start) {
  let quote = '';
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) { if (ch === quote) quote = ''; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i;
  }
  return -1;
}

function readTagLinks(tag) {
  const links = [];
  let i = 1;
  if (tag[i] === '/') return links;
  while (i < tag.length && !/[\\s/>]/.test(tag[i])) i++;
  while (i < tag.length) {
    while (i < tag.length && /[\\s/]/.test(tag[i])) i++;
    if (i >= tag.length || tag[i] === '>') break;
    const nameStart = i;
    while (i < tag.length && !/[\\s=/>]/.test(tag[i])) i++;
    if (i === nameStart) { i++; continue; }
    const name = tag.slice(nameStart, i).toLowerCase();
    while (i < tag.length && /\\s/.test(tag[i])) i++;
    if (tag[i] !== '=') continue;
    i++;
    while (i < tag.length && /\\s/.test(tag[i])) i++;
    let value = '';
    if (tag[i] === '"' || tag[i] === "'") {
      const quote = tag[i++]; const valueStart = i;
      while (i < tag.length && tag[i] !== quote) i++;
      value = tag.slice(valueStart, i); if (tag[i] === quote) i++;
    } else {
      const valueStart = i; while (i < tag.length && !/[\\s>]/.test(tag[i])) i++;
      value = tag.slice(valueStart, i);
    }
    if (LINK_ATTRS.has(name)) links.push(value);
  }
  return links;
}

function collectLinks(html) {
  const links = []; let i = 0;
  while (i < html.length) {
    const at = html.indexOf('<', i); if (at === -1) break;
    if (html.startsWith('<!--', at)) { const close = html.indexOf('-->', at + 4); i = close === -1 ? html.length : close + 3; continue; }
    const end = tagEnd(html, at); if (end === -1) break;
    const tag = html.slice(at, end + 1);
    const name = /^<\\s*([a-z][\\w:-]*)/i.exec(tag)?.[1]?.toLowerCase();
    if (name) links.push(...readTagLinks(tag));
    i = end + 1;
    if (name === 'script' || name === 'style') {
      const closeRe = new RegExp('</' + name + '\\s*>', 'ig'); closeRe.lastIndex = i;
      const close = closeRe.exec(html); i = close ? closeRe.lastIndex : html.length;
    }
  }
  return links;
}

for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  for (let url of collectLinks(raw)) {
    url = String(url || '').trim();
    if (!url || url.startsWith('#') || /^(?:https?:|mailto:|tel:|javascript:|data:|blob:|about:)/i.test(url)) continue;
    url = url.split('#')[0].split('?')[0];
    if (!url || url.startsWith('    broken.set(path.relative(ROOT, file) + ' -> ' + url, true);
  }
}
const list = [...broken.keys()].sort();
console.log('html files scanned:', files.length);
console.log('broken local references:', list.length);
for (const line of list.slice(0, 300)) console.log('  ' + line);
if (list.length > 300) console.log('  ... ' + (list.length - 300) + ' additional broken references omitted');
if (list.length) process.exitCode = 1;
 + '{') || /[{}]/.test(url)) continue;
    let decoded; try { decoded = decodeURIComponent(url); } catch (_) { decoded = url; }
    const target = decoded.startsWith('/') ? path.join(ROOT, decoded) : path.resolve(path.dirname(file), decoded);
    const candidates = [target, target + '.html', path.join(target, 'index.html')];

    // In the source tree, deployed /{lang}/ URLs live under languages/{lang}/.
    // Resolve the requested suffix there; never skip every URL just because a
    // locale directory exists (that used to hide broken translated-page links).
    if (decoded.startsWith('/')) {
      const locale = /^\/([a-z]{2,3}(?:-[a-z]{2})?)(?:\/(.*))?$/.exec(decoded);
      if (locale) {
        const localeDir = path.resolve(ROOT, 'languages', locale[1]);
        const localeTarget = path.resolve(localeDir, locale[2] || '');
        if (localeTarget.startsWith(localeDir + path.sep) || localeTarget === localeDir) {
          candidates.push(localeTarget, localeTarget + '.html', path.join(localeTarget, 'index.html'));
        }
      }
    }
    if (candidates.some((candidate) => fs.existsSync(candidate))) continue;
    broken.set(path.relative(ROOT, file) + ' -> ' + url, true);
  }
}
const list = [...broken.keys()].sort();
console.log('html files scanned:', files.length);
console.log('broken local references:', list.length);
for (const line of list.slice(0, 300)) console.log('  ' + line);
if (list.length > 300) console.log('  ... ' + (list.length - 300) + ' additional broken references omitted');
if (list.length) process.exitCode = 1;
