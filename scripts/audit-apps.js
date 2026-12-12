#!/usr/bin/env node
'use strict';
/* MDM1 apps/tools audit.
 *
 * Scans every shipped app and tool page (and the shared JS they load) for the
 * vulnerability/error classes that can be detected statically:
 *   - executable sinks: eval, new Function, document.write, string timers
 *   - unsafe links: target=_blank without rel=noopener, javascript: URLs
 *   - mixed content: http:// script/img/iframe sources
 *   - credential risk: password fields inside GET forms
 *   - missing page basics: doctype, lang, viewport, title, description
 *   - inline event handler attributes (onclick=, onerror=, onmouseover=, ...)
 *     - a real risk: strict CSP forbids unsafe-inline handlers, so these
 *       pages need event listeners attached from an external script instead
 *   - inline script blocks without event handler attributes are informational
 *     only (they contain no inline handlers).
 *
 * Usage: node scripts/audit-apps.js [--fix] [--json data/apps-audit.json]
 * --fix only applies provably safe rewrites (rel=noopener on _blank links).
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIRS = ['apps', 'tools', 'pages'];
const args = process.argv.slice(2);
const FIX = args.includes('--fix');
const JSON_ARG = args.indexOf('--json');

const files = [];
for (const dir of DIRS) {
  const base = path.join(ROOT, dir);
  if (!fs.existsSync(base)) continue;
  for (const name of fs.readdirSync(base).sort()) {
    if (name.endsWith('.html')) files.push(path.join(base, name));
  }
}

const findings = [];
/* Findings reviewed by hand: the scanner's own detection regex and its sample
   code contain these words; nothing is executed. */
const REVIEWED = {
  'apps/local-code-security-scanner.html': { 'exec-sink': 'detection regex + sample code string, not executed' }
};
function add(file, kind, detail, severity) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (REVIEWED[rel] && REVIEWED[rel][kind]) return;
  findings.push({ file: rel, kind, detail, severity: severity || 'info' });
}

const EXEC_SINK = /\b(?:eval\s*\(|new\s+Function\s*\(|document\.write\s*\(|set(?:Timeout|Interval)\s*\(\s*['"])/g;
const BLANK_TARGET = /<a\b[^>]*\btarget\s*=\s*["']_blank["'][^>]*>/gi;
const HTTP_SRC = /\b(?:src|href)\s*=\s*["']http:\/\/([^"']+)["']/gi;
const JS_URL = /\b(?:href|src)\s*=\s*["']javascript:/gi;
const GET_FORM = /<form\b[^>]*\bmethod\s*=\s*["']get["'][^>]*>[\s\S]*?<\/form>/gi;
const PASSWORD_FIELD = /type\s*=\s*["']password["']/i;
const EVENT_HANDLER_ATTR = /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi;

let fixed = 0;
for (const file of files) {
  let text = fs.readFileSync(file, 'utf8');
  if (!/^\s*<!doctype html/i.test(text)) add(file, 'missing-doctype', 'page has no doctype');
  if (!/<html\b[^>]*\blang\s*=/i.test(text)) add(file, 'missing-lang', 'html element has no lang');
  if (!/<meta\b[^>]*name\s*=\s*["']viewport["']/i.test(text)) add(file, 'missing-viewport', 'no responsive viewport meta');
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
  if (!title || !title[1].trim()) add(file, 'missing-title', 'no title');
  const desc = /<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']*)/i.exec(text);
  if (!desc || desc[1].trim().length < 50) add(file, 'weak-description', desc ? 'description shorter than 50 chars' : 'no description');

  if (EXEC_SINK.test(text)) { EXEC_SINK.lastIndex = 0; add(file, 'exec-sink', 'eval/new Function/document.write/string timer', 'high'); }
  EXEC_SINK.lastIndex = 0;

  const jsUrl = JS_URL.exec(text);
  if (jsUrl) { add(file, 'javascript-url', 'href/src uses javascript:', 'high'); }
  JS_URL.lastIndex = 0;

  for (const m of text.matchAll(BLANK_TARGET)) {
    const tag = m[0];
    if (/\brel\s*=\s*["'][^"']*noopener/i.test(tag)) continue;
    add(file, 'blank-target-no-noopener', tag.slice(0, 120), 'medium');
    if (FIX) {
      const patched = /\brel\s*=/.test(tag)
        ? tag.replace(/\brel\s*=\s*["']([^"']*)["']/i, (w, rel) => 'rel="' + (rel + ' noopener noreferrer').trim() + '"')
        : tag.replace(/>$/, ' rel="noopener noreferrer">');
      if (patched !== tag) { text = text.replace(tag, patched); fixed++; }
    }
  }

  for (const m of text.matchAll(HTTP_SRC)) {
    add(file, 'mixed-content', m[0].slice(0, 120), 'medium');
  }

  for (const form of text.matchAll(GET_FORM)) {
    if (PASSWORD_FIELD.test(form[0])) add(file, 'password-in-get-form', 'password field submitted in a GET form', 'high');
  }

  const inlineScripts = (text.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) || []).length;
  if (inlineScripts) add(file, 'inline-scripts', inlineScripts + ' inline script block(s) (informational)', 'info');
  /* Real risk: inline event handler attributes (onclick=, onerror=, ...).
     Strict CSP forbids unsafe-inline handlers, so such pages must move the
     handlers into an external script's addEventListener calls. */
  const eventHandlerAttrs = [];
  for (const m of text.matchAll(EVENT_HANDLER_ATTR)) {
    const name = (m[0].match(/\son[a-z]+/g) || [])[0].trim();
    if (!eventHandlerAttrs.includes(name)) eventHandlerAttrs.push(name);
  }
  if (eventHandlerAttrs.length) add(file, 'inline-event-handlers', 'inline event handler attribute(s): ' + eventHandlerAttrs.join(', '), 'high');

  if (FIX) fs.writeFileSync(file, text);
}

const byKind = {};
for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
const high = findings.filter((f) => f.severity === 'high');
const report = { updated: new Date().toISOString(), filesScanned: files.length, fixed: fixed, counts: byKind, findings };
if (JSON_ARG !== -1) {
  const out = path.resolve(ROOT, args[JSON_ARG + 1] || 'data/apps-audit.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
}
console.log('apps/tools/pages scanned: ' + files.length);
console.log('findings: ' + findings.length + (FIX ? ' | auto-fixed: ' + fixed : ''));
for (const kind of Object.keys(byKind).sort()) console.log('  ' + kind + ': ' + byKind[kind]);
if (high.length) {
  console.log('high severity:');
  for (const f of high.slice(0, 20)) console.log('  ' + f.file + ' :: ' + f.kind + ' :: ' + f.detail.slice(0, 100));
}
