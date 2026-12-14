'use strict';
/* Real Web Push: the client must only save a subscription after the browser
   granted it, must reuse an existing one, and the service worker must show
   pushed messages without ever evaluating their payload. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync('office/standalone-shift.part.js', 'utf8');
const a = src.indexOf('var pushConfigCache = null;');
assert.ok(a > 0, 'web push source found');
const pushSrc = src.slice(a);

const config = JSON.parse(fs.readFileSync('data/push-config.json', 'utf8'));
assert.ok(config.publicKey, 'data/push-config.json needs the public key');

function sandbox(over) {
  const saved = [];
  const reg = {
    pushManager: {
      _sub: over && over.existing ? { endpoint: 'https://push.example/old', toJSON: () => ({ endpoint: 'https://push.example/old', keys: { p256dh: 'oldp', auth: 'olda' } }) } : null,
      getSubscription() { return Promise.resolve(this._sub); },
      subscribe() {
        this._sub = { endpoint: 'https://push.example/new', toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'newp', auth: 'newa' } }), unsubscribe: () => { this._sub = null; return Promise.resolve(true); } };
        return Promise.resolve(this._sub);
      }
    }
  };
  const ctx = Object.assign({
    navigator: { serviceWorker: { ready: Promise.resolve(reg) } },
    window: { PushManager: function () {}, Notification: function () {} },
    Notification: { permission: 'default', requestPermission: () => Promise.resolve('granted') },
    nativeFetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(config) }),
    state: {},
    saveState: () => saved.push(JSON.stringify(ctx.state.pushSubscription)),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    Uint8Array, Promise, String, Number, Boolean, Object, Array, Error, JSON
  }, over || {});
  vm.createContext(ctx);
  vm.runInContext(pushSrc + '\nthis.api = { pushSupported, b64ToBytes, pushSubscriptionJson, enableWebPush, disableWebPush };', ctx);
  return { api: ctx.api, state: ctx.state, saved, reg };
}

test('the committed VAPID public key is a valid P-256 point', () => {
  const s = sandbox();
  const bytes = s.api.b64ToBytes(config.publicKey);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4, 'uncompressed point marker');
  assert.equal(Buffer.from(bytes).toString('base64url'), config.publicKey);
});

test('a subscription is normalised to endpoint + keys only', () => {
  const s = sandbox();
  const out = s.api.pushSubscriptionJson({ endpoint: 'https://push.example/x', toJSON: () => ({ endpoint: 'https://push.example/x', expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }) });
  assert.equal(out.endpoint, 'https://push.example/x');
  assert.equal(out.keys.p256dh, 'p');
  assert.equal(out.keys.auth, 'a');
  assert.equal(out.expirationTime, undefined);
});

test('a denied permission never saves a subscription', async () => {
  const s = sandbox({ Notification: { requestPermission: () => Promise.resolve('denied') } });
  await assert.rejects(s.api.enableWebPush(), /إذن/);
  assert.equal(s.state.pushSubscription, undefined);
  assert.equal(s.saved.length, 0);
});

test('enabling subscribes once and saves the result', async () => {
  const s = sandbox();
  const sub = await s.api.enableWebPush();
  assert.equal(sub.endpoint, 'https://push.example/new');
  assert.equal(s.state.pushSubscription.endpoint, 'https://push.example/new');
  assert.equal(s.state.pushSubscription.keys.auth, 'newa');
});

test('an existing subscription is reused instead of subscribing twice', async () => {
  const s = sandbox({ existing: true });
  const sub = await s.api.enableWebPush();
  assert.equal(sub.endpoint, 'https://push.example/old');
});

test('disabling unsubscribes and clears the local record', async () => {
  const s = sandbox();
  await s.api.enableWebPush();
  await s.api.disableWebPush();
  assert.equal(s.state.pushSubscription, null);
});

test('the service worker shows pushed messages without evaluating them', () => {
  const sw = fs.readFileSync('office/sw.js', 'utf8');
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /showNotification\(/);
  assert.match(sw, /data\.json\(\)/);
  assert.doesNotMatch(sw, /eval\(|new Function\(/);
  assert.match(sw, /addEventListener\('notificationclick'/);
});

test('the sender workflow only reads secrets by name', () => {
  const wf = fs.readFileSync('.github/workflows/office-web-push.yml', 'utf8');
  for (const name of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'PUSH_SUBSCRIPTIONS']) {
    assert.match(wf, new RegExp('secrets\\.' + name));
  }
  assert.doesNotMatch(wf, /BAtIG0DM|privateKey"\s*:/, 'no key material in the workflow');
});
