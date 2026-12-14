import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool, ALLOWED_REPOS } from '../src/tools.js';

const env = {
  GITHUB_TOKEN: 'TEST_GITHUB_TOKEN',
  SUPABASE_URL: 'https://sb.test',
  SUPABASE_SERVICE_ROLE_KEY: 'TEST_SUPABASE_KEY',
  TELEGRAM_BOT_TOKEN: 'TEST_TELEGRAM_TOKEN',
  TELEGRAM_OWNER_CHAT_ID: '12345'
};

function mockFetch(t, handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    return handler(String(url), init || {});
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

test('repo_status only reads allowed repos and reports failures', async (t) => {
  const calls = mockFetch(t, () => json({ workflow_runs: [
    { id: 11, name: 'Deploy', status: 'completed', conclusion: 'success', head_branch: 'main', created_at: '2026-12-14T00:00:00Z', html_url: 'https://github.com/x/1' },
    { id: 12, name: 'Tests', status: 'completed', conclusion: 'failure', head_branch: 'main', created_at: '2026-12-14T01:00:00Z', html_url: 'https://github.com/x/2' }
  ] }));
  const text = await callTool('repo_status', { repo: 'all' }, env);
  assert.match(text, /MDM1\.org/);
  assert.match(text, /FAILED: #12 Tests/);
  assert.equal(calls.length, ALLOWED_REPOS.length);
  for (const call of calls) assert.match(call.url, /^https:\/\/api\.github\.com\/repos\/md1god\/(MDM1\.org|MD1usd\.com|MD-automation)\/actions\/runs\?per_page=5$/);
  await assert.rejects(() => callTool('repo_status', { repo: 'evil/repo' }, env), /not allowed/);
});

test('failure_log reads the failed job log of one run', async (t) => {
  const calls = mockFetch(t, (url) => {
    if (url.includes('/actions/runs/99')) {
      if (url.includes('/jobs')) return json({ jobs: [{ id: 7, name: 'unit tests', conclusion: 'failure' }, { id: 8, name: 'lint', conclusion: 'success' }] });
      return json({ id: 99, name: 'CI', conclusion: 'failure', html_url: 'https://github.com/x/runs/99' });
    }
    if (url.includes('/actions/jobs/7/logs')) return new Response('line one\n\u001b[31mERROR boom\u001b[0m', { status: 200 });
    return new Response('not found', { status: 404 });
  });
  const text = await callTool('failure_log', { repo: 'MDM1.org', run_id: 99 }, env);
  assert.match(text, /Job: unit tests/);
  assert.match(text, /ERROR boom/);
  assert.doesNotMatch(text, /\u001b\[/);
  assert.equal(calls.filter((c) => c.url.includes('/actions/jobs/7/logs')).length, 1);
  await assert.rejects(() => callTool('failure_log', { repo: 'evil', run_id: 99 }, env), /not allowed/);
  await assert.rejects(() => callTool('failure_log', { repo: 'MDM1.org', run_id: 'abc' }, env), /numeric/);
});

test('run_autofix needs confirm and dispatches only the fixed workflow on main', async (t) => {
  const calls = mockFetch(t, () => new Response(null, { status: 204 }));
  await assert.rejects(() => callTool('run_autofix', {}, env), /confirm/);
  assert.equal(calls.length, 0);
  const text = await callTool('run_autofix', { confirm: true }, env);
  assert.match(text, /auto-fix-alerts\.yml/);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/api\.github\.com\/repos\/md1god\/MDM1\.org\/actions\/workflows\/auto-fix-alerts\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
});

test('list_tasks touches only agent_bridge and applies a strict status filter', async (t) => {
  const calls = mockFetch(t, () => json([{ id: 5, kind: 'post', status: 'draft', platform: 'x', created_by: 'gemini-manager', created_at: '2026-12-13T00:00:00Z', body: 'hello' }]));
  const text = await callTool('list_tasks', { status: 'draft', limit: 5 }, env);
  assert.match(text, /#5 \[post\/draft\]/);
  assert.match(calls[0].url, /^https:\/\/sb\.test\/rest\/v1\/agent_bridge\?/);
  assert.match(calls[0].url, /status=eq\.draft/);
  await assert.rejects(() => callTool('list_tasks', { status: 'x&select=*' }, env), /simple word/);
});

test('add_task inserts one pending task row with fixed fields only', async (t) => {
  const calls = mockFetch(t, () => json([{ id: 42 }]));
  const text = await callTool('add_task', { body: 'prepare a report', platform: 'telegram' }, env);
  assert.match(text, /id=42/);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/sb\.test\/rest\/v1\/agent_bridge$/);
  const row = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(row).sort(), ['body', 'created_at', 'created_by', 'kind', 'platform', 'status', 'updated_at']);
  assert.equal(row.kind, 'task');
  assert.equal(row.status, 'pending');
  assert.equal(row.created_by, 'mcp');
  await assert.rejects(() => callTool('add_task', { body: '' }, env), /1-2000/);
});

test('send_report messages only the configured owner chat and never echoes the token', async (t) => {
  const calls = mockFetch(t, () => json({ ok: true, result: { message_id: 77 } }));
  const text = await callTool('send_report', { text: 'daily report' }, env);
  assert.match(text, /message_id=77/);
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.chat_id, '12345');
  assert.equal(body.text, 'daily report');
  assert.doesNotMatch(text, /TEST_TELEGRAM_TOKEN/);
  await assert.rejects(() => callTool('send_report', { text: 'x' }, { ...env, TELEGRAM_OWNER_CHAT_ID: '' }), /Missing server secret/);
});

test('unknown tools are rejected', async () => {
  await assert.rejects(() => callTool('shell', { cmd: 'rm -rf /' }, env), /Unknown tool/);
});
