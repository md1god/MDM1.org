'use strict';
/* Repo-wide syntax check for every first-party JS file. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'archive']);
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (/\.(?:js|mjs|cjs)$/.test(entry.name) && !entry.name.endsWith('.part.js')) files.push(p);
  }
})(ROOT);
let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 20000 });
  } catch (e) {
    failed++;
    const msg = String(e.stderr || e.message || '').split('\n').slice(0, 4).join(' | ');
    console.log('SYNTAX FAIL ' + path.relative(ROOT, file) + ': ' + msg.slice(0, 220));
  }
}
console.log('js files checked: ' + files.length + ', failed: ' + failed);
process.exit(failed ? 1 : 0);
