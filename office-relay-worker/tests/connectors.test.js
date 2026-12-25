import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const OWNER_ID = '4a41f3bb-e2e7-4d85-abc4-f8324e6bb614';
const OWNER_EMAIL = 'owner@example.com';
const OTHER_ID = '11111111-2222-4333-8444-555555555555';
const API_KEY = 'sb_publishable_test_placeholder';
const ENC_KEY = Buffer.alloc(32, 7).toString('base64');
const SIGNING_SECRET = 'approval-signing-placeholder';

class FakeStmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  run() { return this.db.run(this.sql, this.args); }
  first() { return this.db.first(this.sql, this.args); }
  all() { return { results: this.db.all(this.sql, this.args) }; }
}

class ConnectorDB {
  constructor() {
    this.accounts = new Map();
    this.states = new Map();
    this.publications = new Map();
  }
  prepare(sql) { return new FakeStmt(this, sql); }
  first(sql, a) {
    if (sql.includes('FROM office_connected_accounts') && sql.includes('WHERE user_id = ? AND provider = ?')) {
      const rows = [...this.accounts.values()].filter((r) => r.user_id === a[0] && r.provider === a[1] && r.status === 'connected');
      rows.sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)));
      return rows[0] ? { ...rows[0] } : null;
    }
    if (sql.includes('FROM office_connector_oauth_states')) {
      const r = this.states.get(a[0]);
      return r ? { ...r } : null;
    }
    if (sql.includes('FROM office_connector_publications WHERE user_id = ? AND intent_id = ?')) {
      const r = this.publications.get(a[0] + '|' + a[1]);
      return r ? { ...r } : null;
    }
    if (sql.includes('SELECT COUNT(*) AS n FROM office_connector_publications')) {
      const n = [...this.publications.values()].filter((r) =>
        r.user_id === a[0] && r.provider === a[1] && r.account_id === a[2] && r.created_at >= a[3]).length;
      return { n };
    }
    throw new Error('fake D1 first(): unhandled SQL ' + sql);
  }
  all(sql, a) {
    if (sql.includes('FROM office_connected_accounts')) {
      return [...this.accounts.values()]
        .filter((r) => r.user_id === a[0])
        .map((r) => ({ provider: r.provider, account_id: r.account_id, account_name: r.account_name, status: r.status, updated_at: r.updated_at }))
        .sort((x, y) => (x.provider + x.account_name).localeCompare(y.provider + y.account_name));
    }
    throw new Error('fake D1 all(): unhandled SQL ' + sql);
  }
  run(sql, a) {
    const done = (changes) => ({ success: true, meta: { changes } });
    if (sql.startsWith('INSERT INTO office_connected_accounts')) {
      this.accounts.set(a[0] + '|' + a[1] + '|' + a[2], {
        user_id: a[0], provider: a[1], account_id: a[2], account_name: a[3],
        encrypted_token: a[4], encryption_key_version: a[5], metadata: a[6], status: a[7], updated_at: a[8]
      });
      return done(1);
    }
    if (sql.startsWith('UPDATE office_connected_accounts SET encrypted_token')) {
      const key = a[3] + '|' + a[4] + '|' + a[5];
      const r = this.accounts.get(key);
      if (!r) return done(0);
      r.encrypted_token = a[0]; r.encryption_key_version = a[1]; r.updated_at = a[2];
      return done(1);
    }
    if (sql.startsWith('INSERT INTO office_connector_oauth_states')) {
      this.states.set(a[0], { state_hash: a[0], user_id: a[1], provider: a[2], expires_at: a[3], used: 0 });
      return done(1);
    }
    if (sql.startsWith('UPDATE office_connector_oauth_states SET used = 1')) {
      const r = this.states.get(a[0]);
      if (!r || Number(r.used) !== 0) return done(0);
      r.used = 1;
      return done(1);
    }
    if (sql.startsWith('INSERT INTO office_connector_publications')) {
      const key = a[0] + '|' + a[1];
      if (this.publications.has(key)) return done(0);
      this.publications.set(key, {
        user_id: a[0], intent_id: a[1], provider: a[2], account_id: a[3],
        content_hash: a[4], status: 'reserved', provider_result: '{}', created_at: a[5], completed_at: null
      });
      return done(1);
    }
    if (sql.includes('UPDATE office_connector_publications')) {
      const r = this.publications.get(a[2] + '|' + a[3]);
      if (!r) return done(0);
      r.status = sql.includes("status = 'failed'") ? 'failed' : 'published';
      r.provider_result = a[0]; r.completed_at = a[1];
      return done(1);
    }
    throw new Error('fake D1 run(): unhandled SQL ' + sql);
  }
}

const USERS = {
  'owner-token': { id: OWNER_ID, email: OWNER_EMAIL, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email', providers: ['email', 'google'] } },
  'other-token': { id: OTHER_ID, email: 'other@example.com', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'google' } }
};

const calls = [];
let worker;
let realFetch;

function headerOf(opts, name) {
  const h = (opts && opts.headers) || {};
  if (typeof h.get === 'function') return h.get(name) || '';
  const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? h[key] : '';
}

before(async () => {
  worker = (await import('../src/index.js')).default;
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('/auth/v1/user')) {
      const token = String(headerOf(opts, 'Authorization')).replace(/^Bearer\s+/i, '');
      const user = USERS[token];
      if (!user) return new Response(JSON.stringify({ message: 'invalid JWT' }), { status: 401 });
      return new Response(JSON.stringify(user), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://api.telegram.org/bot')) {
      if (u.includes('/getChatMember')) {
        return new Response(JSON.stringify({ ok: true, result: { status: 'administrator' } }), { status: 200 });
      }
      if (u.includes('/getChat')) {
        return new Response(JSON.stringify({ ok: true, result: { id: -1001234567890, title: 'MDM1 Channel', type: 'channel' } }), { status: 200 });
      }
      if (u.includes('/sendMessage')) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 400 });
    }
    if (u === 'https://oauth2.googleapis.com/token') {
      const body = String((opts && opts.body) || '');
      const isRefresh = body.includes('grant_type=refresh_token');
      return new Response(JSON.stringify({
        access_token: isRefresh ? 'google-access-refreshed' : 'google-access-1',
        refresh_token: isRefresh ? undefined : 'google-refresh-1',
        expires_in: isRefresh ? 3600 : 1,
        scope: 'openid email https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly',
        token_type: 'Bearer'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return new Response(JSON.stringify({ sub: 'google-sub-1', email: OWNER_EMAIL, email_verified: true }), { status: 200 });
    }
    if (u.startsWith('https://www.googleapis.com/calendar/v3/')) {
      assert.equal(headerOf(opts, 'Authorization'), 'Bearer google-access-refreshed');
      return new Response(JSON.stringify({ items: [{ id: 'ev1', summary: 'Standup' }] }), { status: 200 });
    }
    if (u.startsWith('https://api.github.com/user/repos')) {
      return new Response(JSON.stringify([{ full_name: 'md1god/MDM1.org', private: false }]), { status: 200 });
    }
    if (u === 'https://api.github.com/user') {
      const auth = headerOf(opts, 'Authorization');
      if (auth !== 'Bearer github_pat_valid_token_1234567890') return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
      return new Response(JSON.stringify({ id: 991, login: 'md1god' }), { status: 200 });
    }
    if (u === 'https://mcp.example.com/') {
      const msg = JSON.parse(String((opts && opts.body) || '{}'));
      if (msg.method === 'initialize') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-03-26', capabilities: {} } }), { status: 200, headers: { 'content-type': 'application/json', 'Mcp-Session-Id': 'sess-1' } });
      }
      if (msg.method === 'notifications/initialized') return new Response('', { status: 202 });
      if (msg.method === 'tools/list') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [
          { name: 'get_status', description: 'Read status', annotations: { readOnlyHint: true } },
          { name: 'send_email', description: 'Send email' }
        ] } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (msg.method === 'tools/call') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'tool-result-ok' }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }
    throw new Error('unexpected fetch: ' + u);
  };
});
after(() => { globalThis.fetch = realFetch; });

function makeEnv(extra) {
  return Object.assign({
    DB: new ConnectorDB(),
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: API_KEY,
    ALLOWED_EMAIL: OWNER_EMAIL,
    OFFICE_CONNECTOR_OWNER_USER_ID: OWNER_ID,
    OFFICE_CONNECTOR_ENCRYPTION_KEY_V1: ENC_KEY,
    OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION: '1',
    OFFICE_APPROVAL_SIGNING_SECRET: SIGNING_SECRET,
    TELEGRAM_BOT_TOKEN: '123456:telegram-placeholder-token',
    OFFICE_TELEGRAM_BOT_USER_ID: '123456',
    GOOGLE_CLIENT_ID: 'google-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'google-client-secret-placeholder',
    OFFICE_APP_URL: 'https://mdm1.org/office/'
  }, extra || {});
}

function call(env, body, opts) {
  const o = opts || {};
  const headers = { 'content-type': 'application/json' };
  headers.apikey = o.apikey || API_KEY;
  headers['x-office-jwt'] = 'Bearer ' + (o.token || 'owner-token');
  return worker.fetch(new Request('https://office-relay.example/', {
    method: 'POST', headers, body: JSON.stringify(body || {})
  }), env);
}
function get(env, url) {
  return worker.fetch(new Request(url, { method: 'GET' }), env);
}
async function json(res) { return JSON.parse(await res.text()); }

test('connector and MCP actions are owner-only', async () => {
  const env = makeEnv();
  for (const body of [
    { action: 'connector_accounts' },
    { action: 'connector_google_start' },
    { action: 'connector_github_connect', token: 'github_pat_valid_token_1234567890' },
    { action: 'mcp_servers_list' }
  ]) {
    const res = await call(env, body, { token: 'other-token' });
    assert.equal(res.status, 403, body.action);
  }
});

test('connectors fail closed when provider credentials are not configured', async () => {
  const env = makeEnv({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', TELEGRAM_BOT_TOKEN: '', META_APP_ID: '' });
  assert.equal((await call(env, { action: 'connector_google_start' })).status, 503);
  assert.equal((await call(env, { action: 'connector_oauth_start' })).status, 503);
  assert.equal((await call(env, { action: 'connector_telegram_link', chatId: '-1001234567890' })).status, 503);
  const noApproval = await call(env, { action: 'connector_issue_approval_receipt', provider: 'telegram', accountId: '-1001234567890', text: 'hi', intentId: 'i1' });
  assert.equal(noApproval.status, 403);
  const badToken = await call(env, { action: 'connector_github_connect', token: 'github_pat_invalid_token_1234567890' });
  assert.equal(badToken.status, 400);
  const accounts = await json(await call(env, { action: 'connector_accounts' }));
  assert.deepEqual(accounts.accounts, []);
});

test('Google OAuth start + callback stores encrypted tokens and unlocks read-only API calls', async () => {
  const env = makeEnv();
  const start = await json(await call(env, { action: 'connector_google_start' }));
  assert.equal(start.ok, true);
  const authorize = new URL(start.authorizeUrl);
  assert.equal(authorize.origin + authorize.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(authorize.searchParams.get('client_id'), 'google-client-id.apps.googleusercontent.com');
  assert.equal(authorize.searchParams.get('redirect_uri'), 'https://office-relay.example/oauth/google/callback');
  assert.equal(authorize.searchParams.get('access_type'), 'offline');
  assert.match(authorize.searchParams.get('scope'), /spreadsheets\.readonly/);
  assert.match(authorize.searchParams.get('scope'), /calendar\.readonly/);
  assert.match(authorize.searchParams.get('scope'), /gmail\.readonly/);
  const state = authorize.searchParams.get('state');
  assert.ok(state && state.length > 30);

  const callback = await get(env, 'https://office-relay.example/oauth/google/callback?code=auth-code-1&state=' + encodeURIComponent(state));
  assert.equal(callback.status, 303);
  assert.match(callback.headers.get('location'), /^https:\/\/mdm1\.org\/office\/\?connector=google&connected=3$/);

  const replay = await get(env, 'https://office-relay.example/oauth/google/callback?code=auth-code-1&state=' + encodeURIComponent(state));
  assert.equal(replay.status, 400);

  const accounts = await json(await call(env, { action: 'connector_accounts' }));
  assert.deepEqual(accounts.accounts.map((a) => a.provider).sort(), ['gmail', 'google-calendar', 'google-sheets']);
  assert.equal(accounts.accounts.every((a) => a.status === 'connected'), true);
  for (const row of env.DB.accounts.values()) {
    assert.equal(JSON.stringify(row).includes('google-access-1'), false, 'access token must be encrypted at rest');
    assert.equal(JSON.stringify(row).includes('google-refresh-1'), false, 'refresh token must be encrypted at rest');
  }

  // expires_in was 1s, so the first API call must refresh the access token.
  const events = await json(await call(env, { action: 'connector_google_api', provider: 'google-calendar', op: 'events', params: { maxResults: 5 } }));
  assert.equal(events.ok, true);
  assert.equal(events.untrusted, true);
  assert.equal(events.data.items[0].summary, 'Standup');

  const sheetsBad = await call(env, { action: 'connector_google_api', provider: 'google-sheets', op: 'values', params: { spreadsheetId: '../etc' } });
  assert.equal(sheetsBad.status, 400);
  const unsupported = await call(env, { action: 'connector_google_api', provider: 'gmail', op: 'send' });
  assert.equal(unsupported.status, 400);
});

test('GitHub token is verified, stored encrypted and used only server-side', async () => {
  const env = makeEnv();
  const token = 'github_pat_valid_token_1234567890';
  const connected = await json(await call(env, { action: 'connector_github_connect', token }));
  assert.equal(connected.ok, true);
  assert.equal(connected.name, 'md1god');
  assert.equal(JSON.stringify(connected).includes(token), false);
  const row = env.DB.accounts.get(OWNER_ID + '|github|991');
  assert.ok(row);
  assert.equal(row.encrypted_token.includes(token), false);

  const repos = await json(await call(env, { action: 'connector_github_api', op: 'repos' }));
  assert.equal(repos.ok, true);
  assert.equal(repos.data[0].full_name, 'md1god/MDM1.org');
  const badPath = await call(env, { action: 'connector_github_api', op: 'contents', params: { owner: 'md1god', repo: 'MDM1.org', path: '../secret' } });
  assert.equal(badPath.status, 400);
  const badName = await call(env, { action: 'connector_github_api', op: 'pulls', params: { owner: 'bad owner', repo: 'x' } });
  assert.equal(badName.status, 400);
});

test('Telegram link, signed approval receipt, one-time send and replay protection', async () => {
  const env = makeEnv();
  const linked = await json(await call(env, { action: 'connector_telegram_link', chatId: '-1001234567890' }));
  assert.equal(linked.ok, true);
  assert.equal(linked.name, 'MDM1 Channel');

  const payload = { provider: 'telegram', accountId: '-1001234567890', text: 'Hello channel', intentId: 'intent-1', approved: true };
  const receipt = await json(await call(env, Object.assign({ action: 'connector_issue_approval_receipt' }, payload)));
  assert.equal(receipt.ok, true);
  assert.match(receipt.approvalReceipt, /^v1\./);

  const tampered = await call(env, Object.assign({ action: 'connector_send', approvalReceipt: receipt.approvalReceipt }, payload, { text: 'Changed text' }));
  assert.equal(tampered.status, 403);

  const sent = await json(await call(env, Object.assign({ action: 'connector_send', approvalReceipt: receipt.approvalReceipt }, payload)));
  assert.equal(sent.ok, true);
  assert.equal(sent.published, true);
  assert.equal(sent.providerResult.messageId, 42);
  assert.equal(env.DB.publications.get(OWNER_ID + '|intent-1').status, 'published');

  const replay = await call(env, Object.assign({ action: 'connector_send', approvalReceipt: receipt.approvalReceipt }, payload));
  assert.equal(replay.status, 409);
});

test('MCP gateway is allow-listed, https-only and requires approval for write tools', async () => {
  const env = makeEnv({ OFFICE_MCP_ALLOWLIST: JSON.stringify([
    { name: 'docs', url: 'https://mcp.example.com/', tokenEnv: 'OFFICE_MCP_TOKEN_DOCS' },
    { name: 'insecure', url: 'http://mcp.example.com/' },
    { name: 'local', url: 'https://127.0.0.1/' }
  ]), OFFICE_MCP_TOKEN_DOCS: 'mcp-token-placeholder' });
  const list = await json(await call(env, { action: 'mcp_servers_list' }));
  assert.equal(list.ok, true);
  assert.equal(list.configured, true);
  assert.deepEqual(list.servers.map((s) => s.name), ['docs']);
  assert.equal(list.servers[0].status, 'connected');
  assert.equal(list.servers[0].toolCount, 2);
  assert.equal(list.servers[0].tools.find((t) => t.name === 'get_status').readOnly, true);
  assert.equal(list.servers[0].tools.find((t) => t.name === 'send_email').readOnly, false);
  const leaked = JSON.stringify(list);
  assert.equal('url' in list.servers[0], false);
  assert.equal('tokenEnv' in list.servers[0], false);
  assert.equal(leaked.includes('OFFICE_MCP_TOKEN_DOCS'), false);

  const notAllowed = await call(env, { action: 'mcp_tools_list', server: 'local' });
  assert.equal(notAllowed.status, 403);

  const readCall = await json(await call(env, { action: 'mcp_tool_call', server: 'docs', tool: 'get_status', args: {} }));
  assert.equal(readCall.ok, true);
  assert.equal(readCall.readOnly, true);
  assert.equal(readCall.untrusted, true);

  const writeBlocked = await call(env, { action: 'mcp_tool_call', server: 'docs', tool: 'send_email', args: {} });
  assert.equal(writeBlocked.status, 403);
  assert.equal((await json(writeBlocked)).code, 'MCP_APPROVAL_REQUIRED');
  const writeForceBlocked = await call(env, { action: 'mcp_write_tool_call', server: 'docs', tool: 'get_status', args: {}, approved: false });
  assert.equal(writeForceBlocked.status, 403);
  const writeApproved = await json(await call(env, { action: 'mcp_tool_call', server: 'docs', tool: 'send_email', args: {}, approved: true }));
  assert.equal(writeApproved.ok, true);
  assert.equal(writeApproved.readOnly, false);
});

test('MCP gateway fails closed without an allow-list', async () => {
  const env = makeEnv({ OFFICE_MCP_ALLOWLIST: '' });
  const list = await json(await call(env, { action: 'mcp_servers_list' }));
  assert.equal(list.configured, false);
  assert.deepEqual(list.servers, []);
  const callRes = await call(env, { action: 'mcp_tools_list', server: 'docs' });
  assert.equal(callRes.status, 503);
  assert.equal((await json(callRes)).code, 'MCP_NO_ALLOWLIST');
});
