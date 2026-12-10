  /* ==========================================================================
     Daily promotion ("النشر اليومي")
     --------------------------------------------------------------------------
     A GitHub Actions workflow builds one ready-to-post pack per day (even while
     this app and the phone are off) and saves it to data/daily-promo.json.
     Here the owner sees it with one-tap publish buttons for every platform.
     Nothing is posted by the app on its own: each button opens the platform with
     the text ready (or the device share sheet), so no account is ever connected
     or handed over. Platforms without a text-share link (TikTok, Instagram)
     get the caption copied and their upload page opened.
     ========================================================================== */
  var PROMO_URL = '../data/daily-promo.json';
  var PROMO_PLATFORMS = [
    { id: 'x', name: '𝕏 (تويتر)', icon: '𝕏' },
    { id: 'tiktok', name: 'تيك توك', icon: '🎵' },
    { id: 'linkedin', name: 'لينكدإن', icon: '💼' },
    { id: 'facebook', name: 'فيسبوك', icon: '📘' },
    { id: 'instagram', name: 'إنستجرام', icon: '📸' },
    { id: 'telegram', name: 'تليجرام', icon: '✈️' },
    { id: 'whatsapp', name: 'واتساب', icon: '🟢' }
  ];
  var PROMO_MORE = [
    { id: 'youtube', name: 'يوتيوب (Shorts/فيديو)', icon: '▶️' },
    { id: 'discord', name: 'ديسكورد (Webhook)', icon: '🎮' },
    { id: 'hackernews', name: 'Hacker News', icon: '🟧' },
    { id: 'reddit', name: 'ريديت', icon: '👽' },
    { id: 'bluesky', name: 'Bluesky', icon: '🦋' },
    { id: 'threads', name: 'Threads', icon: '🧵' },
    { id: 'mastodon', name: 'Mastodon', icon: '🐘' },
    { id: 'devto', name: 'DEV.to', icon: '👩‍💻' },
    { id: 'pinterest', name: 'Pinterest', icon: '📌' },
    { id: 'tumblr', name: 'Tumblr', icon: '📝' },
    { id: 'email', name: 'بريد إلكتروني', icon: '✉️' }
  ];

  function promoState() {
    if (!state.promo || typeof state.promo !== 'object') state.promo = { done: {} };
    if (!state.promo.done) state.promo.done = {};
    return state.promo;
  }
  function promoText(item, id) {
    var p = item.posts || {};
    if (id === 'tiktok') {
      var t = p.tiktok || {};
      return String(t.caption || '') + '\n' + (t.hashtags || []).join(' ') + '\n' + (item.url || '') + (t.script ? '\n\n🎬 سكربت الفيديو:\n' + t.script : '');
    }
    if (id === 'whatsapp') return String(p.telegram || p.facebook || '');
    if (id === 'bluesky' || id === 'threads' || id === 'mastodon' || id === 'discord') return String(p.x || p.telegram || '');
    if (id === 'hackernews') return String(item.title || '');
    if (id === 'reddit') return String(item.title || '') + '\n\n' + String(item.description || '');
    if (id === 'devto' || id === 'pinterest' || id === 'tumblr' || id === 'email') return String(p.linkedin || p.facebook || '');
    if (id === 'youtube') { var yt = p.tiktok || {}; return 'العنوان: ' + String(item.title || '').slice(0, 95) + '\n\nالوصف:\n' + String(yt.caption || item.description || '') + '\n' + (item.url || '') + '\n\nالوسوم: ' + (yt.hashtags || []).join(' ') + (yt.script ? '\n\n🎬 سكربت الفيديو:\n' + yt.script : ''); }
    return String(p[id] || '');
  }
  function promoShareUrl(item, id, text) {
    var e = encodeURIComponent;
    if (id === 'x') return 'https://x.com/intent/tweet?text=' + e(text);
    if (id === 'linkedin') return 'https://www.linkedin.com/feed/?shareActive=true&text=' + e(text);
    if (id === 'facebook') return 'https://www.facebook.com/sharer/sharer.php?u=' + e(item.url || '');
    if (id === 'telegram') return 'https://t.me/share/url?url=' + e(item.url || '') + '&text=' + e(String(item.posts.telegram || '').replace(item.url || '', '').trim());
    if (id === 'whatsapp') return 'https://wa.me/?text=' + e(text);
    var u = item.url || '', t0 = String(item.title || '');
    if (id === 'bluesky') return 'https://bsky.app/intent/compose?text=' + e(text);
    if (id === 'threads') return 'https://www.threads.net/intent/post?text=' + e(text);
    if (id === 'mastodon') return 'https://toot.kytta.dev/?text=' + e(text);
    if (id === 'hackernews') return 'https://news.ycombinator.com/submitlink?u=' + e(u) + '&t=' + e(t0);
    if (id === 'reddit') return 'https://www.reddit.com/submit?url=' + e(u) + '&title=' + e(t0);
    if (id === 'devto') return 'https://dev.to/new?prefill=' + e('---\ntitle: ' + t0 + '\npublished: false\n---\n\n' + text);
    if (id === 'pinterest') return 'https://www.pinterest.com/pin/create/button/?url=' + e(u) + '&description=' + e(t0);
    if (id === 'tumblr') return 'https://www.tumblr.com/widgets/share/tool?canonicalUrl=' + e(u) + '&caption=' + e(text);
    if (id === 'email') return 'mailto:?subject=' + e(t0) + '&body=' + e(text);
    if (id === 'youtube') return 'https://studio.youtube.com/';
    if (id === 'tiktok') return 'https://www.tiktok.com/upload';
    if (id === 'instagram') return 'https://www.instagram.com/';
    return '';
  }
  function promoDiscord(item, text) {
    var hook = secret('discordWebhook');
    if (!hook) {
      var v = window.prompt('الصق رابط Webhook لقناة ديسكورد (إعدادات القناة ← التكاملات ← Webhooks). يُحفظ مشفّراً في خزنتك فقط:');
      if (!v) return Promise.resolve(false);
      if (!/^https:\/\/(?:[a-z]+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(v.trim())) { if (window.MDM1PWA) MDM1PWA.toast('الرابط ليس Webhook ديسكورد صحيحاً.'); return Promise.resolve(false); }
      if (!setSecret('discordWebhook', v)) { if (window.MDM1PWA) MDM1PWA.toast('افتح الخزنة أولاً ثم أعد المحاولة.'); return Promise.resolve(false); }
      persistSecrets(); hook = v.trim();
    }
    return fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: (text + '\n' + (item.url || '')).slice(0, 1900) }) }).then(function (r) { return r.ok || r.status === 204; }, function () { return false; });
  }
  function promoCopy(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    } catch (e) { /* fall through */ }
    return Promise.resolve(false);
  }
  function promoStreak() {
    var done = promoState().done, days = {};
    Object.keys(done).forEach(function (k) { days[k.split('|')[0]] = true; });
    var n = 0, d = new Date();
    if (!days[d.toISOString().slice(0, 10)]) d.setUTCDate(d.getUTCDate() - 1);
    while (days[d.toISOString().slice(0, 10)]) { n++; d.setUTCDate(d.getUTCDate() - 1); }
    return n;
  }
  function promoDueLeads() {
    var today = new Date().toISOString().slice(0, 10);
    return (state.customers || []).filter(function (c) {
      return c.stage === 'عميل محتمل' && (!c.followUpAt || c.followUpAt <= today);
    }).slice(0, 8);
  }

  function openPromo() {
    var old = document.getElementById('promoModal'); if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'promoModal'; m.className = 'office-modal';
    m.innerHTML = '<div class="office-modal-card"><h2>📣 النشر اليومي</h2><p id="promoBody">جارٍ تحميل حزمة اليوم...</p></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    fetch(PROMO_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      renderPromo(m, (data && data.items) || [], 0);
    }).catch(function (e) {
      m.querySelector('#promoBody').textContent = 'لا توجد حزمة منشورة بعد (' + e.message + '). تُجهَّز تلقائياً كل يوم الساعة 9 صباحاً بتوقيت القاهرة؛ ويمكن تشغيلها فوراً من GitHub ← Actions ← Daily promotion pack ← Run workflow.';
    });
  }

  function promoBoxes(item, day, ps, list) {
    return list.map(function (pl) {
      var text = promoText(item, pl.id), key = day + '|' + pl.id;
      return '<div class="promo-box" data-p="' + pl.id + '"><div class="promo-head"><strong>' + pl.icon + ' ' + esc(pl.name) + '</strong>' + (ps.done[key] ? '<span class="promo-ok">✅ تم النشر</span>' : '') + '</div>' +
        '<textarea readonly rows="4">' + esc(text) + '</textarea>' +
        '<div class="ap-actions"><button type="button" class="btn btn-primary" data-act="share">📤 انشر</button><button type="button" class="btn btn-secondary" data-act="copy">📋 نسخ</button><button type="button" class="btn btn-secondary" data-act="done">✅ تم</button></div></div>';
    }).join('');
  }

  function renderPromo(m, items, idx) {
    var card = m.querySelector('.office-modal-card');
    if (!items.length) { card.innerHTML = '<h2>📣 النشر اليومي</h2><p>لا توجد حزم بعد.</p>'; return; }
    var list = items.slice().reverse(), item = list[idx], ps = promoState(), day = item.date;
    var tg = item.telegram || {};
    var itemUrl = /^https?:\/\//i.test(String(item.url || '')) ? String(item.url) : '';
    var html = '<h2>📣 النشر اليومي</h2>' +
      '<p><strong>' + esc(item.title) + '</strong> — ' + (itemUrl ? '<a href="' + esc(itemUrl) + '" target="_blank" rel="noopener">' + esc(itemUrl) + '</a>' : esc(item.url || '')) + '<br><small>' + esc(day) + ' • ' + (item.source === 'ai' ? 'مولَّد بنموذج ذكاء اصطناعي' : 'قالب جاهز من وصف الصفحة') + ' • 🔥 أيام متتالية: ' + promoStreak() +
      (tg.owner === 'sent' ? ' • وصلتك نسخة على تليجرام' : '') + (tg.channel === 'sent' ? ' • نُشر على القناة' : '') + '</small></p>' +
      (list.length > 1 ? '<select id="promoDay">' + list.map(function (x, i) { return '<option value="' + i + '"' + (i === idx ? ' selected' : '') + '>' + esc(x.date + ' — ' + x.title) + '</option>'; }).join('') + '</select>' : '') +
      promoBoxes(item, day, ps, PROMO_PLATFORMS) +
      '<details class="promo-more"><summary><strong>➕ منصات أخرى (يوتيوب، Hacker News، ديسكورد، ريديت…)</strong></summary>' + promoBoxes(item, day, ps, PROMO_MORE) + '</details>' +
      '<div class="promo-box"><div class="promo-head"><strong>💼 عرض الخدمة وللتواصل</strong></div><textarea readonly rows="3">' + esc(item.offer + '\n\n' + item.outreach) + '</textarea>' +
      '<div class="ap-actions"><button type="button" class="btn btn-secondary" id="promoApproval">📥 أضِفه للموافقات</button></div></div>';
    var due = promoDueLeads();
    html += '<div class="promo-box"><div class="promo-head"><strong>👥 متابعات العملاء المحتملين (' + due.length + ')</strong></div>' +
      (due.length ? due.map(function (c) { return '<div class="promo-lead"><span>' + esc(c.name) + '<small>' + esc(String(c.notes || '').split('\n')[0]) + '</small></span><button type="button" class="btn btn-secondary" data-lead="' + esc(c.id) + '">تمت المتابعة</button></div>'; }).join('') : '<small>لا متابعات مستحقة اليوم.</small>') + '</div>' +
      '<div class="ap-actions"><button type="button" class="btn btn-primary" id="promoClose">إغلاق</button></div>';
    card.innerHTML = html;
    card.querySelector('#promoClose').onclick = function () { m.remove(); };
    var sel = card.querySelector('#promoDay'); if (sel) sel.onchange = function () { renderPromo(m, items, Number(sel.value)); };
    Array.prototype.forEach.call(card.querySelectorAll('.promo-box[data-p]'), function (box) {
      var id = box.getAttribute('data-p'), text = promoText(item, id), key = day + '|' + id;
      box.querySelector('[data-act="share"]').onclick = function () {
        if (id === 'discord') { promoDiscord(item, text).then(function (ok) { if (ok) { ps.done[key] = nowIso(); saveState(); renderPromo(m, items, idx); } if (window.MDM1PWA) MDM1PWA.toast(ok ? 'نُشر على ديسكورد ✅' : 'تعذّر النشر على ديسكورد'); }); return; }
        promoCopy(text).then(function () {
          if (['tiktok', 'instagram'].indexOf(id) !== -1 && navigator.share) {
            return navigator.share({ title: item.title, text: text, url: item.url }).catch(function () { window.open(promoShareUrl(item, id, text), '_blank', 'noopener'); });
          }
          window.open(promoShareUrl(item, id, text), '_blank', 'noopener');
        });
        if (window.MDM1PWA) MDM1PWA.toast('نُسخ النص؛ إن لم يظهر في خانة النشر فألصقه.');
      };
      box.querySelector('[data-act="copy"]').onclick = function () { promoCopy(text).then(function (ok) { if (window.MDM1PWA) MDM1PWA.toast(ok ? 'تم النسخ ✅' : 'تعذّر النسخ: حدّد النص وانسخه يدوياً'); }); };
      box.querySelector('[data-act="done"]').onclick = function () { ps.done[key] = nowIso(); saveState(); renderPromo(m, items, idx); };
    });
    card.querySelector('#promoApproval').onclick = function () {
      addApproval({ agentId: 'marketing-lead', agentName: 'مسؤول التسويق', title: 'اعتماد عرض وتواصل: ' + item.title, details: item.offer + '\n\nرسالة التواصل:\n' + item.outreach + '\n\n' + item.url, risk: 'medium', actionType: 'publish_marketing', _skipQuality: true });
      if (window.MDM1PWA) MDM1PWA.toast('أُضيف إلى «الموافقات».');
    };
    Array.prototype.forEach.call(card.querySelectorAll('[data-lead]'), function (b) {
      b.onclick = function () {
        var c = state.customers.filter(function (x) { return x.id === b.getAttribute('data-lead'); })[0];
        if (c) { var d = new Date(); d.setUTCDate(d.getUTCDate() + 3); c.followUpAt = d.toISOString().slice(0, 10); saveState(); }
        renderPromo(m, items, idx);
      };
    });
  }

  function promoInit() {
    var b = document.getElementById('promoBtn'); if (b) b.onclick = openPromo;
  }
