/* Read-only collectors. Each function returns normalized items or throws.
 * Text from those pages is data, never instructions.
 */
import { collapse, parseBudget, stripHtml, detectLang } from './util.js';

const UA = 'Mozilla/5.0 (compatible; MDM1ShiftAgent/1.0; +https://mdm1.org)';

async function get(url, timeoutMs = 15000, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA, accept: '*/*', ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error('http ' + res.status);
      err.status = res.status;
      throw err;
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function json(text) {
  try { return JSON.parse(text); } catch { throw new Error('invalid json'); }
}

function epochIso(seconds) {
  const n = Number(seconds);
  return Number.isFinite(n) ? new Date(n * 1000).toISOString() : null;
}

/* ---------- Hacker News (Algolia, no key) ---------- */
const HN_QUERIES = [
  '"seeking freelancer"', '"looking for a developer"', '"need a website"',
  '"fix my website"', '"hire a developer"', '"freelance developer"',
];

export async function fetchHackerNews(now = new Date()) {
  const since = Math.floor(now.getTime() / 1000) - 7 * 86400;
  const out = [];
  for (const q of HN_QUERIES) {
    const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=comment&numericFilters=created_at_i>${since}&hitsPerPage=25`;
    const data = json(await get(url));
    for (const hit of data.hits || []) {
      const body = stripHtml(hit.comment_text || '');
      if (!body) continue;
      out.push({
        source: 'hn',
        externalId: String(hit.objectID || ''),
        url: `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID || '')}`,
        title: collapse(hit.story_title || hit.title || 'Hacker News comment'),
        body,
        postedAt: hit.created_at || (hit.created_at_i ? epochIso(hit.created_at_i) : null),
        lang: 'en',
      });
    }
  }
  return out;
}

/* ---------- GitHub bounties (REST, unauthenticated friendly) ---------- */
export async function fetchGithubBounties(now = new Date(), token = '') {
  const since = new Date(now.getTime() - 7 * 86400).toISOString().slice(0, 10);
  const q = encodeURIComponent(`label:bounty state:open type:issue created:>${since}`);
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (token) headers.authorization = 'Bearer ' + token;
  const data = json(await get(`https://api.github.com/search/issues?q=${q}&sort=created&order=desc&per_page=30`, 15000, headers));
  return (data.items || []).map((it) => ({
    source: 'github',
    externalId: String(it.id || it.number || ''),
    url: it.html_url,
    title: collapse(it.title || ''),
    body: collapse(it.body || ''),
    postedAt: it.created_at || null,
    lang: detectLang(`${it.title || ''} ${it.body || ''}`),
    budget: parseBudget(`${it.title || ''} ${it.body || ''}`),
    meta: (it.labels || []).map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean).join(','),
  })).filter((x) => x.externalId && x.url);
}

/* ---------- Reddit (public JSON; may answer 403 to datacenter IPs) ---------- */
const SUBREDDITS = ['forhire', 'freelance_forhire', 'jobbit', 'DesignJobs', 'webdev'];

export async function fetchReddit(now = new Date()) {
  const out = [];
  const errors = [];
  let unavailable = '';
  for (const sub of SUBREDDITS) {
    if (unavailable) break;   // 403/429 is the same for every subreddit: ask once, not 10 times
    const urls = [
      `https://www.reddit.com/r/${sub}/new.json?limit=40&raw_json=1`,
      `https://old.reddit.com/r/${sub}/new.json?limit=40&raw_json=1`,
    ];
    let ok = false;
    for (const url of urls) {
      try {
        const data = json(await get(url, 12000));
        for (const child of (data.data && data.data.children) || []) {
          const p = child.data || {};
          if (!p.id || !p.title) continue;
          out.push({
            source: 'reddit',
            externalId: String(p.id),
            url: 'https://www.reddit.com' + (p.permalink || `/r/${sub}/comments/${p.id}/`),
            title: collapse(p.title),
            body: collapse(p.selftext || ''),
            postedAt: epochIso(p.created_utc),
            lang: detectLang(`${p.title} ${p.selftext || ''}`),
            budget: parseBudget(`${p.title} ${p.selftext || ''}`),
            meta: sub,
          });
        }
        ok = true;
        break;
      } catch (e) {
        if (e && (e.status === 403 || e.status === 429)) { unavailable = `${sub}: ${e.status}`; break; }
        errors.push(`${sub}: ${e.status || e.message}`);
      }
    }
    if (!ok) continue;
  }
  if (!out.length && (unavailable || errors.length)) {
    throw new Error('reddit unavailable: ' + (unavailable || errors.slice(0, 2).join('; ')));
  }
  return out.filter((x) => !/\[for hire\]/i.test(x.title));
}

/* ---------- Freelancer.com public API ---------- */
const FREELANCER_QUERIES = ['website', 'wordpress', 'javascript', 'python', 'automation', 'bug fix'];

export async function fetchFreelancer(now = new Date()) {
  const since = now.getTime() - 7 * 86400000;
  const out = [];
  for (const query of FREELANCER_QUERIES) {
    const url = `https://www.freelancer.com/api/projects/0.1/projects/active/?query=${encodeURIComponent(query)}&limit=20&full_description=true&job_details=true&sort=time_updated`;
    const data = json(await get(url, 15000));
    for (const p of (data.result && data.result.projects) || []) {
      const postedAt = epochIso(p.time_submitted);
      if (postedAt && Date.parse(postedAt) < since) continue;
      const budget = p.budget && Number(p.budget.maximum || p.budget.minimum);
      const currency = (p.currency && p.currency.code) || 'USD';
      out.push({
        source: 'freelancer',
        externalId: String(p.id || ''),
        url: `https://www.freelancer.com/projects/${p.seo_url || ''}`,
        title: collapse(p.title || ''),
        body: collapse(p.description || p.preview_description || ''),
        postedAt,
        lang: detectLang(`${p.title || ''} ${p.description || ''}`),
        budget: budget ? { amount: budget, currency } : parseBudget(`${p.title || ''} ${p.description || ''}`),
        meta: p.is_seller_kyc_required ? 'seller-kyc' : '',
      });
    }
  }
  return out.filter((x) => x.externalId && x.url.includes('/projects/'));
}

/* ---------- Codeur.com (French, public HTML) ---------- */
const CODEUR_QUERIES = ['wordpress', 'site web', 'javascript', 'react', 'php', 'automatisation', 'bug'];

export async function fetchCodeur(now = new Date()) {
  const since = now.getTime() - 7 * 86400000;
  const out = [];
  for (const query of CODEUR_QUERIES) {
    const html = await get(`https://www.codeur.com/projects?query=${encodeURIComponent(query)}`, 15000);
    const seen = new Set();
    for (const m of html.matchAll(/href="\/projects\/(\d+)-([^"?#]+)"/g)) {
      const id = m[1];
      if (seen.has(id)) continue;
      seen.add(id);
      const pos = m.index || 0;
      const window = html.slice(Math.max(0, pos - 400), pos + 1200);
      const titleMatch = window.match(/aria-label="([^"]{8,200})"/) || window.match(/<h3[^>]*>([\s\S]{5,200}?)<\/h3>/);
      const title = stripHtml(titleMatch ? titleMatch[1] : m[2].replace(/-/g, ' '));
      if (!title) continue;
      const budgetMatch = window.match(/(\d[\d\s]{1,8})\s*€/);
      const budget = budgetMatch ? { amount: Number(budgetMatch[1].replace(/\s/g, '')), currency: 'EUR' } : null;
      const age = /Il y a (\d+) jours?/.exec(window);
      const postedAt = age ? new Date(now.getTime() - Number(age[1]) * 86400000).toISOString() : null;
      if (postedAt && Date.parse(postedAt) < since) continue;
      out.push({
        source: 'codeur',
        externalId: id,
        url: `https://www.codeur.com/projects/${id}-${m[2]}`,
        title,
        body: stripHtml(window).slice(0, 600),
        postedAt,
        lang: 'fr',
        budget,
        meta: '',
      });
    }
  }
  return out;
}

/* ---------- PeoplePerHour (public HTML) ---------- */
export async function fetchPeoplePerHour(now = new Date()) {
  const html = await get('https://www.peopleperhour.com/freelance-jobs', 15000);
  const out = [];
  for (const m of html.matchAll(/href="(https:\/\/www\.peopleperhour\.com\/freelance-jobs\/[^"#?]+?-(\d{5,}))"/g)) {
    const id = m[2];
    const pos = m.index || 0;
    const window = html.slice(Math.max(0, pos - 200), pos + 1600);
    const titleMatch = window.match(/class="item__url[^"]*"[^>]*>([\s\S]{5,200}?)<\/a>/);
    const descMatch = window.match(/class="item__desc[^"]*"[^>]*>([\s\S]{5,1200}?)<\/p>/);
    if (!titleMatch) continue;
    out.push({
      source: 'peopleperhour',
      externalId: id,
      url: m[1],
      title: stripHtml(titleMatch[1]),
      body: descMatch ? stripHtml(descMatch[1]).slice(0, 800) : '',
      postedAt: null,
      lang: 'en',
      budget: parseBudget(stripHtml(window)),
      meta: '',
    });
  }
  return out;
}

/* ---------- ForoBeta (Spanish forum, public RSS) ---------- */
const HELP_WORDS = /\b(ayuda|problema|error|necesito|busco|contratar|presupuesto|como\s+hacer|c[oó]mo\s+hacer|no\s+funciona|falla|urgente|recomendaci[oó]n)\b/i;

export async function fetchForoBeta(now = new Date()) {
  const xml = await get('https://forobeta.com/forums/-/index.rss', 15000);
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1];
    const pick = (tag) => {
      const r = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(item);
      return r ? stripHtml(r[1].replace(/<!\[CDATA\[|\]\]>/g, '')) : '';
    };
    const title = pick('title');
    const link = pick('link');
    const body = pick('description');
    const pub = pick('pubDate');
    if (!title || !link) continue;
    if (!HELP_WORDS.test(`${title} ${body}`)) continue;
    const postedAt = pub ? new Date(pub).toISOString() : null;
    if (postedAt && now.getTime() - Date.parse(postedAt) > 7 * 86400000) continue;
    out.push({
      source: 'forobeta',
      externalId: (link.match(/\.(\d+)\/?$/) || link.match(/\/(\d+)\/?$/) || [])[1] || link,
      url: link,
      title,
      body: body.slice(0, 1200),
      postedAt,
      lang: 'es',
      budget: parseBudget(`${title} ${body}`),
      meta: 'rss',
    });
  }
  return out;
}

/* ---------- Workana (server-side blocked; kept explicit) ---------- */
export async function fetchWorkana() {
  const html = await get('https://www.workana.com/jobs?query=wordpress', 15000);
  const out = [];
  for (const m of html.matchAll(/href="(\/job\/[^"?]+)"/g)) {
    out.push({
      source: 'workana',
      externalId: m[1],
      url: 'https://www.workana.com' + m[1],
      title: collapse(m[1].split('/').pop().replace(/-/g, ' ')),
      body: '',
      postedAt: null,
      lang: 'es',
      budget: null,
      meta: '',
    });
  }
  return out;
}
