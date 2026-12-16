/* Telegram delivery.
 *
 * Two transports, same bot:
 *  1. Direct: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID secrets on this Worker.
 *  2. Proxy: MDm1_NOTIFY_URL + MDM1_NOTIFY_SECRET -> POST to the mdm1-mcp
 *     Worker's /notify endpoint, which holds the bot token. This path exists
 *     because Worker secrets are write-only (they cannot be copied from
 *     mdm1-mcp to here), and the owner must never paste a token into a chat.
 *
 * Every JSON body is sent as UTF-8 with an explicit charset. Found live: a
 * message arrived as "?? ???" because Arabic passed through a Windows console
 * codepage before it reached the API. JSON.stringify + charset=utf-8 ends that.
 */

export function telegramDirect(env) {
  return !!(env && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
}

export function telegramNotify(env) {
  return !!((env && env.MDM1_NOTIFY_SECRET) && (env.MDM1_NOTIFY_URL || (env.MDM1_NOTIFY && typeof env.MDM1_NOTIFY.fetch === 'function')));
}

export function telegramConfigured(env) {
  return telegramDirect(env) || telegramNotify(env);
}

/* Loop instead of /\/+$/, which backtracks polynomially on long runs of '/'. */
function trimTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

async function parseJsonResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.description || data.error || ('http ' + res.status)).slice(0, 200) };
  }
  return { ok: true, result: data.result };
}

async function fetchJson(url, body, extraHeaders = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...extraHeaders },
    body: JSON.stringify(body),
  });
  return parseJsonResponse(res);
}

/* POST to mdm1-mcp /notify. Prefer the MDM1_NOTIFY service binding: a
 * Worker fetching another Worker's workers.dev URL in the same account
 * can come back 404 even though the URL works from outside (found live). */
async function notifyPost(env, body) {
  const headers = { ...JSON_HEADERS, 'x-mdm1-notify-secret': String(env.MDM1_NOTIFY_SECRET) };
  if (env.MDM1_NOTIFY && typeof env.MDM1_NOTIFY.fetch === 'function') {
    const req = new Request('https://mdm1-mcp.internal/notify', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    return parseJsonResponse(await env.MDM1_NOTIFY.fetch(req));
  }
  return fetchJson(trimTrailingSlashes(String(env.MDM1_NOTIFY_URL)), body, headers);
}

/* One call shape for both transports. `via` says which bot method / proxy
 * action to perform for send/answer/edit. */
async function callBot(env, directMethod, proxyAction, body) {
  try {
    if (telegramDirect(env)) {
      return await fetchJson(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${directMethod}`, body);
    }
    if (telegramNotify(env)) {
      const out = await notifyPost(env, { action: proxyAction, ...body });
      return out.ok ? { ok: true, result: out.result } : out;
    }
    return { ok: false, skipped: 'telegram not configured' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

export async function sendMessage(env, text, keyboard) {
  const body = {
    chat_id: env.TELEGRAM_CHAT_ID || '',
    text: String(text || '').slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (keyboard && keyboard.length) body.reply_markup = { inline_keyboard: keyboard };
  return callBot(env, 'sendMessage', 'send', body);
}

export async function answerCallback(env, id, text) {
  return callBot(env, 'answerCallbackQuery', 'answer', {
    callback_query_id: id,
    text: String(text || '').slice(0, 180),
  });
}

export async function editMessage(env, chatId, messageId, text) {
  return callBot(env, 'editMessageText', 'edit', {
    chat_id: chatId || env.TELEGRAM_CHAT_ID || '',
    message_id: messageId,
    text: String(text || '').slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
}

/* Health probe for the 6h connector check: proves the bot answers. */
export async function pingBot(env) {
  try {
    if (telegramDirect(env)) {
      const out = await fetchJson(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`, {});
      return out.ok ? { ok: true, via: 'direct' } : out;
    }
    if (telegramNotify(env)) {
      const out = await notifyPost(env, { action: 'me' });
      return out.ok ? { ok: true, via: 'notify' } : out;
    }
    return { ok: false, skipped: 'telegram not configured' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

/* Current webhook URL of the bot (never the token). Used to decide whether
 * inline approve/skip buttons can reach this Worker. */
export async function webhookInfo(env) {
  try {
    if (telegramDirect(env)) {
      const out = await fetchJson(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getWebhookInfo`, {});
      return out.ok ? { ok: true, url: out.result && out.result.url || '' } : out;
    }
    if (telegramNotify(env)) {
      const out = await notifyPost(env, { action: 'webhook_info' });
      return out.ok ? { ok: true, url: out.result && out.result.url || '' } : out;
    }
    return { ok: false, skipped: 'telegram not configured' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

export function verdictKeyboard(leads) {
  const rows = [];
  for (const lead of (leads || []).slice(0, 3)) {
    rows.push([
      { text: '✅ موافقة', callback_data: 'a:' + lead.id },
      { text: '⏭ تخطي', callback_data: 's:' + lead.id },
    ]);
  }
  return rows;
}

/* One approve/skip row for an email draft. */
export function emailVerdictKeyboard(email) {
  if (!email || !email.id) return [];
  return [[
    { text: '✅ إرسال الرد', callback_data: 'ea:' + email.id },
    { text: '⏭ تخطي', callback_data: 'es:' + email.id },
  ]];
}

/* Inline callbacks are limited to 64 bytes. Lead and email ids are 16 hex.
 * Shapes: a:<lead> approve, s:<lead> skip, ea:<email> approve, es:<email> skip. */
export function parseCallback(data) {
  const s = String(data || '');
  let m = /^([as]):([0-9a-f]{16})$/.exec(s);
  if (m) return { action: m[1] === 'a' ? 'approve' : 'skip', leadId: m[2] };
  m = /^(ea|es):([0-9a-f]{16})$/.exec(s);
  if (m) return { action: m[1] === 'ea' ? 'approve' : 'skip', emailId: m[2], kind: 'email' };
  return null;
}
