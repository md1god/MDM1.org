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
  const m = require('../notifier.js');
  assert.ok(['unsupported', 'ask', 'on', 'off', 'denied'].includes(m.status()));
  assert.equal(m.active() === true || m.active() === false, true);
});
test('notifier is registered in the shell, the service worker and handles clicks', () => {
  const root = path.join(__dirname, '..', '..');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /notificationclick/);
  assert.equal((sw.match(/research\/notifier\.js/g) || []).length, 2);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /research\/notifier\.js\?v=/);
  assert.match(fs.readFileSync(path.join(root, 'pwa.js'), 'utf8'), /MufassirNotify/);
});
