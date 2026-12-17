import test from 'node:test';
import assert from 'node:assert/strict';
import { runHealthChecks, healthTick } from '../src/health.js';

class FakeHealthStore {
  constructor() { this.rows = new Map(); }
  async getHealth(service) { return this.rows.get(service) || null; }
  async upsertHealth(h) { this.rows.set(h.service, { status: h.status, detail: h.detail, next_step: h.nextStep, checked_at: h.at, service: h.service }); }
  async stats() { return { leads: 3, emails: 2 }; }
  async lastEmailAt() { return ''; }
}

function fakeFetchFor(map) {
  return async (url) => {
    const u = String(url);
    for (const [needle, status] of Object.entries(map)) {
      if (status === 'throw') throw new Error('socket reset');
      if (u.includes(needle)) return { status };
    }
    return { status: 404 };
  };
}

const ALL_OK = {
  'supabase.co': 200,
  'office-relay': 200,
  'paypal.com': 200,
  'vidiq.com': 200,
  'api.github.com': 200,
  'space.example': 200,
};

test('every connector is reported, including the honest info-only ones', async () => {
  const store = new FakeHealthStore();
  const results = await runHealthChecks(
    { SPACE_HEALTH_URL: 'https://space.example/health', MDM1_NOTIFY_URL: 'https://notify.example/notify', MDM1_NOTIFY_SECRET: 's' },
    store,
    { fetch: fakeFetchFor(ALL_OK), pingBot: async () => ({ ok: true, via: 'notify' }) },
  );
  const byName = Object.fromEntries(results.map((r) => [r.service, r]));
  for (const name of ['telegram', 'email_inbound', 'email_sending', 'supabase', 'relay', 'paypal', 'vidiq', 'github', 'workers_d1', 'ai', 'hf_space']) {
    assert.ok(byName[name], 'missing check: ' + name);
  }
  assert.equal(byName.telegram.status, 'ok');
  assert.equal(byName.supabase.status, 'ok');
  assert.equal(byName.relay.status, 'ok');
  assert.equal(byName.vidiq.status, 'info', 'vidIQ has no API: info, never a false alarm');
  assert.equal(byName.email_sending.status, 'bad', 'no provider configured must be named');
  assert.ok(byName.email_sending.nextStep.includes('RESEND_API_KEY'));
});

test('an unconfigured telegram path is bad, not silent', async () => {
  const results = await runHealthChecks({}, new FakeHealthStore(), { fetch: fakeFetchFor(ALL_OK) });
  const tg = results.find((r) => r.service === 'telegram');
  assert.equal(tg.status, 'bad');
  assert.match(tg.nextStep, /MDM1_NOTIFY_URL/);
});

test('a failure alerts once, stays quiet while still bad, and reports recovery', async () => {
  const store = new FakeHealthStore();
  let pingOk = false;
  const notes = [];
  const deps = {
    fetch: fakeFetchFor(ALL_OK),
    pingBot: async () => (pingOk ? { ok: true, via: 'direct' } : { ok: false, error: 'bot blocked' }),
    notify: async (text) => { notes.push(text); return { ok: true }; },
  };

  const env = { MDM1_NOTIFY_URL: 'https://notify.example/notify', MDM1_NOTIFY_SECRET: 's' };
  const first = await healthTick(env, store, deps);
  assert.ok(first.newlyBad.includes('telegram'));
  assert.equal(first.alerted, true);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes('telegram'));
  assert.ok(notes[0].includes('bot blocked'));

  const second = await healthTick(env, store, deps);
  assert.deepEqual(second.newlyBad, []);
  assert.equal(notes.length, 1, 'same failure must not alert twice');

  pingOk = true;
  const third = await healthTick(env, store, deps);
  assert.deepEqual(third.recovered, ['telegram']);
  assert.equal(notes.length, 2);
  assert.ok(notes[1].includes('عاد سليمًا'));
});

test('the HF space wake ping goes through the health fetch', async () => {
  const seen = [];
  const fetchImpl = async (url) => { seen.push(String(url)); return { status: 200 }; };
  const results = await runHealthChecks(
    { SPACE_HEALTH_URL: 'https://space.example/health', RESEND_API_KEY: 'x' },
    new FakeHealthStore(),
    { fetch: fetchImpl, pingBot: async () => ({ ok: true }) },
  );
  assert.ok(seen.some((u) => u.includes('space.example/health')));
  assert.equal(results.find((r) => r.service === 'hf_space').status, 'ok');
  assert.equal(results.find((r) => r.service === 'email_sending').status, 'ok');
});

test('GitHub API rate limiting (403) is not an outage when the repo page answers', async () => {
  const run = (map) => runHealthChecks({}, new FakeHealthStore(), { fetch: fakeFetchFor(map) });
  const limited = await run({ ...ALL_OK, 'api.github.com': 403, 'github.com/md1god': 200 });
  assert.equal(limited.find((r) => r.service === 'github').status, 'ok');
  const down = await run({ ...ALL_OK, 'api.github.com': 403, 'github.com/md1god': 503 });
  assert.equal(down.find((r) => r.service === 'github').status, 'bad');
});
