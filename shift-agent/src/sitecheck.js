/* Site-check subscription: hourly reachability/SSL/speed/blocklist checks and email reports.
 * The check logic is exported and injectable so tests never hit the network.
 */
import { hostFromUrl, normalizeSiteUrl, emailLooksValid, sslDaysLeft, nextCheckVerdict, siteStatusLabel, toIsoDay } from './util.js';

const CHECK_TIMEOUT_MS = 15000;

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix = '') {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fetchWithTimeout(url, options = {}, ms = CHECK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function sslInfo(host, now = new Date()) {
  try {
    const res = await fetchWithTimeout(
      `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(host)}&include_subdomains=false&expand=dns_names`,
      { headers: { accept: 'application/json', 'user-agent': 'MDM1SiteCheck/1.0 (+https://mdm1.org)' } },
      12000,
    );
    if (!res.ok) return { days: null, error: 'certspotter http ' + res.status };
    const list = await res.json();
    if (!Array.isArray(list)) return { days: null, error: 'certspotter shape' };
    const matching = list.filter((c) => {
      if (!c || c.revoked || !c.not_after) return false;
      const names = Array.isArray(c.dns_names) ? c.dns_names : [];
      return names.some((n) => n === host || n === '*.' + host || (n.startsWith('*.') && host.endsWith(n.slice(1))));
    });
    if (!matching.length) return { days: null, error: 'no certificate found' };
    const future = matching
      .map((c) => ({ days: sslDaysLeft(c.not_after, now), notAfter: c.not_after }))
      .filter((c) => c.days != null && c.days >= 0)
      .sort((a, b) => a.days - b.days);
    if (!future.length) return { days: null, error: 'certificate expired' };
    return { days: future[0].days, notAfter: future[0].notAfter };
  } catch (e) {
    return { days: null, error: String((e && e.message) || e).slice(0, 120) };
  }
}

export async function blocklistInfo(host) {
  try {
    // Cloudflare's malware/phishing-filtering resolver answers 0.0.0.0 for blocked domains.
    const res = await fetchWithTimeout(
      `https://security.cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      { headers: { accept: 'application/dns-json', 'user-agent': 'MDM1SiteCheck/1.0' } },
      8000,
    );
    if (!res.ok) return { blocked: false, error: 'doh http ' + res.status };
    const data = await res.json();
    const answers = (data && data.Answer) || [];
    const blocked = answers.some((a) => a && (a.data === '0.0.0.0' || a.data === '::'));
    const censored = Array.isArray(data && data.Comment) && data.Comment.some((c) => /EDE\(16\)/.test(String(c)));
    return { blocked: blocked || censored, error: '' };
  } catch (e) {
    return { blocked: false, error: String((e && e.message) || e).slice(0, 120) };
  }
}

export async function checkSite(site, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const now = deps.now || new Date();
  const host = site.host;
  const base = site.url && /^https?:\/\//i.test(site.url) ? site.url : 'https://' + host;
  let status = 0;
  let ok = false;
  let latency = null;
  let finalUrl = base;
  let detail = '';
  let httpsOk = /^https:/i.test(base);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs || CHECK_TIMEOUT_MS);
  try {
    const res = await fetchImpl(base, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; MDM1SiteCheck/1.0; +https://mdm1.org)', accept: 'text/html,*/*' },
      signal: controller.signal,
    });
    latency = Date.now() - started;
    status = res.status;
    finalUrl = res.url || base;
    ok = status >= 200 && status < 400;
    httpsOk = /^https:/i.test(finalUrl);
    if (res.body && typeof res.body.cancel === 'function') {
      try { await res.body.cancel(); } catch { /* already consumed */ }
    }
    if (!ok) detail = 'HTTP ' + status;
  } catch (e) {
    latency = Date.now() - started;
    detail = (e && e.name === 'AbortError') ? 'timeout' : String((e && e.message) || e).slice(0, 160);
  } finally {
    clearTimeout(timer);
  }

  let ssl = { days: null, error: '' };
  let blocked = { blocked: false, error: '' };
  if (deps.ssl !== false) ssl = await (deps.sslInfo || sslInfo)(host, now);
  if (deps.blocklist !== false) blocked = await (deps.blocklistInfo || blocklistInfo)(host);

  return {
    siteId: site.id,
    at: now.toISOString(),
    ok,
    httpStatus: status,
    httpsOk,
    latencyMs: latency,
    sslDays: ssl.days,
    blocklisted: !!blocked.blocked,
    detail: [detail, ssl.error, blocked.error].filter(Boolean).join('; ').slice(0, 300),
    finalUrl,
  };
}

export function checkText(site, check) {
  const label = siteStatusLabel(check);
  const lines = [
    `${site.url} — ${label}`,
    `HTTP: ${check.httpStatus || '—'} · HTTPS: ${check.httpsOk ? 'yes' : 'no'} · ${check.latencyMs == null ? '—' : check.latencyMs + ' ms'}`,
    `SSL: ${check.sslDays == null ? 'not verified' : check.sslDays + ' days left'}`,
    `Blocklist: ${check.blocklisted ? 'listed' : 'clear'}`,
  ];
  if (check.detail) lines.push(check.detail);
  return lines.join('\n');
}

export function alertText(site, check, alerts) {
  const labels = {
    down: 'الموقع لا يستجيب',
    ssl_expiring: 'شهادة SSL قاربت على الانتهاء',
    blocklisted: 'النطاق مدرج في قائمة حظر',
    slow: 'الاستجابة بطيئة',
    recovered: 'الموقع عاد للعمل',
  };
  return [
    '<b>تنبيه فحص الموقع</b>',
    alerts.map((a) => '• ' + (labels[a] || a)).join('\n'),
    '',
    checkText(site, check),
  ].join('\n');
}

export async function sendEmail(env, { to, subject, text }) {
  const from = env.SITECHECK_FROM || 'sitecheck@mdm1.org';
  if (env.SITECHECK_EMAIL && typeof env.SITECHECK_EMAIL.send === 'function') {
    try {
      await env.SITECHECK_EMAIL.send({ to, from, subject, text });
      return { ok: true, via: 'cloudflare-email' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
    }
  }
  if (env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!res.ok) return { ok: false, error: 'resend http ' + res.status };
      return { ok: true, via: 'resend' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
    }
  }
  return { ok: false, skipped: 'email provider not configured' };
}

export async function subscribe(env, store, body, deps = {}) {
  const url = normalizeSiteUrl(body && body.url);
  if (!url) return { ok: false, status: 400, error: 'invalid site url' };
  if (!emailLooksValid(body && body.email)) return { ok: false, status: 400, error: 'invalid email' };
  if (body && body.consent !== true) return { ok: false, status: 400, error: 'consent required' };
  const host = hostFromUrl(url);
  if (!host) return { ok: false, status: 400, error: 'invalid host' };
  const now = deps.now || new Date();
  const id = newId('s_');
  const token = randomToken();
  try {
    await store.createSite({ id, url: url.replace(/\/$/, ''), host, email: String(body.email).trim().toLowerCase(), token, createdAt: now.toISOString() });
  } catch (e) {
    // UNIQUE(email, host) is the duplicate guard.
    return { ok: false, status: 409, error: 'already subscribed' };
  }
  return { ok: true, id, token, host, verifyRequired: true };
}

export async function sendVerification(env, site, origin) {
  const base = origin || env.SITECHECK_PUBLIC_URL || 'https://mdm1.org';
  const link = `${String(base).replace(/\/$/, '')}/sitecheck/verify?token=${encodeURIComponent(site.token)}`;
  return sendEmail(env, {
    to: site.email,
    subject: 'Confirm your MDM1 site check',
    text: `Confirm the weekly site check for ${site.url}:\n${link}\n\nIf you did not ask for this, ignore the message.`,
  });
}

export function weeklyReportText(site, checks) {
  const latest = checks[0];
  const ok = checks.filter((c) => c.ok).length;
  const avg = checks.length ? Math.round(checks.reduce((n, c) => n + (c.latency_ms || 0), 0) / checks.length) : null;
  return [
    `<b>التقرير الأسبوعي — ${site.host}</b>`,
    `الفحوصات: ${checks.length} · ناجحة: ${ok}`,
    latest ? `آخر حالة: ${latest.ok ? 'تعمل' : 'متوقفة'} · HTTP ${latest.http_status || '—'} · ${latest.latency_ms || '—'} ms` : 'لا توجد فحوصات بعد',
    latest && latest.ssl_days != null ? `SSL: ${latest.ssl_days} يومًا متبقية` : 'SSL: غير متحقق',
    avg != null ? `متوسط الاستجابة: ${avg} ms` : '',
    '',
    'للإلغاء: أرسل «إلغاء» إلى info@mdm1.org.',
  ].filter(Boolean).join('\n');
}

export { toIsoDay };
