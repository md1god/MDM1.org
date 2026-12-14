'use strict';
/* One notification per event per day, with a manual test exemption. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-shift.part.js', 'utf8');
const a = src.indexOf('var notifyLast');
const b = src.indexOf('function askNotifyPermission');
assert.ok(a > 0 && b > a, 'notification source found');
const notifySrc = src.slice(a, b);

function sandbox() {
  const sent = [];
  const store = {};
  class FakeNotification {
    constructor(title, opts) { sent.push({ title, tag: opts && opts.tag }); }
    static get permission() { return 'granted'; }
  }
  const ctx = {
    Notification: FakeNotification,
    navigator: { serviceWorker: { getRegistration: () => Promise.resolve(null) } },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }
    },
    settings: { deviceNotify: true },
    window: {},
    Date, JSON, Object, String, Promise, console
  };
  vm.createContext(ctx);
  vm.runInContext(notifySrc + '\nthis.api = { appNotify, notifiedToday };', ctx);
  return { api: ctx.api, sent, store };
}

test('the same event notifies once per day', async () => {
  const { api, sent } = sandbox();
  api.appNotify('t', 'b', 'duty-1');
  api.appNotify('t', 'b', 'duty-1');
  api.appNotify('t', 'b', 'duty-1');
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.filter((x) => x.tag === 'duty-1').length, 1);
});

test('different events and the manual test still notify', async () => {
  const { api, sent } = sandbox();
  api.appNotify('t', 'b', 'event-1');
  api.appNotify('t', 'b', 'event-2');
  api.appNotify('t', 'b', 'test');
  api.appNotify('t', 'b', 'test'); // the 60s burst debounce still applies to the manual test
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.length, 3);
});

test('an event notifies again on the next day', async () => {
  const { api, sent, store } = sandbox();
  /* yesterday's record for this event must not suppress today's notification */
  store['office.notify.day.v1'] = JSON.stringify({ 'event-1': '2000-01-01' });
  api.appNotify('t', 'b', 'event-1');
  await new Promise((r) => setImmediate(r));
  assert.equal(sent.length, 1);
});

test('new approvals use a unique tag per approval', () => {
  const domain = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
  assert.match(domain, /appNotify\([^)]*'approval-' \+ item\.id\)/);
});
