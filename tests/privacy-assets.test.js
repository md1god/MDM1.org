'use strict';
/*
 * Privacy asset guard for step 2.
 *
 * The site must not load advertising, analytics or third-party font/CDN code.
 * OCR (Tesseract, user-triggered) is the only remaining CDN import and is
 * deliberately allow-listed here; it is documented in docs/privacy-audit.md.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules', 'fonts']);
const EXTS = new Set(['.html', '.js', '.css']);
const AD = 'pagead2' + '.googlesyndication';
const ADSENSE_META = 'google-adsense' + '-account';
const GOOGLE_FONTS = 'fonts.' + 'googleapis.com';
const JSDELIVR = 'cdn.' + 'jsdelivr.net';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTS.has(path.extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

const files = walk(ROOT);

test('no AdSense loader or account meta is shipped in HTML', () => {
  const bad = files.filter((f) => f.endsWith('.html')).filter((f) => {
    const text = fs.readFileSync(f, 'utf8');
    return text.includes(AD) || text.includes(ADSENSE_META) || text.includes('adsbygoogle');
  });
  assert.deepEqual(bad.map((f) => path.relative(ROOT, f)), []);
});

test('fonts are self-hosted and no Google Fonts stylesheet is linked', () => {
  const bad = files.filter((f) => {
    const text = fs.readFileSync(f, 'utf8');
    return new RegExp(`<link[^>]+${GOOGLE_FONTS.replace(/\./g, '\\.')}`).test(text);
  });
  assert.deepEqual(bad.map((f) => path.relative(ROOT, f)), []);
  assert.ok(fs.existsSync(path.join(ROOT, 'css', 'fonts.css')));
  assert.ok(fs.statSync(path.join(ROOT, 'css', 'fonts.css')).size > 1000);
});

test('Supabase, ethers and WalletConnect are local vendor files', () => {
  for (const name of ['supabase.js', 'ethers.umd.min.js', 'walletconnect-ethereum-provider.umd.js']) {
    const file = path.join(ROOT, 'js', 'vendor', name);
    assert.ok(fs.existsSync(file), name + ' must exist');
    assert.ok(fs.statSync(file).size > 1000, name + ' must not be empty');
  }
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'ATM.html'), 'utf8');
  assert.match(html, /\/js\/vendor\/ethers\.umd\.min\.js/);
  assert.match(html, /\/js\/vendor\/walletconnect-ethereum-provider\.umd\.js/);
  assert.doesNotMatch(html, /cdnjs\.cloudflare\.com|unpkg\.com/);
});

test('no remaining third-party font or general-purpose CDN script tags', () => {
  const bad = [];
  const fontLink = new RegExp(`<link[^>]+${GOOGLE_FONTS.replace(/\./g, '\\.')}`, 'i');
  const cdnScript = new RegExp(`<script[^>]+src=["'][^"']*${JSDELIVR.replace(/\./g, '\\.')}`, 'i');
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    if (fontLink.test(text)) bad.push(path.relative(ROOT, f) + ' (Google Fonts link)');
    if (cdnScript.test(text) && !f.endsWith('assistant.js')) bad.push(path.relative(ROOT, f) + ' (jsDelivr script)');
  }
  assert.deepEqual(bad, []);
});
