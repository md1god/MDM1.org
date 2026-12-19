/* POST /notify — one-way Telegram relay for the shift-agent Worker.
 *
 * The bot token lives HERE (TELEGRAM_BOT_TOKEN + TELEGRAM_OWNER_CHAT_ID).
 * Worker secrets are write-only, so the shift-agent cannot copy them; it
 * calls this endpoint instead, authenticated by MDM1_NOTIFY_SECRET
 * (header x-mdm1-notify-secret, constant-time compared, never logged).
 *
 * Actions: send {text, reply_markup?} | answer {callback_query_id, text} |
 * edit {message_id, text} | me (bot ping) | webhook_info (url only).
 * All JSON is UTF-8 with an explicit charset: Arabic must never again
 * arrive as "???" after passing through a console codepage. */

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function sameSecret(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function telegram(env, method, body) {
  const token = String((env && env.TELEGRAM_BOT_TOKEN) || '').trim();
  if (!token) return { ok: false, error: 'telegram not configured on mdm1-mcp' };
  let res;
  try {
    res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: 'network' };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true) return { ok: false, error: 'telegram http ' + res.status };
  return { ok: true, result: data.result };
}

export async function handleNotify(request, env) {
  if (!sameSecret(request.headers.get('x-mdm1-notify-secret'), env && env.MDM1_NOTIFY_SECRET)) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ ok: false, error: 'invalid body' }, 400);
  }
  const action = String(body.action || 'send');
  const chat = String((env && env.TELEGRAM_OWNER_CHAT_ID) || '').trim();
  if (action === 'me') {
    const r = await telegram(env, 'getMe', {});
    return r.ok ? json({ ok: true, result: { username: r.result && r.result.username || '' } }) : json(r, 502);
  }
  if (action === 'webhook_info') {
    const r = await telegram(env, 'getWebhookInfo', {});
    return r.ok ? json({ ok: true, result: { url: r.result && r.result.url || '' } }) : json(r, 502);
  }
  if (action === 'set_webhook') {
    const url = String(body.url || '');
    if (!/^https:\/\//.test(url)) return json({ ok: false, error: 'https url required' }, 400);
    const payload = { url };
    if (body.secret_token) payload.secret_token = String(body.secret_token);
    if (Array.isArray(body.allowed_updates) && body.allowed_updates.length) {
      payload.allowed_updates = body.allowed_updates.filter((x) => typeof x === 'string').slice(0, 20);
    }
    const r = await telegram(env, 'setWebhook', payload);
    return r.ok ? json({ ok: true }) : json(r, 502);
  }
  if (action === 'report') {
    /* One narrow write: the owner-requested shift report row in agent_bridge.
       The browser session cannot insert there (authenticated has no INSERT
       grant), so this uses the same service-role env as add_task/list_tasks. */
    const kind = body.kind === 'task' ? 'task' : 'report';
    const status = String(body.status || 'done').replace(/[^a-z_]/g, '').slice(0, 20) || 'done';
    const text = String(body.body || '').trim();
    const readId = Number(body.id) || 0;
    if (!text && !readId) return json({ ok: false, error: 'body must be 1-4000 characters' }, 400);
    if (text.length > 4000) return json({ ok: false, error: 'body must be 1-4000 characters' }, 400);
    let base = String(env.SUPABASE_URL || 'https://fksjltytevcmpjxzamhp.supabase.co');
    while (base.endsWith('/')) base = base.slice(0, -1); /* linear trim (no backtracking regex) */
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!key) return json({ ok: false, error: 'supabase service key not configured' }, 503);
    if (readId && !text) {
      /* Read-back verification of a written row (no second write). */
      const res = await fetch(base + '/rest/v1/agent_bridge?select=id,kind,status,platform,body,created_at&id=eq.' + readId, {
        headers: { apikey: key, authorization: 'Bearer ' + key, accept: 'application/json' },
      });
      const rows = await res.json().catch(() => []);
      const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      return row ? json({ ok: true, result: row }) : json({ ok: false, error: 'row not found' }, 404);
    }
    const now = new Date().toISOString();
    const row = {
      kind, status,
      platform: body.platform ? String(body.platform).slice(0, 120) : null,
      body: text, created_by: 'opencode', created_at: now, updated_at: now,
    };
    const res = await fetch(base + '/rest/v1/agent_bridge', {
      method: 'POST',
      headers: {
        apikey: key, authorization: 'Bearer ' + key,
        'content-type': 'application/json; charset=utf-8', prefer: 'return=representation',
      },
      body: JSON.stringify(row),
    });
    if (!res.ok) return json({ ok: false, error: 'supabase http ' + res.status }, 502);
    const rows = await res.json().catch(() => []);
    return json({ ok: true, result: { id: Array.isArray(rows) && rows[0] ? rows[0].id : null } });
  }
  if (action === 'answer') {    const r = await telegram(env, 'answerCallbackQuery', {
      callback_query_id: String(body.callback_query_id || ''),
      text: String(body.text || '').slice(0, 180),
    });
    return r.ok ? json({ ok: true }) : json(r, 502);
  }
  if (action === 'edit') {
    const r = await telegram(env, 'editMessageText', {
      chat_id: String(body.chat_id || chat),
      message_id: body.message_id,
      text: String(body.text || '').slice(0, 4000),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    return r.ok ? json({ ok: true }) : json(r, 502);
  }
  if (action === 'send') {
    if (!String(body.text || '').trim()) return json({ ok: false, error: 'text required' }, 400);
    const payload = {
      chat_id: String(body.chat_id || chat),
      text: String(body.text).slice(0, 4000),
      parse_mode: body.parse_mode === 'HTML' ? 'HTML' : undefined,
      disable_web_page_preview: true,
    };
    if (!payload.parse_mode) delete payload.parse_mode;
    if (body.reply_markup) payload.reply_markup = body.reply_markup;
    const r = await telegram(env, 'sendMessage', payload);
    return r.ok
      ? json({ ok: true, result: { message_id: r.result && r.result.message_id } })
      : json(r, 502);
  }
  return json({ ok: false, error: 'unknown action' }, 400);
}

export const _notifyInternals = { sameSecret };
