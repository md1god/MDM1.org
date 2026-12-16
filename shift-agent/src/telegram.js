/* Telegram delivery. Without both secrets every call is a no-op with a reason. */

export function telegramConfigured(env) {
  return !!(env && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function api(env, method, body) {
  if (!telegramConfigured(env)) return { ok: false, skipped: 'telegram not configured' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) return { ok: false, error: (data.description || 'http ' + res.status).slice(0, 200) };
    return { ok: true, result: data.result };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

export async function sendMessage(env, text, keyboard) {
  const body = {
    chat_id: env.TELEGRAM_CHAT_ID,
    text: String(text || '').slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (keyboard && keyboard.length) body.reply_markup = { inline_keyboard: keyboard };
  return api(env, 'sendMessage', body);
}

export async function answerCallback(env, id, text) {
  return api(env, 'answerCallbackQuery', { callback_query_id: id, text: String(text || '').slice(0, 180) });
}

export async function editMessage(env, chatId, messageId, text) {
  return api(env, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: String(text || '').slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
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

/* Inline callbacks are limited to 64 bytes, and our lead ids are 16 hex chars. */
export function parseCallback(data) {
  const m = /^([as]):([0-9a-f]{16})$/.exec(String(data || ''));
  if (!m) return null;
  return { action: m[1] === 'a' ? 'approve' : 'skip', leadId: m[2] };
}
