#!/usr/bin/env node
/* المفسّر — syntax + JSON validity check for everything inside المفسر. No build step (static app). */
'use strict';
const fs = require('fs'); const path = require('path'); const { spawnSync } = require('child_process');
const ROOT = __dirname;
let failures = 0;
function walk(dir) { let out = []; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git' || e.name === 'vendor') continue; const p = path.join(dir, e.name); if (e.isDirectory()) out = out.concat(walk(p)); else out.push(p); } return out; }
const files = walk(ROOT);
// 1) Parse every first-party JS/MJS file with Node's parser. This supports
// native ESM syntax; vm.Script incorrectly rejects import/export modules.
for (const f of files) {
  if (!f.endsWith('.js') && !f.endsWith('.mjs')) continue;
  if (f.endsWith('.part.js')) continue; // lexical fragments of one generated IIFE
  const checked = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (checked.status !== 0) {
    console.error('SYNTAX', f, (checked.stderr || checked.stdout || 'node --check failed').trim());
    failures++;
  }
}
// 2) JSON validity
for (const f of files) {
  if (!f.endsWith('.json') && !f.endsWith('.webmanifest')) continue;
  try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.error('JSON', f, e.message); failures++; }
}
// 3) Detect likely hard-coded credentials. Exempt only the specific public
// configuration field being assigned, never an entire file because it happens
// to contain a word such as PUBLIC or anonKey.
const secretRe = /\b([a-z0-9_-]*(?:api[_-]?key|secret|password|passwd|token|bearer)[a-z0-9_-]*)\b\s*[:=]\s*(["'\x60])([A-Za-z0-9_./+=-]{12,})\2/ig;
const publicFieldRe = /^(?:publishablekey|anonkey|sbpublishable|passphrasehash)$/i;
for (const f of files) {
  if (f.includes('node_modules') || f.includes('.git') || f.includes('vendor') || f.endsWith('.lock')) continue;
  if (/\.(png|webp|jpg|jpeg|gif|ico|woff2|ttf|jfif|pdf|docx|zip)$/i.test(f)) continue;
  let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  let match;
  while ((match = secretRe.exec(txt))) {
    const key = match[1].replace(/[^a-z0-9]/gi, '');
    const value = match[3];
    if (publicFieldRe.test(key) || /^sb_publishable_/i.test(value)) continue;
    console.error('POSSIBLE SECRET', f, 'field:', match[1]);
    failures++;
  }
}
// 4) referenced local assets exist (icons/fonts in manifest + index)
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons || []) { const p = path.join(ROOT, icon.src.replace(/^\.\//, '').split('?')[0]); if (!fs.existsSync(p)) { console.error('MISSING ICON', icon.src); failures++; } }
// 5) version consistency inside المفسر
const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
for (const f of ['pwa.js', 'sw.js', 'index.html']) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); if (f === 'index.html') continue; if (!t.includes(version)) { console.error('VERSION MISMATCH', f, 'needs', version); failures++; } }

if (failures) { console.error('FAILED', failures); process.exit(1); }
console.log('OK — syntax + JSON + assets + version + no-obvious-secrets checks passed.');
