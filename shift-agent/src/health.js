/* Connector health checks, every 6 hours (see the cron dispatch in
 * index.js). Rule from the owner: never leave a connector broken silently.
 *
 * - Every service is probed for real (HTTP status or an actual API answer).
 * - A failure alerts ONCE per incident (ok -> bad transition), with the
 *   service name, the reason, and the next step. Repeats stay silent.
 * - Recovery also notifies once. "info" services (vidIQ has no public API;
 *   AI keys absent means template drafts by design) never alert.
 * - The one fix we can apply ourselves: waking the Hugging Face browser
 *   Space by fetching its health URL (see SPACE_HEALTH_URL).
 */
import { telegramConfigured, pingBot } from './telegram.js';
import { hasAnyProvider } from './ai.js';

const RELAY_URL = 'https://office-relay.dido599999.workers.dev';
const SUPABASE_URL = 'https://fksjltytevcmpjxzamhp.supabase.co';
const PAYPAL_LINK = 'https://www.paypal.com/ncp/payment/FXNBQLVLNSYW6';
const GITHUB_REPO = 'https://api.github.com/repos/md1god/MDM1.org';

async function probe(fetchImpl, url, opts = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...opts, signal: controller.signal });
    return { status: res.status };
  } catch (e) {
    return { status: 0, error: String((e && e.message) || e).slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

export async function runHealthChecks(env, store, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const out = [];
  const push = (service, status, detail, nextStep) => out.push({
    service, status, detail: String(detail || '').slice(0, 200), nextStep: String(nextStep || '').slice(0, 200),
  });

  /* Telegram (direct bot, or the mdm1-mcp notify proxy that holds the token) */
  if (!telegramConfigured(env)) {
    push('telegram', 'bad', 'not configured on shift-agent',
      'ضبط TELEGRAM_BOT_TOKEN+TELEGRAM_CHAT_ID أو MDM1_NOTIFY_URL+MDM1_NOTIFY_SECRET بـ wrangler secret put');
  } else {
    const ping = await (deps.pingBot || pingBot)(env);
    if (ping && ping.ok) push('telegram', 'ok', 'bot answers via ' + (ping.via || 'direct'), '');
    else push('telegram', 'bad', String((ping && (ping.error || ping.skipped)) || 'ping failed'),
      'تحقق من توكن البوت وإعداد /notify على mdm1-mcp');
  }

  /* Inbound email: we cannot see Cloudflare routing from a Worker, so the
     honest signal is our own last processed message. */
  let lastMail = '';
  try { lastMail = (await store.lastEmailAt()) || ''; } catch { lastMail = ''; }
  if (lastMail) push('email_inbound', 'ok', 'last message processed ' + lastMail, '');
  else push('email_inbound', 'info', 'no inbound mail processed yet', 'أرسل رسالة اختبار إلى info@mdm1.org للتحقق من المسار');

  /* Sending provider */
  const canSend = Boolean(env.RESEND_API_KEY || (env.SITECHECK_EMAIL && typeof env.SITECHECK_EMAIL.send === 'function'));
  if (canSend) push('email_sending', 'ok', env.RESEND_API_KEY ? 'Resend configured' : 'Cloudflare email binding', '');
  else push('email_sending', 'bad', 'no sending provider configured',
    'أنشئ مفتاح Resend (نطاق mdm1.org موثّق) ثم: wrangler secret put RESEND_API_KEY');

  /* Supabase Auth (identity for sync) */
  {
    const r = await probe(fetchImpl, SUPABASE_URL + '/auth/v1/health', { headers: { accept: 'application/json' } });
    if (r.status >= 200 && r.status < 500) push('supabase', 'ok', 'HTTP ' + r.status, '');
    else push('supabase', 'bad', 'HTTP ' + r.status + (r.error ? ' (' + r.error + ')' : ''),
      'تحقق من مشروع Supabase ‏fksjltytevcmpjxzamhp وحالة Auth');
  }

  /* Office relay (encrypted state sync) */
  {
    const r = await probe(fetchImpl, RELAY_URL + '/health', { headers: { accept: 'application/json' } });
    if (r.status > 0) push('relay', 'ok', 'responding (HTTP ' + r.status + ')', '');
    else push('relay', 'bad', 'unreachable' + (r.error ? ' (' + r.error + ')' : ''),
      'نشر office-relay-worker من جديد: cd office-relay-worker && npx wrangler deploy');
  }

  /* PayPal payment link (the $49 service link) */
  {
    const r = await probe(fetchImpl, PAYPAL_LINK, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; MDM1HealthCheck/1.0)' },
    });
    if (r.status >= 200 && r.status < 400) push('paypal', 'ok', 'payment link HTTP ' + r.status, '');
    else push('paypal', 'bad', 'payment link HTTP ' + r.status + (r.error ? ' (' + r.error + ')' : ''),
      'تحقق من رابط PayPal في services/ (قد يحجب PayPal الفحص الآلي — تحقق يدويًا بالنقر)');
  }

  /* vidIQ: no public API exists, so there is nothing honest to poll.
     Report reachability as information only; never alert on it. */
  {
    const r = await probe(fetchImpl, 'https://vidiq.com/', { redirect: 'follow' }, 10000);
    push('vidiq', 'info', r.status ? ('site reachable HTTP ' + r.status + '; uploading stays manual (no public API)') : 'site unreachable',
      'النشر على vidIQ يدوي — لا API عام للرفع');
  }

  /* GitHub repository */
  {
    const headers = { accept: 'application/vnd.github+json', 'user-agent': 'MDM1HealthCheck' };
    if (env && env.GITHUB_TOKEN) headers.authorization = 'Bearer ' + env.GITHUB_TOKEN;
    const r = await probe(fetchImpl, GITHUB_REPO, { headers });
    if (r.status === 200) push('github', 'ok', 'repository API HTTP 200', '');
    else if (r.status === 403 || r.status === 429) {
      /* Unauthenticated API calls from shared Cloudflare IPs are rate limited (403/429):
         that is not an outage. Confirm with the public repo page before alarming. */
      const page = await probe(fetchImpl, 'https://github.com/md1god/MDM1.org', { headers: { 'user-agent': 'MDM1HealthCheck' }, redirect: 'follow' });
      if (page.status === 200) push('github', 'ok', 'repo page HTTP 200 (API rate-limited without a token)', '');
      else push('github', 'bad', 'API HTTP ' + r.status + ', repo page HTTP ' + page.status, 'تحقق من حالة GitHub: https://www.githubstatus.com');
    } else push('github', 'bad', 'HTTP ' + r.status, 'تحقق من حالة GitHub: https://www.githubstatus.com');
  }

  /* This Worker's own D1 + queue */
  try {
    const stats = await store.stats();
    push('workers_d1', 'ok', 'D1 answering (' + stats.leads + ' leads, ' + stats.emails + ' emails)', '');
  } catch (e) {
    push('workers_d1', 'bad', String((e && e.message) || e).slice(0, 120),
      'تحقق من ربط DB في wrangler.toml ومن هجرة 0002');
  }

  /* AI providers: absent keys mean template drafts (by design), not a failure. */
  push('ai', hasAnyProvider(env) ? 'ok' : 'info',
    hasAnyProvider(env) ? 'at least one free provider configured' : 'no provider key — template drafts only',
    hasAnyProvider(env) ? '' : 'أضف GROQ_API_KEY أو GEMINI_API_KEY اختياريًا بـ wrangler secret put');

  /* Hugging Face browser Space: fetching its health URL is also the wake-up. */
  if (env.SPACE_HEALTH_URL) {
    const r = await probe(fetchImpl, String(env.SPACE_HEALTH_URL), { headers: { accept: 'application/json' } }, 25000);
    if (r.status >= 200 && r.status < 400) push('hf_space', 'ok', 'space answering HTTP ' + r.status, '');
    else push('hf_space', 'bad', 'HTTP ' + r.status + (r.error ? ' (' + r.error + ')' : '') + ' — wake ping sent',
      'افتح رابط الـSpace مرة واحدة؛ النوم بعد 48 ساعة بلا نشاط على الخطة المجانية');
  } else {
    push('hf_space', 'info', 'not configured (SPACE_HEALTH_URL empty)',
      'بعد إنشاء الـSpace اضبط SPACE_HEALTH_URL في wrangler.toml');
  }

  return out;
}

export async function healthTick(env, store, deps = {}) {
  const results = await runHealthChecks(env, store, deps);
  const at = new Date().toISOString();
  const newlyBad = [];
  const recovered = [];
  for (const r of results) {
    const prev = await store.getHealth(r.service).catch(() => null);
    const prevStatus = prev && prev.status ? prev.status : '';
    await store.upsertHealth({ service: r.service, status: r.status, detail: r.detail, nextStep: r.nextStep, at }).catch(() => {});
    if (r.status === 'bad' && prevStatus !== 'bad') newlyBad.push(r);
    if (r.status === 'ok' && prevStatus === 'bad') recovered.push(r);
  }
  let alerted = false;
  let notifyError = '';
  if ((newlyBad.length || recovered.length) && typeof deps.notify === 'function') {
    const lines = ['<b>فحص صحة الموصلات (كل 6 ساعات)</b>', ''];
    for (const r of newlyBad) {
      lines.push(`❌ <b>${r.service}</b> — ${r.detail}`.slice(0, 400));
      if (r.nextStep) lines.push('   الخطوة: ' + r.nextStep);
    }
    for (const r of recovered) lines.push(`✅ <b>${r.service}</b> عاد سليمًا`);
    const sent = await deps.notify(lines.join('\n'), []).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
    alerted = !!(sent && sent.ok);
    if (!alerted) notifyError = String((sent && sent.error) || 'notify failed').slice(0, 160);
  }
  return {
    checked: results.length,
    bad: results.filter((r) => r.status === 'bad').map((r) => r.service),
    newlyBad: newlyBad.map((r) => r.service),
    recovered: recovered.map((r) => r.service),
    alerted,
    notifyError,
    results,
  };
}
