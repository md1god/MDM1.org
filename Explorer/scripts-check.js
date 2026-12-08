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
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
if (!readme.includes('VERSION=' + version)) { console.error('README VERSION MISMATCH', 'needs', version); failures++; }
for (const f of ['pwa.js', 'sw.js', 'index.html']) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); if (!t.includes(version)) { console.error('VERSION MISMATCH', f, 'needs', version); failures++; } }
// 6) Verify the copied standalone runtime against its authoritative Office sources.
// The generator reads office/*; Explorer keeps a byte-identical deployable mirror.
// Explorer/resilience.js is a separate app module, not the Office bundle fragment.
const REPO_ROOT = path.resolve(ROOT, '..');
const OFFICE_ROOT = path.join(REPO_ROOT, 'office');
const OFFICE_GENERATOR = path.join(REPO_ROOT, 'scripts', 'build-office-standalone.js');
if (fs.existsSync(OFFICE_ROOT) && fs.existsSync(OFFICE_GENERATOR)) {
  const generatedCheck = spawnSync(process.execPath, [OFFICE_GENERATOR, '--check'], { encoding: 'utf8' });
  if (generatedCheck.status !== 0) {
    console.error('OFFICE BUNDLE STALE', (generatedCheck.stderr || generatedCheck.stdout || '').trim());
    failures++;
  }
  const generatorText = fs.readFileSync(OFFICE_GENERATOR, 'utf8');
  const listStart = generatorText.indexOf('const parts = [');
  const listEnd = generatorText.indexOf('];', listStart);
  if (listStart < 0 || listEnd <= listStart) {
    console.error('OFFICE SOURCE LIST missing from scripts/build-office-standalone.js');
    failures++;
  } else {
    const sourceParts = (generatorText.slice(listStart + 'const parts = ['.length, listEnd).match(/'([^']+)'/g) || []).map((entry) => entry.slice(1, -1));
    for (const part of sourceParts) {
      if (part === 'resilience.js') continue; // Explorer/resilience.js is intentionally different.
      const local = path.join(ROOT, part);
      const source = path.join(OFFICE_ROOT, part);
      if (!fs.existsSync(local) || !fs.existsSync(source)) {
        console.error('MISSING STANDALONE SOURCE COPY', part);
        failures++;
      } else if (!fs.readFileSync(local).equals(fs.readFileSync(source))) {
        console.error('STANDALONE SOURCE COPY MISMATCH', part);
        failures++;
      }
    }
  }
  for (const file of ['standalone.js', 'standalone-bundle.js']) {
    const local = path.join(ROOT, file), source = path.join(OFFICE_ROOT, file);
    if (!fs.existsSync(local) || !fs.existsSync(source)) {
      console.error('MISSING STANDALONE MIRROR', file);
      failures++;
    } else if (!fs.readFileSync(local).equals(fs.readFileSync(source))) {
      console.error('STANDALONE MIRROR MISMATCH', file);
      failures++;
    }
  }
} else {
  console.log('Standalone mirror check skipped: root Office sources are unavailable.');
}
// 7) Service-worker precache lists must reference files that exist: one
//    missing URL makes cache.add() reject and fails the whole SW install.
const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
for (const listName of ['SHELL', 'CORE']) {
  const listStart = swText.indexOf('var ' + listName + ' = [');
  const listEnd = listStart < 0 ? -1 : swText.indexOf('].map', listStart);
  if (listStart < 0 || listEnd < 0) { console.error('SW LIST MISSING', listName); failures++; continue; }
  const entries = [...swText.slice(listStart, listEnd).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const entry of entries) {
    if (entry === './') continue;
    const p = path.join(ROOT, entry.replace(/^\.\//, '').split('?')[0]);
    if (!fs.existsSync(p)) { console.error('MISSING SW ASSET', listName, entry); failures++; }
  }
}
// 8) Initial-boot JS budget: local deferred scripts referenced by index.html.
// Heavy optional libraries (JSZip, QRCode, fontkit) load lazily on first use
// and are intentionally not tagged in index.html.
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const bootScripts = [...indexHtml.matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]);
let bootBytes = 0;
for (const src of bootScripts) {
  const p = path.join(ROOT, src.split('?')[0]);
  if (!fs.existsSync(p)) { console.error('MISSING SCRIPT', src); failures++; continue; }
  bootBytes += fs.statSync(p).size;
}
const BOOT_BUDGET = 900000; // ~655KB at introduction; headroom for small features, not for new always-on libraries
if (bootBytes > BOOT_BUDGET) { console.error('BOOT JS OVER BUDGET', bootBytes, '>', BOOT_BUDGET); failures++; }
else console.log('Boot JS:', bootBytes, 'bytes across', bootScripts.length, 'scripts (budget ' + BOOT_BUDGET + ').');

if (failures) { console.error('FAILED', failures); process.exit(1); }
console.log('OK — syntax + JSON + assets + version + no-obvious-secrets checks passed.');
