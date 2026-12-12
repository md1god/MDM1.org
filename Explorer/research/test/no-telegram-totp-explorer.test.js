'use strict';
/* Repository-wide inside-Explorer removal checks. These test files may name
   the removed features; product, legacy, connector and generated app files may not.

   Scope note: the `standalone*.js` files at the Explorer root are a byte-identical
   deployable mirror of the sibling Office application (authoritative sources live in
   ../office/, outside the Explorer scope). Explorer's own scripts-check enforces that
   mirror equality, so it cannot be edited from inside Explorer without touching the
   out-of-scope Office sources. The mirror is therefore excluded here; the Explorer
   application files are not. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EXPLORER_ROOT = path.join(__dirname, '..', '..');
const TELEGRAM_RE = /telegram|t\.me\/|tg:\/\/|تليجرام|تيليجرام/i;
const WHATSAPP_RE = /whatsapp|wa\.me|واتساب/i;
const TOTP_RE = /requiresTotp|verifiedFactors|mdm1Totp|mdm1AuthEnroll|mdm1AuthVerify|enrollTotp|verifyTotp|aal1|aal2|nextLevel|factor_type|TOTP|two.?factor|2fa|(?<![A-Za-z])mfa(?![A-Za-z])|authenticator|المصادقة الثنائية/i;
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git']);
const REMOVAL_TESTS = new Set([
  'office-auth-no-telegram-mfa.test.js',
  'no-telegram-totp-explorer.test.js'
]);
const MIRROR_FILES = /^standalone(?:-bundle)?\.js$|^standalone-.*\.part\.js$/;
const BINARY_EXT_RE = /\.(?:png|webp|jpg|jpeg|gif|ico|jfif|pdf|docx|zip|woff2?|ttf|otf|eot|mp3|mp4|wav|exe|dll|bin)$/i;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function matchingLines(file, re) {
  if (BINARY_EXT_RE.test(file)) return [];
  let raw;
  try { raw = fs.readFileSync(file); } catch (e) { return []; }
  if (raw.includes(0)) return [];
  const text = raw.toString('utf8');
  if (!re.test(text)) return [];
  return text.split(/\r\n|\n|\r/).flatMap((line, i) => {
    re.lastIndex = 0;
    return re.test(line) ? [(i + 1) + ': ' + line.slice(0, 240)] : [];
  });
}

function violations(re) {
  const found = [];
  for (const file of walk(EXPLORER_ROOT)) {
    if (REMOVAL_TESTS.has(path.basename(file))) continue;
    const rel = path.relative(EXPLORER_ROOT, file).replace(/\\/g, '/');
    if (!rel.includes('/') && MIRROR_FILES.test(rel)) continue;   // out-of-scope Office mirror
    for (const line of matchingLines(file, re)) found.push(rel + ':' + line);
  }
  return found;
}

test('no Telegram references remain in the Explorer application except removal tests', () => {
  assert.deepEqual(violations(TELEGRAM_RE), []);
});

test('no WhatsApp references remain in the Explorer application except removal tests', () => {
  assert.deepEqual(violations(WHATSAPP_RE), []);
});

test('no two-factor / TOTP / MFA references remain in the Explorer application except removal tests', () => {
  assert.deepEqual(violations(TOTP_RE), []);
});

test('cache/version pin is a current pwaNNN (not the retired pwa229)', () => {
  const version = fs.readFileSync(path.join(EXPLORER_ROOT, 'VERSION'), 'utf8').trim();
  assert.match(version, /^20\d{6}pwa\d+$/);
  assert.ok(!version.includes('pwa229'));
});
