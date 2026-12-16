/* Pure helpers for the shift agent: no I/O, so every rule is unit-tested. */

export const SERVICE_URL = 'https://mdm1.org/services/';
export const START_PRICE_USD = 49;
export const MAX_AUTO_REPLIES_PER_DAY = 5;
export const MAX_LEAD_AGE_DAYS = 7;
export const OWNER_DECISION_BUDGET_USD = 200;

const ARABIC = /[\u0600-\u06ff]/;
const HINTS = {
  es: /\b(hola|necesito|busco|presupuesto|puedes|ayuda|sitio|web|precio|trabajo|error|arreglar|página|tienda)\b/i,
  fr: /\b(bonjour|besoin|cherche|budget|pouvez|aide|site|prix|travail|erreur|réparer|page|boutique)\b/i,
  de: /\b(hallo|brauche|suche|budget|können|hilfe|seite|preis|arbeit|fehler|reparieren)\b/i,
  pt: /\b(olá|ola|preciso|procuro|orçamento|orcamento|pode|ajuda|site|preço|preco|trabalho|erro|corrigir)\b/i,
  en: /\b(hello|need|looking|budget|can you|help|website|price|work|error|fix|page|shop)\b/i,
};

const FIT_WORDS = [
  'website', 'web site', 'webpage', 'landing', 'wordpress', 'woocommerce', 'shopify', 'elementor',
  'html', 'css', 'javascript', 'typescript', 'react', 'next.js', 'nextjs', 'node', 'php', 'python',
  'bug', 'fix', 'broken', 'error', 'repair', 'slow', 'speed', 'performance', 'seo', 'malware',
  'hacked', 'security', 'ssl', 'https', 'api', 'automation', 'automate', 'script', 'scraper',
  'scrape', 'bot', 'integration', 'migration', 'excel', 'invoice', 'inventory', 'form', 'checkout',
  'stripe', 'paypal', 'dns', 'hosting', 'cpanel', 'backup', 'email', 'smtp',
  'sitio', 'página', 'pagina', 'tienda', 'web', 'arreglar', 'reparar', 'error', 'lento', 'seguridad',
  'site', 'page', 'boutique', 'réparer', 'reparer', 'lent', 'sécurité', 'securite', 'fehler',
  'langsam', 'sicherheit', 'preciso', 'corrigir', 'lento', 'segurança', 'seguranca',
];

const BLOCKERS = [
  ['payment', /\b(registration|sign-?up|membership|application|platform)\s+fee\b|\bpay\s+(a|to|for)\s+(fee|apply|application)|\bdeposit\s+required\b|\bpague\s+para\s+(aplicar|postular)|\btasa\s+de\s+inscripci[oó]n\b/i],
  ['identity', /\b(kyc|identity\s+verification|verify\s+your\s+identity|passport|background\s+check|documento\s+de\s+identidad|verificaci[oó]n\s+de\s+identidad|verificaci[oó]n\s+de\s+identidade)\b/i],
  ['test', /\b(unpaid\s+test|test\s+task|trial\s+task|prueba\s+gratis|prueba\s+t[eé]cnica\s+gratis|take\s+a\s+test|skills?\s+assessment)\b/i],
  ['subscription', /\b(subscription\s+required|paid\s+membership|members[- ]only|suscripci[oó]n\s+requerida|abonnement\s+requis)\b/i],
  ['contract', /\b(nda|non-?disclosure|contrato\s+de\s+confidencialidad| confidentiality agreement)\b/i],
  ['approval', /\b(profile\s+(must\s+be\s+)?approved|approval\s+required|account\s+under\s+review|cuenta\s+en\s+revisi[oó]n)\b/i],
];

const SALES = /\b(vendo|venta|compro|exchange|recarga|cuenta\s+privada|lo\s+mejor\s+en\s+precio|descuento|promoci[oó]n|gratis\s+para\s+siempre|curso|ebook)\b/i;
const REQUEST_SIGNAL = /\b(need|necesito|busco|looking\s+for|recherche|cherche|hiring|hire|contratar|ayuda|help|fix|arreglar|reparar|error|broken|problema|problem|presupuesto|budget|quote|proposal|project|proyecto)\b/i;
const GENERIC_RECRUITING = /\b(long[- ]term\s+collaboration|collaborate\s+with\s+(skilled\s+)?freelancers|join\s+our\s+team|join\s+(our|the)\s+(program|platform)|talent\s+pool|agencies?\s+(only|welcome)|subcontract|full[- ]time|part[- ]time|salary|per\s+month|empleo|puesto\s+de\s+trabajo|job\s+offer|experts?\s+wanted|multiple\s+(positions|openings|roles)|\d+\+?\s+openings?\b|we\s+pay\s+you|what\s+we(?:'| a)re\s+offering|definition\s+of\s+done|in\s+your\s+bid|create\s+(?:an\s+)?account\s+at|sign\s+up\s+(?:now|today|here)|onboard)\b/i;
const NOT_SERVICE = /\b(seo\s+(?:expert|specialist|consultant|agency)|growth\s+marketer|social\s+media\s+(?:manager|marketer)|copywriter|content\s+writer|data\s+entry|virtual\s+assistant|telemarket(?:ing|er)|sales\s+(?:agent|representative)|commission\s+(?:only|based|sales)|logo\s+design|video\s+editor|voice\s+over|translat(?:or|ion)\s+(?:only|services?)|accountant|bookkeep(?:er|ing))\b/i;
const SPECIFIC = /\b(fix|bug|error|broken|slow|speed|hacked|malware|landing|wordpress|woocommerce|shopify|react|next\.?js|automation|api|checkout|migration|scrape|ssl|dns|smtp|elementor|php|python|javascript|responsive|corporate|sitio\s+web|site\s+web|website|arreglar|reparar|reparer|corrigir|corriger)\b/i;
const FORBIDDEN_CLAIM = /\b(\d+\+?\s+years?(\s+of)?\s+experience|portfolio|garantiz|guarantee|100\s*%|miles\s+de\s+clientes|thousands\s+of\s+clients|casos\s+de\s+[eé]xito|case\s+studies)\b/i;

/* Plain text from our own Telegram-style markup: strip tags until none remain. */
export function tagsToText(html) {
  let out = String(html == null ? '' : html);
  for (let i = 0; i < 10; i++) {
    const next = out.replace(/<[^<>]*>/g, '');
    if (next === out) break;
    out = next;
  }
  return out.replace(/[<>]/g, '');
}

export function collapse(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
}

export function stripHtml(html) {
  return collapse(
    String(html == null ? '' : html)
      .replace(/<script[\s\S]*?<\/script\s*[^>]*>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style\s*[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&amp;/gi, '&')
  );
}

/* A short stable id. Not a security boundary: used only for dedupe keys. */
export function stableId(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  const s = String(input);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function detectLang(text) {
  const t = String(text || '');
  if (ARABIC.test(t)) return 'ar';
  let best = 'en';
  let score = 0;
  for (const [lang, rx] of Object.entries(HINTS)) {
    const hits = (t.match(new RegExp(rx.source, 'gi')) || []).length;
    if (hits > score) { score = hits; best = lang; }
  }
  return best;
}

/* Approximate USD values, used only to decide "needs the owner's approval".
 * Exact billing is never computed from these. Update when rates drift a lot. */
export const USD_APPROX = {
  USD: 1, EUR: 1.08, GBP: 1.27, CAD: 0.72, AUD: 0.66, CHF: 1.13,
  INR: 0.012, BRL: 0.17, MXN: 0.05, ARS: 0.0007, CLP: 0.001, COP: 0.00025,
  PKR: 0.0036, NGN: 0.00065, EGP: 0.02, AED: 0.27, SAR: 0.27, TRY: 0.028,
  ZAR: 0.055, IDR: 0.000062, PHP: 0.017, VND: 0.00004, THB: 0.028,
  CNY: 0.14, JPY: 0.0064, KRW: 0.00072, UAH: 0.024, RON: 0.22, PLN: 0.25,
  CZK: 0.043, HUF: 0.0028, BGN: 0.55, SEK: 0.095, NOK: 0.094, DKK: 0.145,
  ILS: 0.27, MYR: 0.22, SGD: 0.74, HKD: 0.13, TWD: 0.031, RUB: 0.011,
};

export function usdApprox(budget) {
  if (!budget || !Number.isFinite(budget.amount)) return null;
  const rate = USD_APPROX[String(budget.currency || 'USD').toUpperCase()];
  return rate == null ? null : Math.round(budget.amount * rate);
}

export function parseBudget(text) {
  const t = collapse(text);
  const results = [];
  const rangePatterns = [
    /(?:US\$|\$|USD)\s*([\d][\d,.]*)\s*[-–]\s*(?:US\$|\$|USD)?\s*([\d][\d,.]*)/gi,
    /([\d][\d,.]*)\s*(?:-|–|to)\s*([\d][\d,.]*)\s*(?:US\$|USD|dollars?)/gi,
  ];
  for (const rx of rangePatterns) {
    for (const m of t.matchAll(rx)) {
      for (const raw of [m[1], m[2]]) {
        const n = Number(String(raw).replace(/,/g, ''));
        if (Number.isFinite(n) && n > 0 && n < 1000000) {
          results.push({ amount: n, currency: /€|EUR/i.test(m[0]) ? 'EUR' : 'USD' });
        }
      }
    }
  }
  const patterns = [
    /(?:US\$|\$|USD)\s*([\d][\d,.]*)/gi,
    /([\d][\d,.]*)\s*(?:US\$|USD|dollars?)/gi,
    /(?:€|EUR)\s*([\d][\d,.]*)/gi,
    /([\d][\d,.]*)\s*(?:€|EUR|euros?)/gi,
    /(?:£|GBP)\s*([\d][\d,.]*)/gi,
    /([\d][\d,.]*)\s*(?:£|GBP|pounds?)/gi,
    /([\d][\d,.]*)\s*(?:₹|INR|rupees?)/gi,
    /(?:₹|INR)\s*([\d][\d,.]*)/gi,
    /R\$\s*([\d][\d,.]*)/gi,
    /([\d][\d,.]*)\s*(?:BRL|reais)\b/gi,
  ];
  for (const rx of patterns) {
    for (const m of t.matchAll(rx)) {
      const n = Number(String(m[1]).replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0 && n < 1000000) {
        const currency = /£|GBP|pounds?/i.test(m[0]) ? 'GBP'
          : /₹|INR|rupees?/i.test(m[0]) ? 'INR'
            : /R\$|BRL|reais/i.test(m[0]) ? 'BRL'
              : /€|EUR|euros?/i.test(m[0]) ? 'EUR' : 'USD';
        results.push({ amount: n, currency });
      }
    }
  }
  if (!results.length) return null;
  // A range such as "$200-500" keeps the higher bound: it is the amount that needs approval.
  return results.reduce((a, b) => (b.amount > a.amount ? b : a));
}

export function findBlockers(text) {
  const t = String(text || '');
  const found = [];
  for (const [name, rx] of BLOCKERS) if (rx.test(t)) found.push(name);
  return found;
}

export function fitScore(text) {
  const t = String(text || '').toLowerCase();
  let score = 0;
  for (const word of FIT_WORDS) {
    if (t.includes(word)) score += 1;
  }
  return score;
}

export function isSalesPost(text) {
  return SALES.test(String(text || ''));
}

export function isFresh(postedAt, now, days = MAX_LEAD_AGE_DAYS) {
  if (!postedAt) return true;
  const ts = Date.parse(postedAt);
  if (!Number.isFinite(ts)) return true;
  return now.getTime() - ts <= days * 86400000 && ts <= now.getTime() + 86400000;
}

export function classifyLead(item, now = new Date()) {
  const text = collapse(`${item.title || ''} ${item.body || ''}`);
  const blockers = findBlockers(text);
  const sales = isSalesPost(text);
  const generic = GENERIC_RECRUITING.test(text);
  const notService = NOT_SERVICE.test(text);
  const requestSignal = REQUEST_SIGNAL.test(text);
  const specific = SPECIFIC.test(text);
  const budget = item.budget || parseBudget(text);
  const usd = usdApprox(budget);
  let score = Math.min(fitScore(text), 6);
  if (specific) score += 2;
  if (requestSignal) score += 1;
  if (budget) score += usd != null && usd >= 40 ? 3 : 1;
  if (item.postedAt && isFresh(item.postedAt, now)) score += 1;
  if (blockers.length) score -= 2 * blockers.length;
  if (sales || generic || notService) score -= 8;
  // Payment, paid membership and "review takes days" are ignored: they cannot
  // become work for a solo developer today. Identity, unpaid tests and NDAs are
  // surfaced to the owner instead of being silently dropped.
  const hardIgnore = sales || generic || notService || !requestSignal || !specific ||
    blockers.some((b) => ['payment', 'subscription', 'approval'].includes(b));
  const needsOwnerBlocker = blockers.some((b) => ['identity', 'test', 'contract'].includes(b));
  const budgetOver = usd != null && usd > OWNER_DECISION_BUDGET_USD;
  const fits = !hardIgnore && score >= 6;
  return {
    score,
    fits,
    sales,
    generic,
    notService,
    requestSignal,
    specific,
    blockers,
    budget,
    usd,
    hardIgnore,
    needsOwnerBlocker,
    lang: item.lang || detectLang(text),
    requiresOwner: needsOwnerBlocker || budgetOver,
    stale: !isFresh(item.postedAt, now),
  };
}

export function replyTemplate(lang, item) {
  const title = collapse(item.title || '').slice(0, 120);
  const body = {
    es: `Hola. Vi tu solicitud («${title}») y puedo ayudar con el sitio, el error o la automatización que describes. Trabajo de forma independiente en mdm1.org: diagnóstico, corrección y herramientas web pequeñas. El diagnóstico inicial empieza en 49 USD y el alcance está aquí: ${SERVICE_URL} Si me confirmas la URL y qué falla exactamente, te digo si puedo resolverlo y en cuánto tiempo.`,
    en: `Hi. I saw your request ("${title}") and I can help with the site, bug or automation you describe. I work independently on mdm1.org: diagnosis, fixes and small web tools. The initial diagnosis starts at 49 USD and the scope is here: ${SERVICE_URL} If you confirm the URL and what exactly fails, I will tell you whether I can fix it and how long it takes.`,
    fr: `Bonjour. J'ai vu votre demande (« ${title} ») et je peux aider sur le site, le bug ou l'automatisation décrits. Je travaille en indépendant sur mdm1.org : diagnostic, corrections et petits outils web. Le diagnostic initial commence à 49 USD et le périmètre est ici : ${SERVICE_URL} Si vous confirmez l'URL et ce qui ne fonctionne pas, je vous dis si je peux le résoudre et sous quel délai.`,
    de: `Hallo. Ich habe Ihre Anfrage („${title}“) gesehen und kann bei der Website, dem Fehler oder der Automatisierung helfen. Ich arbeite selbstständig auf mdm1.org: Diagnose, Korrekturen und kleine Web-Tools. Die Erstdiagnose beginnt bei 49 USD, der Umfang steht hier: ${SERVICE_URL} Wenn Sie die URL und den genauen Fehler nennen, sage ich Ihnen, ob und wie schnell ich das lösen kann.`,
    pt: `Olá. Vi seu pedido ("${title}") e posso ajudar com o site, o erro ou a automação descritos. Trabalho de forma independente no mdm1.org: diagnóstico, correções e pequenas ferramentas web. O diagnóstico inicial começa em 49 USD e o escopo está aqui: ${SERVICE_URL} Se confirmar a URL e o que exatamente falha, digo se posso resolver e em quanto tempo.`,
    ar: `مرحبًا. شفت طلبك («${title}») وأقدر أساعد في الموقع أو الخطأ أو الأتمتة اللي بتوصفها. أعمل بشكل مستقل على mdm1.org: تشخيص وإصلاح وأدوات ويب صغيرة. التشخيص المبدئي يبدأ من 49 دولارًا والتفاصيل هنا: ${SERVICE_URL} لو بعتلي رابط الموقع والمشكلة بالتحديد، أقولك أقدر أحلها ولا لأ وفي كم يوم.`,
  };
  return body[lang] || body.en;
}

export function replyProblems(text, lang) {
  const t = collapse(text);
  if (t.length < 40) return 'too short';
  if (t.length > 900) return 'too long';
  if (!/(^|\D)49(\D|$)/.test(t)) return 'missing 49 USD price';
  if (!(t.match(/https?:\/\/[^\s)<>"']+/g) || []).some((u) => u.replace(/[.,;:!?]+$/, '') === SERVICE_URL)) return 'missing service link';
  if (FORBIDDEN_CLAIM.test(t)) return 'unsupported claim';
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(t)) return 'contains an email address';
  if (/(?:\+\d[\d\s()-]{7,}\d)/.test(t)) return 'contains a phone number';
  if (lang && detectLang(t) !== lang && lang !== 'en') return 'wrong language';
  return '';
}

export function replyAccepted(text, lang) {
  return !replyProblems(text, lang);
}

export function toIsoDay(date) {
  return new Date(date).toISOString().slice(0, 10);
}

export function hostFromUrl(value) {
  try {
    const u = new URL(String(value).includes('://') ? value : 'https://' + String(value));
    if (!/^https?:$/.test(u.protocol)) return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || host.length > 253) return null;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return null;
    if (/(^|\.)(localhost|example|invalid|test|local)$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function normalizeSiteUrl(value) {
  const host = hostFromUrl(value);
  if (!host) return null;
  const raw = String(value).trim();
  const withScheme = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
  try {
    const u = new URL(withScheme);
    u.hash = '';
    u.username = '';
    u.password = '';
    return u.toString();
  } catch {
    return null;
  }
}

export function emailLooksValid(value) {
  const e = String(value || '').trim();
  if (e.length < 6 || e.length > 160) return false;
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)) return false;
  return !/[\r\n]/.test(e);
}

export function sslDaysLeft(notAfter, now = new Date()) {
  const ts = Date.parse(notAfter);
  if (!Number.isFinite(ts)) return null;
  return Math.floor((ts - now.getTime()) / 86400000);
}

export function nextCheckVerdict(prev, check) {
  // Two consecutive failures before alerting: a single timeout is not an outage.
  const streak = check.ok ? 0 : (prev && prev.fail_streak ? prev.fail_streak : 0) + 1;
  const alerts = [];
  if (!check.ok && streak >= 2) alerts.push('down');
  if (check.ssl_days != null && check.ssl_days <= 14) alerts.push('ssl_expiring');
  if (check.blocklisted) alerts.push('blocklisted');
  if (check.latency_ms != null && check.latency_ms > 3000) alerts.push('slow');
  if (check.ok && prev && prev.last_status && prev.last_status !== 'ok') alerts.push('recovered');
  return { streak, alerts };
}

export function siteStatusLabel(check) {
  if (!check) return 'unknown';
  if (!check.ok) return 'down';
  if (check.blocklisted) return 'blocked';
  if (check.ssl_days != null && check.ssl_days <= 14) return 'warning';
  return 'ok';
}
