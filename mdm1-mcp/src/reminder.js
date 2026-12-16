/* Daily reminder sent by the Cloudflare Cron Trigger: it runs without the
   owner's PC or browser. It only reads a count from agent_bridge and sends one
   Telegram message to the configured owner chat. No writes, no money. */
function trimSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

export async function sendDailyReminder(env) {
  const token = String((env && env.TELEGRAM_BOT_TOKEN) || '').trim();
  const chat = String((env && env.TELEGRAM_OWNER_CHAT_ID) || '').trim();
  if (!token || !chat) throw new Error('Telegram secrets are not configured');

  let pending = null;
  const url = trimSlashes(String((env && env.SUPABASE_URL) || ''));
  const key = String((env && env.SUPABASE_SERVICE_ROLE_KEY) || '').trim();
  if (url && key) {
    try {
      const res = await fetch(url + '/rest/v1/agent_bridge?select=id&status=in.(draft,approved)&limit=200', {
        headers: { apikey: key, authorization: 'Bearer ' + key, accept: 'application/json' }
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) pending = rows.length;
      }
    } catch {
      pending = null; // the reminder still goes out; the count is optional
    }
  }

  const text = '📌 تذكير يومي من MDM1\n' +
    (pending == null
      ? 'افتح المكتب وراجع الموافقات والمهام.'
      : 'مهام معلقة في agent_bridge (draft/approved): ' + pending + (pending >= 200 ? '+' : '') + '.') +
    '\nراجع Office: https://mdm1.org/office/';

  let res;
  try {
    res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true })
    });
  } catch {
    throw new Error('Telegram request failed (network). Token is never logged.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true) throw new Error('Telegram send failed: HTTP ' + res.status);
  return { ok: true, messageId: data.result && data.result.message_id, pending };
}
