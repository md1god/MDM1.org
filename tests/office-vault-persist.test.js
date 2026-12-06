'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');

/* Run the real storage helpers against a tiny localStorage. */
function helpers(store) {
  const src = core.slice(core.indexOf('  function readLS('), core.indexOf('  /* ── settings'));
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  return new Function('localStorage', 'LS_STATE', 'console', src + '; return { writeLS };')(localStorage, 'state', { warn() {} });
}

test('an office state larger than 256 KiB is still saved', () => {
  const store = {};
  const { writeLS } = helpers(store);
  assert.equal(writeLS('state', { blob: 'x'.repeat(400000) }), true);
  assert.equal(writeLS('settings', { blob: 'x'.repeat(400000) }), false);
});

test('the key vault is stored under its own key at every change', () => {
  assert.match(core, /_secret_vault'/);
  assert.ok((core.match(/saveVault\(\);/g) || []).length >= 5);
});
