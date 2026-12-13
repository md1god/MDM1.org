'use strict';
/* Cloudflare CEO worker tests with a mocked Supabase RPC layer and mock
 * provider. No real keys, no network, no Cloudflare resources. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const SECRET = 'test-service-role-secret-value';
const PROVIDER_KEY = 'sk-test-provider-key-value';

function loadWorker(fetchImpl) {
  const src = fs.readFileSync(path.join(ROOT, 'edge/office-ceo-worker.js'), 'utf8')
    .replace('export default', 'module.exports =');
  const mod = { exports: null };
  new Function('module', 'fetch', 'Headers', 'Response', 'URL', 'console', src)(
    mod, fetchImpl, Headers, Response, URL, console
  );
  assert.ok(mod.exports && typeof mod.exports.scheduled === 'function', 'worker loads with scheduled handler');
  assert.ok(typeof mod.exports.fetch === 'function', 'worker loads with fetch handler');
  return mod.exports;
}

function makeFetch(handlers) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = String(url);
    const body = init && init.body ? JSON.parse(init.body) : {};
    calls.push({ url: u, method: (init && init.method) || 'GET', body });
    const rpcMatch = u.match(/\/rpc\/([a-z_]+)$/);
    if (rpcMatch && handlers.rpc && handlers.rpc[rpcMatch[1]]) {
      const out = handlers.rpc[rpcMatch[1]](body, calls);
      return new Response(JSON.stringify(out === undefined ? { ok: true } : out), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    if (handlers.provider) return handlers.provider(u, body, init);
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function baseEnv(overrides) {
  return Object.assign({
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: SECRET,
    OFFICE_CEO_WORKER_ID: 'cf-test-1',
    OFFICE_CEO_PROVIDER_MODE: 'mock',
    OFFICE_CEO_MAX_TASKS_PER_TICK: '3',
    CEO_ESTIMATE_USD_PER_CALL: '0.01',
  }, overrides || {});
}

function step(overrides) {
  return Object.assign({
    id: 'step-1',
    tenant_id: 'tenant-A',
    plan_id: 'plan-1',
    agent_id: 'marketing-lead',
    title: 'Draft campaign copy',
    kind: 'internal',
    payload: { prompt: 'Write a launch post', tenant_id: 'tenant-EVIL' },
    payload_hash: 'hash-1',
    requires_approval: false,
    approval_consumed: false,
    attempt: 1,
    max_attempts: 3,
    lease_id: 'lease-1',
    monthly_limit_usd: 10,
    daily_limit_usd: 2,
  }, overrides || {});
}

function rpcHandlers(claimed, extra) {
  return Object.assign({
    office_ceo_worker_heartbeat: () => ({ ok: true }),
    office_ceo_recover_expired: () => ({ ok: true, recovered: 0, dead_letter: 0 }),
    office_ceo_claim_steps: () => claimed,
    office_ceo_heartbeat_step: () => ({ ok: true }),
    office_reserve_budget_service: () => ({ ok: true, status: 'reserved', reserved_usd: 0.01 }),
    office_settle_budget_service: () => ({ ok: true, status: 'settled' }),
    office_release_budget_service: () => ({ ok: true, status: 'released' }),
    office_ceo_complete_step: () => ({ ok: true }),
    office_ceo_fail_step: () => ({ ok: true }),
    office_ceo_wait_approval: () => ({ ok: true }),
  }, extra || {});
}

async function tick(worker, env) {
  return worker.scheduled({}, env, { waitUntil() {} });
}

test('mock success: recover, claim, reserve, settle, complete in order', async () => {
  const fetchImpl = makeFetch({ rpc: rpcHandlers([step()]) });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv());
  assert.equal(summary.outcomes.completed, 1);
  const fns = fetchImpl.calls.map((c) => (c.url.match(/rpc\/([a-z_]+)$/) || [])[1]);
  assert.deepEqual(fns.slice(0, 3), ['office_ceo_worker_heartbeat', 'office_ceo_recover_expired', 'office_ceo_claim_steps']);
  assert.ok(fns.includes('office_reserve_budget_service'));
  assert.ok(fns.includes('office_settle_budget_service'));
  assert.ok(fns.includes('office_ceo_complete_step'));
  const reserve = fetchImpl.calls.find((c) => c.url.includes('office_reserve_budget_service'));
  assert.equal(reserve.body.p_tenant_id, 'tenant-A', 'tenant comes from the claimed row, never from payload');
  assert.equal(reserve.body.p_reservation_id, 'ceo:step-1:attempt:1');
  const settle = fetchImpl.calls.find((c) => c.url.includes('office_settle_budget_service'));
  assert.equal(settle.body.p_actual_usd, 0.01, 'estimated settle when provider reports no cost');
  assert.equal(settle.body.p_meta.estimated, true);
});

test('approval-required step waits before any reserve or provider call', async () => {
  const fetchImpl = makeFetch({ rpc: rpcHandlers([step({ requires_approval: true })]) });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv());
  assert.equal(summary.outcomes.waiting_approval, 1);
  assert.ok(fetchImpl.calls.some((c) => c.url.includes('office_ceo_wait_approval')));
  assert.ok(!fetchImpl.calls.some((c) => c.url.includes('office_reserve_budget_service')));
  assert.ok(!fetchImpl.calls.some((c) => c.url.includes('office_settle_budget_service')));
  const wait = fetchImpl.calls.find((c) => c.url.includes('office_ceo_wait_approval'));
  assert.equal(wait.body.p_payload_hash, 'hash-1');
  assert.ok(wait.body.p_nonce && wait.body.p_nonce.length >= 8);
});

test('consumed approval allows the sensitive step to execute', async () => {
  const fetchImpl = makeFetch({ rpc: rpcHandlers([step({ requires_approval: true, approval_consumed: true })]) });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv());
  assert.equal(summary.outcomes.completed, 1);
  assert.ok(!fetchImpl.calls.some((c) => c.url.includes('office_ceo_wait_approval')));
});

test('budget exceeded blocks the provider call and dead-letters the step', async () => {
  let providerCalls = 0;
  const fetchImpl = makeFetch({
    rpc: rpcHandlers([step()], {
      office_reserve_budget_service: () => ({ ok: false, error: 'monthly_budget_exceeded' }),
    }),
    provider: async () => { providerCalls++; return new Response('{}', { status: 200 }); },
  });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv());
  assert.equal(summary.outcomes.budget_blocked, 1);
  assert.equal(providerCalls, 0);
  const fail = fetchImpl.calls.find((c) => c.url.includes('office_ceo_fail_step'));
  assert.equal(fail.body.p_retryable, false);
  assert.match(fail.body.p_error, /monthly_budget_exceeded/);
});

test('already-settled reservation stops for review without a second settle', async () => {
  const fetchImpl = makeFetch({
    rpc: rpcHandlers([step()], {
      office_reserve_budget_service: () => ({ ok: true, idempotent: true, status: 'settled' }),
    }),
  });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv());
  assert.equal(summary.outcomes.budget_conflict, 1);
  assert.ok(!fetchImpl.calls.some((c) => c.url.includes('office_settle_budget_service')));
});

test('provider HTTP failure releases the reservation and schedules bounded retry', async () => {
  const fetchImpl = makeFetch({
    rpc: rpcHandlers([step({ attempt: 2 })]),
    provider: async () => new Response(JSON.stringify({ error: { message: 'boom ' + PROVIDER_KEY } }), { status: 500 }),
  });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv({
    OFFICE_CEO_PROVIDER_MODE: 'openai-compatible',
    CEO_PROVIDER_BASE_URL: 'https://provider.example/v1',
    CEO_PROVIDER_API_KEY: PROVIDER_KEY,
    CEO_PROVIDER_MODEL: 'test-model',
  }));
  assert.equal(summary.outcomes.provider_failed, 1);
  assert.ok(fetchImpl.calls.some((c) => c.url.includes('office_release_budget_service')));
  const fail = fetchImpl.calls.find((c) => c.url.includes('office_ceo_fail_step'));
  assert.equal(fail.body.p_retryable, true);
  assert.equal(fail.body.p_backoff_seconds, 60, 'exponential backoff for attempt 2');
  assert.ok(!JSON.stringify(fail.body).includes(PROVIDER_KEY), 'provider key must never reach logs/state');
});

test('missing provider configuration fails closed without a provider call', async () => {
  const fetchImpl = makeFetch({ rpc: rpcHandlers([step()]) });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, baseEnv({
    OFFICE_CEO_PROVIDER_MODE: 'openai-compatible',
    CEO_PROVIDER_BASE_URL: '',
    CEO_PROVIDER_API_KEY: '',
  }));
  assert.equal(summary.outcomes.provider_failed, 1);
  const fail = fetchImpl.calls.find((c) => c.url.includes('office_ceo_fail_step'));
  assert.equal(fail.body.p_retryable, false);
});

test('fetch handler exposes no execution endpoint', async () => {
  const worker = loadWorker(makeFetch({ rpc: rpcHandlers([]) }));
  for (const path of ['/', '/tick', '/claim', '/health']) {
    const res = await worker.fetch(new Request('https://worker.example' + path));
    assert.equal(res.status, 404, path);
  }
});

test('scheduled handler fails closed when server configuration is missing', async () => {
  const fetchImpl = makeFetch({ rpc: rpcHandlers([step()]) });
  const worker = loadWorker(fetchImpl);
  const summary = await tick(worker, { OFFICE_CEO_PROVIDER_MODE: 'mock' });
  assert.equal(summary.outcomes.not_configured, 1);
  assert.equal(fetchImpl.calls.length, 0);
});

/* ci retrigger: workflow path touch */
