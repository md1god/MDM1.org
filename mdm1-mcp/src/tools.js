/* The first-version MCP tools. Every tool is owner-only (the /mcp endpoint
   requires an OAuth token issued after a GitHub login as the allowed user),
   and every tool is limited to the fixed resources below. No tool can merge,
   delete, publish, spend, or run arbitrary SQL. */

export const GITHUB_OWNER = 'md1god';
export const ALLOWED_REPOS = ['MDM1.org', 'MD1usd.com', 'MD-automation'];
const GITHUB_API = 'https://api.github.com';
const AUTOFIX_WORKFLOW = 'auto-fix-alerts.yml';
const AUTOFIX_REPO = 'MDM1.org';

export const TOOLS = [
  {
    name: 'repo_status',
    description: 'Latest GitHub Actions runs (and failures) for MDM1.org, MD1usd.com and MD-automation. Read-only.',
    inputSchema: {
      type: 'object',
      properties: { repo: { type: 'string', enum: [...ALLOWED_REPOS, 'all'], description: 'Repository name or all' } },
      additionalProperties: false
    }
  },
  {
    name: 'failure_log',
    description: 'Failed-step log of one GitHub Actions run in an allowed repository. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', enum: ALLOWED_REPOS },
        run_id: { type: 'integer', minimum: 1, description: 'Workflow run id from repo_status' }
      },
      required: ['repo', 'run_id'],
      additionalProperties: false
    }
  },
  {
    name: 'run_autofix',
    description: 'Trigger the auto-fix-alerts.yml workflow in MDM1.org on main. Requires confirm:true. It does not merge or deploy.',
    inputSchema: {
      type: 'object',
      properties: { confirm: { type: 'boolean', description: 'Must be true to trigger the workflow' } },
      required: ['confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'list_tasks',
    description: 'List recent rows from the agent_bridge table only (id, kind, status, platform, created_by, created_at, body preview).',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Optional exact status, e.g. draft / approved / running / done / failed' },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      additionalProperties: false
    }
  },
  {
    name: 'add_task',
    description: 'Insert one draft task row into agent_bridge only (status draft, needs owner approval). It does not execute the task.',
    inputSchema: {
      type: 'object',
      properties: {
        body: { type: 'string', minLength: 1, maxLength: 2000 },
        platform: { type: 'string', maxLength: 120 },
        scheduled_for: { type: 'string', description: 'Optional ISO-8601 timestamp' }
      },
      required: ['body'],
      additionalProperties: false
    }
  },
  {
    name: 'send_report',
    description: 'Send a plain-text report to the owner Telegram chat configured in Cloudflare secrets. No arbitrary chat id.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', minLength: 1, maxLength: 4000 } },
      required: ['text'],
      additionalProperties: false
    }
  }
];

function need(env, name) {
  const value = String((env && env[name]) || '').trim();
  if (!value) throw new Error('Missing server secret: ' + name);
  return value;
}

function ghHeaders(env, extra = {}) {
  return Object.assign({
    authorization: 'Bearer ' + need(env, 'GITHUB_TOKEN'),
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'mdm1-mcp'
  }, extra);
}

async function gh(env, path, init = {}) {
  const res = await fetch(GITHUB_API + path, Object.assign({}, init, { headers: ghHeaders(env, init.headers || {}) }));
  const text = await res.text();
  if (!res.ok) throw new Error('GitHub HTTP ' + res.status + ' (' + path.split('?')[0] + ')');
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

function assertRepo(repo) {
  const value = String(repo || '');
  if (!ALLOWED_REPOS.includes(value)) throw new Error('Repository not allowed: ' + value);
  return value;
}

const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '');

async function repoStatus(env, args) {
  const wanted = String(args.repo || 'all');
  if (wanted !== 'all' && !ALLOWED_REPOS.includes(wanted)) throw new Error('Repository not allowed: ' + wanted);
  const repos = wanted === 'all' ? ALLOWED_REPOS : [wanted];
  const lines = [];
  for (const repo of repos) {
    const data = await gh(env, '/repos/' + GITHUB_OWNER + '/' + repo + '/actions/runs?per_page=5');
    const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
    lines.push('## ' + repo);
    if (!runs.length) lines.push('- no workflow runs');
    for (const run of runs) {
      lines.push('- #' + run.id + ' ' + run.name + ' | ' + run.status + '/' + (run.conclusion || '-') +
        ' | branch ' + run.head_branch + ' | ' + run.created_at + ' | ' + run.html_url);
    }
    const failed = runs.filter((run) => ['failure', 'cancelled', 'timed_out', 'startup_failure'].includes(String(run.conclusion)));
    if (failed.length) lines.push('- FAILED: ' + failed.map((run) => '#' + run.id + ' ' + run.name).join(', '));
  }
  return lines.join('\n').slice(0, 12000);
}

async function failureLog(env, args) {
  const repo = assertRepo(args.repo);
  const runId = String(args.run_id == null ? '' : args.run_id);
  if (!/^\d{1,20}$/.test(runId)) throw new Error('run_id must be a numeric workflow run id');
  const run = await gh(env, '/repos/' + GITHUB_OWNER + '/' + repo + '/actions/runs/' + runId);
  const jobs = await gh(env, '/repos/' + GITHUB_OWNER + '/' + repo + '/actions/runs/' + runId + '/jobs?per_page=50');
  const bad = ((jobs && jobs.jobs) || []).filter((job) => job.conclusion && !['success', 'skipped'].includes(String(job.conclusion)));
  if (!bad.length) return 'Run #' + runId + ' (' + repo + ') conclusion=' + (run.conclusion || run.status) + '; no failed jobs.';
  const out = ['Run #' + runId + ' ' + (run.name || '') + ' -> ' + (run.conclusion || run.status) + ' ' + (run.html_url || '')];
  for (const job of bad.slice(0, 2)) {
    out.push('## Job: ' + job.name + ' (' + job.conclusion + ')');
    const res = await fetch(GITHUB_API + '/repos/' + GITHUB_OWNER + '/' + repo + '/actions/jobs/' + job.id + '/logs', { headers: ghHeaders(env) });
    if (!res.ok) { out.push('log unavailable: HTTP ' + res.status); continue; }
    out.push(stripAnsi(await res.text()).slice(-9000));
  }
  return out.join('\n').slice(0, 20000);
}

/* Cron-driven: starts the unattended night shift (a [hold]-only, no-secret workflow). */
export async function dispatchNightShift(env) {
  const res = await fetch(GITHUB_API + '/repos/' + GITHUB_OWNER + '/MDM1.org/actions/workflows/office-night-shift.yml/dispatches', {
    method: 'POST',
    headers: ghHeaders(env, { 'content-type': 'application/json' }),
    body: JSON.stringify({ ref: 'main', inputs: { role: Math.floor(new Date().getUTCHours() / 4) % 2 === 0 ? 'developer' : 'scout' } })
  });
  if (res.status !== 204) throw new Error('night shift dispatch failed: HTTP ' + res.status);
}

async function runAutofix(env, args) {
  if (args.confirm !== true) throw new Error('Pass confirm:true to trigger the auto-fix workflow.');
  const res = await fetch(GITHUB_API + '/repos/' + GITHUB_OWNER + '/' + AUTOFIX_REPO + '/actions/workflows/' + AUTOFIX_WORKFLOW + '/dispatches', {
    method: 'POST',
    headers: ghHeaders(env, { 'content-type': 'application/json' }),
    body: JSON.stringify({ ref: 'main' })
  });
  if (res.status !== 204) throw new Error('GitHub workflow dispatch failed: HTTP ' + res.status);
  return 'Triggered ' + AUTOFIX_WORKFLOW + ' on main in ' + AUTOFIX_REPO + '. This only starts a workflow run; it does not merge or deploy. Check repo_status for the result.';
}

/* Loop instead of /\/+$/, which backtracks polynomially on long runs of '/'. */
function trimSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

function supabaseConfig(env) {
  return {
    url: trimSlashes(need(env, 'SUPABASE_URL')),
    key: need(env, 'SUPABASE_SERVICE_ROLE_KEY')
  };
}

async function sb(env, path, init = {}) {
  const { url, key } = supabaseConfig(env);
  const res = await fetch(url + '/rest/v1/' + path, Object.assign({}, init, {
    headers: Object.assign({ apikey: key, authorization: 'Bearer ' + key, accept: 'application/json' }, init.headers || {})
  }));
  const text = await res.text();
  if (!res.ok) {
    let detail = '';
    try { const j = JSON.parse(text); detail = String(j.message || j.error || '').slice(0, 160); } catch { /* non-JSON error */ }
    throw new Error('Supabase HTTP ' + res.status + (detail ? ' (' + detail + ')' : ''));
  }
  return text ? JSON.parse(text) : null;
}

async function listTasks(env, args) {
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
  let path = 'agent_bridge?select=id,kind,status,platform,created_by,created_at,body&order=id.desc&limit=' + limit;
  if (args.status) {
    const status = String(args.status);
    if (!/^[a-z_]{1,30}$/i.test(status)) throw new Error('status must be a simple word');
    path += '&status=eq.' + encodeURIComponent(status);
  }
  const rows = await sb(env, path);
  if (!Array.isArray(rows) || !rows.length) return 'No agent_bridge rows.';
  return rows.map((row) => '#' + row.id + ' [' + row.kind + '/' + row.status + '] ' + (row.platform || '-') +
    ' by ' + (row.created_by || '-') + ' at ' + (row.created_at || '-') + ' :: ' +
    String(row.body || '').replace(/\s+/g, ' ').slice(0, 220)).join('\n');
}

async function addTask(env, args) {
  const body = String(args.body || '').trim();
  if (!body || body.length > 2000) throw new Error('body must be 1-2000 characters');
  const platform = args.platform == null ? null : String(args.platform).slice(0, 120);
  const scheduled = args.scheduled_for == null ? null : String(args.scheduled_for);
  if (scheduled && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(scheduled)) throw new Error('scheduled_for must be ISO-8601');
  const now = new Date().toISOString();
  /* draft, never approved/running: the tool must not create executable work. */
  const row = { kind: 'task', status: 'draft', body, platform, created_by: 'mcp', created_at: now, updated_at: now };
  if (scheduled) row.scheduled_for = scheduled;
  const inserted = await sb(env, 'agent_bridge', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify(row)
  });
  const id = Array.isArray(inserted) && inserted[0] ? inserted[0].id : '?';
  return 'Inserted agent_bridge task id=' + id + ' (status draft; it needs owner approval and is not executed by this tool).';
}

async function sendReport(env, args) {
  const text = String(args.text || '').trim();
  if (!text || text.length > 4000) throw new Error('text must be 1-4000 characters');
  const token = need(env, 'TELEGRAM_BOT_TOKEN');
  const chatId = need(env, 'TELEGRAM_OWNER_CHAT_ID');
  let res;
  try {
    res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true })
    });
  } catch {
    throw new Error('Telegram request failed (network). Token is never logged.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true) throw new Error('Telegram send failed: HTTP ' + res.status);
  return 'Report sent to the owner Telegram chat. message_id=' + (data.result && data.result.message_id);
}

export async function callTool(name, args, env) {
  const a = args && typeof args === 'object' ? args : {};
  switch (name) {
    case 'repo_status': return repoStatus(env, a);
    case 'failure_log': return failureLog(env, a);
    case 'run_autofix': return runAutofix(env, a);
    case 'list_tasks': return listTasks(env, a);
    case 'add_task': return addTask(env, a);
    case 'send_report': return sendReport(env, a);
    default: throw new Error('Unknown tool: ' + name);
  }
}
