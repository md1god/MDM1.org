/* MDM1 Social Growth — pure logic for organic engagement inside the Office.
 *
 * Loaded as a classic script before the Office runtime (window.MDM1SocialGrowth)
 * and required directly by tests. No DOM, no network, no storage: every
 * function is deterministic so the Office API can gate real writes on it.
 *
 * Honesty rules encoded here:
 *  - A suggested comment is never a posted comment (stats count them apart).
 *  - A link to the service page is added only when the post asks for a
 *    developer/service AND the caller says the platform allows links.
 *  - Approval is bound to (platform, post URL, comment fingerprint): any
 *    change invalidates it.
 *  - Only public URLs the owner pasted or the browser session actually read
 *    are normalized; nothing claims access to private groups.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MDM1SocialGrowth = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var SERVICE_URL = 'https://mdm1.org/services/';
  var SITE_MDM1 = 'https://mdm1.org/';
  var SITE_MD1USD = 'https://md1usd.com/';
  /* Whenever a comment may carry a link, it names BOTH official sites
     (owner request); comments never get a link otherwise. */
  function siteLinks(service) {
    return (service ? SERVICE_URL + ' · ' : SITE_MDM1 + ' · ') + SITE_MD1USD;
  }
  var START_PRICE = 49;

  var HOSTS = [
    ['facebook', /(^|\.)(facebook\.com|fb\.com)$/],
    ['instagram', /(^|\.)instagram\.com$/],
    ['linkedin', /(^|\.)linkedin\.com$/],
    ['reddit', /(^|\.)reddit\.com$/],
    ['threads', /(^|\.)threads\.(com|net)$/],
    ['x', /(^|\.)(x|twitter)\.com$/]
  ];
  var TRACKING = /^(utm_.*|fbclid|gclid|igsh|igshid|mibextid|rdid|share_url|ref|ref_src|ref_url|s|t|si|trk|tracking_id|mc_cid|mc_eid)$/i;

  function platformOf(host) {
    host = String(host || '').toLowerCase();
    for (var i = 0; i < HOSTS.length; i++) if (HOSTS[i][1].test(host)) return HOSTS[i][0];
    return '';
  }

  /* Canonical, stable URL + platform + kind + id. Unknown hosts are refused. */
  function normalizeUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, reason: 'empty' };
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return { ok: false, reason: 'invalid url' }; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'unsupported scheme' };
    var platform = platformOf(u.hostname);
    if (!platform) return { ok: false, reason: 'unsupported platform' };
    var path = u.pathname.replace(/\/+$/, '') || '/';
    var id = '', kind = 'profile', canonical = 'https://' + u.hostname + path;
    var q = new URLSearchParams(u.search);
    var m;

    if (platform === 'facebook') {
      if ((m = /^\/groups\/([^/]+)\/(?:posts|permalink)\/(\d+)/.exec(path))) {
        kind = 'post'; id = 'fbp-g' + m[2]; canonical = 'https://www.facebook.com/groups/' + m[1] + '/posts/' + m[2] + '/';
      } else if ((m = /^\/groups\/([^/]+)/.exec(path))) {
        kind = 'group'; id = 'fbg-' + m[1].toLowerCase(); canonical = 'https://www.facebook.com/groups/' + m[1] + '/';
      } else if (/^\/permalink\.php$/i.test(path) && q.get('story_fbid')) {
        kind = 'post'; id = 'fbp-' + q.get('story_fbid') + '-' + (q.get('id') || '');
        canonical = 'https://www.facebook.com/permalink.php?story_fbid=' + encodeURIComponent(q.get('story_fbid')) + '&id=' + encodeURIComponent(q.get('id') || '');
      } else if ((m = /\/(?:posts|videos|reel)\/(\d+)/.exec(path))) {
        kind = 'post'; id = 'fbp-' + m[1]; canonical = 'https://www.facebook.com' + path.replace(/\/(videos|reel)$/, '');
      } else if ((m = /\/photo\/?$/.exec(path)) && q.get('fbid')) {
        kind = 'post'; id = 'fbp-' + q.get('fbid'); canonical = 'https://www.facebook.com/photo/?fbid=' + encodeURIComponent(q.get('fbid'));
      } else if ((m = /^\/share\/([^/]+)/.exec(path))) {
        kind = 'post'; id = 'fbs-' + m[1]; canonical = 'https://www.facebook.com/share/' + m[1] + '/';
      }
    } else if (platform === 'instagram') {
      if ((m = /^\/(?:p|reel|reels|tv)\/([^/]+)/.exec(path))) {
        kind = 'post'; id = 'ig-' + m[1]; canonical = 'https://www.instagram.com/' + (path.match(/^\/(?:reel|reels)/) ? 'reel' : 'p') + '/' + m[1] + '/';
      }
    } else if (platform === 'linkedin') {
      if ((m = /^\/feed\/update\/urn:li:(?:activity|share|ugcPost):(\d+)/.exec(path))) {
        kind = 'post'; id = 'li-' + m[1]; canonical = 'https://www.linkedin.com/feed/update/urn:li:activity:' + m[1] + '/';
      } else if ((m = /^\/posts\/([^/]+)/.exec(path))) {
        kind = 'post'; id = 'li-' + m[1]; canonical = 'https://www.linkedin.com' + m[0] + '/';
      }
    } else if (platform === 'reddit') {
      if ((m = /^\/r\/([^/]+)\/comments\/([^/]+)/.exec(path))) {
        kind = 'post'; id = 'rd-' + m[2]; canonical = 'https://www.reddit.com' + m[0] + '/';
      } else if ((m = /^\/user\/([^/]+)/.exec(path))) {
        kind = 'profile'; id = 'rdu-' + m[1].toLowerCase(); canonical = 'https://www.reddit.com/user/' + m[1] + '/';
      }
    } else if (platform === 'threads') {
      if ((m = /^\/@([^/]+)\/post\/([^/]+)/.exec(path))) {
        kind = 'post'; id = 'th-' + m[2]; canonical = 'https://www.threads.com/@' + m[1] + '/post/' + m[2];
      }
    } else if (platform === 'x') {
      if ((m = /^\/([^/]+)\/status\/(\d+)/.exec(path))) {
        kind = 'post'; id = 'x-' + m[2]; canonical = 'https://x.com/' + m[1] + '/status/' + m[2];
      }
    }
    if (!id) return { ok: false, reason: 'not a group or post url (' + platform + ' ' + kind + ')' };
    return { ok: true, platform: platform, kind: kind, id: id, url: canonical };
  }

  function stripTracking(url) {
    try {
      var u = new URL(url);
      var keep = new URLSearchParams();
      u.searchParams.forEach(function (v, k) { if (!TRACKING.test(k)) keep.append(k, v); });
      u.search = keep.toString();
      return u.toString();
    } catch (e) { return String(url || ''); }
  }

  /* FNV-1a of normalized text: stable content fingerprint for dedupe and
     approval binding (not cryptography, just identity of the exact text). */
  function fingerprint(text) {
    var t = String(text == null ? '' : text).toLowerCase()
      .replace(/[\u064b-\u0652\u0610-\u061a]/g, '')
      .replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/\s+/g, ' ').trim();
    var h = 2166136261 >>> 0;
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8) + '-' + t.length;
  }

  /* Keep the first of each key; never mutates the input. */
  function dedupe(list, keyFn) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var k = String(keyFn(x) || '');
      if (!k || seen[k]) return;
      seen[k] = 1; out.push(x);
    });
    return out;
  }

  /* Extract every URL from pasted text (the discovery entry point: the owner
     or the browser session supplies what was actually visible). */
  function parseDiscovery(raw) {
    var text = String(raw || '');
    var urls = text.match(/https?:\/\/[^\s<>"')]+/g) || [];
    var groups = [], posts = [], invalid = [];
    dedupe(urls.map(function (u) { return { u: u.replace(/[.,;]+$/, '') }; }), function (x) { return x.u; }).forEach(function (x) {
      var n = normalizeUrl(x.u);
      if (!n.ok) { invalid.push({ url: x.u, reason: n.reason }); return; }
      if (n.kind === 'group') groups.push(n);
      else if (n.kind === 'post') posts.push(n);
    });
    return {
      groups: dedupe(groups, function (g) { return g.id; }),
      posts: dedupe(posts, function (p) { return p.id; }),
      invalid: invalid
    };
  }

  var GROUP_WEIGHTS = [
    [/wordpress|woocommerce|elementor|shopify/i, 3, 'wordpress'],
    [/web\s*(dev|design)|html|css|javascript|react|php|python|frontend|backend|برمجة|مبرمج|مطور|تطوير/i, 3, 'web'],
    [/freelanc|remote|upwork|fiverr|فريلانس|عمل حر|مستقل/i, 2, 'freelance'],
    [/seo|marketing|تسويق|سوشيال/i, 2, 'marketing'],
    [/design|ui|ux|تصميم/i, 1, 'design'],
    [/job|hiring|وظائف|مطلوب|فرص/i, 2, 'jobs'],
    [/egypt|مصر|arab|عربي|cairo/i, 1, 'region']
  ].map(function (r) { return [r[0], r[1], r[2]]; });

  function classifyGroup(group) {
    var text = String((group && (group.name || '')) + ' ' + (group && (group.about || group.notes || '')) + ' ' + (group && group.url || ''));
    var score = 0, tags = [];
    GROUP_WEIGHTS.forEach(function (w) {
      if (w[0].test(text)) { score += w[1]; tags.push(w[2]); }
    });
    if (/(crypto|casino|betting|kazaar|كازينو|ربح سريع|bitcoin|forex)/i.test(text) && score < 4) score = Math.max(0, score - 4);
    var relevance = Math.max(0, Math.min(100, score * 12));
    var terms = [];
    String((group && (group.about || group.notes)) || '').split(/[\n.!؟?]+/).forEach(function (line) {
      var l = line.trim();
      if (l && /(join|member|rules|rule|approv|admin|طلب|انضم|عضو|قواعد|شروط|موافقة)/i.test(l) && l.length > 8) terms.push(l.slice(0, 160));
    });
    return { relevance: relevance, tags: tags, joinTerms: terms.slice(0, 3) };
  }

  function classifyInbound(text) {
    var t = String(text || '');
    var reasons = [];
    var links = (t.match(/https?:\/\//g) || []).length;
    var hasBudget = /\d[\d.,]*\s*(?:\$|usd|دولار|€|eur|يورو)/i.test(t) || /(ميزانية|budget|سعر|كم)/i.test(t);
    var asksWork = /(price|cost|budget|hire|quote|service|need (a |an )?(developer|designer|help)|fix|repair|build|website|site|كم|سعر|تكلفة|ميزانية|عرض سعر|خدمة|أحتاج|محتاج|إصلاح|تصليح|موقع|تطبيق)/i.test(t);
    var thanks = /(مشكور|مشكوور|شكرا|شكرًا|تسلم|thanks|thank you)/i.test(t) && t.length < 80;
    var question = /\?|؟/.test(t) || /(how|why|what|where|when|هل|كيف|لماذا|ما هو|أين)/i.test(t);
    if (links >= 2 || /(crypto|casino|loan|bitcoin|forex|كازينو|قرض|ربح سريع)/i.test(t) && !asksWork) {
      reasons.push('روابط أو كلمات ربح سريع');
      return { intent: 'spam', leadScore: 0, reasons: reasons };
    }
    if (asksWork) {
      reasons.push('يسأل عن عمل أو خدمة قابلة للتنفيذ');
      if (hasBudget) reasons.push('ذُكرت ميزانية أو سعر');
      if (question) reasons.push('سؤال قابل للإجابة');
      return { intent: 'lead', leadScore: Math.min(100, 70 + (hasBudget ? 15 : 0) + (question ? 10 : 0)), reasons: reasons };
    }
    if (thanks) return { intent: 'thanks', leadScore: 5, reasons: ['شكر'] };
    if (question) return { intent: 'question', leadScore: 35, reasons: ['سؤال عام'] };
    if (/(error|bug|broken|لا يعمل|خطأ|مشكلة|عطل)/i.test(t)) return { intent: 'support', leadScore: 45, reasons: ['مشكلة تقنية'] };
    return { intent: 'other', leadScore: 10, reasons: [] };
  }

  var SERVICE_WORDS = /(developer|freelancer|hire|quote|price|cost|service|budget|مطور|مبرمج|فريلانسر|عرض سعر|سعر|تكلفة|خدمة|ميزانية|أحتاج مساعدة|محتاج مساعدة)/i;

  /* Context-aware, useful-first comment drafts. Never an ad by default: the
     service link appears only when the post asks for it and links are allowed. */
  function suggestComments(post, opts) {
    var o = opts || {};
    var excerpt = String((post && (post.excerpt || post.text)) || '');
    var title = String((post && post.title) || '');
    var text = (title + ' ' + excerpt).toLowerCase();
    var platform = String((post && post.platform) || o.platform || '').toLowerCase();
    var wantsService = SERVICE_WORDS.test(text);
    /* Reddit: promotional links in someone else's thread break subreddit
       rules and get removed or banned. Answer with value only, always. */
    var linkAllowed = platform !== 'reddit' && o.linkAllowed !== false && wantsService;
    var variants = [];

    if (/(error|bug|broken|لا يعمل|خطأ|مشكلة|عطل|slow|بطيء)/i.test(text)) {
      variants.push({ angle: 'debug-help', text: 'جرّب أولًا فتح أدوات المطور (F12) وتبويب Console: غالبًا يظهر الخطأ الحقيقي برسالة واحدة واضحة. لو أرسلت نص الخطأ ورابط الصفحة أقدر أساعدك في تحديد السبب بدقة.' });
      variants.push({ angle: 'checklist', text: 'قبل أي تعديل كبير: احفظ نسخة احتياطية، اختبر في نافذة خاصة، وابدأ بإلغاء تفعيل آخر إضافة أو قالب ركّبته. أغلب الأعطال المفاجئة سببها آخر تغيير. إن احتجت مساعدة في التشخيص أخبرني.' });
    } else if (/(price|cost|budget|كم|سعر|تكلفة|ميزانية)/i.test(text)) {
      variants.push({ angle: 'transparent-pricing', text: 'التشخيص الأولي يبدأ من ' + START_PRICE + ' USD وتحدد التفاصيل بعد فحص الموقع والاتفاق الكتابي — بلا مفاجآت. أرسل رابط الموقع والمشكلة بالضبط وسأوضح ما الذي يمكنني إصلاحه والوقت المتوقع.' + (linkAllowed ? ' ' + siteLinks(true) : '') });
    } else if (/(hiring|مطلوب|أبحث عن|looking for|need a developer)/i.test(text)) {
      variants.push({ angle: 'scope-first', text: 'أعمل مطورًا مستقلًا على mdm1.org. قبل التسعير أحتاج ثلاث معلومات: رابط المشروع، آخر خطأ فعلي، والمطلوب نتيجته. بهذه المعلومات أعطيك تقديرًا صادقًا للمدة والتكلفة بدل رقم عشوائي.' + (linkAllowed ? ' التفاصيل: ' + siteLinks(true) : '') });
    } else {
      variants.push({ angle: 'answer-framework', text: 'سؤال مهم. أفضل طريقة عملية: حدد المشكلة بدقة أولًا (ما الذي كان يعمل، وما تغيّر، وما آخر خطوة قبل العطل)، ثم جرّب نسخة مصغرة معزولة. لو شاركت التفاصيل أقدر أعطيك خطوات ملموسة.' });
      variants.push({ angle: 'offer-help', text: 'أتابع هذا النقاش: لو تحتاج يدًا عملية للمشكلة (ووردبريس، خطأ سكربت، أداة صغيرة) أنا مطور مستقل على mdm1.org ويسعدني المساعدة.' + (linkAllowed ? ' ' + siteLinks(true) : '') });
    }
    if (o.wantMore) {
      variants.push({ angle: 'short-question', text: 'سؤال واحد سيسرّع الحل: هل المشكلة تظهر لكل الزوار أم في جهازك فقط؟ إجابته تحدد المسار كله.' });
    }
    return variants.map(function (v) { return { angle: v.angle, text: v.text, includesLink: hasServiceLink(v.text) }; });
  }

  /* Approval binding: platform + destination + exact text. Any change breaks it. */
  function approvalBinding(item) {
    var platform = String((item && item.platform) || '').toLowerCase();
    var postUrl = String((item && item.postUrl) || '');
    var fp = fingerprint((item && item.text) || '');
    return { platform: platform, postUrl: postUrl, textFingerprint: fp, bindingId: platform + '|' + postUrl + '|' + fp };
  }

  function approvalStillValid(binding, current) {
    if (!binding || !current) return false;
    if (String(current.status || '') === 'rejected') return false;
    var now = approvalBinding(current);
    return binding.platform === now.platform && binding.postUrl === now.postUrl && binding.textFingerprint === now.textFingerprint;
  }

  /* Real counters only: a suggestion is not posted, an approval is not a result. */
  function stats(store, opts) {
    var s = store || {};
    var groups = dedupe(Array.isArray(s.groups) ? s.groups : [], function (g) { return g.id; });
    var posts = dedupe(Array.isArray(s.posts) ? s.posts : [], function (p) { return p.id; });
    var comments = Array.isArray(s.comments) ? s.comments : [];
    var posted = comments.filter(function (c) { return c && c.status === 'posted' && c.postedUrl; });
    var approved = comments.filter(function (c) { return c && (c.status === 'approved' || (c.status === 'posted' && c.postedUrl)); });
    var inbound = Array.isArray(s.inbound) ? s.inbound : [];
    return {
      groups: groups.length,
      posts: posts.length,
      opportunities: comments.filter(function (c) { return c && c.status !== 'rejected'; }).length,
      pendingReview: comments.filter(function (c) { return c && (c.status === 'needs_review' || c.status === 'edited'); }).length,
      approved: approved.length,
      posted: posted.length,
      inbound: inbound.length,
      leads: inbound.filter(function (i) { return i && i.intent === 'lead'; }).length,
      note: 'المعتمد ليس منشورًا، والمنشور يُحسب فقط عند وجود رابط التعليق الفعلي.'
    };
  }

  /* ── competitor intelligence ─────────────────────────────────────────────
     The team studies what rivals offer and what their customers complain
     about (public reviews the owner pastes or the authorized browser session
     reads), keeps the strengths, and answers each weakness with what we
     really do. No private data, no scraping without permission. */
  var COMPETITOR_CATEGORIES = [
    ['price', 'السعر', /(غالي|مبالغ|سعر|تكلفة|رسوم|expensive|overcharg|price|cost|fee)/i],
    ['speed', 'البطء', /(بطيء|بطء|انتظار|تأخير|slow|delay|late|wait)/i],
    ['support', 'الدعم', /(دعم|خدمة العملاء|لا يرد|ما يرد|رد سيئ|support|unresponsive|no reply|ignored)/i],
    ['quality', 'الجودة', /(خطأ|أخطاء|عطل|لا يعمل|مكسور|جودة|bug|broken|error|quality|crash)/i],
    ['trust', 'الثقة', /(نصب|احتيال|كذب|استرداد|refund|scam|fraud|trust|chargeback|خصم غير متوقع)/i],
    ['complexity', 'التعقيد', /(معقد|صعب|مرتبك|واجهة|complex|confusing|difficult|clunky|ui)/i],
    ['privacy', 'الخصوصية', /(خصوصية|بيانات|رفع|سحاب|privacy|data|upload|cloud)/i],
    ['missing', 'نقص الميزات', /(لا يوجد|ينقص|يفتقر|ميزة|missing|feature|lacks|no option)/i]
  ];
  var SEVERE = /(نصب|احتيال|scam|fraud|refund|استرداد|خصم غير متوقع|chargeback|سرقة)/i;

  function scrubPersonal(text) {
    return String(text || '')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[بريد]')
      .replace(/\+?\d[\d\s-]{8,}\d/g, '[رقم]')
      .replace(/\s+/g, ' ').trim();
  }

  /* Reads public review text and returns the complaint categories with
     counts, a severity and short neutral quotes (personal data scrubbed). */
  function classifyComplaint(text) {
    var t = String(text || '');
    var sentences = t.split(/(?<=[.!؟?])\s+|\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var counts = {}, quotes = [];
    sentences.forEach(function (s) {
      var hit = false;
      COMPETITOR_CATEGORIES.forEach(function (c) {
        if (c[2].test(s)) { counts[c[0]] = (counts[c[0]] || 0) + 1; hit = true; }
      });
      if (hit && quotes.length < 3) quotes.push(scrubPersonal(s).slice(0, 140));
    });
    var severity = SEVERE.test(t) ? 3 : (Object.keys(counts).some(function (k) { return k === 'quality' || k === 'support'; }) ? 2 : (Object.keys(counts).length ? 1 : 0));
    return { counts: counts, total: Object.keys(counts).reduce(function (n, k) { return n + counts[k]; }, 0), severity: severity, quotes: quotes };
  }

  function competitorId(input) {
    var raw = String((input && input.url) || '').trim();
    var n = normalizeUrl(raw);
    if (n.ok) return 'cmp-' + n.id;
    try {
      var u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      if (u.protocol === 'https:' && u.hostname.indexOf('.') > 0) {
        return 'cmp-host-' + u.hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '');
      }
    } catch (e) { /* fall through */ }
    var name = String((input && input.name) || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return name ? 'cmp-name-' + name.slice(0, 30) : '';
  }

  function competitorProfile(input) {
    var i = input || {};
    var n = normalizeUrl(i.url || '');
    var safeUrl = n.ok ? n.url : stripTracking(String(i.url || '')).slice(0, 300);
    if (!/^https:\/\//i.test(safeUrl)) safeUrl = '';
    return {
      id: competitorId(i),
      name: String(i.name || '').slice(0, 80) || (n.ok ? n.platform : 'منافس'),
      url: safeUrl,
      platform: n.ok ? n.platform : '',
      pricing: String(i.pricing || '').slice(0, 200),
      strengths: dedupe((Array.isArray(i.strengths) ? i.strengths : String(i.strengths || '').split(/[،|,]/)).map(function (x) { return String(x).trim().slice(0, 120); }).filter(Boolean), function (x) { return x; }).slice(0, 8),
      weaknesses: i.weaknesses && typeof i.weaknesses === 'object' ? i.weaknesses : {},
      reviewQuotes: Array.isArray(i.reviewQuotes) ? i.reviewQuotes.slice(0, 12) : [],
      reviewCount: Number(i.reviewCount) || 0,
      notes: String(i.notes || '').slice(0, 400),
      status: i.status || 'tracked',
      createdAt: i.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  /* New review text merged into an existing competitor record. */
  function mergeCompetitor(existing, incoming) {
    var base = existing ? competitorProfile(existing) : competitorProfile(incoming);
    var add = competitorProfile(incoming);
    var counts = {};
    Object.keys(base.weaknesses || {}).forEach(function (k) { counts[k] = base.weaknesses[k]; });
    Object.keys(add.weaknesses || {}).forEach(function (k) { counts[k] = (counts[k] || 0) + add.weaknesses[k]; });
    return {
      id: base.id || add.id,
      name: add.name || base.name,
      url: add.url || base.url,
      platform: add.platform || base.platform,
      pricing: add.pricing || base.pricing,
      strengths: dedupe(base.strengths.concat(add.strengths), function (x) { return x; }).slice(0, 8),
      weaknesses: counts,
      reviewQuotes: dedupe(base.reviewQuotes.concat(add.reviewQuotes), function (x) { return x; }).slice(0, 12),
      reviewCount: (Number(base.reviewCount) || 0) + (Number(add.reviewCount) || 0),
      notes: add.notes || base.notes,
      status: add.status || base.status,
      createdAt: base.createdAt,
      updatedAt: new Date().toISOString()
    };
  }

  /* What we really do against each complaint category. Only documented facts:
     no rival's number, no invented result. */
  var COUNTER = {
    price: { approach: 'الأسعار معلنة قبل أي دفع: التشخيص من ' + START_PRICE + ' USD والاشتراك الشهري 9 USD فقط، بلا مفاجآت ولا سحب تلقائي غير الاشتراك.', proof: SERVICE_URL },
    speed: { approach: 'مراقبة موقعك كل ساعة وتنبيه فوري عند العطل، والردود البريدية تُصنَّف وتُجهَّز مباشرة.', proof: 'https://mdm1.org/sitecheck/' },
    support: { approach: 'كل رد بريدي يصل كمسودة جاهزة لموافقتك قبل الإرسال، وتقدر تتابع الردود الواردة من المكتب.', proof: SERVICE_URL },
    quality: { approach: 'لا نشر بلا بوابة جودة واختبارات، وكل تغيير على الموقع يمر بـ PR تراجعه أنت.', proof: 'https://mdm1.org/' },
    trust: { approach: 'لا خصم تلقائي غير اشتراكك الشهري، والإلغاء بإرسال «إلغاء» إلى info@mdm1.org، وسياسة استرداد معلنة.', proof: SERVICE_URL },
    complexity: { approach: 'أداة واحدة بالحد الأدنى من الإعداد، تعمل داخل متصفحك بلا حساب ولا تثبيت.', proof: 'https://mdm1.org/apps/' },
    privacy: { approach: 'يعمل محليًا أولًا: بياناتك في متصفحك، ولا تُرفع للمخدم دون إذنك.', proof: 'https://mdm1.org/office/' },
    missing: { approach: 'نأخذ الميزة المفقودة كفكرة عامة ونبنيها أصلًا من الصفر إن كانت ضمن خدماتنا.', proof: 'https://mdm1.org/' }
  };
  function counterPosition(category) {
    var c = COUNTER[category];
    var label = (COMPETITOR_CATEGORIES.filter(function (x) { return x[0] === category; })[0] || [])[1] || category;
    return c ? { category: category, label: label, approach: c.approach, proof: c.proof }
      : { category: category, label: label, approach: 'لم نحدد معالجة بعد — تحتاج مراجعة.', proof: '' };
  }

  function competitorSummary(list) {
    var comps = Array.isArray(list) ? list : [];
    var totals = {};
    var strengths = {};
    comps.forEach(function (c) {
      Object.keys((c && c.weaknesses) || {}).forEach(function (k) { totals[k] = (totals[k] || 0) + Number(c.weaknesses[k] || 0); });
      ((c && c.strengths) || []).forEach(function (s) { strengths[s] = (strengths[s] || 0) + 1; });
    });
    var top = Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; }).map(function (k) {
      return Object.assign({ count: totals[k] }, counterPosition(k));
    });
    var topStrengths = Object.keys(strengths).sort(function (a, b) { return strengths[b] - strengths[a]; }).slice(0, 6);
    return { competitors: comps.length, topWeaknesses: top.slice(0, 5), topStrengths: topStrengths, reviews: comps.reduce(function (n, c) { return n + (Number(c.reviewCount) || 0); }, 0) };
  }

  /* Exact-host check instead of a substring test (CodeQL js/incomplete-url-substring-sanitization):
     a text "contains the service link" only when a parsed URL is really on mdm1.org/services. */
  function urlsIn(text) {
    var out = [];
    var m;
    var re = /https?:\/\/[^\s)»«"]+/g;
    var s = String(text || '');
    while ((m = re.exec(s))) {
      try { out.push(new URL(m[0])); } catch (e) { /* not a URL */ }
    }
    return out;
  }
  function hasServiceLink(text) {
    return urlsIn(text).some(function (u) { return u.hostname === 'mdm1.org' && u.pathname.indexOf('/services') === 0; });
  }

  return {
    SERVICE_URL: SERVICE_URL,
    START_PRICE: START_PRICE,
    platformOf: platformOf,
    normalizeUrl: normalizeUrl,
    stripTracking: stripTracking,
    fingerprint: fingerprint,
    dedupe: dedupe,
    parseDiscovery: parseDiscovery,
    classifyGroup: classifyGroup,
    classifyInbound: classifyInbound,
    suggestComments: suggestComments,
    approvalBinding: approvalBinding,
    approvalStillValid: approvalStillValid,
    classifyComplaint: classifyComplaint,
    competitorId: competitorId,
    competitorProfile: competitorProfile,
    mergeCompetitor: mergeCompetitor,
    counterPosition: counterPosition,
    competitorSummary: competitorSummary,
    hasServiceLink: hasServiceLink,
    urlsIn: urlsIn,
    stats: stats
  };
});
