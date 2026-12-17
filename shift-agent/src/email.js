/* Inbound email: parse, classify, redact, draft, store.
 *
 * Privacy contract (hard rules):
 *  - Only a short redacted snippet is stored in D1 — never attachments,
 *    never full bodies, never verification codes or tokens.
 *  - Security mail stores sender + subject only; its body is never kept.
 *  - Nothing is sent to the sender from here. A draft is stored and shown
 *    to the owner on Telegram with approve/skip; sending happens only in
 *    decideEmail() after that explicit approval.
 */
import { collapse, detectLang, fitScore, replyProblems, stableId, SERVICE_URL, START_PRICE_USD } from './util.js';
import { emailVerdictKeyboard, escapeHtml } from './telegram.js';

const MAX_RAW_CHARS = 256 * 1024;
const SNIPPET_CHARS = 300;

/* ------------------------------------------------------------ MIME parsing */
function decodeBytes(bytes, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function b64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function decodeEncodedWord(text) {
  return String(text || '').replace(/=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g, (m, charset, enc, payload) => {
    try {
      if (enc.toUpperCase() === 'B') return decodeBytes(b64ToBytes(payload), charset);
      const qp = payload.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (g, hex) =>
        String.fromCharCode(parseInt(hex, 16)));
      return decodeBytes(new Uint8Array([...qp].map((c) => c.charCodeAt(0) & 0xff)), charset);
    } catch {
      return m;
    }
  });
}

function decodeQp(text) {
  const bytes = [];
  const s = String(text || '').replace(/=\r?\n/g, '');
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(s.charCodeAt(i) & 0xff);
    }
  }
  return decodeBytes(new Uint8Array(bytes), 'utf-8');
}

function decodePartBody(body, encoding, charset) {
  const enc = String(encoding || '').toLowerCase();
  if (enc === 'base64') {
    try { return decodeBytes(b64ToBytes(body), charset); } catch { return ''; }
  }
  if (enc === 'quoted-printable') return decodeQp(body);
  return body;
}

function parseHead(headText) {
  const headers = {};
  let lastKey = null;
  for (const line of headText.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && lastKey) {
      headers[lastKey] += ' ' + line.trim();
      continue;
    }
    const m = /^([^:\s]+):\s?(.*)$/.exec(line);
    if (!m) { lastKey = null; continue; }
    lastKey = m[1].toLowerCase();
    headers[lastKey] = (headers[lastKey] ? headers[lastKey] + ', ' : '') + m[2].trim();
  }
  return headers;
}

function paramOf(contentType, name) {
  const m = new RegExp(name + '="?([^";]+)"?', 'i').exec(contentType || '');
  return m ? m[1].trim() : '';
}

function extractText(headers, body, depth = 0) {
  if (depth > 4) return '';
  const rawType = String(headers['content-type'] || 'text/plain');
  const type = rawType.toLowerCase();
  const charset = paramOf(type, 'charset') || 'utf-8';
  if (type.startsWith('multipart/')) {
    /* Boundary values are case-sensitive: read them from the original case. */
    const boundary = paramOf(rawType, 'boundary');
    if (!boundary) return '';
    const chunks = String(body).split('--' + boundary);
    let htmlText = '';
    for (const chunk of chunks.slice(1)) {
      if (!chunk || chunk.startsWith('--')) continue;
      const text = extractTextFromChunk(chunk.replace(/^\r?\n/, ''), depth + 1);
      if (text && !htmlText) return text;
      if (text) htmlText = text;
    }
    return htmlText;
  }
  const decoded = decodePartBody(body, headers['content-transfer-encoding'], charset);
  if (type.startsWith('text/html')) {
    return collapse(decoded.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
  }
  return decoded;
}

function extractTextFromChunk(chunk, depth) {
  /* The raw text was normalized to LF in parseRawEmail, so one split rule
     covers CRLF and LF originals alike. */
  const idx = chunk.indexOf('\n\n');
  if (idx < 0) return '';
  const head = chunk.slice(0, idx);
  const body = chunk.slice(idx + 2);
  return extractText(parseHead(head), body, depth);
}

function parseAddress(value) {
  const s = decodeEncodedWord(value || '');
  const m = /<([^<>]+)>/.exec(s);
  const addr = (m ? m[1] : s).trim().toLowerCase();
  const name = m ? s.slice(0, m.index).trim().replace(/^"|"$/g, '') : '';
  return { name, addr: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) ? addr : '' };
}

export function parseRawEmail(raw) {
  const text = String(raw || '').slice(0, MAX_RAW_CHARS).replace(/\r\n/g, '\n');
  const splitAt = text.indexOf('\n\n');
  const headText = splitAt >= 0 ? text.slice(0, splitAt) : text;
  const bodyText = splitAt >= 0 ? text.slice(splitAt + 2) : '';
  const headers = parseHead(headText);
  const from = parseAddress(headers.from || '');
  const to = parseAddress(headers.to || '');
  return {
    headers,
    from: from.addr,
    fromName: from.name,
    to: to.addr,
    subject: collapse(decodeEncodedWord(headers.subject || '')).slice(0, 240),
    date: headers.date || '',
    messageId: String(headers['message-id'] || '').trim(),
    inReplyTo: String(headers['in-reply-to'] || '').trim(),
    references: String(headers.references || '').trim(),
    listUnsubscribe: Boolean(headers['list-unsubscribe']),
    body: collapse(extractText(headers, bodyText)).slice(0, 4000),
  };
}

/* ---------------------------------------------------------- classification */
const PLATFORM_DOMAINS = [
  'workana.com', 'freelancer.com', 'codeur.com', 'peopleperhour.com',
  'forobeta.com', 'fiverr.com', 'upwork.com', 'github.com',
];
const SECURITY_RE = /(forwarding confirmation|confirm the request|click the link below to confirm|automatically forward mail|verification code|security code|confirm your identity|sign-?in attempt|password reset|reset your password|your code is|código de verificación|code de vérification|رمز التحقق|كود التحقق|رمز التأكيد|محاولة تسجيل دخول|تسجيل دخول جديد|استعادة كلمة المرور|تأكيد هويتك|تنبيه أمني)/i;
const NEWSLETTER_RE = /(unsubscribe|إلغاء الاشتراك|النشرة البريدية|newsletter|weekly digest|deal of the day|promoci[oó]n|oferta especial|خصم\s*\d|خصم\s*حتى)/i;
const BULK_LOCALPART = /^(news|newsletter|marketing|promo|promotions|deals|digest|updates|no-?reply.*news)/i;
/* Robots: never a client, never worth a draft or an approval card. */
const AUTOMATED_LOCALPART = /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|mailer-daemon|postmaster|bounce|bounces|forwarding.*|alerts?|info-noreply|.*-noreply|.*-no-reply)$/i;
/* A platform mail worth a one-line heads-up (someone answered us) but never a draft. */
const PLATFORM_ACTIVITY_RE = /(respondi[oó]|nueva respuesta|new reply|replied|new message|nuevo mensaje|nouveau message|a répondu|رد على|رسالة جديدة|you received a proposal|hired you|invitation to)/i;

export function classifyEmail(msg) {
  const subject = String(msg.subject || '');
  const body = String(msg.body || '');
  const both = subject + ' ' + body;
  const from = String(msg.from || '').toLowerCase();
  const domain = from.split('@')[1] || '';
  const lang = detectLang(both);
  const score = fitScore(both);

  if (SECURITY_RE.test(both) || (/(security|accounts|auth)/.test(from) && /(code|verify|sign-?in|كود|رمز|تحقق)/i.test(both))) {
    return { category: 'security', lang, score, draftable: false };
  }
  const platform = PLATFORM_DOMAINS.some((d) => domain === d || domain.endsWith('.' + d)) ||
    /(workana|freelancer|codeur|peopleperhour|forobeta|fiverr|upwork)/i.test(subject);
  const localPart = from.split('@')[0] || '';
  if (platform) {
    /* Marketing/profile nudges from platforms are noise; replying to a platform robot
       makes no sense, so a platform mail is never drafted. Real activity is announced. */
    return { category: 'platform', lang, score, draftable: false, activity: PLATFORM_ACTIVITY_RE.test(subject) };
  }
  if (AUTOMATED_LOCALPART.test(localPart)) {
    return { category: 'newsletter', lang, score, draftable: false };
  }
  if (msg.listUnsubscribe || NEWSLETTER_RE.test(subject) || BULK_LOCALPART.test(localPart)) {
    return { category: 'newsletter', lang, score, draftable: false };
  }
  if (msg.inReplyTo || msg.references || /^re\s*:/i.test(subject) || /^رد\s*:/.test(subject)) {
    return { category: 'reply', lang, score, draftable: true };
  }
  if (score >= 2 || /(budget|quote|price|fix my|my website|presupuesto|presupuesto|ميزانية|سعر|عرض سعر|إصلاح موقع|تصليح)/i.test(both)) {
    return { category: 'client', lang, score, draftable: true };
  }
  return { category: 'other', lang, score, draftable: false };
}

export function redactSnippet(text, category) {
  if (category === 'security') return ''; // never keep security bodies at all
  let s = collapse(text);
  s = s.replace(/\b\d{4,}\b/g, '•••'); // verification codes and long numbers
  s = s.replace(/https?:\/\/[^\s)>\]]+/gi, (u) => {
    const m = /^https?:\/\/([^\/?#\s]+)/i.exec(u);
    return m ? '[رابط ' + m[1] + ']' : '[رابط]'; // links can carry one-time tokens
  });
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[بريد]');
  return s.slice(0, SNIPPET_CHARS);
}

/* ------------------------------------------------------------------ drafts */
const EMAIL_TEMPLATES = {
  ar: (m) => `أهلًا بك، وشكرًا لرسالتك عن «${m.subject || 'طلبك'}». قرأناها وسنراجعها بعناية.\nأنا مطوّر مستقل على mdm1.org: أشخّص وأصلح المواقع والأدوات الصغيرة، والتشخيص الأولي يبدأ من ${START_PRICE_USD} USD والتفاصيل هنا: ${SERVICE_URL}\nأرسل لنا رابط الموقع ووصف المشكلة بالضبط، وسنرد عليك بما يمكننا عمله وكم يستغرق.\n— MDM1`,
  en: (m) => `Hi, and thank you for your message about "${m.subject || 'your request'}". We have read it and will review it closely.\nI work independently on mdm1.org, diagnosing and fixing websites and small tools. The initial diagnosis starts at ${START_PRICE_USD} USD, with the scope here: ${SERVICE_URL}\nPlease send the site URL and exactly what is failing, and we will reply with what we can do and how long it takes.\n— MDM1`,
  es: (m) => `Hola, gracias por tu mensaje sobre «${m.subject || 'tu solicitud'}». Lo hemos leído y lo revisaremos.\nTrabajo de forma independiente en mdm1.org: diagnóstico y corrección de sitios web y herramientas pequeñas. El diagnóstico inicial empieza en ${START_PRICE_USD} USD y el alcance está aquí: ${SERVICE_URL}\nEnvíanos la URL del sitio y qué falla exactamente, y te responderemos con lo que podemos hacer y el plazo.\n— MDM1`,
  fr: (m) => `Bonjour, merci pour votre message concernant « ${m.subject || 'votre demande'} ». Nous l'avons lu et allons l'examiner.\nJe travaille en indépendant sur mdm1.org : diagnostic et correction de sites web et de petits outils. Le diagnostic initial commence à ${START_PRICE_USD} USD, le périmètre est ici : ${SERVICE_URL}\nEnvoyez-nous l'URL du site et ce qui ne fonctionne pas exactement ; nous vous dirons ce que nous pouvons faire et sous quel délai.\n— MDM1`,
  de: (m) => `Hallo, danke für Ihre Nachricht zu „${m.subject || 'Ihre Anfrage'}“. Wir haben sie gelesen und prüfen sie.\nIch arbeite selbstständig auf mdm1.org: Diagnose und Reparatur von Websites und kleinen Tools. Die Erstdiagnose beginnt bei ${START_PRICE_USD} USD, der Umfang steht hier: ${SERVICE_URL}\nSenden Sie uns die URL und was genau nicht funktioniert; wir antworten, was wir tun können und wie lange es dauert.\n— MDM1`,
  pt: (m) => `Olá, obrigado pela sua mensagem sobre "${m.subject || 'o seu pedido'}". Lemos e vamos analisar.\nTrabalho de forma independente no mdm1.org: diagnóstico e correção de sites e pequenas ferramentas. O diagnóstico inicial começa em ${START_PRICE_USD} USD e o escopo está aqui: ${SERVICE_URL}\nEnvie-nos a URL do site e o que exatamente falha; responderemos com o que podemos fazer e o prazo.\n— MDM1`,
};

export function emailTemplate(lang, msg) {
  return (EMAIL_TEMPLATES[lang] || EMAIL_TEMPLATES.en)(msg);
}

const LANG_NAME = { ar: 'Arabic', en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' };

export function emailDraftPrompt(msg, category, lang) {
  return `You draft ONE short email reply to a potential client. Reply in ${LANG_NAME[lang] || 'English'}.
Facts you may use:
- I work independently on mdm1.org.
- I diagnose and fix websites and small bugs; I build small web tools and automations.
- The initial diagnosis starts at ${START_PRICE_USD} USD; scope and refund policy: ${SERVICE_URL}
This is a ${category === 'reply' ? 'reply to a message about an offer we already sent' : 'first reply to a new inquiry'}.
Rules:
- Never invent experience, years, clients, portfolio, case studies, guarantees, results or prices other than the starting price above.
- Do not include an email address or phone number. Sign off just "MDM1".
- No emojis. At most 90 words. Mention ${START_PRICE_USD} USD and the link exactly once.
- Thank them, ask for the site URL and the exact failure, then stop.
Their subject: ${collapse(msg.subject).slice(0, 200)}
Their message: ${collapse(msg.body).slice(0, 1200)}
Reply:`;
}

export async function draftEmailReply(msg, category, lang, ai) {
  if (ai && typeof ai.generate === 'function') {
    try {
      const res = await ai.generate(emailDraftPrompt(msg, category, lang), { maxTokens: 400, temperature: 0.4 });
      const text = collapse((res && res.text) || '').replace(/^[\"'`]+|[\"'`]+$/g, '');
      if (text && !replyProblems(text, lang)) return { text, provider: (res && res.provider) || 'model' };
    } catch { /* template below */ }
  }
  return { text: emailTemplate(lang, msg), provider: 'template' };
}

/* --------------------------------------------------------------- pipeline */
const CATEGORY_AR = {
  security: '🚨 رسالة أمنية', client: '💼 عميل محتمل', reply: '↩️ رد على عرضنا',
  platform: '📥 إشعار منصة', newsletter: '📰 نشرة (تُتجاهل)', other: '✉️ رسالة أخرى',
};

export async function processEmail(msg, deps = {}) {
  const store = deps.store;
  if (!store) throw new Error('store required');
  const cls = classifyEmail(msg);
  const id = stableId(msg.messageId || `${msg.from}|${msg.subject}|${msg.date}`);
  const snippet = redactSnippet(msg.body, cls.category);
  /* Subjects can carry codes too ("Your verification code is 481516"):
     security subjects are digit-redacted before storage or Telegram. */
  const safeSubject = cls.category === 'security'
    ? collapse(msg.subject).replace(/\b\d{4,}\b/g, '•••')
    : collapse(msg.subject);
  let draft = '';
  if (cls.draftable) {
    const d = await draftEmailReply(msg, cls.category, cls.lang, deps.ai || null);
    draft = d.text;
  }
  const row = {
    id,
    fromAddr: msg.from || '',
    fromName: msg.fromName || '',
    toAddr: msg.to || '',
    subject: safeSubject,
    snippet,
    category: cls.category,
    lang: cls.lang,
    draft,
    status: cls.category === 'security' ? 'security' : (draft ? 'drafted' : 'new'),
    messageId: msg.messageId || '',
    createdAt: new Date().toISOString(),
  };
  const inserted = await store.insertEmail(row);
  if (inserted !== 'inserted') return { id, category: cls.category, lang: cls.lang, drafted: !!draft, notified: false, duplicate: true };

  let notified = false;
  const notify = deps.notify;
  if (typeof notify === 'function') {
    if (cls.category === 'security') {
      const text = [
        '<b>🚨 تنبيه أمني — رسالة واردة</b>',
        `من: ${escapeHtml(msg.from || '?')}`,
        `الموضوع: ${escapeHtml(safeSubject || '(بدون موضوع)')}`,
        'لم يُحفظ محتوى الرسالة (قد تحمل أكواد تحقق). افتح بريدك لمراجعتها مباشرة.',
      ].join('\n');
      const r = await notify(text, []);
      notified = !!(r && r.ok);
    } else if (cls.category === 'platform' && cls.activity) {
      const text = [
        '<b>📥 نشاط على منصة</b>',
        `من: ${escapeHtml(msg.fromName || msg.from || '?')}`,
        `الموضوع: ${escapeHtml(msg.subject || '(بدون موضوع)')}`,
        'لا مسودة رد (إشعار آلي). افتح المنصة للاطلاع.',
      ].join('\n');
      const r = await notify(text, []);
      notified = !!(r && r.ok);
    } else if (draft) {
      const text = [
        `<b>${CATEGORY_AR[cls.category] || '✉️ رسالة جديدة'}</b> — تحتاج موافقتك`,
        `من: ${escapeHtml(msg.fromName || msg.from || '?')} ${msg.from ? '&lt;' + escapeHtml(msg.from) + '&gt;' : ''}`,
        `الموضوع: ${escapeHtml(msg.subject || '(بدون موضوع)')}`,
        snippet ? `ملخص: ${escapeHtml(snippet)}` : '',
        '',
        '<b>المسودة الجاهزة:</b>',
        escapeHtml(collapse(draft).slice(0, 700)),
        '',
        'لن يُرسل شيء قبل موافقتك بالزر أدناه.',
      ].filter(Boolean).join('\n');
      const r = await notify(text, emailVerdictKeyboard({ id }));
      notified = !!(r && r.ok);
      if (notified) await store.updateEmail(id, { telegram_notified: 1 }).catch(() => {});
    }
  }
  return { id, category: cls.category, lang: cls.lang, drafted: !!draft, notified, duplicate: false };
}

export function replySubjectOf(subject) {
  const s = collapse(subject || '(بدون موضوع)');
  return /^re\s*:/i.test(s) ? s : 'Re: ' + s;
}
