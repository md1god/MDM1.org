/* MDM1 shift agent — Cloudflare Worker.
 *
 * Cron:
 *   0 *\/4 * * *  scout public requests and create owner-review drafts
 *   12 * * * *    hourly site checks + alerts
 *   0 9 * * *     one daily Telegram report with owner decisions
 *   0 8 * * 1     weekly site-check reports
 *
 * Public replies start in needs_owner. Only the owner's approve action moves
 * a reply into /agent/queue; the separate executor also requires manual approval.
 */
import { createStore } from './store.js';
import { scoutOnce, FALLBACK_IDEAS } from './scout.js';
import { generate, hasAnyProvider } from './ai.js';
import { checkSite, checkText, alertText, subscribe, sendVerification, sendEmail, weeklyReportText, newId } from './sitecheck.js';
import { sendMessage, answerCallback, verdictKeyboard, parseCallback, escapeHtml, telegramConfigured, telegramNotify } from './telegram.js';
import { parseRawEmail, processEmail, replySubjectOf } from './email.js';
import { healthTick, runHealthChecks } from './health.js';
import { nextCheckVerdict, siteStatusLabel, toIsoDay, hostFromUrl, collapse, tagsToText, usdApprox, MAX_AUTO_REPLIES_PER_DAY } from './util.js';

const ALLOWED_ORIGINS = new Set(['https://mdm1.org', 'https://www.mdm1.org']);
const MAX_BODY = 64 * 1024;

function cors(origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(data, status = 200, origin = '') {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(origin) },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function sameSecret(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: 'request too large' };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid json body' };
    return { body };
  } catch {
    return { error: 'invalid json' };
  }
}

function missingSecrets(env) {
  const names = ['GROQ_API_KEY', 'GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_MODELS_TOKEN'];
  const missing = names.filter((n) => !env[n]);
  if (!telegramConfigured(env)) missing.push('TELEGRAM_* or MDM1_NOTIFY_*');
  if (!env.TELEGRAM_WEBHOOK_SECRET) missing.push('TELEGRAM_WEBHOOK_SECRET');
  if (!env.SITECHECK_EMAIL && !env.RESEND_API_KEY) missing.push('SITECHECK_EMAIL binding or RESEND_API_KEY');
  if (!env.SHIFT_AGENT_SECRET) missing.push('SHIFT_AGENT_SECRET');
  return missing;
}

async function runScout(env, store) {
  return scoutOnce({
    store,
    now: new Date(),
    ai: hasAnyProvider(env) ? { generate: (prompt, opts) => generate(env, prompt, opts) } : null,
  });
}

function leadLine(lead, index) {
  let budget = '';
  if (lead.budget) {
    const currency = String(lead.budget.currency || 'USD').toUpperCase();
    const usd = usdApprox(lead.budget);
    budget = ` · ${currency} ${lead.budget.amount}` + (usd != null && currency !== 'USD' ? ` (≈ ${usd} USD)` : '');
  }
  const status = lead.status === 'queued' ? 'جاهزة للنشر' : lead.status === 'needs_owner' ? 'تحتاج قرارك' : 'مسودة';
  return `${index}. <a href="${escapeHtml(lead.url)}">${escapeHtml(collapse(lead.title).slice(0, 90))}</a>\n   ${escapeHtml(lead.source)}${escapeHtml(budget)} · ${status}`;
}

/* Reddit answers 403 to datacenter IPs and can return an HTML "invalid json"
 * page: expected noise, not a broken source. Dedupe everything else too. */
export function sourceErrors(errors) {
  const list = Array.isArray(errors) ? errors : String(errors || '').split(/\n|;\s*/);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const text = collapse(String(raw || '')).trim();
    if (!text) continue;
    if (/reddit/i.test(text) && /403|invalid json|blocked/i.test(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

export function buildDailyReport({ stats, leads, runs, now = new Date() }) {
  const day = toIsoDay(now);
  const lines = [`<b>تقرير مناوبة MDM1 — ${day}</b>`, ''];
  if (leads && leads.length) {
    lines.push('<b>أفضل الفرص</b>');
    leads.slice(0, 3).forEach((lead, i) => lines.push(leadLine(lead, i + 1)));
  } else {
    const idea = FALLBACK_IDEAS[Math.floor(now.getTime() / 86400000) % FALLBACK_IDEAS.length];
    lines.push('<b>لا توجد فرصة مؤكدة اليوم</b>', 'فكرة قابلة للتنفيذ الآن: ' + escapeHtml(idea));
  }
  lines.push('');
  lines.push(`<b>الأرقام</b> · فرص: ${stats.leads || 0} · ردود جاهزة: ${stats.queued || 0} · منشورة: ${stats.posted || 0} · مواقع مراقبة: ${stats.sites || 0}`);
  if (stats.emailsDrafted > 0) {
    lines.push(`✉️ إيميلات بانتظار موافقتك على الرد: ${stats.emailsDrafted} (راجع رسائل تيليجرام أو اسأل الإدارة)`);
  }
  lines.push('الإيراد المؤكد: 0 USD (لا تُسجَّل دفعة قبل تأكيدها من PayPal).');
  const runErrors = runs && runs[0] ? sourceErrors(runs[0].errors) : [];
  if (runErrors.length) {
    lines.push('مصادر تعذّر قراءتها: ' + escapeHtml(runErrors.join(' · ').slice(0, 180)));
  }
  lines.push('', '<b>ما يحتاج قرارك</b>');
  if (leads && leads.length) {
    leads.slice(0, 3).forEach((lead) => {
      lines.push(`• ${escapeHtml(collapse(lead.title).slice(0, 60))} — ${lead.status === 'needs_owner' ? 'موافقة/تخطي' : 'راجع المسودة'}`);
    });
  } else {
    lines.push('• لا شيء اليوم. الفكرة أعلاه تحتاج موافقتك للتنفيذ.');
  }
  return { text: lines.join('\n').slice(0, 3900), keyboard: verdictKeyboard(leads || []) };
}

async function sendDaily(env, store) {
  const [stats, leads, runs] = await Promise.all([store.stats(), store.topLeads(3), store.lastRuns(1)]);
  const report = buildDailyReport({ stats, leads, runs });
  const sent = await sendMessage(env, report.text, report.keyboard);
  return { sent: sent.ok, skipped: sent.skipped || sent.error || '' };
}

async function buildPublicSummary(store) {
  const [stats, runs, health] = await Promise.all([
    store.stats(),
    store.lastRuns(1),
    store.listHealth(),
  ]);
  const last = Array.isArray(runs) && runs.length ? runs[0] : null;
  return {
    ok: true,
    service: 'shift-agent',
    stats: {
      leads: Number(stats.leads) || 0,
      needsOwner: Number(stats.needsOwner) || 0,
      queued: Number(stats.queued) || 0,
      posted: Number(stats.posted) || 0,
      sites: Number(stats.sites) || 0,
      checks: Number(stats.checks) || 0,
      emailsDrafted: Number(stats.emailsDrafted) || 0,
    },
    lastScout: last ? {
      at: String(last.at || ''),
      found: Number(last.found) || 0,
      drafted: Number(last.drafted) || 0,
      queued: Number(last.queued) || 0,
      needsOwner: Number(last.needs_owner) || 0,
      hasErrors: !!String(last.errors || '').trim(),
    } : null,
    health: (Array.isArray(health) ? health : []).map((item) => ({
      service: String(item.service || ''),
      status: String(item.status || ''),
      checkedAt: String(item.checked_at || ''),
    })),
  };
}

async function applyDecision(store, leadId, decision) {
  const lead = await store.getLead(leadId);
  if (!lead) return { ok: false, error: 'lead not found' };
  const reply = await store.latestReplyForLead(leadId);
  if (decision === 'approve') {
    const queue = lead.source === 'forobeta' && reply;
    if (queue && reply.status !== 'queued') {
      const day = toIsoDay(new Date());
      const [postedToday, queuedToday] = await Promise.all([
        store.countPostedToday(day),
        store.countQueuedToday(day),
      ]);
      if (postedToday + queuedToday >= MAX_AUTO_REPLIES_PER_DAY) {
        await store.updateLead(leadId, { status: 'needs_owner', reason: 'daily approved-reply limit reached; not queued' });
        return { ok: false, error: 'daily cap reached' };
      }
    }
    await store.updateLead(leadId, { status: queue ? 'queued' : 'drafted', reason: 'approved by owner' });
    if (reply) await store.markReply(reply.id, queue ? 'queued' : 'draft', 'approved by owner', null);
    return { ok: true, queued: !!queue, lead };
  }
  await store.updateLead(leadId, { status: 'skipped', reason: 'skipped by owner' });
  if (reply) await store.markReply(reply.id, 'skipped', 'skipped by owner', null);
  return { ok: true, skipped: true, lead };
}

/* Email approval is the ONLY path that sends a client reply. Approve sends
 * the stored draft; skip stores the decision. The sitecheck confirmation
 * mail is the single automatic exception (its own subscription flow). */
async function decideEmail(env, store, emailId, decision) {
  const row = await store.getEmail(emailId);
  if (!row) return { ok: false, error: 'email not found' };
  const now = new Date().toISOString();
  if (decision === 'skip') {
    await store.updateEmail(emailId, { status: 'skipped', decided_at: now, detail: 'skipped by owner' });
    return { ok: true, skipped: true };
  }
  if (row.status === 'sent') return { ok: true, alreadySent: true };
  if (!row.draft) return { ok: false, error: 'no draft stored for this email' };
  if (!row.from_addr) return { ok: false, error: 'no sender address stored' };
  const sent = await sendEmail(env, {
    to: row.from_addr,
    subject: replySubjectOf(row.subject),
    text: row.draft,
  });
  if (sent.ok) {
    await store.updateEmail(emailId, { status: 'sent', decided_at: now, sent_at: now, detail: 'sent via ' + (sent.via || 'provider') });
    return { ok: true, sent: true, via: sent.via || '' };
  }
  const why = String(sent.error || sent.skipped || 'send failed').slice(0, 180);
  await store.updateEmail(emailId, { status: 'drafted', decided_at: now, detail: 'send failed: ' + why });
  return { ok: false, error: why };
}

function aiFor(env) {
  return hasAnyProvider(env) ? { generate: (prompt, opts) => generate(env, prompt, opts) } : null;
}

async function handleInboundEmail(message, env, ctx) {
  const store = createStore(env.DB);
  /* Delivery preservation first, exactly as the routing rule did before:
     the owner's Gmail copy must arrive even if processing below fails. */
  const forwardTo = env.EMAIL_FORWARD_TO || 'dido599999@gmail.com';
  if (typeof message.forward === 'function') {
    try {
      await message.forward(forwardTo);
    } catch (e) {
      console.log(JSON.stringify({ evt: 'email_forward_failed', error: String((e && e.message) || e).slice(0, 200) }));
    }
  }
  ctx.waitUntil((async () => {
    try {
      const raw = await new Response(message.raw).text();
      const parsed = parseRawEmail(raw);
      if (!parsed.from) parsed.from = String(message.from || '');
      if (!parsed.to) parsed.to = String(message.to || '');
      await processEmail(parsed, {
        store,
        ai: aiFor(env),
        notify: (text, keyboard) => sendMessage(env, text, keyboard),
      });
    } catch (e) {
      console.log(JSON.stringify({ evt: 'email_process_failed', error: String((e && e.message) || e).slice(0, 200) }));
    }
  })());
}

async function siteTick(env, store) {
  const sites = await store.listSitesToCheck(200);
  const summary = { checked: 0, failed: 0, alerts: 0, emailFailures: 0, errors: [] };
  const deps = {};
  for (let i = 0; i < sites.length; i += 4) {
    const chunk = sites.slice(i, i + 4);
    await Promise.all(chunk.map(async (site) => {
      const check = await checkSite(site, deps).catch((e) => ({
        siteId: site.id, at: new Date().toISOString(), ok: false, httpStatus: 0,
        httpsOk: false, latencyMs: null, sslDays: null, blocklisted: false,
        detail: String((e && e.message) || e).slice(0, 160),
      }));
      summary.checked += 1;
      if (!check.ok) summary.failed += 1;
      const verdict = nextCheckVerdict({ fail_streak: site.fail_streak, last_status: site.last_status }, check);
      await store.saveCheck({
        siteId: site.id, at: check.at, ok: check.ok, httpStatus: check.httpStatus,
        httpsOk: check.httpsOk, latencyMs: check.latencyMs, sslDays: check.sslDays,
        blocklisted: check.blocklisted, detail: check.detail,
      });
      await store.updateSiteAfterCheck(site.id, {
        lastCheckAt: check.at,
        lastStatus: siteStatusLabel(check),
        lastOkAt: check.ok ? check.at : null,
        failStreak: verdict.streak,
        sslDays: check.sslDays,
      });
      if (!verdict.alerts.length) return;
      const last = site.last_alert_at ? Date.parse(site.last_alert_at) : 0;
      if (Date.now() - last < 6 * 3600000) return;
      summary.alerts += 1;
      const text = alertText(site, check, verdict.alerts);
      await sendMessage(env, text);
      const email = await sendEmail(env, {
        to: site.email,
        subject: `MDM1 site check: ${site.host} — ${verdict.alerts.join(', ')}`,
        text: tagsToText(text),
      });
      if (!email.ok && !email.skipped) summary.emailFailures += 1;
      await store.markAlert(site.id);
    }));
  }
  return summary;
}

async function weeklyTick(env, store) {
  const sites = await store.weeklySites(100);
  let sent = 0;
  for (const site of sites) {
    const checks = await store.recentChecks(site.id, 7);
    if (!checks.length) continue;
    const text = weeklyReportText(site, checks);
    const email = await sendEmail(env, { to: site.email, subject: `MDM1 weekly report — ${site.host}`, text: tagsToText(text) });
    if (email.ok) sent += 1;
    await store.markWeekly(site.id);
  }
  return { sites: sites.length, sent };
}

async function subscribeFlow(env, store, request) {
  const origin = request.headers.get('Origin') || '';
  const parsed = await readJson(request);
  if (parsed.error) return json({ ok: false, error: parsed.error }, 400, origin);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const used = await store.bumpRate(ip, toIsoDay(new Date()), 20).catch(() => 0);
  if (used > 20) return json({ ok: false, error: 'too many requests' }, 429, origin);
  const out = await subscribe(env, store, parsed.body);
  if (!out.ok) return json({ ok: false, error: out.error }, out.status || 400, origin);
  const site = await store.getSiteByToken(out.token);
  const mail = site ? await sendVerification(env, site, origin || env.SITECHECK_PUBLIC_URL) : { ok: false };
  if (env.SITECHECK_AUTO_VERIFY === '1' && site) await store.verifySite(out.token);
  return json({
    ok: true,
    host: out.host,
    verifyRequired: !(env.SITECHECK_AUTO_VERIFY === '1'),
    emailSent: !!mail.ok,
    emailConfigured: !!(env.SITECHECK_EMAIL || env.RESEND_API_KEY),
  }, 201, origin);
}

async function verifyPage(env, store, token) {
  if (!token) return html('<p>رابط غير صالح.</p>', 400);
  const ok = await store.verifySite(token);
  return html(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>تأكيد فحص الموقع</title>
<body style="font:16px/1.7 system-ui;max-width:640px;margin:40px auto;padding:0 16px">
<h1>${ok ? 'تم تأكيد الاشتراك' : 'الرابط غير صالح أو مستخدم'}</h1>
<p>${ok ? 'سيبدأ الفحص كل ساعة، ويصلك تنبيه عند العطل وتقرير أسبوعي.' : 'اطلب رابطًا جديدًا من صفحة الخدمة.'}</p>
<p><a href="https://mdm1.org/sitecheck/">العودة إلى صفحة الخدمة</a></p></body></html>`, ok ? 200 : 400);
}

async function statusFlow(store, token, origin) {
  if (!token) return json({ ok: false, error: 'token required' }, 400, origin);
  const site = await store.getSiteByToken(token);
  if (!site) return json({ ok: false, error: 'not found' }, 404, origin);
  const checks = await store.recentChecks(site.id, 7);
  return json({
    ok: true,
    site: { host: site.host, url: site.url, verified: !!site.verified, status: site.last_status, sslDays: site.ssl_days, lastCheckAt: site.last_check_at },
    checks: checks.map((c) => ({ at: c.at, ok: !!c.ok, http: c.http_status, latencyMs: c.latency_ms, sslDays: c.ssl_days, blocked: !!c.blocklisted })),
  }, 200, origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json({ ok: false, error: 'origin not allowed' }, 403);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors(origin) });
    }
    const url = new URL(request.url);
    const store = createStore(env.DB);

    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        ok: true,
        service: 'shift-agent',
        ai: hasAnyProvider(env),
        telegram: telegramConfigured(env),
        telegramNotify: telegramNotify(env),
        sitecheckEmail: !!(env.SITECHECK_EMAIL || env.RESEND_API_KEY),
      }, 200, origin);
    }

    if (request.method === 'GET' && url.pathname === '/public-summary') {
      try {
        return json(await buildPublicSummary(store), 200, origin);
      } catch (error) {
        return json({ ok: false, service: 'shift-agent', error: 'summary_unavailable' }, 503, origin);
      }
    }

    if (request.method === 'GET' && url.pathname === '/sitecheck/verify') {
      return verifyPage(env, store, url.searchParams.get('token'));
    }
    if (request.method === 'GET' && url.pathname === '/sitecheck/status') {
      return statusFlow(store, url.searchParams.get('token'), origin);
    }
    if (request.method === 'POST' && url.pathname === '/sitecheck/subscribe') {
      return subscribeFlow(env, store, request);
    }

    if (request.method === 'POST' && url.pathname === '/telegram/webhook') {
      if (!sameSecret(request.headers.get('x-telegram-bot-api-secret-token'), env.TELEGRAM_WEBHOOK_SECRET)) {
        return json({ ok: false }, 403);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ ok: false }, 400);
      const update = parsed.body;
      if (update.callback_query) {
        const q = update.callback_query;
        const parsedCb = parseCallback(q.data);
        if (parsedCb && parsedCb.kind === 'email') {
          const res = await decideEmail(env, store, parsedCb.emailId, parsedCb.action);
          const label = parsedCb.action === 'approve'
            ? (res.sent ? 'تم إرسال الرد ✅' : (res.ok ? 'تمت الموافقة' : 'تعذّر الإرسال: ' + String(res.error || '').slice(0, 100)))
            : 'تم التخطي ⏭';
          await answerCallback(env, q.id, res.ok || parsedCb.action === 'skip' ? label : 'لم أجد الرسالة');
        } else if (parsedCb) {
          const res = await applyDecision(store, parsedCb.leadId, parsedCb.action);
          await answerCallback(env, q.id, res.ok ? (parsedCb.action === 'approve' ? 'تمت الموافقة' : 'تم التخطي') : (res.error === 'daily cap reached' ? 'بلغ الحد اليومي؛ بقيت المسودة دون إرسال' : 'لم أجد الفرصة'));
        } else {
          await answerCallback(env, q.id, 'طلب غير معروف');
        }
        return json({ ok: true });
      }
      const msg = update.message;
      if (msg && typeof msg.text === 'string' && String(msg.chat && msg.chat.id) === String(env.TELEGRAM_CHAT_ID)) {
        const cmd = msg.text.trim().split(/\s+/)[0].toLowerCase();
        if (cmd === '/status' || cmd === '/start') {
          const [stats, leads] = await Promise.all([store.stats(), store.topLeads(3)]);
          await sendMessage(env, buildDailyReport({ stats, leads, runs: [] }).text, verdictKeyboard(leads));
        } else if (cmd === '/run') {
          await sendMessage(env, 'بدأت جولة بحث الآن…');
          const run = await runScout(env, store);
          await sendMessage(env, `انتهت الجولة: ${run.found} نتيجة، ${run.queued} جاهزة، ${run.needsOwner} تحتاج قرارك.`);
        } else if (cmd === '/queue') {
          const q = await store.listQueue(10);
          await sendMessage(env, q.length ? q.map((r, i) => `${i + 1}. ${escapeHtml(r.lead_title || '')}\n${escapeHtml(r.lead_url || '')}`).join('\n\n') : 'قائمة النشر فارغة.');
        } else {
          await sendMessage(env, 'الأوامر: /status /run /queue');
        }
      }
      return json({ ok: true });
    }

    // Everything below is owner/executor only.
    if (request.method !== 'POST') return json({ ok: false, error: 'POST required' }, 405, origin);
    if (!sameSecret(request.headers.get('x-shift-secret'), env.SHIFT_AGENT_SECRET)) {
      return json({ ok: false, error: 'unauthorized' }, 401, origin);
    }
    const parsed = await readJson(request);
    if (parsed.error) return json({ ok: false, error: parsed.error }, 400, origin);
    const body = parsed.body;
    const action = String(body.action || '');

    if (action === 'queue') {
      const items = await store.listQueue(Math.min(Number(body.limit) || 10, 20));
      return json({ ok: true, items });
    }
    if (action === 'reply_done') {
      const reply = await store.getReply(String(body.id || ''));
      if (!reply) return json({ ok: false, error: 'reply not found' }, 404);
      const status = body.status === 'posted' ? 'posted' : 'failed';
      await store.markReply(reply.id, status, body.detail || '', body.url || null);
      await store.updateLead(reply.lead_id, {
        status: status === 'posted' ? 'posted' : 'drafted',
        reason: status === 'posted' ? 'posted' : 'post attempt failed: ' + String(body.detail || '').slice(0, 120),
      });
      return json({ ok: true });
    }
    if (action === 'decision') {
      const res = await applyDecision(store, String(body.id || ''), body.decision === 'skip' ? 'skip' : 'approve');
      return json(res, res.ok ? 200 : 404);
    }
    if (action === 'email_test') {
      /* Synthetic inbound mail through the real pipeline (secret-gated).
         Proves parsing/classification/drafting without sending anything. */
      const msg = {
        from: String(body.from || 'client@example.com'),
        fromName: String(body.fromName || ''),
        to: String(body.to || 'info@mdm1.org'),
        subject: String(body.subject || ''),
        body: String(body.body || ''),
        date: new Date().toISOString(),
        messageId: String(body.messageId || ''),
        inReplyTo: String(body.inReplyTo || ''),
        references: String(body.references || ''),
        listUnsubscribe: Boolean(body.listUnsubscribe),
        headers: {},
      };
      const out = await processEmail(msg, {
        store,
        ai: aiFor(env),
        notify: (text, keyboard) => sendMessage(env, text, keyboard),
      });
      return json({ ok: true, result: out });
    }
    if (action === 'email_decision') {
      const res = await decideEmail(env, store, String(body.id || ''), body.decision === 'skip' ? 'skip' : 'approve');
      return json(res, res.ok ? 200 : 404);
    }
    if (action === 'email_list') {
      const items = await store.listEmails(String(body.status || ''), Math.min(Number(body.limit) || 10, 50));
      return json({ ok: true, items });
    }
    if (action === 'health') {
      return json({ ok: true, results: await runHealthChecks(env, store) });
    }
    if (action === 'health_tick') {
      const result = await healthTick(env, store, { notify: (text, keyboard) => sendMessage(env, text, keyboard) });
      const { results, ...summary } = result;
      return json({ ok: true, result: summary, health: results });
    }
    if (action === 'run') {
      const run = await runScout(env, store);
      return json({ ok: true, run });
    }
    if (action === 'summary') {
      const [stats, leads, runs, queue] = await Promise.all([store.stats(), store.topLeads(10), store.lastRuns(5), store.listQueue(10)]);
      return json({ ok: true, stats, leads, runs, queue, missingSecrets: missingSecrets(env) });
    }
    if (action === 'daily') {
      const out = await sendDaily(env, store);
      return json({ ok: out.sent, skipped: out.skipped || undefined });
    }
    if (action === 'site_tick') {
      return json({ ok: true, result: await siteTick(env, store) });
    }
    return json({ ok: false, error: 'unknown action' }, 400);
  },

  async scheduled(event, env, ctx) {
    const store = createStore(env.DB);
    const at = new Date(event.scheduledTime || Date.now());
    const minute = at.getUTCMinutes();
    const hour = at.getUTCHours();
    const day = at.getUTCDay();

    // One cron trigger, routed by UTC time (see wrangler.toml).
    if (minute === 0 && hour % 4 === 0) {
      ctx.waitUntil(runScout(env, store).catch((e) => console.log(JSON.stringify({ evt: 'scout_failed', error: String((e && e.message) || e).slice(0, 200) }))));
    }
    if (minute === 12) {
      ctx.waitUntil(siteTick(env, store).catch((e) => console.log(JSON.stringify({ evt: 'site_tick_failed', error: String((e && e.message) || e).slice(0, 200) }))));
    }
    if (minute === 0 && hour === 9) {
      ctx.waitUntil(sendDaily(env, store).catch((e) => console.log(JSON.stringify({ evt: 'daily_failed', error: String((e && e.message) || e).slice(0, 200) }))));
    }
    if (minute === 0 && hour === 8 && day === 1) {
      ctx.waitUntil(weeklyTick(env, store).catch((e) => console.log(JSON.stringify({ evt: 'weekly_failed', error: String((e && e.message) || e).slice(0, 200) }))));
    }
    if (minute === 30 && hour % 6 === 0) {
      /* Connector health every 6 hours; also the Hugging Face wake ping. */
      ctx.waitUntil(healthTick(env, store, { notify: (text, keyboard) => sendMessage(env, text, keyboard) })
        .catch((e) => console.log(JSON.stringify({ evt: 'health_failed', error: String((e && e.message) || e).slice(0, 200) }))));
    }
  },

  /* Cloudflare Email Routing -> this Worker (rule on info@mdm1.org). */
  async email(message, env, ctx) {
    await handleInboundEmail(message, env, ctx);
  },
};

export const _internals = {
  buildDailyReport, buildPublicSummary, applyDecision, decideEmail, runScout, siteTick, weeklyTick, missingSecrets, sameSecret, hostFromUrl,
};

export { missingSecrets, sameSecret };
