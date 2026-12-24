import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const OWNER_ID = '4a41f3bb-e2e7-4d85-abc4-f8324e6bb614';
const OWNER_EMAIL = 'owner@example.com';
const OTHER_ID = '11111111-2222-4333-8444-555555555555';
const API_KEY = 'sb_publishable_test_placeholder';

class FakeStmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  run() { return this.db.execRun(this.sql, this.args); }
  first() { return this.db.execFirst(this.sql, this.args); }
  all() { return { results: this.db.execAll(this.sql, this.args) }; }
}

class FakeDB {
  constructor() {
    this.state = new Map();       // user_id -> row
    this.queue = [];              // deterministic tasks
    this.aiQueue = [];            // ai tasks
    this.quota = new Map();       // user|provider|day -> used
  }
  prepare(sql) { return new FakeStmt(this, sql); }
  execFirst(sql, a) {
    if (sql.includes('FROM office_user_state') && sql.includes('SELECT version, updated_at')) {
      const r = this.state.get(a[0]);
      return r ? { version: r.version, updated_at: r.updated_at } : null;
    }
    if (sql.includes('FROM office_user_state') && sql.includes('SELECT blob, version, updated_at')) {
      const r = this.state.get(a[0]);
      return r ? { blob: r.blob, version: r.version, updated_at: r.updated_at } : null;
    }
    if (sql.includes('FROM office_user_state') && sql.includes('SELECT version, blob')) {
      const r = this.state.get(a[0]);
      return r ? { version: r.version, blob: r.blob } : null;
    }
    if (sql.includes('FROM office_ai_task_queue') && sql.includes('task_ref = ?')) {
      return this.aiQueue.find((r) => r.user_id === a[0] && r.task_ref === a[1]) || null;
    }
    if (sql.includes('FROM office_quota')) {
      const used = this.quota.get(a.join('|'));
      return used == null ? null : { used };
    }
    throw new Error('fake D1 first(): unhandled SQL ' + sql);
  }
  execAll(sql, a) {
    if (sql.includes('FROM office_task_queue') && sql.includes('run_after IS NULL')) {
      return this.queue.filter((r) => r.status === 'pending').slice(0, 25);
    }
    if (sql.includes('FROM office_task_queue')) {
      return this.queue.filter((r) => r.user_id === a[0]).slice().reverse();
    }
    if (sql.includes('SELECT user_id, MIN(created_at)') && sql.includes("status = 'pending'")) {
      const oldest = new Map();
      for (const row of this.aiQueue) {
        if (row.status !== 'pending') continue;
        const prior = oldest.get(row.user_id);
        if (!prior || row.created_at < prior.first_created) {
          oldest.set(row.user_id, { user_id: row.user_id, first_created: row.created_at });
        }
      }
      return [...oldest.values()].sort((a, b) => a.first_created.localeCompare(b.first_created))
        .slice(0, a[0]).map((row) => ({ ...row }));
    }
    if (sql.includes('FROM office_ai_task_queue') && sql.includes("status = 'pending'")) {
      // D1 returns row snapshots; don't let a later UPDATE mutate the selected result.
      return this.aiQueue.filter((r) => r.user_id === a[0] && r.status === 'pending')
        .slice(0, a[1]).map((r) => ({ ...r }));
    }
    if (sql.includes('FROM office_connected_accounts')) {
      return [];
    }
    if (sql.includes('FROM office_ai_task_queue')) {
      return this.aiQueue.filter((r) => r.user_id === a[0]).slice().reverse();
    }
    throw new Error('fake D1 all(): unhandled SQL ' + sql);
  }
  execRun(sql, a) {
    const done = (changes) => ({ success: true, meta: { changes } });
    if (sql.startsWith('INSERT INTO office_user_state')) {
      this.state.set(a[0], { user_id: a[0], version: 1, blob: a[1], updated_at: a[2] });
      return done(1);
    }
    if (sql.startsWith('UPDATE office_user_state SET blob')) {
      const r = this.state.get(a[2]);
      if (!r || r.version !== a[3]) return done(0);
      r.blob = a[0]; r.version += 1; r.updated_at = a[1];
      return done(1);
    }
    if (sql.startsWith('INSERT INTO office_task_queue')) {
      this.queue.push({
        id: a[0], user_id: a[1], kind: a[2], payload: a[3], status: a[4],
        run_after: a[5], attempts: a[6], result: a[7], created_at: a[8], updated_at: a[9]
      });
      return done(1);
    }
    if (sql.includes("office_task_queue") && sql.includes("SET status = 'done'")) {
      const r = this.queue.find((x) => x.id === a[2] && x.user_id === a[3]);
      if (!r) return done(0);
      r.status = 'done'; r.result = a[0]; r.updated_at = a[1];
      return done(1);
    }
    if (sql.includes("office_task_queue") && sql.includes('SET status = ?')) {
      const r = this.queue.find((x) => x.id === a[3] && x.status === 'pending');
      if (!r) return done(0);
      r.status = a[0]; r.result = a[1]; r.attempts += 1; r.updated_at = a[2];
      return done(1);
    }
    if (sql.startsWith('INSERT OR IGNORE INTO office_ai_task_queue')) {
      if (this.aiQueue.some((r) => r.user_id === a[1] && r.task_ref === a[2])) return done(0);
      this.aiQueue.push({
        id: a[0], user_id: a[1], task_ref: a[2], agent_id: a[3], title: a[4],
        description: a[5], status: a[6], attempts: a[7], result: a[8], created_at: a[9], updated_at: a[10]
      });
      return done(1);
    }
    if (sql.includes("office_ai_task_queue") && sql.includes("SET status = 'pending'") && sql.includes("attempts < 3")) {
      const globalRecovery = !sql.includes("user_id = ?");
      const owner = globalRecovery ? null : a[1];
      const staleBefore = globalRecovery ? a[1] : a[2];
      const rows = this.aiQueue.filter((x) => (!owner || x.user_id === owner) &&
        x.status === 'running' && x.updated_at < staleBefore && x.attempts < 3);
      for (const row of rows) { row.status = 'pending'; row.result = null; row.updated_at = a[0]; }
      return done(rows.length);
    }
    if (sql.includes("office_ai_task_queue") && sql.includes("SET status = 'failed'") && sql.includes("attempts >= 3")) {
      const globalRecovery = !sql.includes("user_id = ?");
      const owner = globalRecovery ? null : a[2];
      const staleBefore = globalRecovery ? a[2] : a[3];
      const rows = this.aiQueue.filter((x) => (!owner || x.user_id === owner) &&
        x.status === 'running' && x.updated_at < staleBefore && x.attempts >= 3);
      for (const row of rows) { row.status = 'failed'; row.result = a[0]; row.updated_at = a[1]; }
      return done(rows.length);
    }
    if (sql.includes("office_ai_task_queue") && sql.includes("SET status = 'running'")) {
      const r = this.aiQueue.find((x) => x.id === a[1] && x.user_id === a[2] && x.status === 'pending');
      if (!r) return done(0);
      r.status = 'running'; r.attempts += 1; r.updated_at = a[0];
      return done(1);
    }
    if (sql.includes("office_ai_task_queue") && sql.includes('SET status = ?')) {
      const r = this.aiQueue.find((x) => x.id === a[3] && x.user_id === a[4] && x.status === 'running');
      if (!r) return done(0);
      r.status = a[0]; r.result = a[1]; r.updated_at = a[2];
      return done(1);
    }
    if (sql.startsWith('INSERT INTO office_quota')) {
      this.quota.set(a.slice(0, 3).join('|'), a[3]);
      return done(1);
    }
    throw new Error('fake D1 run(): unhandled SQL ' + sql);
  }
}

const USERS = {
  'owner-token': { id: OWNER_ID, email: OWNER_EMAIL, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email', providers: ['email', 'google'] } },
  'other-token': { id: OTHER_ID, email: 'someone-else@example.com', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'google' } },
  'nongoogle-token': { id: OTHER_ID, email: OWNER_EMAIL, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' } },
  'unverified-google-token': { id: OTHER_ID, email: 'unverified@example.com', email_confirmed_at: null, app_metadata: { provider: 'google' } }
};

let worker;
let realFetch;
before(async () => {
  worker = (await import('../src/index.js')).default;
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('/auth/v1/user')) {
      const token = String((opts && opts.headers && opts.headers.Authorization) || '').replace(/^Bearer\s+/i, '');
      const user = USERS[token];
      if (!user) return new Response(JSON.stringify({ message: 'invalid JWT' }), { status: 401 });
      return new Response(JSON.stringify(user), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
});
after(() => { globalThis.fetch = realFetch; });

function makeEnv(db) {
  return {
    DB: db || new FakeDB(),
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: API_KEY,
    ALLOWED_EMAIL: OWNER_EMAIL,
    GROQ_DAILY_LIMIT: '3',
    OPENROUTER_DAILY_LIMIT: '200',
    OFFICE_AI_WORKER_SECRET: 'worker-secret-placeholder',
    OFFICE_AI_OWNER_USER_ID: OWNER_ID,
    OFFICE_CONNECTOR_OWNER_USER_ID: OWNER_ID
  };
}

function call(env, body, opts) {
  const o = opts || {};
  const headers = { 'content-type': 'application/json' };
  if (!o.noApikey) headers.apikey = o.apikey || API_KEY;
  if (!o.noToken) headers['x-office-jwt'] = 'Bearer ' + (o.token || 'owner-token');
  if (o.origin) headers.Origin = o.origin;
  if (o.headers) Object.assign(headers, o.headers);
  return worker.fetch(new Request('https://office-relay.example/', {
    method: o.method || 'POST',
    headers,
    body: o.method === 'GET' ? undefined : JSON.stringify(body || {})
  }), env);
}

async function json(res) { return JSON.parse(await res.text()); }

test('health is public, everything else needs auth', async () => {
  const env = makeEnv();
  const health = await worker.fetch(new Request('https://office-relay.example/health'), env);
  assert.equal(health.status, 200);
  assert.equal((await json(health)).ok, true);
  const noToken = await call(env, { action: 'state_get', since: 0 }, { noToken: true });
  assert.equal(noToken.status, 401);
  const badKey = await call(env, { action: 'state_get', since: 0 }, { apikey: 'sb_wrong_key' });
  assert.equal(badKey.status, 401);
  const noKey = await call(env, { action: 'state_get', since: 0 }, { noApikey: true });
  assert.equal(noKey.status, 401);
});

test('multiple Google accounts get isolated workspaces; non-Google identities are rejected', async () => {
  const env = makeEnv();
  const otherPut = await call(env, { action: 'state_put', blob: 'other-account-state', expected: 0 }, { token: 'other-token' });
  assert.equal(otherPut.status, 200);
  assert.equal((await json(otherPut)).version, 1);
  const ownerGet = await json(await call(env, { action: 'state_get', since: 0 }));
  assert.equal(ownerGet.blob, '');
  const otherGet = await json(await call(env, { action: 'state_get', since: 0 }, { token: 'other-token' }));
  assert.equal(otherGet.blob, 'other-account-state');
  const noGoogle = await call(env, { action: 'state_get', since: 0 }, { token: 'nongoogle-token' });
  assert.equal(noGoogle.status, 403);
  const unverified = await call(env, { action: 'state_get', since: 0 }, { token: 'unverified-google-token' });
  assert.equal(unverified.status, 403);
  const badToken = await call(env, { action: 'state_get', since: 0 }, { token: 'expired-token' });
  assert.equal(badToken.status, 401);
  const owner = await call(env, { action: 'state_get', since: 0 });
  assert.equal(owner.status, 200);
  assert.equal(owner.headers.get('access-control-allow-origin'), 'https://mdm1.org');
});

test('non-owner Google accounts cannot send direct messages or queue notifications', async () => {
  const env = makeEnv();
  const direct = await call(env, { action: 'message', text: 'Do not send', channel: 'telegram' }, { token: 'other-token' });
  assert.equal(direct.status, 403);
  const queued = await call(env, {
    action: 'queue_add', kind: 'notification',
    payload: { action: 'notify', approved: true, text: 'Do not send' }
  }, { token: 'other-token' });
  assert.equal(queued.status, 403);
  const owner = await call(env, {
    action: 'queue_add', kind: 'notification',
    payload: { action: 'notify', approved: true, text: 'Owner-approved test' }
  });
  assert.equal(owner.status, 200);
});

test('multiple explicitly allow-listed Google owners can approve external actions', async () => {
  const env = makeEnv();
  env.ALLOWED_EMAILS = OWNER_EMAIL + ',someone-else@example.com';
  const direct = await call(env, { action: 'message', text: 'No provider token configured', channel: 'telegram' }, { token: 'other-token' });
  assert.equal(direct.status, 200);
  const queued = await call(env, {
    action: 'queue_add', kind: 'notification',
    payload: { action: 'notify', approved: true, text: 'Explicitly approved by second owner' }
  }, { token: 'other-token' });
  assert.equal(queued.status, 200);
});

test('foreign origins are rejected, office and localhost origins pass preflight', async () => {
  const env = makeEnv();
  const foreign = await call(env, { action: 'state_get', since: 0 }, { origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);
  for (const origin of ['https://mdm1.org', 'http://localhost:8766', 'http://127.0.0.1:8766']) {
    const pre = await worker.fetch(new Request('https://office-relay.example/', {
      method: 'OPTIONS', headers: { Origin: origin }
    }), env);
    assert.equal(pre.status, 204, origin);
    assert.equal(pre.headers.get('access-control-allow-origin'), origin);
  }
});

test('state_put/state_get implement optimistic-concurrency versions', async () => {
  const env = makeEnv();
  let r = await json(await call(env, { action: 'state_put', blob: 'blob-1', expected: 0 }));
  assert.deepEqual([r.ok, r.version, r.conflict], [true, 1, false]);
  r = await json(await call(env, { action: 'state_get', since: 0 }));
  assert.equal(r.blob, 'blob-1');
  assert.equal(r.version, 1);
  r = await json(await call(env, { action: 'state_get', since: 1 }));
  assert.equal(r.blob, '');
  assert.equal(r.unchanged, true);
  assert.equal(r.version, 1);
  /* Stale writer must conflict and receive the current blob, never overwrite. */
  r = await json(await call(env, { action: 'state_put', blob: 'stale', expected: 0 }));
  assert.equal(r.conflict, true);
  assert.equal(r.version, 1);
  assert.equal(r.blob, 'blob-1');
  r = await json(await call(env, { action: 'state_put', blob: 'blob-2', expected: 1 }));
  assert.deepEqual([r.version, r.conflict], [2, false]);
  r = await json(await call(env, { action: 'state_get', since: 0, }, {}));
  assert.equal(r.blob, 'blob-2');
});

test('oversize blobs are rejected with 413/400', async () => {
  const env = makeEnv();
  const big = 'x'.repeat(6 * 1024 * 1024 + 10);
  const r = await call(env, { action: 'state_put', blob: big, expected: 0 });
  assert.equal(r.status, 413);
  const r2 = await call(env, { action: 'state_put', blob: '', expected: 0 });
  assert.equal(r2.status, 400);
});

test('deterministic queue add/list/complete round-trips payloads', async () => {
  const env = makeEnv();
  const added = await json(await call(env, {
    action: 'queue_add', kind: 'office-task', payload: { action: 'mark_done', keep: 1 }
  }));
  assert.equal(added.ok, true);
  assert.match(added.id, /^[0-9a-f-]{36}$/);
  const listed = await json(await call(env, { action: 'queue_list' }));
  assert.equal(listed.tasks.length, 1);
  assert.deepEqual(listed.tasks[0].payload, { action: 'mark_done', keep: 1 });
  const bad = await call(env, { action: 'queue_complete', id: 'not-a-uuid' });
  assert.equal(bad.status, 400);
  const ghost = await call(env, { action: 'queue_complete', id: crypto.randomUUID() });
  assert.equal(ghost.status, 404);
  const done = await json(await call(env, {
    action: 'queue_complete', id: added.id, result: { ok: true, secretStuff: 'drop-me' }
  }));
  assert.equal(done.ok, true);
  const after = await json(await call(env, { action: 'queue_list' }));
  assert.equal(after.tasks[0].status, 'done');
  assert.equal(after.tasks[0].result.secretStuff, undefined, 'sensitive keys are dropped');
});

test('scheduled queue runner never sends unapproved notifications', async () => {
  const env = makeEnv();
  env.OFFICE_QUEUE_SECRET = 'queue-secret';
  const added = await json(await call(env, {
    action: 'queue_add', kind: 'notification',
    payload: { action: 'notify', channel: 'telegram', text: 'must not send' }
  }));
  assert.equal(added.ok, true);

  const result = await json(await call(env, { action: 'queue_run' }, {
    headers: { 'x-office-queue-secret': 'queue-secret' }
  }));
  assert.equal(result.ok, true);
  assert.equal(result.failed, 1);
  assert.equal(env.DB.queue[0].status, 'failed');
  assert.match(JSON.parse(env.DB.queue[0].result).error, /approval required/);
});

test('AI queue dedupes by taskRef and worker claim/finish needs the worker secret', async () => {
  const env = makeEnv();
  const task = { taskRef: 'tsk-1', agentId: 'ceo', title: 'Write', description: 'body' };
  const first = await json(await call(env, { action: 'queue_ai_add', ...task }));
  const second = await json(await call(env, { action: 'queue_ai_add', ...task }));
  assert.equal(first.ok, true);
  assert.equal(second.id, first.id);
  assert.equal(second.deduplicated, true);
  const otherTask = await json(await call(env, {
    action: 'queue_ai_add', taskRef: 'tsk-other', agentId: 'ceo', title: 'Other account task'
  }, { token: 'other-token' }));
  assert.equal(otherTask.ok, true);

  const users = await json(await call(env, { action: 'queue_ai_users', limit: 50 }, {
    headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' }
  }));
  assert.deepEqual(new Set(users.users), new Set([OWNER_ID, OTHER_ID]));

  const otherClaim = await json(await call(env, { action: 'queue_ai_claim', userId: OTHER_ID, limit: 1 }, {
    headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' }
  }));
  assert.equal(otherClaim.tasks.length, 1);
  const otherFinish = await json(await call(env, {
    action: 'queue_ai_finish', id: otherTask.id, userId: OTHER_ID, status: 'done',
    result: { taskStatus: 'needs_review', text: 'other account draft' }
  }, { headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' } }));
  assert.equal(otherFinish.ok, true);
  const otherList = await json(await call(env, { action: 'queue_ai_list' }, { token: 'other-token' }));
  assert.equal(otherList.tasks[0].status, 'done');

  const claimNoSecret = await call(env, { action: 'queue_ai_claim', ownerId: OWNER_ID, limit: 3 }, { headers: { 'x-office-ai-worker-secret': 'wrong' } });
  assert.equal(claimNoSecret.status, 401);
  const claimed = await json(await call(env, { action: 'queue_ai_claim', ownerId: OWNER_ID, limit: 3 }, { headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' } }));
  assert.equal(claimed.tasks.length, 1);
  assert.equal(claimed.tasks[0].status, 'running');

  const finished = await json(await call(env, {
    action: 'queue_ai_finish', id: first.id, ownerId: OWNER_ID, status: 'done',
    result: { taskStatus: 'needs_review', text: 'done text', provider: 'groq', model: 'm1' }
  }, { headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' } }));
  assert.equal(finished.ok, true);
  const list = await json(await call(env, { action: 'queue_ai_list' }));
  assert.equal(list.tasks[0].status, 'done');
  assert.equal(list.tasks[0].result.text, 'done text');
});

test('AI worker reclaims stale leases and exhausts the retry limit', async () => {
  const env = makeEnv();
  const stale = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const fresh = new Date().toISOString();
  env.DB.aiQueue.push(
    {
      id: 'stale-retry-id', user_id: OWNER_ID, task_ref: 'stale-retry',
      agent_id: 'ceo', title: 'Retry me', description: 'Recover interrupted work',
      status: 'running', attempts: 1, result: null, created_at: stale, updated_at: stale
    },
    {
      id: 'stale-exhausted-id', user_id: OWNER_ID, task_ref: 'stale-exhausted',
      agent_id: 'ceo', title: 'Stop retrying', description: 'Already exhausted',
      status: 'running', attempts: 3, result: null, created_at: stale, updated_at: stale
    },
    {
      id: 'fresh-running-id', user_id: OWNER_ID, task_ref: 'fresh-running',
      agent_id: 'ceo', title: 'Still active', description: 'Do not reclaim yet',
      status: 'running', attempts: 1, result: null, created_at: fresh, updated_at: fresh
    },
    {
      id: 'other-owner-id', user_id: OTHER_ID, task_ref: 'other-owner',
      agent_id: 'ceo', title: 'Other account', description: 'Never touch another owner',
      status: 'running', attempts: 1, result: null, created_at: stale, updated_at: stale
    }
  );
  const claimed = await json(await call(env, {
    action: 'queue_ai_claim', ownerId: OWNER_ID, limit: 3
  }, { headers: { 'x-office-ai-worker-secret': 'worker-secret-placeholder' } }));
  assert.equal(claimed.recovered, 1);
  assert.equal(claimed.exhausted, 1);
  assert.equal(claimed.tasks.length, 1);
  assert.equal(claimed.tasks[0].task_ref, 'stale-retry');
  assert.equal(claimed.tasks[0].attempts, 2);
  assert.equal(env.DB.aiQueue.find((x) => x.id === 'stale-exhausted-id').status, 'failed');
  assert.equal(env.DB.aiQueue.find((x) => x.id === 'fresh-running-id').status, 'running');
  assert.equal(env.DB.aiQueue.find((x) => x.id === 'other-owner-id').status, 'running');
});

test('quota reserve/release track usage against the daily limit', async () => {
  const env = makeEnv();
  let r = await json(await call(env, { action: 'quota_reserve', provider: 'groq', cost: 2 }));
  assert.deepEqual([r.allowed, r.used, r.limit], [true, 2, 3]);
  r = await json(await call(env, { action: 'quota_reserve', provider: 'groq', cost: 1 }));
  assert.equal(r.allowed, true);
  r = await json(await call(env, { action: 'quota_reserve', provider: 'groq', cost: 1 }));
  assert.equal(r.allowed, false);
  r = await json(await call(env, { action: 'quota_release', provider: 'groq', cost: 1 }));
  assert.equal(r.used, 2);
  const bad = await call(env, { action: 'quota_reserve', provider: 'gemini', cost: 1 });
  assert.equal(bad.status, 400);
});

test('identity, messaging-skip, keys-off and unknown actions answer honestly', async () => {
  const env = makeEnv();
  const id = await json(await call(env, { action: 'identity_get' }));
  assert.equal(id.google_email, OWNER_EMAIL);
  assert.equal(id.identities.telegram, null);
  const msg = await json(await call(env, { action: 'message', text: 'hi', channel: 'telegram' }));
  assert.equal(msg.ok, false);
  assert.equal(msg.telegram.skipped, true);
  assert.match(msg.telegram.reason, /no bot token/);
  const keys = await call(env, { action: 'keys_get' });
  assert.equal(keys.status, 503);
  const accounts = await json(await call(env, { action: 'connector_accounts' }));
  assert.deepEqual(accounts.accounts, []);
  const servers = await json(await call(env, { action: 'mcp_servers_list' }));
  assert.equal(servers.configured, false);
  assert.deepEqual(servers.servers, []);
  const sendWithoutApproval = await call(env, { action: 'connector_send', provider: 'telegram' });
  assert.equal(sendWithoutApproval.status, 403);
  const portal = await call(env, { action: 'portal_get', token: 'x'.repeat(16) });
  assert.equal(portal.status, 501);
  const unknown = await call(env, { action: 'no_such_action' });
  assert.equal(unknown.status, 400);
  const chat = await call(env, { action: 'chat' });
  assert.equal(chat.status, 403);
});
