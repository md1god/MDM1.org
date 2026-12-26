'use strict';
/* Repo-wide local link check for published HTML pages. */
const fs = require('fs');
const path = require('path');
const rootArg = process.argv.indexOf('--root');
const ROOT = path.resolve(rootArg >= 0 && process.argv[rootArg + 1] ? process.argv[rootArg + 1] : path.resolve(__dirname, '..'));
const SKIP = new Set(['.git', '.github', '_site', 'archive', 'docs', 'node_modules', 'tests', 'vendor']);
const SKIP_FILES = new Set([path.resolve(ROOT, 'atlas/scripts/install-page.html')]);
const files = [];

(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP.has(entry.name)) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html') && !SKIP_FILES.has(file)) files.push(file);
  }
})(ROOT);

const broken = new Set();
const LINK_ATTRS = new Set(['href', 'src', 'poster', 'data-url']);

function findTagEnd(html, start) {
  let quote = '';
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function linksInTag(tag) {
  const links = [];
  const nameMatch = /^<\s*[a-z][\w:-]*/i.exec(tag);
  if (!nameMatch) return links;
  const attrs = tag.slice(nameMatch[0].length, -1);
  const attrPattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = attrPattern.exec(attrs))) {
    const name = match[1].toLowerCase();
    if (LINK_ATTRS.has(name)) links.push(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return links;
}

function collectLinks(html) {
  const links = [];
  let i = 0;
  while (i < html.length) {
    const at = html.indexOf('<', i);
    if (at < 0) break;
    if (html.startsWith('<!--', at)) {
      const close = html.indexOf('-->', at + 4);
      i = close < 0 ? html.length : close + 3;
      continue;
    }
    const end = findTagEnd(html, at);
    if (end < 0) break;
    const tag = html.slice(at, end + 1);
    const name = /^<\s*([a-z][\w:-]*)/i.exec(tag)?.[1]?.toLowerCase();
    if (name) links.push(...linksInTag(tag));
    i = end + 1;
    if (name === 'script' || name === 'style') {
      const close = new RegExp('</' + name + '\\s*>', 'ig');
      close.lastIndex = i;
      const found = close.exec(html);
      i = found ? close.lastIndex : html.length;
    }
  }
  return links;
}

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch (_) { return false; }
}

function existingCandidate(candidates) {
  return candidates.some(isFile);
}

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  for (let url of collectLinks(html)) {
    url = String(url || '').trim();
    if (!url || url.startsWith('#') || /^\/\//.test(url) ||
        /^(?:https?:|mailto:|tel:|javascript:|data:|blob:|about:)/i.test(url)) continue;
    url = url.split('#')[0].split('?')[0];
    if (!url || url.startsWith('$' + '{') || /[{}]/.test(url)) continue;

    let decoded;
    try { decoded = decodeURIComponent(url); } catch (_) { decoded = url; }

    const absolute = decoded.startsWith('/');
    const target = absolute
      ? path.resolve(ROOT, '.' + decoded)
      : path.resolve(path.dirname(file), decoded);
    const rootPrefix = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
    const candidates = [];
    if (target === ROOT || target.startsWith(rootPrefix)) {
      candidates.push(target, target + '.html', path.join(target, 'index.html'));
    }

    // Source-tree language pages deploy from languages/{lang}/ to /{lang}/.
    // Resolve the exact translated path rather than skipping all locale URLs.
    if (absolute) {
      const locale = /^\/([a-z]{2,3}(?:-[a-z]{2})?)(?:\/(.*))?$/.exec(decoded);
      if (locale) {
        const localeDir = path.resolve(ROOT, 'languages', locale[1]);
        const localeTarget = path.resolve(localeDir, locale[2] || '');
        if ((localeTarget === localeDir || localeTarget.startsWith(localeDir + path.sep)) &&
            (localeDir === ROOT || localeDir.startsWith(rootPrefix))) {
          candidates.push(localeTarget, localeTarget + '.html', path.join(localeTarget, 'index.html'));
        }
      }
    }

    if (!existingCandidate(candidates)) {
      broken.add(path.relative(ROOT, file) + ' -> ' + url);
    }
  }
}

const list = [...broken].sort();
console.log('html files scanned:', files.length);
console.log('broken local references:', list.length);
for (const item of list.slice(0, 300)) console.log('  ' + item);
if (list.length > 300) console.log('  ... ' + (list.length - 300) + ' additional broken references omitted');
if (list.length) process.exitCode = 1;
