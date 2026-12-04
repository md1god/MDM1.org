const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
const cfg = fs.readFileSync('office/office-config.js', 'utf8');
const version = fs.readFileSync('office/VERSION', 'utf8').trim();
const loader = fs.readFileSync('office/standalone.js', 'utf8');
const sw = fs.readFileSync('office/sw.js', 'utf8');
const index = fs.readFileSync('office/index.html', 'utf8');
const revenue = fs.readFileSync('office/standalone-revenue.part.js', 'utf8');
const shift = fs.readFileSync('office/standalone-shift.part.js', 'utf8');
const coreSettings = fs.readFileSync('office/core-settings.js', 'utf8');

test('quick account linking exposes Google sign-in and a TOTP QR flow', () => {
  assert.match(ui, /id="ocQuickGoogle"/);
  assert.match(ui, /id="ocQuickTotp"/);
  assert.match(ui, /id="ocQuickTotpVerify"/);
  assert.match(ui, /A\.enrollTotp\(\)/);
  assert.match(ui, /A\.verifyTotp\(code\)/);
  assert.match(ui, /MDM1Auth\.onChange\(renderQuickAuth\)/);
  assert.match(ui, /id="ocQuickAuthStatus"/);
});

test('QR content is rendered as an image, never as a pasted secret', () => {
  assert.match(ui, /data:image\/svg\+xml;utf-8,\s*' \+ encodeURIComponent\(r\.qrCode\)/);
  assert.doesNotMatch(ui, /ocQuickQr[^;]*\.value\s*=/);
});

test('vault key is remembered as a CryptoKey in IndexedDB, never as plaintext', () => {
  assert.match(core, /indexedDB\.open\(VAULT_DB, 1\)/);
  assert.match(core, /store\.put\(record, VAULT_REC\)/);
  assert.match(core, /key: runtimeVault\.key/);
  assert.match(core, /vaultFingerprint\(state\.secretVault\)/);
  assert.doesNotMatch(core, /writeLS\([^)]*runtimeVault\.key/);
  assert.doesNotMatch(core, /localStorage\.setItem\([^)]*passphrase/);
});

test('remembered vault restores before the lock gate is built', () => {
  assert.match(ui, /\.then\(function \(\) \{\s*return restoreRememberedVault\(\)/);
  const restore = ui.indexOf('return restoreRememberedVault()');
  const gate = ui.indexOf('buildVaultGate()', restore);
  assert.ok(restore > 0 && gate > restore, 'restore must precede buildVaultGate');
});

test('IndexedDB write resolves only after the transaction commits', () => {
  const run = core.slice(core.indexOf('function vaultDbRun('), core.indexOf('function vaultFingerprint('));
  assert.match(run, /tx\.oncomplete = function \(\) \{[\s\S]*resolve\(result\)/);
  assert.match(run, /tx\.onabort = function \(\)/);
  assert.doesNotMatch(run, /req\.onsuccess = function \(\) \{ resolve\(req\.result\) \}/);
});

test('explicit lock, wipe and all-key disconnect clear the remembered key', () => {
  const lock = core.slice(core.indexOf('function lockVault()'), core.indexOf('function setVaultRemember'));
  assert.match(lock, /forgetVaultKey\(\)/);
  const wipe = core.slice(core.indexOf('function vaultWipe()'), core.indexOf('function exportVaultEncrypted'));
  assert.match(wipe, /forgetVaultKey\(\)/);
  assert.match(core, /setVaultRemember\(enabled\)/);
  assert.match(core, /vaultRemember: CFG\.vault \? CFG\.vault\.rememberDevice !== false : true/);
});

test('inactivity auto-lock only applies when device recall is disabled', () => {
  assert.match(core, /runtimeVault\.key && !settings\.vaultRemember && typeof window !== 'undefined'/);
});

test('UI exposes a device-recall switch and the runtime exports the helpers', () => {
  assert.match(ui, /id="ocVaultRemember"/);
  assert.match(ui, /setVaultRemember\(on\)/);
  for (const name of ['setVaultRemember', 'rememberVaultKey', 'forgetVaultKey', 'restoreRememberedVault']) {
    assert.match(ui, new RegExp(name + ': ' + name));
  }
});

test('revenue machine is a visible primary button and survives saved button order', () => {
  assert.match(index, /id="quickRevenueBtn"/);
  assert.match(index, /💰 ماكينة الإيرادات/);
  assert.match(coreSettings, /topOrder\.unshift\('quickRevenueBtn'\)/);
  assert.match(ui, /revenueInit\(\)/);
  assert.match(ui, /revenue: \{[\s\S]*run: runRevenueMachine/);
  const boot = ui.slice(ui.indexOf('function boot()'), ui.indexOf('// Expose a few helpers'));
  const bind = boot.indexOf('revenueInit();');
  const gate = boot.indexOf('waitVaultUnlock()', bind);
  assert.ok(bind > 0 && gate > bind, 'revenue button must bind before the vault gate');
  assert.match(revenue, /function rmReject\(msg\)/);
});

test('revenue machine runs autopilot, every employee duty and a gated sales experiment', () => {
  assert.match(revenue, /function runRevenueMachine\(\)/);
  assert.match(revenue, /apStart\(RM_GOAL\)/);
  assert.match(revenue, /shiftRunAll\(true\)/);
  assert.match(revenue, /buildRevenueExperiment\(\)/);
  assert.match(revenue, /actionType: 'publish_marketing'/);
  assert.match(revenue, /لا يُنشر ولا يُرسل شيء تلقائياً/);
  assert.match(shift, /function shiftRunAll\(force\)/);
  assert.match(shift, /shiftBatch/);
  assert.doesNotMatch(revenue, /publish\(/);
});

test('loader and service worker ship the revenue module', () => {
  /* The loader ships one bundle; the part must be in the build list. */
  assert.match(fs.readFileSync('scripts/build-office-standalone.js', 'utf8'), /'standalone-revenue\.part\.js'/);
  assert.match(loader, /standalone-bundle\.js/);
  assert.match(sw, /'\.\/standalone-revenue\.part\.js\?v=' \+ VERSION/);
});

test('PWA version is bumped consistently across runtime, sw and index', () => {
  assert.match(version, /^\d{8}pwa\d+$/);
  for (const source of [loader, sw, index, cfg]) {
    assert.ok(source.includes(version), 'every shipped file must carry ' + version);
  }
});

test('re-encrypting the vault refreshes the remembered key and never forces a password on a stale fingerprint', () => {
  const persist = core.slice(core.indexOf('function persistSecrets()'), core.indexOf('function encryptSecrets('));
  assert.match(persist, /rememberVaultKey\(\)/);
  const restore = core.slice(core.indexOf('function restoreRememberedVault()'), core.indexOf('function secret('));
  assert.doesNotMatch(restore, /rec\.fingerprint !==/);
});

test('header has a single settings entry (gear); actions live in the tools tab; Today is the home', () => {
  assert.doesNotMatch(coreSettings, /id: 'coreAdjustBtn'/);
  assert.doesNotMatch(coreSettings, /id: 'coreResetBtn'/);
  assert.match(index, /id="tab-today"/);
  assert.match(index, /id="tab-tools"/);
});

test('cloud studies and site reports are readable reports, not blocked external publishing', () => {
  const sh = fs.readFileSync('office/standalone-shift.part.js', 'utf8');
  assert.match(sh, /دراسة فرصة جاهزة[\s\S]{0,700}actionType: 'research_report'/);
  assert.match(sh, /تقرير مدير الموقع[\s\S]{0,500}actionType: 'research_report'/);
  assert.match(fs.readFileSync('office/standalone-api.part.js', 'utf8'), /actionType === 'research_report'/);
});
