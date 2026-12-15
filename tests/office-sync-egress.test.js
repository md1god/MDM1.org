'use strict';

/*
 * Office cloud-sync egress + two-device safety tests.
 *
 * Runs the REAL Office client bundle (syncPush / syncPull / conflict merge) in a
 * sandbox against a fake relay that mirrors the deployed office-relay + the
 * office_user_state_write RPC semantics (version check, since, conflict), and
 * counts bytes on every hop. Only sizes are recorded - never blob contents.
 *
 * Hops measured:
 *   up      browser -> relay        (request body; ingress, not egress)
 *   down    relay   -> browser      (response body; egress)
 *   db_down PostgREST -> relay      (RPC / select responses; internal API egress)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const OFFICE = path.join(__dirname, '..', 'office');
const PARTS = [
  'decision-policy.js', 'conversation-intelligence.js', 'autopilot-engine.js', 'vault-gate.js',
  'standalone-core.part.js', 'standalone-model.part.js', 'standalone-domain.part.js',
  'standalone-api.part.js', 'standalone-autopilot.part.js', 'standalone-promo.part.js',
  'standalone-shift.part.js', 'standalone-revenue.part.js', 'standalone-engine.part.js',
  'standalone-ui.part.js'
];
const CURRENT_SOURCE = PARTS.map((p) => fs.readFileSync(path.join(OFFICE, p), 'utf8')).join('\n');
/* The pre-#288 client asked for state with no `since`, so the server always sent the blob. */
const LEGACY_SOURCE = CURRENT_SOURCE
  .replace("secureRelay('state_get', { since: num(settings.syncVersion, 0) })", "secureRelay('state_get', {})");
const AGENTS = JSON.parse(fs.readFileSync(path.join(OFFICE, 'data.json'), 'utf8')).agents;
const RELAY_URL = 'https://relay.test/functions/v1/office-relay';
const PAD_BYTES = 300 * 1024; // keep tests fast; results are reported per-blob so they scale linearly

function storage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}
function element() {
  return {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], childNodes: [], attributes: {},
    appendChild(c) { this.children.push(c); return c; }, removeChild() {}, remove() {}, insertBefore(c) { return c; },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, click() {}, focus() {}, blur() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, insertAdjacentHTML() {},
    innerHTML: '', textContent: '', innerText: '', value: '', checked: false, disabled: false,
    getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0 }; },
    closest() { return null; }, contains() { return false; }
  };
}

function loadDevice(source, fetchImpl, name) {
  const sb = {};
  sb.globalThis = sb;
  sb.console = { log() {}, warn() {}, error() {}, info() {}, debug() {} };
  sb.setTimeout = () => 0; sb.clearTimeout = () => {}; sb.setInterval = () => 0; sb.clearInterval = () => {};
  sb.crypto = webcrypto;
  sb.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
  sb.atob = (s) => Buffer.from(s, 'base64').toString('binary');
  sb.TextEncoder = TextEncoder; sb.TextDecoder = TextDecoder; sb.URL = URL; sb.URLSearchParams = URLSearchParams;
  sb.Blob = class {}; sb.File = class {};
  sb.Response = class {
    constructor(body, init) { this._body = body; this.status = (init && init.status) || 200; this.ok = this.status < 400; }
    text() { return Promise.resolve(String(this._body)); }
    json() { return Promise.resolve(JSON.parse(this._body)); }
  };
  sb.Headers = class {}; sb.Request = class {};
  sb.AbortController = class { constructor() { this.signal = {}; } abort() {} };
  sb.DOMException = class extends Error {};
  const key = 'mdm1_office_test_' + name;
  sb.localStorage = storage({
    [key + '_settings']: JSON.stringify({ relayUrl: RELAY_URL, syncEnabled: true, syncSecret: 'test-sync-secret-' + 'x'.repeat(24) })
  });
  sb.sessionStorage = storage();
  sb.location = { href: 'https://mdm1.org/office/', origin: 'https://mdm1.org', hostname: 'mdm1.org', pathname: '/office/', search: '', hash: '', reload() {} };
  sb.navigator = { userAgent: 'node', language: 'ar', languages: ['ar', 'en'], onLine: true, serviceWorker: { controller: null, getRegistration: () => Promise.resolve(null), register: () => Promise.resolve(null) } };
  sb.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  sb.getComputedStyle = () => ({ getPropertyValue: () => '' });
  sb.MutationObserver = class { observe() {} disconnect() {} };
  sb.IntersectionObserver = class { observe() {} disconnect() {} };
  sb.ResizeObserver = class { observe() {} disconnect() {} };
  sb.Image = class {};
  sb.fetch = (url, init) => fetchImpl(String(url), init, sb.Response, name);
  sb.addEventListener = () => {}; sb.removeEventListener = () => {}; sb.dispatchEvent = () => true;
  sb.OFFICE_CONFIG = { storageKey: key, relayUrl: RELAY_URL, auth: { publishableKey: 'pk' } };
  sb.MDM1Auth = {
    status: () => ({ googleReady: true, signedIn: true }),
    requireGoogle: () => Promise.resolve('test-jwt'),
    onChange() {}, ready: Promise.resolve()
  };
  sb.document = {
    readyState: 'loading', visibilityState: 'hidden', title: '',
    body: element(), head: element(), documentElement: element(),
    createElement: () => element(), createElementNS: () => element(), createTextNode: () => element(),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, execCommand: () => false, cookie: ''
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(source, sb, { filename: 'office-bundle.js' });
  const O = sb.window.MDM1Office;
  O.data.agents = AGENTS.map((a) => ({ ...a }));
  return O;
}

/*
 * Fake office-relay. `mode`:
 *   legacy  : pre-#288  (state_get always returns blob, state_put always echoes blob)
 *   current : #288      (since-aware state_get, blob only on conflict; RPC still RETURNS blob to relay)
 *   slimrpc : #288 + RPC returns blob only on conflict
 */
function makeRelay(mode) {
  const db = { blob: '', version: 0 };
  const m = { calls: 0, up: 0, down: 0, db_down: 0, bigDown: 0, byAction: {} };
  const bump = (a, k, n) => { const o = (m.byAction[a] = m.byAction[a] || { n: 0, up: 0, down: 0, db_down: 0 }); o[k] += n; };
  async function fetchImpl(url, init, Resp) {
    if (url !== RELAY_URL) throw new Error('unexpected network call: ' + url.slice(0, 60));
    const body = JSON.parse(init.body);
    const action = body.action;
    const up = Buffer.byteLength(init.body);
    let out; let dbDown = 0;
    if (action === 'state_get') {
      if (mode === 'legacy') {
        out = { ok: true, blob: db.blob, version: db.version }; dbDown = db.blob.length + 40;
      } else {
        const since = Number(body.since);
        dbDown = 60; // version/updated_at metadata select
        if (db.version === 0 || (Number.isFinite(since) && db.version <= since)) {
          out = { ok: true, blob: '', version: db.version, updated_at: null, unchanged: db.version > 0 };
        } else {
          out = { ok: true, blob: db.blob, version: db.version, updated_at: null }; dbDown += db.blob.length;
        }
      }
    } else if (action === 'state_put') {
      const expected = Number(body.expected);
      let conflict = false;
      if (db.version === 0) { db.blob = body.blob; db.version = 1; }
      else if (expected !== db.version) conflict = true;
      else { db.blob = body.blob; db.version += 1; }
      // office_user_state_write RETURNING
      dbDown = (mode === 'slimrpc' && !conflict ? 0 : db.blob.length) + 60;
      out = mode === 'legacy'
        ? { ok: true, version: db.version, conflict, blob: db.blob }
        : { ok: true, version: db.version, conflict, blob: conflict ? db.blob : '' };
    } else {
      throw new Error('unexpected relay action ' + action);
    }
    const raw = JSON.stringify(out);
    m.calls++; m.up += up; m.down += raw.length; m.db_down += dbDown;
    if (raw.length > 100000) m.bigDown++;
    bump(action, 'n', 1); bump(action, 'up', up); bump(action, 'down', raw.length); bump(action, 'db_down', dbDown);
    return new Resp(raw, { status: 200 });
  }
  return { fetchImpl, m, db };
}

function seedPad(O) {
  // incompressible hex padding so the blob is realistically sized
  O.state.syncPadding = require('node:crypto').randomBytes(PAD_BYTES / 2).toString('hex');
}
const reset = (m) => { m.calls = 0; m.up = 0; m.down = 0; m.db_down = 0; m.bigDown = 0; m.byAction = {}; };

async function singleDeviceProfile(mode, source) {
  const relay = makeRelay(mode);
  const dev = loadDevice(source, relay.fetchImpl, 'solo_' + mode);
  seedPad(dev);
  await dev.syncPush();                        // first save
  const blobBytes = relay.db.blob.length;
  reset(relay.m);
  const POLLS = 8;
  for (let i = 0; i < POLLS; i++) await dev.syncPull();                  // unchanged polls
  const poll = JSON.parse(JSON.stringify(relay.m)); reset(relay.m);
  const SAVES = 4;
  for (let i = 0; i < SAVES; i++) { dev.state.tick = i; await dev.syncPush(); }  // successive saves
  const save = JSON.parse(JSON.stringify(relay.m));
  return { blobBytes, POLLS, SAVES, poll, save };
}

test('poll without changes returns a small response (current) and the full blob (legacy)', async () => {
  const cur = await singleDeviceProfile('current', CURRENT_SOURCE);
  const old = await singleDeviceProfile('legacy', LEGACY_SOURCE);
  const curPollDown = cur.poll.down / cur.POLLS;
  const oldPollDown = old.poll.down / old.POLLS;
  assert.ok(curPollDown < 400, `current poll response must be tiny, got ${curPollDown} B`);
  assert.equal(cur.poll.bigDown, 0, 'no poll may transfer the blob when nothing changed');
  assert.ok(oldPollDown > cur.blobBytes * 0.9, 'legacy poll re-sent the whole blob');
});

test('save does not echo the blob to the browser unless there is a conflict', async () => {
  const cur = await singleDeviceProfile('current', CURRENT_SOURCE);
  const old = await singleDeviceProfile('legacy', LEGACY_SOURCE);
  assert.ok(cur.save.down / cur.SAVES < 400, 'current save response must be tiny');
  assert.equal(cur.save.bigDown, 0);
  assert.ok(old.save.down / old.SAVES > old.blobBytes * 0.9, 'legacy save echoed the whole blob');
});

test('quantitative comparison per blob (printed for the audit report)', async () => {
  const rows = {};
  for (const [label, mode, src] of [['legacy', 'legacy', LEGACY_SOURCE], ['current', 'current', CURRENT_SOURCE], ['slimrpc', 'slimrpc', CURRENT_SOURCE]]) {
    const r = await singleDeviceProfile(mode, src);
    rows[label] = {
      blobBytes: r.blobBytes,
      poll_down_per_op: Math.round(r.poll.down / r.POLLS),
      poll_db_down_per_op: Math.round(r.poll.db_down / r.POLLS),
      save_up_per_op: Math.round(r.save.up / r.SAVES),
      save_down_per_op: Math.round(r.save.down / r.SAVES),
      save_db_down_per_op: Math.round(r.save.db_down / r.SAVES)
    };
  }
  console.log('SYNC_EGRESS_TABLE ' + JSON.stringify(rows));
  assert.ok(rows.current.poll_down_per_op < rows.legacy.poll_down_per_op / 100);
});

test('two devices: concurrent edits never lose tasks; conflict transfers the blob exactly once', async () => {
  const relay = makeRelay('current');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'B');
  seedPad(A);
  await A.syncPush();                 // v1
  await B.syncPull();                 // B adopts v1 (blob transferred once, B was at 0)
  assert.equal(B.state.syncPadding.length, A.state.syncPadding.length);

  // both edit while offline from each other
  A.state.tasks.push({ id: 'taskA', title: 'A task', status: 'queued', createdAt: new Date().toISOString() });
  B.state.tasks.push({ id: 'taskB', title: 'B task', status: 'queued', createdAt: new Date().toISOString() });

  await A.syncPush();                 // v2 accepted
  reset(relay.m);
  const r = await B.syncPush();       // stale expected=1 -> conflict
  assert.equal(r.conflict, true);
  assert.equal(relay.m.bigDown, 1, 'the blob is sent exactly once, on the conflict');
  assert.ok(B.state.tasks.some((t) => t.id === 'taskA'), 'B received A task');
  assert.ok(B.state.tasks.some((t) => t.id === 'taskB'), 'B kept its own task');

  await B.syncPush();                 // re-push merged state
  await A.syncPull();
  const ids = (O) => O.state.tasks.map((t) => t.id).sort();
  assert.equal(JSON.stringify(ids(A)), JSON.stringify(ids(B)), 'both devices converge');
  assert.ok(ids(A).includes('taskA') && ids(A).includes('taskB'), 'no task lost on either device');

  // converged and idle: further polls are tiny and stop transferring the blob
  reset(relay.m);
  for (let i = 0; i < 5; i++) { await A.syncPull(); await B.syncPull(); }
  assert.equal(relay.m.bigDown, 0);
  assert.ok(relay.m.down / 10 < 400);
});

test('no sync loop: after convergence repeated pull/push cycles do not bump the version', async () => {
  const relay = makeRelay('current');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A2');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'B2');
  seedPad(A);
  await A.syncPush();
  await B.syncPull();
  const v = relay.db.version;
  for (let i = 0; i < 10; i++) { await A.syncPull(); await B.syncPull(); }
  assert.equal(relay.db.version, v, 'polling alone must never write');
});

test('conflict on non-task data: records exactly what survives (documents existing last-writer-wins behaviour)', async () => {
  const relay = makeRelay('current');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A3');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'B3');
  seedPad(A);
  await A.syncPush();
  await B.syncPull();
  A.state.teamChat.push({ id: 'chatA', text: 'from A' });
  B.state.teamChat.push({ id: 'chatB', text: 'from B' });
  await A.syncPush();
  const r = await B.syncPush();      // conflict
  assert.equal(r.conflict, true);
  const ids = B.state.teamChat.map((m) => m.id);
  const survivesOnB = ids.includes('chatB');
  const backup = typeof B.restoreSyncBackup === 'function';
  console.log('NON_TASK_CONFLICT ' + JSON.stringify({ chatA_on_B: ids.includes('chatA'), chatB_kept_in_state: survivesOnB, rollback_backup_api: backup }));
  assert.ok(ids.includes('chatA'), 'remote data is applied');
  assert.ok(backup, 'a rollback backup of the local copy must be available');
});

test('unchanged state is not re-uploaded; a real change is; force overrides', async () => {
  const relay = makeRelay('slimrpc');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A4');
  seedPad(A);
  const first = await A.syncPush();
  assert.equal(first.skipped, undefined);
  const callsAfterFirst = relay.m.calls;
  const again = await A.syncPush();
  assert.equal(again.skipped, true, 'identical state must not be sent again');
  assert.equal(relay.m.calls, callsAfterFirst);
  A.state.note = 'changed';
  const third = await A.syncPush();
  assert.equal(third.skipped, undefined);
  assert.equal(relay.db.version, 2);
  const forced = await A.syncPush({ force: true });
  assert.equal(forced.skipped, undefined, 'the manual push button can still force an upload');
  assert.equal(relay.db.version, 3);
});

test('a device that just pulled the remote copy does not echo it back (no ping-pong)', async () => {
  const relay = makeRelay('slimrpc');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A5');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'B5');
  seedPad(A);
  await A.syncPush();
  await B.syncPull();
  const v = relay.db.version;
  const r = await B.syncPush();      // what the 1.5 s debounced save would do right after a pull
  assert.equal(r.skipped, true);
  assert.equal(relay.db.version, v, 'B must not bump the version just because it pulled');
});

test('syncStats counts bytes and big transfers without exposing contents', async () => {
  const relay = makeRelay('slimrpc');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'A6');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'B6');
  seedPad(A);
  await A.syncPush();
  await B.syncPull();                 // one big download
  for (let i = 0; i < 5; i++) await B.syncPull();
  const s = B.syncStats();
  assert.equal(s.bigDownloads, 1);
  assert.equal(s.polls, 6);
  assert.equal(s.pollsUnchanged, 5);
  assert.ok(s.downBytes > 100000 && s.downBytes < 450000, 'one blob download plus five tiny polls');
  assert.equal(JSON.stringify(s).includes('syncPadding'), false);
});

/* Emulates the page timers: after a pull the app logs an audit entry -> saveState -> 1.5 s later syncPush(). */
async function pingPongRounds(source, rounds) {
  const relay = makeRelay('slimrpc');
  const A = loadDevice(source, relay.fetchImpl, 'PP_A' + rounds + source.length);
  const B = loadDevice(source, relay.fetchImpl, 'PP_B' + rounds + source.length);
  seedPad(A);
  await A.syncPush();
  await B.syncPull(); await B.syncPush();
  const start = relay.db.version;
  reset(relay.m);
  for (let i = 0; i < rounds; i++) {
    await A.syncPull(); await A.syncPush();
    await B.syncPull(); await B.syncPush();
  }
  return { grew: relay.db.version - start, bigDown: relay.m.bigDown, up: relay.m.up };
}

test('two open devices do not ping-pong: idle rounds add no versions and move no blobs', async () => {
  const fixed = await pingPongRounds(CURRENT_SOURCE, 6);
  assert.equal(fixed.grew, 0, 'no version bumps while nothing changed');
  assert.equal(fixed.bigDown, 0);
  // the same scenario without the dedupe (the pre-fix behaviour) keeps bumping the version
  const NO_DEDUPE = CURRENT_SOURCE.replace('fp === lastSyncedFingerprint', 'false');
  const loop = await pingPongRounds(NO_DEDUPE, 6);
  console.log('PINGPONG ' + JSON.stringify({ fixed, without_dedupe: loop }));
  assert.ok(loop.grew >= 6, 'without the fix every pull causes a push: ' + loop.grew);
});

test('a genuine edit on one device still reaches the other exactly once', async () => {
  const relay = makeRelay('slimrpc');
  const A = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'G_A');
  const B = loadDevice(CURRENT_SOURCE, relay.fetchImpl, 'G_B');
  seedPad(A); await A.syncPush(); await B.syncPull();
  A.state.tasks.push({ id: 'real-1', title: 'edit', status: 'queued', createdAt: new Date().toISOString() });
  const v0 = relay.db.version;
  await A.syncPush();
  await B.syncPull(); await B.syncPush();
  await A.syncPull(); await A.syncPush();
  assert.equal(relay.db.version, v0 + 1, 'exactly one version for one edit');
  assert.ok(B.state.tasks.some((t) => t.id === 'real-1'));
});
