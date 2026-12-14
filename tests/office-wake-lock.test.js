'use strict';
/* The opt-in screen wake lock: it must never claim the app can run forever in
   the background, must release on request, and must re-acquire only when the
   owner turned it on and the page is visible again. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-shift.part.js', 'utf8');
const a = src.indexOf('var wakeSentinel = null;');
assert.ok(a > 0, 'wake lock source found');
const wakeSrc = src.slice(a);

function sandbox(over) {
  const toasts = [];
  const sentinels = [];
  const listeners = {};
  const navigator = over && over.navigator !== undefined ? over.navigator : {
    wakeLock: {
      request: () => {
        const s = { released: false, release() { this.released = true; return Promise.resolve(); } };
        sentinels.push(s);
        return Promise.resolve(s);
      }
    }
  };
  const ctx = Object.assign({
    navigator,
    document: {
      visibilityState: 'hidden',
      addEventListener: (type, fn) => { listeners[type] = fn; }
    },
    settings: {},
    saveSettings: () => {},
    showToast: (m) => toasts.push(String(m)),
    Promise, Boolean, Error, String
  }, over || {});
  vm.createContext(ctx);
  vm.runInContext(wakeSrc + '\nthis.api = { wakeSupported, wakeActive, toggleWake, acquireWake, releaseWake };', ctx);
  return { api: ctx.api, sentinels, toasts, listeners, settings: ctx.settings, document: ctx.document };
}

test('a browser without the wake lock API is reported, not faked', async () => {
  const s = sandbox({ navigator: {} });
  assert.equal(s.api.wakeSupported(), false);
  await s.api.toggleWake();
  assert.equal(s.settings.keepAwake, undefined, 'nothing is enabled when unsupported');
  assert.equal(s.toasts.length, 1);
  assert.match(s.toasts[0], /تعذر|لا يدعم/);
});

test('toggling acquires the lock, remembers the choice, then releases it', async () => {
  const s = sandbox();
  assert.equal(s.api.wakeActive(), false);
  await s.api.toggleWake();
  assert.equal(s.settings.keepAwake, true);
  assert.equal(s.api.wakeActive(), true);
  assert.equal(s.sentinels.length, 1);
  await s.api.toggleWake();
  assert.equal(s.settings.keepAwake, false);
  assert.equal(s.api.wakeActive(), false);
  assert.equal(s.sentinels[0].released, true);
});

test('the lock is re-acquired only when the owner enabled it and the page is visible', async () => {
  const s = sandbox();
  s.settings.keepAwake = true;
  s.document.visibilityState = 'visible';
  s.listeners.visibilitychange();
  await new Promise((r) => setImmediate(r));
  assert.equal(s.sentinels.length, 1);
  s.settings.keepAwake = false;
  s.api.releaseWake();
  s.listeners.visibilitychange();
  await new Promise((r) => setImmediate(r));
  assert.equal(s.sentinels.length, 1, 'no new lock without the owner choice');
});

test('a rejected lock request is surfaced and never enables the setting', async () => {
  const s = sandbox({ navigator: { wakeLock: { request: () => Promise.reject(new Error('denied by policy')) } } });
  await s.api.toggleWake();
  assert.equal(s.settings.keepAwake, undefined);
  assert.match(s.toasts[0], /denied by policy/);
});
