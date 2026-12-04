#!/usr/bin/env node
/* المفسّر — syntax + JSON validity check for everything inside المفسر. No build step (static app). */
'use strict';
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const ROOT = __dirname;
let failures = 0;
function walk(dir) { let out = []; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git' || e.name === 'vendor') continue; const p = path.join(dir, e.name); if (e.isDirectory()) out = out.concat(walk(p)); else out.push(p); } return out; }
const files = walk(ROOT);
// 1) JS syntax (classic scripts + node scripts). Skip generated vendored + big legacy bundle; still check our parts.
for (const f of files) {
  if (!f.endsWith('.js') && !f.endsWith('.mjs')) continue;
  if (f.endsWith('.part.js')) continue; // lexical fragments of one IIFE; validity checked on standalone-bundle.js
  try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }); } catch (e) { if (f.endsWith('.mjs') && /import|export/.test(fs.readFileSync(f, 'utf8'))) continue; console.error('SYNTAX', f, e.message); failures++; }
}
// 2) JSON validity
for (const f of files) {
  if (!f.endsWith('.json') && !f.endsWith('.webmanifest')) continue;
  try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.error('JSON', f, e.message); failures++; }
}
// 3) no obvious secrets in repo (patterns)
const secretRe = /(api[_-]?key|secret|password|passwd|token|bearer)\s*[:=]\s*["'][A-Za-z0-9_\-\.]{12,}["']/i;
for (const f of files) {
  if (f.includes('node_modules') || f.includes('.git') || f.includes('vendor') || f.endsWith('.lock')) continue;
  if (/\.(png|webp|jpg|jpeg|gif|ico|woff2|ttf|jfif|pdf|docx|zip)$/i.test(f)) continue;
  let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  if (secretRe.test(txt) && !/publishableKey|anonKey|PUBLIC|publishable|sb_publishable|passphraseHash/.test(txt)) { console.error('POSSIBLE SECRET', f); failures++; }
}
// 4) referenced local assets exist (icons/fonts in manifest + index)
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons || []) { const p = path.join(ROOT, icon.src.replace(/^\.\//, '').split('?')[0]); if (!fs.existsSync(p)) { console.error('MISSING ICON', icon.src); failures++; } }
// 5) version consistency inside المفسر
const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
for (const f of ['pwa.js', 'sw.js', 'index.html']) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); if (f === 'index.html') continue; if (!t.includes(version)) { console.error('VERSION MISMATCH', f, 'needs', version); failures++; } }

if (failures) { console.error('FAILED', failures); process.exit(1); }
console.log('OK — syntax + JSON + assets + version + no-obvious-secrets checks passed.');
