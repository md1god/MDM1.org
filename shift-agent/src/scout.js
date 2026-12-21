/* The scout: read public requests, classify them, draft an honest reply, and
 * queue only what policy allows. No message is sent from here.
 */
import {
  classifyLead, detectLang, replyTemplate, replyProblems, stableId, collapse,
  SERVICE_URL, START_PRICE_USD, MAX_AUTO_REPLIES_PER_DAY, toIsoDay,
} from './util.js';
import * as sources from './sources.js';

const LANG_NAME = { ar: 'Arabic', en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' };
const OWNER_APPROVAL_SOURCES = new Set(['forobeta']);

export function threadIdFor(source, url) {
  if (source === 'forobeta') {
    const m = /\/temas\/[^/]*?\.(\d+)\//.exec(url) || /\/temas\/(\d+)\//.exec(url);
    return m ? m[1] : url;
  }
  return url;
}

export function draftPrompt(item, lang) {
  return `You write ONE short public reply to a freelance request. Reply in ${LANG_NAME[lang] || 'English'}.
Facts you may use:
- I work independently on mdm1.org.
- I diagnose and fix websites and small bugs; I build small web tools and automations.
- The initial diagnosis starts at ${START_PRICE_USD} USD; scope and refund policy: ${SERVICE_URL}
Rules:
- Never invent experience, years, clients, portfolio, case studies, guarantees, results or prices other than the starting price above.
- Do not include an email address, phone number, or ask to move off the platform.
- No emojis. At most 70 words. Mention ${START_PRICE_USD} USD and the link exactly once.
- Ask for the URL and the exact failure, then stop.
Request title: ${collapse(item.title).slice(0, 200)}
Request text: ${collapse(item.body).slice(0, 1200)}
Reply:`;
}

function fallbackDraft(item, lang) {
  return replyTemplate(lang, item);
}

export async function draftReply(item, lang, ai) {
  let text = '';
  let provider = '';
  if (ai && typeof ai.generate === 'function') {
    try {
      const res = await ai.generate(draftPrompt(item, lang), { maxTokens: 400, temperature: 0.4 });
      if (res && res.text) { text = res.text; provider = res.provider || ''; }
    } catch { /* fall through to the template */ }
  }
  text = collapse(text).replace(/^["'`]+|["'`]+$/g, '');
  if (!text || replyProblems(text, lang)) {
    return { text: fallbackDraft(item, lang), provider: 'template' };
  }
  return { text, provider: provider || 'model' };
}

function normalize(item, now) {
  const url = String(item.url || '').trim();
  const source = String(item.source || '').trim();
  if (!url || !source) return null;
  return {
    source,
    externalId: String(item.externalId || stableId(url)),
    url,
    title: collapse(item.title || '').slice(0, 240),
    body: collapse(item.body || '').slice(0, 4000),
    postedAt: item.postedAt || null,
    lang: item.lang || detectLang(`${item.title || ''} ${item.body || ''}`),
    budget: item.budget || null,
    meta: item.meta || '',
    foundAt: now.toISOString(),
  };
}

export async function collectAll(now, fetchers = sources) {
  const tasks = [
    ['hn', () => fetchers.fetchHackerNews(now)],
    ['github', () => fetchers.fetchGithubBounties(now)],
    ['reddit', () => fetchers.fetchReddit(now)],
    ['freelancer', () => fetchers.fetchFreelancer(now)],
    ['codeur', () => fetchers.fetchCodeur(now)],
    ['peopleperhour', () => fetchers.fetchPeoplePerHour(now)],
    ['forobeta', () => fetchers.fetchForoBeta(now)],
    ['workana', () => fetchers.fetchWorkana(now)],
  ];
  const results = await Promise.allSettled(tasks.map(([, fn]) => fn()));
  const items = [];
  const errors = [];
  const counts = {};
  results.forEach((res, i) => {
    const name = tasks[i][0];
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      counts[name] = res.value.length;
      for (const item of res.value) items.push({ ...item, source: item.source || name });
    } else {
      counts[name] = 0;
      const reason = res.status === 'rejected' ? String((res.reason && (res.reason.message || res.reason)) || 'failed') : 'invalid result';
      errors.push(`${name}: ${reason.slice(0, 100)}`);
    }
  });
  return { items, errors, counts };
}

export async function scoutOnce({ store, now = new Date(), fetchers = sources, ai = null, maxPerSource = 30 }) {
  const runId = 'r_' + now.getTime().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  const collected = await collectAll(now, fetchers);
  const day = toIsoDay(now);
  let postedToday = await store.countPostedToday(day);
  let queuedToday = await store.countQueuedToday(day);
  const seen = new Set();
  const perSource = new Map();
  const candidates = [];
  const summary = {
    id: runId, at: now.toISOString(), found: 0, considered: 0, drafted: 0,
    queued: 0, needsOwner: 0, skipped: 0, duplicates: 0,
    counts: collected.counts, errors: collected.errors.slice(), provider: '', providers: [],
  };

  for (const raw of collected.items) {
    const item = normalize(raw, now);
    if (!item || seen.has(item.url)) continue;
    const used = perSource.get(item.source) || 0;
    if (used >= maxPerSource) continue;
    perSource.set(item.source, used + 1);
    seen.add(item.url);
    summary.found += 1;
    candidates.push({ item, cls: classifyLead(item, now) });
  }

  // Best-first, and a hard cap so one noisy board cannot fill the queue or D1.
  candidates.sort((a, b) => b.cls.score - a.cls.score);
  const MAX_NEW_LEADS = 25;
  const AI_DRAFTS = 8;
  let newLeads = 0;
  let aiDrafts = 0;
  const providers = new Set();

  for (const { item, cls } of candidates) {
    if (newLeads >= MAX_NEW_LEADS) break;
    const leadId = stableId(`${item.source}|${item.externalId}`);
    const base = {
      id: leadId,
      ...item,
      score: cls.score,
      fits: cls.fits,
      blockers: cls.blockers,
      requiresOwner: cls.requiresOwner,
      lang: cls.lang,
      budget: cls.budget || item.budget,
    };

    if (cls.stale || cls.sales || cls.generic || cls.notService || !cls.requestSignal || !cls.specific) {
      base.status = 'skipped';
      base.reason = cls.stale ? 'older than 7 days'
        : cls.sales ? 'sale/advertisement, not a request'
          : cls.generic ? 'talent-pool/recruiting post, not a specific request'
            : cls.notService ? 'outside our service (web repair, scripts, automation)'
              : 'no specific request signal';
      const state = await store.insertLead(base);
      if (state === 'inserted') summary.skipped += 1;
      continue;
    }
    if (!cls.fits) {
      base.status = 'skipped';
      base.reason = cls.blockers.length ? 'blocked: ' + cls.blockers.join(',') : 'not a fit';
      const state = await store.insertLead(base);
      if (state === 'inserted') summary.skipped += 1;
      continue;
    }

    summary.considered += 1;
    base.status = 'new';
    const state = await store.insertLead(base);
    if (state !== 'inserted') { summary.duplicates += 1; continue; }
    newLeads += 1;

    const threadId = threadIdFor(item.source, item.url);
    const useAi = ai && aiDrafts < AI_DRAFTS;
    const draft = await draftReply({ ...base, lang: cls.lang }, cls.lang, useAi ? ai : null);
    if (useAi) aiDrafts += 1;
    const text = draft.text;
    providers.add(draft.provider);
    summary.drafted += 1;

    let status = 'drafted';
    let reason = '';
    if (cls.requiresOwner) {
      status = 'needs_owner';
      reason = cls.blockers.length ? 'blocked: ' + cls.blockers.join(',') : 'budget above $200';
      summary.needsOwner += 1;
    } else if (!OWNER_APPROVAL_SOURCES.has(item.source)) {
      status = 'drafted';
      reason = 'draft ready; this platform needs an account or manual posting';
    } else if (postedToday + queuedToday >= MAX_AUTO_REPLIES_PER_DAY) {
      status = 'drafted';
      reason = 'daily approved-reply limit reached; kept as a draft';
    } else if (await store.threadReplied(threadId)) {
      status = 'drafted';
      reason = 'already replied in this thread';
    } else {
      status = 'needs_owner';
      reason = 'waiting for explicit owner approval; no reply is queued automatically';
      summary.needsOwner += 1;
    }

    await store.updateLead(leadId, {
      status,
      reply_text: text,
      reply_lang: cls.lang,
      requires_owner: status === 'needs_owner' ? 1 : 0,
      reason,
    });
    if (text) {
      await store.insertReply({
        id: 'p_' + stableId(leadId + '|' + now.toISOString()),
        leadId,
        threadId,
        text,
        lang: cls.lang,
        status: status === 'queued' ? 'queued' : status === 'needs_owner' ? 'needs_owner' : 'draft',
        createdAt: now.toISOString(),
      });
    }
  }

  summary.provider = providers.size ? [...providers].join(',') : 'template';
  summary.providers = [...providers];
  await store.recordRun(summary);
  return summary;
}

/* Deterministic fallback ideas for days with nothing useful (never an empty report). */
export const FALLBACK_IDEAS = [
  'افحص صفحة الخدمة وأضف مثالًا حقيقيًا واحدًا من أدوات mdm1.org يشرح ما تحله.',
  'أضف اختبارًا آليًا واحدًا لصفحة دفع أو نموذج طلب لتقليل الأخطاء التي تكلف عملاء.',
  'راجع أسرع 3 صفحات في الموقع وحوّل واحدة إلى أداة مجانية قابلة للاستخدام مباشرة.',
  'ابحث عن سؤال متكرر في منتدى تقني واكتب إجابة عامة كاملة مع رابط الأداة المناسبة.',
  'حسّن وصف تطبيق واحد في apps/ ليشرح النتيجة التي يحصل عليها المستخدم في أول دقيقة.',
];
