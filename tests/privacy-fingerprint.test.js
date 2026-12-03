'use strict';
/*
 * Step 6: no browser fingerprinting and no persistent random tracking id.
 * Legitimate local canvas/audio processing is allowed; collecting those signals
 * as a device fingerprint is not.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules', 'fonts']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(html|js)$/i.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk(ROOT);
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');

test('no script reads plugins, userAgentData or the unmasked WebGL renderer', () => {
  const hits = [];
  for (const f of files) {
    if (rel(f).startsWith('docs/') || rel(f).startsWith('tests/') || rel(f) === 'privacy.html') continue; // policy page *names* these APIs to say they are never read
    const src = fs.readFileSync(f, 'utf8');
    for (const token of ['navigator.plugins', 'userAgentData', 'WEBGL_debug_renderer_info', 'UNMASKED_RENDERER_WEBGL']) {
      if (src.includes(token)) hits.push(rel(f) + ' -> ' + token);
    }
  }
  assert.deepEqual(hits, []);
});

test('ad report id is per-tab and the legacy persistent id is removed', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'ads.js'), 'utf8');
  assert.match(src, /sessionStorage\.getItem\('mdm1_cid'\)/);
  assert.match(src, /sessionStorage\.setItem\('mdm1_cid'/);
  assert.match(src, /localStorage\.removeItem\('mdm1_cid'\)/);
  assert.doesNotMatch(src, /localStorage\.setItem\('mdm1_cid'/);
});

test('no random identifier is written to persistent localStorage', () => {
  const bad = [];
  for (const f of files) {
    if (rel(f).startsWith('tests/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    const m = src.match(/localStorage\.setItem\([^)]*(randomUUID|secureRandomId|Math\.random)/g);
    if (m) bad.push(rel(f) + ' -> ' + m.join(', '));
  }
  assert.deepEqual(bad, []);
});

test('no beacon or pixel tracking is shipped', () => {
  const bad = [];
  for (const f of files) {
    if (rel(f).startsWith('docs/') || rel(f).startsWith('tests/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (src.includes('navigator.sendBeacon')) bad.push(rel(f) + ' -> sendBeacon');
  }
  assert.deepEqual(bad, []);
});

test('document.cookie writes are limited to the translate opt-in', () => {
  const writes = [];
  for (const f of files) {
    if (rel(f).startsWith('tests/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const line of src.split(/\r?\n/)) {
      if (/document\.cookie\s*=/.test(line) && !line.includes('googtrans')) writes.push(rel(f) + ': ' + line.trim());
    }
  }
  assert.deepEqual(writes, []);
});
