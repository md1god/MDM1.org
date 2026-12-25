'use strict';
/* Concatenate legacy fragments into one safe classic script; never eval. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const parts = [
  'decision-policy.js', 'conversation-intelligence.js', 'autopilot-engine.js', 'vault-gate.js',
  'standalone-core.part.js', 'standalone-cpu.part.js', 'standalone-model.part.js', 'standalone-domain.part.js', 'standalone-api.part.js',
  'standalone-autopilot.part.js', 'standalone-promo.part.js', 'standalone-shift.part.js', 'standalone-revenue.part.js',
  'standalone-engine.part.js', 'standalone-ui.part.js', 'dom-actions.part.js', 'resilience.js'
];
/* Sloppy concatenation in global scope preserves the original indirect-eval semantics. */
let out = '/* Generated safe concatenation; no eval. */\n';
for (const part of parts) {
  const source = fs.readFileSync(path.join(root, 'office', part), 'utf8');
  /* A tool that saves with the wrong encoding turns every Arabic letter into '?'.
     Stop here so damaged text is never bundled or deployed. */
  if (/\?{4}/.test(source)) {
    console.error('ENCODING DAMAGE in office/' + part + ' (runs of ????). Restore the Arabic text and save as UTF-8.');
    process.exit(1);
  }
  out += '\n/* ---- ' + part + ' ---- */\n' + source + '\n';
}
const outputPath = path.join(root, 'office', 'standalone-bundle.js');
/* Compare content, not checkout line endings: with core.autocrlf=true on
   Windows the committed file is CRLF in the working tree while this script
   writes LF, which used to report a false "stale" result. */
const normalizeEol = (text) => String(text).replace(/\r\n/g, '\n');
if (process.argv.includes('--check')) {
  let current = '';
  try { current = fs.readFileSync(outputPath, 'utf8'); } catch (error) {}
  if (normalizeEol(current) !== normalizeEol(out)) {
    console.error('STALE OFFICE BUNDLE — run: node scripts/build-office-standalone.js');
    process.exit(1);
  }
  console.log('OK — Office standalone bundle matches its source fragments.');
} else {
  fs.writeFileSync(outputPath, out);
  console.log('Generated ' + outputPath);
  /* Explorer ships a byte-identical copy of these files and Explorer/scripts-check.js
     blocks the whole site deploy when they differ, so the mirror is written here too. */
  const mirror = path.join(root, 'Explorer');
  if (fs.existsSync(mirror)) {
    const shared = parts.filter((p) => p.endsWith('.part.js')).concat('standalone.js', 'standalone-bundle.js');
    for (const file of shared) fs.copyFileSync(path.join(root, 'office', file), path.join(mirror, file));
    console.log('Synced ' + shared.length + ' files to Explorer/');
  }
}
