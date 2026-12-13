'use strict';
/* ATM page (pages/ATM.html) security regressions found by deep audit:
 * - WalletConnect SRI must match the vendored file or the script is blocked;
 * - token symbols are attacker-controlled strings and must never reach HTML
 *   unescaped; RPC error text likewise;
 * - money paths must parse decimal strings exactly, never via float. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const atm = fs.readFileSync(path.join(ROOT, 'pages/ATM.html'), 'utf8');

function sriOf(rel) {
  // Hash the bytes that actually ship. The Linux deploy checks these files out
  // with LF, while a Windows checkout with core.autocrlf=true has CRLF; SRI is
  // byte-exact, so normalise the line endings before hashing.
  const raw = fs.readFileSync(path.join(ROOT, rel));
  const buf = Buffer.from(raw.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return 'sha384-' + crypto.createHash('sha384').update(buf).digest('base64');
}

test('vendor script SRI hashes in ATM match the actual files', () => {
  assert.ok(atm.includes('integrity="' + sriOf('js/vendor/ethers.umd.min.js') + '"'), 'ethers SRI stale');
  const wc = sriOf('js/vendor/walletconnect-ethereum-provider.umd.js');
  assert.equal((atm.match(new RegExp(wc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 2,
    'both WalletConnect script tags (static + fallback) must carry the current SRI');
});

test('WalletConnect metadata icon points at a file that exists', () => {
  assert.match(atm, /icons:\['https:\/\/mdm1\.org\/images\/icon_512\.png'\]/);
  assert.ok(fs.existsSync(path.join(ROOT, 'images/icon_512.png')));
  assert.doesNotMatch(atm, /assets\/logo\.svg/);
});

test('token symbols and RPC errors are escaped before reaching innerHTML', () => {
  assert.doesNotMatch(atm, /\$\{m\.symbol\}/, 'raw token symbol interpolation remains');
  assert.ok((atm.match(/esc\(m\.symbol\)/g) || []).length >= 4, 'symbol must be escaped at every render site');
  assert.doesNotMatch(atm, /خطأ: \$\{e\.message/, 'unescaped error text in innerHTML remains');
  assert.match(atm, /&#39;/, 'esc() must also escape single quotes');
  assert.match(atm, /o\.textContent=m\.symbol/, 'filter options must be built via textContent');
});

test('money paths parse exact decimal strings, never floats', () => {
  assert.match(atm, /function parseAmount\(str,dec\)/);
  assert.ok((atm.match(/parseAmount\(/g) || []).length >= 5, 'buy/create/mint/redeem/preview must all use parseAmount');
  assert.doesNotMatch(atm, /parseFloat\(inp\.value\)/);
  assert.doesNotMatch(atm, /val\.toFixed\(/);
  assert.doesNotMatch(atm, /Math\.floor\(val\*10\*\*dec\)/);
  assert.match(atm, /function fmt\(amt,dec\)[\s\S]*?BigInt\(amt\)/, 'display amounts must format via BigInt, not Number()');
});

test('wallet lifecycle: account/chain changes reset or rebind, swap is chain-guarded', () => {
  assert.match(atm, /accountsChanged/);
  assert.match(atm, /chainChanged/);
  assert.match(atm, /function resetConnectionUI\(\)/);
  assert.match(atm, /connectedChainId!==net\.chainId/);
  assert.match(atm, /ethProviderRef\|/);
});

test('keypad digits actually type into the amount field', () => {
  assert.match(atm, /function keypadTarget\(\)/);
  assert.match(atm, /document\.querySelectorAll\('\.key\[data-k\]'\)/);
});

test('WalletConnect resolves via its real UMD global and the fallback loader checks it', () => {
  assert.match(atm, /window\['@walletconnect\/ethereum-provider'\]/);
  assert.match(atm, /WCBundle\.EthereumProvider\|\|WCBundle\.default/);
  assert.match(atm, /if\(!window\['@walletconnect\/ethereum-provider'\]\)\{/,
    'fallback must not re-execute the bundle (would reset its exports and re-register web components)');
});

test('the deploy currency scrub exempts the ATM wallet page itself', () => {
  const strip = fs.readFileSync(path.join(ROOT, 'scripts/strip_currency_terms.py'), 'utf8');
  assert.match(strip, /pages\/ATM\.html/);
  assert.match(strip, /pages\/dashboard\.html/,
    'dashboard keys CONTRACTS by chain name and filters DexScreener by chainId; scrubbing collapsed its keys live');
});

test('viewport does not disable pinch zoom', () => {
  assert.doesNotMatch(atm, /maximum-scale/);
});
