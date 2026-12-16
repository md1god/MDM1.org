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
    return variants.map(function (v) { return { angle: v.angle, text: v.text, includesLink: v.text.indexOf(SERVICE_URL) !== -1 }; });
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
    stats: stats
  };
});
