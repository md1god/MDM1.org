'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function load(env) {
  delete require.cache[require.resolve('../notifier.js')];
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = global[k]; global[k] = env[k]; }
  const mod = require('../notifier.js');
  return { mod, restore() { for (const k of Object.keys(saved)) global[k] = saved[k]; } };
}
test('notifier reports unsupported without Notification API', () => {
  const { mod, restore } = load({ Notification: undefined });
  try { assert.equal(mod.status(), 'unsupported'); assert.equal(mod.active(), false); } finally { restore(); }
});
function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)) };
}
test('notifier maps the real permission states and honours its opt-out', () => {
  const granted = load({ Notification: { permission: 'granted', requestPermission: async () => 'granted' }, localStorage: memoryStorage() });
  try { assert.equal(granted.mod.status(), 'on'); assert.equal(granted.mod.active(), true); granted.mod.disable(); assert.equal(granted.mod.status(), 'off'); assert.equal(granted.mod.active(), false); } finally { granted.restore(); }
  const denied = load({ Notification: { permission: 'denied', requestPermission: async () => 'denied' } });
  try { assert.equal(denied.mod.status(), 'denied'); } finally { denied.restore(); }
  const ask = load({ Notification: { permission: 'default', requestPermission: async () => 'granted' } });
  try { assert.equal(ask.mod.status(), 'ask'); } finally { ask.restore(); }
});
test('notifier is registered in the shell, the service worker and handles clicks', () => {
  const root = path.join(__dirname, '..', '..');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /notificationclick/);
  assert.equal((sw.match(/research\/notifier\.js/g) || []).length, 2);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /research\/notifier\.js\?v=/);
  assert.match(fs.readFileSync(path.join(root, 'pwa.js'), 'utf8'), /MufassirNotify/);
});
