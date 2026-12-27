/* ============================================================================
   MDM1 Office Relay — Cloudflare Worker replacement for the deleted
   Supabase Edge Function `office-relay` (removed 2026-12-06).
   ----------------------------------------------------------------------------
   Same browser contract as supabase/functions/office-relay/index.ts:
     POST JSON { action, ... } with headers
       apikey: <public Supabase publishable key>     (pinned to env)
       x-office-jwt: Bearer <Supabase access token>  (verified via /auth/v1/user)
   Only the allow-listed owner email may use protected actions. The encrypted
   state blob is stored opaquely; AES-GCM encryption happens in the browser.

   Storage: Cloudflare D1 (not KV). The state sync needs compare-and-swap on
   (user, version) — KV is eventually consistent and cannot guarantee that a
   stale expected version still conflicts, which would lose data silently.
   D1 gives atomic UPDATE ... WHERE version = ? semantics we rely on.

   Non-secret vars live in wrangler.toml. Credentials, when needed, are
   Worker secrets set with `wrangler secret put` (names only in README):
     OFFICE_AI_WORKER_SECRET, OFFICE_QUEUE_SECRET,
     TELEGRAM_BOT_TOKEN, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
     OFFICE_CONNECTOR_OWNER_USER_ID, OFFICE_CONNECTOR_ENCRYPTION_KEY(_V1..),
     OFFICE_APPROVAL_SIGNING_SECRET, META_APP_ID, META_APP_SECRET,
     OFFICE_META_REDIRECT_URI, OFFICE_TELEGRAM_BOT_USER_ID,
     GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, OFFICE_GOOGLE_REDIRECT_URI,
     OFFICE_MCP_ALLOWLIST, OFFICE_MCP_TOKEN_*
   ========================================================================== */

import { handleConnectorAction, handleConnectorCallback } from './connectors.js';
import { handleMcpAction } from './mcp.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BLOB_BYTES = 6 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_BLOB_BYTES + 512 * 1024;
const USER_KEYS_MESSAGE = 'User-provided keys only; connect your own key in the browser.';

function isAllowedOrigin(origin) {
  if (!origin) return true; /* non-browser callers (curl/worker): auth still required */
  return origin === 'https://mdm1.org' ||
    origin === 'https://www.mdm1.org' ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
  const allowed = origin && isAllowedOrigin(origin) ? origin : '';
  return {
    'Access-Control-Allow-Origin': allowed || 'https://mdm1.org',
    'Access-Control-Allow-Headers':
      'authorization, apikey, x-client-info, content-type, x-office-queue-secret, x-office-ai-worker-secret, x-office-jwt',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  };
}

function secretEquals(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function byteLength(text) {
  return new TextEncoder().encode(String(text || '')).length;
}

function acceptedPublicKeys(env) {
  const keys = new Set();
  for (const value of [env.SUPABASE_PUBLISHABLE_KEY, env.SUPABASE_ANON_KEY]) {
    if (value && String(value).trim()) keys.add(String(value).trim());
  }
  return [...keys];
}

function checkApiKey(request, env) {
  const expected = acceptedPublicKeys(env);
  if (!expected.length) return { ok: false, status: 503, error: 'publishable key not configured' };
  const supplied = request.headers.get('apikey') || '';
  if (!supplied) return { ok: false, status: 401, error: 'apikey required' };
  if (!expected.some((key) => secretEquals(supplied, key))) {
    return { ok: false, status: 401, error: 'invalid apikey' };
  }
  return { ok: true, key: supplied };
}

/* Verify the Supabase access token with Supabase Auth itself; never trust a
   user id or email supplied in the body. Accepts both `x-office-jwt`
   (secureRelay) and `Authorization` (office-auth legacy calls). */
/* Loop instead of /\/+$/, which backtracks polynomially on long runs of '/'. */
function trimSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

async function verifyUser(request, env, apikey) {
  const header = request.headers.get('x-office-jwt') || request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return { ok: false, status: 401, error: 'missing bearer token' };
  const supabaseUrl = trimSlashes(String(env.SUPABASE_URL || ''));
  if (!supabaseUrl) return { ok: false, status: 503, error: 'auth backend not configured' };
  let res;
  try {
    res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey, Authorization: `Bearer ${match[1].trim()}` }
    });
  } catch (_) {
    return { ok: false, status: 502, error: 'auth service unavailable' };
  }
  if (!res.ok) return { ok: false, status: 401, error: 'invalid or expired token' };
  let j = {};
  try { j = await res.json(); } catch (_) { return { ok: false, status: 401, error: 'invalid auth response' }; }
  const meta = (j && j.app_metadata) || {};
  const providers = Array.isArray(meta.providers) ? meta.providers : [];
  if (meta.provider !== 'google' && providers.indexOf('google') === -1) {
    return { ok: false, status: 403, error: 'Google sign-in required' };
  }
  if (!(j.email_confirmed_at || j.confirmed_at)) {
    return { ok: false, status: 403, error: 'verified Google email required' };
  }
  const email = String(j.email || '').trim().toLowerCase();
  if (!email) return { ok: false, status: 403, error: 'Google email required' };
  const id = String(j.sub || j.id || '');
  if (!UUID_RE.test(id)) return { ok: false, status: 401, error: 'invalid user subject' };
  const allowedEmails = String(env.ALLOWED_EMAILS || env.ALLOWED_EMAIL || '')
    .split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  // Any verified Google account gets an isolated user_id workspace. One or
  // more explicitly allow-listed owner identities may perform privileged side effects.
  return { ok: true, user: { id, email, isOwner: allowedEmails.includes(email) } };
}

/* Port of the old relay sanitizers: summaries shown elsewhere must never
   carry keys, tokens, emails or other sensitive fields through. */
const SENSITIVE_KEY = /(pass|secret|token|key|credential|auth|otp|code|pin|email|phone|mobile|address|private|session|cookie|signature|jwk|mnemonic|wallet)/i;
const SENSITIVE_VALUE = /(sk-|gsk_|ghp_|bearer\s|BEGIN .*PRIVATE KEY|^\d{6}$)/i;
function sanitizeSummary(input, depth = 0) {
  if (input == null || depth > 3) return null;
  if (typeof input === 'string') {
    const s = input.slice(0, 500);
    return SENSITIVE_VALUE.test(s) ? null : s;
  }
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  if (typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    return input.slice(0, 50).map((v) => sanitizeSummary(v, depth + 1)).filter((v) => v !== null);
  }
  if (typeof input !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(input).slice(0, 40)) {
    if (SENSITIVE_KEY.test(k)) continue;
    const safe = sanitizeSummary(v, depth + 1);
    if (safe !== null) out[k.slice(0, 60)] = safe;
  }
  return out;
}

function sanitizeAiTaskResult(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const redact = (value) => value
    .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bgsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~-]{16,}/gi, 'Bearer [REDACTED]');
  const text = redact(String(source.text || '').slice(0, 12000));
  const error = redact(String(source.error || '').slice(0, 900));
  return {
    taskStatus: source.taskStatus === 'needs_review' && text ? 'needs_review' : 'failed',
    provider: String(source.provider || '').slice(0, 60),
    model: String(source.model || '').slice(0, 160),
    text,
    error,
    completedAt: String(source.completedAt || '').slice(0, 50),
    note: redact(String(source.note || '').slice(0, 500))
  };
}

function parseJsonColumn(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

function nowIso() { return new Date().toISOString(); }

/* ── encrypted state (per user, optimistic-concurrency CAS) ──────────────── */

async function handleStateGet(send, body, env, user) {
  const since = Number(body && body.since);
  const meta = await env.DB.prepare(
    'SELECT version, updated_at FROM office_user_state WHERE user_id = ?'
  ).bind(user.id).first();
  const version = meta ? Number(meta.version || 0) : 0;
  if (!meta || (Number.isFinite(since) && version <= since)) {
    return send({ ok: true, blob: '', version, updated_at: meta ? (meta.updated_at || null) : null, unchanged: Boolean(meta) });
  }
  const row = await env.DB.prepare(
    'SELECT blob, version, updated_at FROM office_user_state WHERE user_id = ?'
  ).bind(user.id).first();
  return send({
    ok: true,
    blob: row ? String(row.blob || '') : '',
    version: row ? Number(row.version || 0) : 0,
    updated_at: row ? (row.updated_at || null) : null
  });
}

async function handleStatePut(send, body, env, user) {
  const blob = String(body.blob ?? '');
  const expected = Number(body.expected);
  if (blob && byteLength(blob) > MAX_BLOB_BYTES) {
    return send({ ok: false, error: 'blob too large' }, 413);
  }
  if (!blob || !Number.isInteger(expected) || expected < 0) {
    return send({ ok: false, error: 'blob and non-negative integer expected are required' }, 400);
  }
  const current = await env.DB.prepare(
    'SELECT version, blob FROM office_user_state WHERE user_id = ?'
  ).bind(user.id).first();
  const currentVersion = current ? Number(current.version || 0) : 0;
  if (current && currentVersion !== expected) {
    return send({ ok: true, version: currentVersion, conflict: true, blob: String(current.blob || '') });
  }
  if (!current) {
    if (expected !== 0) {
      return send({ ok: true, version: 0, conflict: true, blob: '' });
    }
    await env.DB.prepare(
      'INSERT INTO office_user_state (user_id, version, blob, updated_at) VALUES (?, 1, ?, ?)'
    ).bind(user.id, blob, nowIso()).run();
    return send({ ok: true, version: 1, conflict: false, blob: '' });
  }
  const updated = await env.DB.prepare(
    'UPDATE office_user_state SET blob = ?, version = version + 1, updated_at = ? WHERE user_id = ? AND version = ?'
  ).bind(blob, nowIso(), user.id, expected).run();
  const changes = updated && updated.meta ? Number(updated.meta.changes || 0) : 0;
  if (changes !== 1) {
    const latest = await env.DB.prepare(
      'SELECT version, blob FROM office_user_state WHERE user_id = ?'
    ).bind(user.id).first();
    return send({
      ok: true,
      version: latest ? Number(latest.version || 0) : 0,
      conflict: true,
      blob: latest ? String(latest.blob || '') : ''
    });
  }
  return send({ ok: true, version: expected + 1, conflict: false, blob: '' });
}

/* ── deterministic office task queue ─────────────────────────────────────── */

async function handleQueueAdd(send, body, env, user) {
  const payload = body.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return send({ ok: false, error: 'payload object required' }, 400);
  }
  if (JSON.stringify(payload).length > 20000) return send({ ok: false, error: 'payload too large' }, 400);
  if (String(payload.action || '') === 'notify' && !user.isOwner) {
    return send({ ok: false, error: 'owner approval required for external notifications' }, 403);
  }
  let runAfter = new Date();
  if (body.runAfter) {
    runAfter = new Date(body.runAfter);
    if (Number.isNaN(runAfter.getTime())) return send({ ok: false, error: 'invalid runAfter' }, 400);
    runAfter = new Date(Math.min(runAfter.getTime(), Date.now() + 365 * 86400000));
  }
  const kind = String(body.kind || 'generic').slice(0, 60) || 'generic';
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.prepare(
    'INSERT INTO office_task_queue (id, user_id, kind, payload, status, run_after, attempts, result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, kind, JSON.stringify(payload), 'pending', runAfter.toISOString(), 0, null, at, at).run();
  return send({ ok: true, id, status: 'pending', run_after: runAfter.toISOString() });
}

function queueRow(row) {
  return {
    id: row.id, kind: row.kind, payload: parseJsonColumn(row.payload, {}),
    status: row.status, run_after: row.run_after, attempts: Number(row.attempts || 0),
    result: parseJsonColumn(row.result, null), created_at: row.created_at, updated_at: row.updated_at
  };
}

async function handleQueueList(send, env, user) {
  const { results } = await env.DB.prepare(
    'SELECT id, kind, payload, status, run_after, attempts, result, created_at, updated_at FROM office_task_queue WHERE user_id = ? ORDER BY created_at DESC LIMIT 200'
  ).bind(user.id).all();
  return send({ ok: true, tasks: (results || []).map(queueRow) });
}

async function handleQueueComplete(send, body, env, user) {
  const id = String(body.id || '');
  if (!UUID_RE.test(id)) return send({ ok: false, error: 'invalid task id' }, 400);
  let result = { action: 'client_complete', ok: true };
  if (body.result && typeof body.result === 'object') {
    result = sanitizeSummary(body.result) || result;
  }
  const out = await env.DB.prepare(
    "UPDATE office_task_queue SET status = 'done', result = ?, updated_at = ? WHERE id = ? AND user_id = ?"
  ).bind(JSON.stringify(result), nowIso(), id, user.id).run();
  const changes = out && out.meta ? Number(out.meta.changes || 0) : 0;
  if (changes !== 1) return send({ ok: false, error: 'task not found for this user' }, 404);
  return send({ ok: true, id, status: 'done' });
}

/* ── messaging delivery (secrets stay server-side; nothing is persisted) ── */

async function deliverNotification(payload, env) {
  const channel = payload.channel === 'whatsapp' ? 'whatsapp' : 'telegram';
  const text = String(payload.text || payload.message || '').slice(0, 4000) || 'MDM1 office notification';
  const out = { ok: false, channel, telegram: { ok: false, skipped: true }, whatsapp: { ok: false, skipped: true } };
  if (channel === 'telegram') {
    const token = String(env.TELEGRAM_BOT_TOKEN || '');
    const chatId = String(payload.chatId || env.OFFICE_TELEGRAM_CHAT_ID || '').replace(/\D/g, '');
    if (!token || !chatId) {
      out.telegram = { ok: false, skipped: true, reason: !token ? 'no bot token configured on relay' : 'no chat id' };
      out.error = out.telegram.reason;
      return out;
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: Number(chatId), text, disable_web_page_preview: true })
      });
      out.telegram = { ok: res.ok, status: res.status, skipped: false };
      out.ok = res.ok;
      if (!res.ok) out.error = 'telegram delivery failed';
    } catch (_) {
      out.telegram = { ok: false, skipped: false, status: 0 };
      out.error = 'telegram delivery failed';
    }
    return out;
  }
  const token = String(env.WHATSAPP_ACCESS_TOKEN || '');
  const phoneId = String(env.WHATSAPP_PHONE_NUMBER_ID || '');
  const to = String(payload.to || env.OFFICE_WHATSAPP_TO || '').replace(/\D/g, '').slice(0, 15);
  if (!token || !phoneId || !to) {
    out.whatsapp = { ok: false, skipped: true, reason: !token || !phoneId ? 'no whatsapp credentials configured on relay' : 'no recipient' };
    out.error = out.whatsapp.reason;
    return out;
  }
  const version = String(env.WHATSAPP_API_VERSION || 'v21.0');
  try {
    const res = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneId)}/messages`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp', to, type: 'text', text: { body: text.slice(0, 4096), preview_url: false }
        })
      }
    );
    out.whatsapp = { ok: res.ok, status: res.status, skipped: false };
    out.ok = res.ok;
    if (!res.ok) out.error = 'whatsapp delivery failed';
  } catch (_) {
    out.whatsapp = { ok: false, skipped: false, status: 0 };
    out.error = 'whatsapp delivery failed';
  }
  return out;
}

async function handleQueueRun(send, env, suppliedSecret) {
  if (!String(env.OFFICE_QUEUE_SECRET || '')) return send({ ok: false, error: 'queue secret not configured' }, 503);
  if (!secretEquals(suppliedSecret, env.OFFICE_QUEUE_SECRET)) return send({ ok: false, error: 'invalid queue secret' }, 401);
  const { results } = await env.DB.prepare(
    "SELECT id, kind, payload, status, run_after, attempts, result, created_at, updated_at FROM office_task_queue WHERE status = 'pending' AND (run_after IS NULL OR run_after <= ?) ORDER BY created_at ASC LIMIT 25"
  ).bind(nowIso()).all();
  const counts = { claimed: (results || []).length, done: 0, failed: 0, archived: 0, unknown: 0 };
  const outRows = [];
  for (const task of results || []) {
    const payload = parseJsonColumn(task.payload, {});
    const action = String(payload.action || '');
    let status = 'failed';
    let result = { action, ok: false, error: 'unknown deterministic action (supported: mark_done, notify, archive)' };
    try {
      if (action === 'mark_done') {
        status = 'done';
        result = { action, ok: true, note: 'marked done by queue runner' };
      } else if (action === 'archive') {
        status = 'archived';
        result = { action, ok: true, note: 'archived by queue runner' };
      } else if (action === 'notify') {
        // Scheduled queue execution must never send a message without an
        // explicit owner approval recorded on the queued payload.
        if (payload.approved !== true) {
          status = 'failed';
          result = { action, ok: false, error: 'explicit owner approval required; notification was not sent' };
        } else {
          const delivery = await deliverNotification(payload, env);
          status = delivery.ok ? 'done' : 'failed';
          result = { action, ok: delivery.ok, channel: delivery.channel, error: delivery.error || null };
        }
      } else {
        counts.unknown++;
      }
    } catch (_) {
      status = 'failed';
      result = { action, ok: false, error: 'queue action failed' };
    }
    if (status === 'done') counts.done++;
    else if (status === 'archived') counts.archived++;
    else counts.failed++;
    const fin = await env.DB.prepare(
      "UPDATE office_task_queue SET status = ?, result = ?, attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(status, JSON.stringify(result), nowIso(), task.id).run();
    const finished = Boolean(fin && fin.meta && Number(fin.meta.changes || 0) === 1);
    outRows.push({ id: task.id, status, action, ok: status !== 'failed', finished });
  }
  return send({ ok: true, action: 'queue_run', ...counts, results: outRows });
}

/* ── AI task queue (browser enqueue/list; GitHub worker claim/finish) ────── */

function aiRow(row) {
  return {
    id: row.id, task_ref: row.task_ref, agent_id: row.agent_id, title: row.title,
    description: row.description || '', status: row.status, attempts: Number(row.attempts || 0),
    result: parseJsonColumn(row.result, null), created_at: row.created_at, updated_at: row.updated_at
  };
}

async function handleAiTaskAdd(send, body, env, user) {
  const taskRef = String(body.taskRef || '').slice(0, 80);
  const agentId = String(body.agentId || '').slice(0, 80);
  const title = String(body.title || '').trim().slice(0, 180);
  const description = String(body.description || '').trim().slice(0, 6000);
  if (!taskRef || !agentId || !title) return send({ ok: false, error: 'taskRef, agentId and title are required' }, 400);
  const existing = await env.DB.prepare(
    'SELECT id, task_ref, status, created_at FROM office_ai_task_queue WHERE user_id = ? AND task_ref = ? LIMIT 1'
  ).bind(user.id, taskRef).first();
  if (existing) {
    return send({ ok: true, id: existing.id, taskRef, status: existing.status || 'pending', createdAt: existing.created_at, deduplicated: true });
  }
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.prepare(
    'INSERT OR IGNORE INTO office_ai_task_queue (id, user_id, task_ref, agent_id, title, description, status, attempts, result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, taskRef, agentId, title, description, 'pending', 0, null, at, at).run();
  const row = await env.DB.prepare(
    'SELECT id, task_ref, status, created_at FROM office_ai_task_queue WHERE user_id = ? AND task_ref = ? LIMIT 1'
  ).bind(user.id, taskRef).first();
  if (!row) return send({ ok: false, error: 'AI task enqueue failed' }, 502);
  return send({ ok: true, id: row.id, taskRef, status: row.status || 'pending', createdAt: row.created_at, deduplicated: row.id !== id });
}

async function handleAiTaskList(send, env, user) {
  const { results } = await env.DB.prepare(
    'SELECT id, task_ref, agent_id, title, description, status, attempts, result, created_at, updated_at FROM office_ai_task_queue WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
  ).bind(user.id).all();
  return send({ ok: true, tasks: (results || []).map(aiRow) });
}

function checkWorkerSecret(send, env, supplied) {
  if (!String(env.OFFICE_AI_WORKER_SECRET || '')) {
    return send({ ok: false, error: 'AI worker secret not configured' }, 503);
  }
  if (!secretEquals(supplied, env.OFFICE_AI_WORKER_SECRET)) {
    return send({ ok: false, error: 'invalid AI worker secret' }, 401);
  }
  return null;
}

async function handleQueueAiUsers(send, body, env, supplied) {
  const denied = checkWorkerSecret(send, env, supplied);
  if (denied) return denied;
  // Recover interrupted leases across all isolated accounts before listing work.
  const now = nowIso();
  const staleBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const recoveredOut = await env.DB.prepare(
    "UPDATE office_ai_task_queue SET status = 'pending', result = NULL, updated_at = ? WHERE status = 'running' AND updated_at < ? AND attempts < 3"
  ).bind(now, staleBefore).run();
  const exhaustedOut = await env.DB.prepare(
    "UPDATE office_ai_task_queue SET status = 'failed', result = ?, updated_at = ? WHERE status = 'running' AND updated_at < ? AND attempts >= 3"
  ).bind(JSON.stringify({
    taskStatus: 'failed',
    text: 'The worker stopped before finishing this task and the automatic retry limit was reached.'
  }), now, staleBefore).run();
  const recovered = recoveredOut && recoveredOut.meta ? Number(recoveredOut.meta.changes || 0) : 0;
  const exhausted = exhaustedOut && exhaustedOut.meta ? Number(exhaustedOut.meta.changes || 0) : 0;
  const limit = Math.max(1, Math.min(Number(body.limit) || 50, 100));
  const { results } = await env.DB.prepare(
    "SELECT user_id, MIN(created_at) AS first_created FROM office_ai_task_queue WHERE status = 'pending' GROUP BY user_id ORDER BY first_created ASC LIMIT ?"
  ).bind(limit).all();
  const users = (results || []).map((row) => String(row.user_id || '')).filter((id) => UUID_RE.test(id));
  return send({ ok: true, users, recovered, exhausted });
}

async function handleQueueAiClaim(send, body, env, supplied) {
  const denied = checkWorkerSecret(send, env, supplied);
  if (denied) return denied;
  // The worker secret is server-only; userId selects an isolated account queue.
  // ownerId remains accepted for one compatibility window with older runners.
  const userId = String(body.userId || body.ownerId || '');
  if (!UUID_RE.test(userId)) return send({ ok: false, error: 'valid user id required' }, 400);
  // A worker run is capped at 15 minutes. Reclaim only leases older than
  // 30 minutes so an interrupted runner cannot strand tasks in "running".
  const now = nowIso();
  const staleBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const recoveredOut = await env.DB.prepare(
    "UPDATE office_ai_task_queue SET status = 'pending', result = NULL, updated_at = ? WHERE user_id = ? AND status = 'running' AND updated_at < ? AND attempts < 3"
  ).bind(now, userId, staleBefore).run();
  const exhaustedOut = await env.DB.prepare(
    "UPDATE office_ai_task_queue SET status = 'failed', result = ?, updated_at = ? WHERE user_id = ? AND status = 'running' AND updated_at < ? AND attempts >= 3"
  ).bind(JSON.stringify({
    taskStatus: 'failed',
    text: 'The worker stopped before finishing this task and the automatic retry limit was reached.'
  }), now, userId, staleBefore).run();
  const recovered = recoveredOut && recoveredOut.meta ? Number(recoveredOut.meta.changes || 0) : 0;
  const exhausted = exhaustedOut && exhaustedOut.meta ? Number(exhaustedOut.meta.changes || 0) : 0;
  const limit = Math.max(1, Math.min(Number(body.limit) || 3, 5));
  const { results } = await env.DB.prepare(
    "SELECT id, task_ref, agent_id, title, description, status, attempts, result, created_at, updated_at FROM office_ai_task_queue WHERE user_id = ? AND status = 'pending' ORDER BY created_at ASC LIMIT ?"
  ).bind(userId, limit).all();
  const tasks = [];
  for (const row of results || []) {
    const out = await env.DB.prepare(
      "UPDATE office_ai_task_queue SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'"
    ).bind(nowIso(), row.id, userId).run();
    if (out && out.meta && Number(out.meta.changes || 0) === 1) {
      tasks.push(aiRow({ ...row, status: 'running', attempts: Number(row.attempts || 0) + 1 }));
    }
  }
  return send({ ok: true, action: 'queue_ai_claim', userId, recovered, exhausted, tasks });
}

async function handleQueueAiFinish(send, body, env, supplied) {
  const denied = checkWorkerSecret(send, env, supplied);
  if (denied) return denied;
  const id = String(body.id || '');
  const userId = String(body.userId || body.ownerId || '');
  const status = String(body.status || '');
  if (!UUID_RE.test(id) || !UUID_RE.test(userId)) {
    return send({ ok: false, error: 'task id and valid user id are required' }, 400);
  }
  if (['done', 'failed', 'pending'].indexOf(status) === -1) {
    return send({ ok: false, error: 'status must be done, failed, or pending' }, 400);
  }
  const safe = sanitizeAiTaskResult(body.result || {});
  if (status === 'done' && safe.taskStatus !== 'needs_review') {
    return send({ ok: false, error: 'successful AI result must contain reviewable text' }, 400);
  }
  const out = await env.DB.prepare(
    "UPDATE office_ai_task_queue SET status = ?, result = ?, updated_at = ? WHERE id = ? AND user_id = ? AND status = 'running'"
  ).bind(status, JSON.stringify(safe), nowIso(), id, userId).run();
  const changes = out && out.meta ? Number(out.meta.changes || 0) : 0;
  if (changes !== 1) return send({ ok: false, error: 'task not found, not owned, or not running' }, 404);
  return send({ ok: true, action: 'queue_ai_finish', id, userId, status });
}

/* ── daily model quota counters ──────────────────────────────────────────── */

function quotaDay() {
  return new Date().toISOString().slice(0, 10);
}
function quotaLimit(env, provider) {
  const raw = provider === 'groq' ? env.GROQ_DAILY_LIMIT : env.OPENROUTER_DAILY_LIMIT;
  const n = Number(raw || 200);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 200;
}
async function quotaUsed(env, userId, provider, day) {
  const row = await env.DB.prepare(
    'SELECT used FROM office_quota WHERE user_id = ? AND provider = ? AND quota_day = ?'
  ).bind(userId, provider, day).first();
  return row ? Number(row.used || 0) : 0;
}
async function quotaSet(env, userId, provider, day, used) {
  await env.DB.prepare(
    'INSERT INTO office_quota (user_id, provider, quota_day, used) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, provider, quota_day) DO UPDATE SET used = excluded.used'
  ).bind(userId, provider, day, used).run();
}
async function handleQuotaReserve(send, body, env, user) {
  const provider = String(body.provider || '');
  if (provider !== 'groq' && provider !== 'openrouter') return send({ ok: false, error: 'provider must be groq or openrouter' }, 400);
  const cost = Number(body.cost ?? 0);
  if (!Number.isFinite(cost) || cost < 0 || cost > 1000) return send({ ok: false, error: 'invalid cost' }, 400);
  const day = quotaDay();
  const limit = quotaLimit(env, provider);
  const used = await quotaUsed(env, user.id, provider, day);
  if (used >= limit) return send({ ok: true, allowed: false, used, limit, day });
  const next = used + cost;
  await quotaSet(env, user.id, provider, day, next);
  return send({ ok: true, allowed: true, used: next, limit, day });
}
async function handleQuotaRelease(send, body, env, user) {
  const provider = String(body.provider || '');
  if (provider !== 'groq' && provider !== 'openrouter') return send({ ok: false, error: 'provider must be groq or openrouter' }, 400);
  const cost = Number(body.cost ?? 0);
  if (!Number.isFinite(cost) || cost < 0 || cost > 1000) return send({ ok: false, error: 'invalid cost' }, 400);
  const day = quotaDay();
  const used = await quotaUsed(env, user.id, provider, day);
  const next = Math.max(0, used - cost);
  await quotaSet(env, user.id, provider, day, next);
  return send({ ok: true, allowed: true, used: next, limit: quotaLimit(env, provider), day });
}

/* ── router ──────────────────────────────────────────────────────────────── */

const NOT_PORTED = new Set([
  'portal_create', 'portal_get', 'stripe_checkout', 'payment_link_create', 'payment_events_get',
  'stripe_transactions'
]);

const CONNECTOR_ACTIONS = new Set([
  'connector_accounts', 'connector_oauth_start', 'connector_google_start',
  'connector_telegram_link', 'connector_issue_approval_receipt', 'connector_send',
  'connector_google_api', 'connector_github_connect', 'connector_github_api'
]);

const MCP_ACTIONS = new Set([
  'mcp_servers_list', 'mcp_tools_list', 'mcp_tool_call', 'mcp_write_tool_call'
]);

const STACK_FRAME_START = /(?:^|[\r\n])[ \t]*(?:at\b[^\r\n]*:\d+:\d+|[^\s@]*@[^\s@]+:\d+:\d+)|[\r\n][ \t]*at\b/;

function stripStackFrames(value) {
  if (typeof value !== 'string') return value;
  const firstFrame = value.search(STACK_FRAME_START);
  const text = firstFrame < 0 ? value : value.slice(0, firstFrame);
  return text.trim().slice(0, 300);
}

function sanitizeResponseBody(value, depth = 0) {
  if (typeof value === 'string') return stripStackFrames(value);
  if (!value || typeof value !== 'object') return value;
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.map((item) => sanitizeResponseBody(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (/stack/i.test(key)) continue;
    out[key] = sanitizeResponseBody(item, depth + 1);
  }
  return out;
}

function sanitizeResponseValue(key, value) {
  if (/stack/i.test(key)) return undefined;
  return typeof value === 'string' ? stripStackFrames(value) : value;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const send = (data, status = 200) => {
      const headers = { ...corsHeaders(origin), 'content-type': 'application/json' };
      if (origin && !isAllowedOrigin(origin)) delete headers['Access-Control-Allow-Origin'];
      const safe = sanitizeResponseBody(data);
      return new Response(JSON.stringify(safe, sanitizeResponseValue), { status, headers });
    };

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return send({ ok: true, service: 'office-relay' });
    }
    if (request.method === 'GET' && (url.pathname === '/oauth/meta/callback' || url.pathname === '/oauth/google/callback')) {
      return await handleConnectorCallback(request, env, url);
    }
    if (origin && !isAllowedOrigin(origin)) {
      return send({ ok: false, error: 'origin not allowed' }, 403);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'POST') return send({ ok: false, error: 'POST required' }, 405);

    const text = await request.text();
    if (byteLength(text) > MAX_BODY_BYTES) return send({ ok: false, error: 'request too large' }, 413);
    let body;
    try { body = JSON.parse(text); } catch (_) { return send({ ok: false, error: 'invalid json' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return send({ ok: false, error: 'invalid json body' }, 400);
    }
    const action = String(body.action || 'message');

    /* Size-only sync telemetry (never blob contents, keys or tokens). */
    if (action === 'state_get' || action === 'state_put') {
      console.log(JSON.stringify({
        evt: 'office_sync_metrics', action, req_bytes: byteLength(text),
        blob_bytes: typeof body.blob === 'string' ? body.blob.length : 0
      }));
    }

    try {
      if (action === 'chat') {
        return send({ ok: false, error: USER_KEYS_MESSAGE, userKeysRequired: true }, 403);
      }
      if (action === 'models') {
        const api = checkApiKey(request, env);
        if (!api.ok) return send({ ok: false, error: api.error }, api.status);
        return send({
          ok: true, connected: false, models: [], free: [], providers: {},
          modelProviders: {}, defaultProvider: '', userKeysRequired: true,
          error: USER_KEYS_MESSAGE
        });
      }
      if (action === 'queue_run') {
        return await handleQueueRun(send, env, request.headers.get('x-office-queue-secret') || '');
      }
      if (action === 'queue_ai_users' || action === 'queue_ai_claim' || action === 'queue_ai_finish') {
        const supplied = request.headers.get('x-office-ai-worker-secret') || '';
        if (action === 'queue_ai_users') return await handleQueueAiUsers(send, body, env, supplied);
        return action === 'queue_ai_claim'
          ? await handleQueueAiClaim(send, body, env, supplied)
          : await handleQueueAiFinish(send, body, env, supplied);
      }

      const api = checkApiKey(request, env);
      if (!api.ok) return send({ ok: false, error: api.error }, api.status);
      const auth = await verifyUser(request, env, api.key);
      if (!auth.ok) return send({ ok: false, error: auth.error }, auth.status);
      const user = auth.user;

      switch (action) {
        case 'state_get': return await handleStateGet(send, body, env, user);
        case 'state_put': return await handleStatePut(send, body, env, user);
        case 'queue_add': return await handleQueueAdd(send, body, env, user);
        case 'queue_list': return await handleQueueList(send, env, user);
        case 'queue_complete': return await handleQueueComplete(send, body, env, user);
        case 'queue_ai_add': return await handleAiTaskAdd(send, body, env, user);
        case 'queue_ai_list': return await handleAiTaskList(send, env, user);
        case 'quota_reserve': return await handleQuotaReserve(send, body, env, user);
        case 'quota_release': return await handleQuotaRelease(send, body, env, user);
        case 'identity_get':
          return send({
            ok: true,
            identities: { telegram: null, whatsapp: null, google_email: user.email, updated_at: null },
            telegram: null, whatsapp: null, google_email: user.email
          });
        case 'keys_get':
        case 'keys_put':
          /* Model keys deliberately stay in the browser vault only; this relay
             never stores provider keys. The client treats this sync as optional. */
          return send({ ok: false, error: 'keys sync is not enabled on this relay' }, 503);
        case 'otp_send':
        case 'otp_verify': {
          const channel = String(body.channel || '').toLowerCase();
          if (channel === 'google' || !channel) {
            return send({ ok: false, handled: false, linked: false, message: 'Use Google sign-in', error: 'Use Google sign-in' }, 400);
          }
          return send({ ok: false, error: 'OTP linking is not configured on this relay; use Google sign-in' }, 503);
        }
        case 'message': {
          if (!user.isOwner) return send({ ok: false, error: 'owner approval required for direct external messages' }, 403);
          const payload = {
            text: String(body.text || '').slice(0, 4000),
            channel: body.channel,
            chatId: body.chatId,
            to: body.to
          };
          if (!payload.text) return send({ ok: false, error: 'text required' }, 400);
          return send(await deliverNotification(payload, env));
        }
        default:
          if (CONNECTOR_ACTIONS.has(action)) {
            return await handleConnectorAction(action, body, env, user, send, request.url);
          }
          if (MCP_ACTIONS.has(action)) {
            return await handleMcpAction(action, body, env, user, send);
          }
          if (NOT_PORTED.has(action)) {
            return send({ ok: false, error: 'action not available on the Cloudflare relay yet' }, 501);
          }
          return send({ ok: false, error: 'unknown action' }, 400);
      }
    } catch (_) {
      return send({ ok: false, error: 'internal error' }, 500);
    }
  }
};

export const _internals = {
  isAllowedOrigin, corsHeaders, checkApiKey, verifyUser,
  sanitizeSummary, sanitizeAiTaskResult, MAX_BLOB_BYTES
};
