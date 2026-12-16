/* متجر MDM1 — pages/ads.html
   يستخدم عميل Supabase من js/supabase-client.js (المفتاح العام فقط)، والأمان من سياسات RLS في supabase/migrations.
   كل نص يكتبه المستخدمون يُعرض عبر textContent فقط. */
(function () {
  'use strict';
  const CATS = {
    goods: ['🛍️', 'منتجات'], electronics: ['📱', 'إلكترونيات'], vehicles: ['🚗', 'سيارات'], realestate: ['🏠', 'عقارات'],
    fashion: ['👗', 'أزياء'], home: ['🛋️', 'المنزل'], food: ['🍲', 'أكل بيتي'], jobs: ['💼', 'وظائف'], skills: ['🎯', 'مهارات'],
    services: ['🔧', 'خدمات'], companies: ['🏢', 'شركات'], education: ['📚', 'تعليم'], other: ['✨', 'أخرى']
  };
  const TYPES = {
    jobs: { offer: 'وظيفة متاحة', request: 'باحث عن عمل' },
    skills: { offer: 'أقدّم مهارة', request: 'أبحث عن صاحب مهارة' },
    services: { offer: 'أقدّم خدمة', request: 'مطلوب خدمة' },
    education: { offer: 'أقدّم دروساً', request: 'مطلوب مدرّس أو دورة' },
    companies: { offer: 'نقدّم', request: 'نطلب مورّداً أو شريكاً' },
    realestate: { offer: 'للبيع أو الإيجار', request: 'مطلوب' }
  };
  const typeLabel = (cat, type) => (TYPES[cat] || { offer: 'للبيع', request: 'مطلوب للشراء' })[type] || type;
  const LIST_COLS = 'id,type,category,title,body,country,city,contact,created_at,seller_kind,seller_name,price,currency,thumb';
  const PAGE = 24;
  const $ = (id) => document.getElementById(id);
  const state = { cat: '', view: 'all', offset: 0, run: 0, user: null, ownIds: new Set(), picture: null };
  let sb = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(text, cls, onClick) {
    const b = el('button', 'mk-btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button'; b.onclick = onClick;
    return b;
  }
  function say(node, text, bad) { node.textContent = text; node.style.color = bad ? '#ff7b7b' : 'var(--gold-bright)'; }

  // Cryptographically secure random id (never Math.random for identifiers/tokens).
  function secureRandomId() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const h = secureRandomId();
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20);
  }
  function clientId() {
    /* Per-tab random id, used only to de-duplicate abuse reports. It dies with the tab.
       Older builds stored a permanent `mdm1_cid`; drop it if it is still on the device.
       The server does not trust it as an identity: report_ad hashes the request's
       own IP + user agent (and uses auth.uid() for signed-in users); this value is
       only the fallback when the platform exposes no headers at all. */
    try {
      localStorage.removeItem('mdm1_cid');
      let v = sessionStorage.getItem('mdm1_cid');
      if (!v) { v = uuid(); sessionStorage.setItem('mdm1_cid', v); }
      return v;
    } catch (e) { return 'anon-' + secureRandomId().slice(0, 10); }
  }
  async function sha256Hex(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function readStore(key) { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { return {}; } }
  function writeStore(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  const myTokens = () => readStore('mdm1_my_ads');
  const favs = () => readStore('mdm1_favs');

  function ago(iso) {
    const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return d <= 0 ? 'اليوم' : d === 1 ? 'أمس' : d === 2 ? 'منذ يومين' : d <= 10 ? 'منذ ' + d + ' أيام' : 'منذ ' + d + ' يوماً';
  }
  function priceText(a) {
    if (a.price == null) return '';
    const n = Number(a.price);
    if (n === 0) return 'مجاناً';
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + (a.currency || '');
  }
  const safePicture = (s) => typeof s === 'string' && s.indexOf('data:image/jpeg;base64,') === 0;

  // Turns the free-text contact field into direct buttons. WhatsApp needs an international number (+ or 00).
  function contactLinks(a) {
    const raw = String(a.contact || '').trim(), out = [];
    const latin = raw.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const mail = latin.match(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i);
    const web = latin.match(/https?:\/\/[^\s<>"']+/i);
    const phone = web || mail ? null : latin.match(/(\+|00)?\d[\d\s-]{6,}\d/);
    if (phone) {
      const compact = phone[0].replace(/[\s-]/g, '');
      if (/^(\+|00)/.test(compact)) {
        const intl = compact.replace(/^(\+|00)/, '');
        out.push(['💬 واتساب', 'https://wa.me/' + intl + '?text=' + encodeURIComponent('مرحباً، بخصوص منشورك في متجر MDM1: ' + a.title)]);
      }
      out.push(['📞 اتصال', 'tel:' + compact]);
    }
    if (mail) out.push(['✉️ بريد', 'mailto:' + mail[0] + '?subject=' + encodeURIComponent(a.title)]);
    if (web) out.push(['🔗 فتح الرابط', web[0]]);
    return out;
  }

  const isMine = (a) => Boolean(myTokens()[a.id]) || state.ownIds.has(a.id);
  const shareUrl = (id) => location.origin + location.pathname + '?item=' + id;

  function tags(a) {
    const row = el('div', 'mk-tags');
    row.append(el('span', 'mk-tag ' + (a.type === 'request' ? 'request' : ''), typeLabel(a.category, a.type)));
    if (a.seller_kind === 'company') row.append(el('span', 'mk-tag', '🏢 شركة'));
    return row;
  }
  function favButton(a) {
    const b = button(favs()[a.id] ? '♥' : '♡', '', () => {
      const f = favs();
      if (f[a.id]) delete f[a.id]; else f[a.id] = 1;
      writeStore('mdm1_favs', f);
      b.textContent = f[a.id] ? '♥' : '♡';
      if (state.view === 'fav') load();
    });
    b.setAttribute('aria-label', 'أضف إلى المفضلة');
    return b;
  }

  function card(a) {
    const box = el('article', 'mk-card');
    const pic = el('button', 'mk-pic'); pic.type = 'button'; pic.setAttribute('aria-label', a.title);
    if (safePicture(a.thumb)) {
      const img = el('img'); img.src = a.thumb; img.alt = a.title; img.loading = 'lazy'; pic.append(img);
    } else pic.textContent = (CATS[a.category] || CATS.other)[0];
    pic.onclick = () => openItem(a);
    const info = el('div', 'mk-info');
    info.append(tags(a), el('h3', '', a.title));
    if (priceText(a)) info.append(el('div', 'mk-price', priceText(a)));
    info.append(el('div', 'mk-meta', '📍 ' + a.country + (a.city ? ' — ' + a.city : '') + ' • ' + ago(a.created_at)));
    const row = el('div', 'mk-row');
    row.append(button('التفاصيل والتواصل', 'gold', () => openItem(a)), favButton(a));
    info.append(row);
    box.append(pic, info);
    return box;
  }

  function openItem(a) {
    const dlg = $('mk-view');
    dlg.textContent = '';
    const close = button('✕ إغلاق', '', () => dlg.close());
    const picHolder = el('div');
    const meta = el('div', 'mk-meta', [(CATS[a.category] || CATS.other)[1], a.seller_name, a.country + (a.city ? ' — ' + a.city : ''), ago(a.created_at)].filter(Boolean).join(' • '));
    dlg.append(close, picHolder, tags(a), el('h2', '', a.title));
    if (priceText(a)) dlg.append(el('div', 'mk-price', priceText(a)));
    dlg.append(meta, el('p', 'mk-body', a.body));
    const contact = el('div', 'mk-price', 'للتواصل: ');
    const value = el('bdi', '', a.contact); value.style.overflowWrap = 'anywhere'; contact.append(value);
    dlg.append(contact);
    const actions = el('div', 'mk-actions');
    contactLinks(a).forEach(([label, href]) => {
      const link = el('a', 'mk-btn gold', label); link.href = href;
      if (href.indexOf('http') === 0) { link.target = '_blank'; link.rel = 'noopener noreferrer nofollow ugc'; }
      actions.append(link);
    });
    const copy = button('📄 نسخ وسيلة التواصل', '', () => copyText(a.contact, copy));
    const share = button('📤 مشاركة', '', () => {
      if (navigator.share) navigator.share({ title: a.title, url: shareUrl(a.id) }).catch(() => {});
      else copyText(shareUrl(a.id), share);
    });
    actions.append(copy, share);
    if (isMine(a)) {
      let armed = false;
      const del = button('🗑️ حذف منشوري', '', async () => {
        if (!armed) { armed = true; del.textContent = 'اضغط مرة أخرى لتأكيد الحذف'; return; }
        del.disabled = true;
        const { data, error } = await sb.rpc('delete_my_ad', { p_ad_id: a.id, p_token: myTokens()[a.id] || '' });
        if (error || !data) { del.disabled = false; del.textContent = 'تعذر الحذف'; return; }
        const m = myTokens(); delete m[a.id]; writeStore('mdm1_my_ads', m);
        state.ownIds.delete(a.id);
        dlg.close(); load();
      });
      actions.append(del);
    } else {
      const rep = button('⚠ إبلاغ', '', async () => {
        rep.disabled = true;
        const { data, error } = await sb.rpc('report_ad', { p_ad_id: a.id, p_reporter: clientId(), p_reason: null });
        rep.textContent = error ? 'تعذر الإبلاغ' : data ? 'سُجل البلاغ للمراجعة' : 'لم يُسجَّل بلاغ جديد (مكرر أو تجاوزت الحد)';
      });
      actions.append(rep);
    }
    dlg.append(actions);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    if (safePicture(a.thumb)) {
      const img = el('img'); img.src = a.thumb; img.alt = a.title; picHolder.append(img);
      sb.from('ads').select('image').eq('id', a.id).maybeSingle().then(({ data }) => { if (data && safePicture(data.image)) img.src = data.image; });
    }
  }
  function copyText(text, btn) {
    const done = (ok) => { btn.textContent = ok ? '✓ تم النسخ' : 'انسخ يدوياً'; };
    if (!navigator.clipboard) return done(false);
    navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
  }

  async function load(more) {
    const run = ++state.run, list = $('mk-list'), moreBtn = $('mk-more');
    if (!more) { state.offset = 0; list.textContent = ''; list.append(el('div', 'mk-empty', 'جارٍ التحميل...')); }
    moreBtn.hidden = true;
    $('mk-heading').textContent = state.view === 'fav' ? 'المفضلة' : state.view === 'mine' ? 'منشوراتي' : 'تصفح المتجر';
    let q = sb.from('ads').select(LIST_COLS);
    if (state.view !== 'all') {
      const ids = state.view === 'fav' ? Object.keys(favs()) : [...new Set([...Object.keys(myTokens()), ...state.ownIds])];
      if (!ids.length) {
        list.textContent = '';
        list.append(el('div', 'mk-empty', state.view === 'fav' ? 'لم تضف شيئاً إلى المفضلة بعد.' : 'لا توجد لك منشورات على هذا الجهاز أو الحساب.'));
        return;
      }
      q = q.in('id', ids.slice(-100));
    }
    const type = $('f-type').value, kind = $('f-kind').value, sort = $('f-sort').value;
    const clean = (s) => s.replace(/[%_,()*\\":]/g, ' ').trim();
    const country = clean($('f-country').value), text = clean($('f-q').value);
    if (state.cat) q = q.eq('category', state.cat);
    if (type) q = q.eq('type', type);
    if (kind) q = q.eq('seller_kind', kind);
    if (country) q = q.ilike('country', '%' + country + '%');
    if (text) q = q.or(['title', 'body', 'seller_name', 'city'].map(c => c + '.ilike."%' + text + '%"').join(','));
    // Prices in different units are not comparable, so price sorting groups by unit first.
    if (sort !== 'new') q = q.order('currency', { ascending: true, nullsFirst: false }).order('price', { ascending: sort === 'cheap', nullsFirst: false });
    q = q.order('created_at', { ascending: false }).order('id').range(state.offset, state.offset + PAGE - 1);
    const { data, error } = await q;
    if (run !== state.run) return;
    if (!more) list.textContent = '';
    if (error) { list.append(el('div', 'mk-empty', 'تعذر تحميل المتجر الآن. حاول لاحقاً.')); return; }
    if (!data.length && !more) list.append(el('div', 'mk-empty', 'لا توجد منشورات بهذه الشروط بعد. كن أول من ينشر!'));
    data.forEach(a => list.append(card(a)));
    state.offset += data.length;
    moreBtn.hidden = data.length < PAGE;
  }

  // Shrinks the picture in the browser: a small thumbnail for the grid and a medium one for the details view.
  function toJpeg(img, side, limit) {
    let size = side, quality = 0.82, out = '';
    for (let i = 0; i < 10; i++) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', quality);
      if (out.length <= limit) return out;
      size = Math.round(size * 0.85); quality = Math.max(0.5, quality - 0.07);
    }
    return null;
  }
  async function pickPicture() {
    const file = $('p-photo').files[0], preview = $('p-preview');
    state.picture = null; preview.hidden = true;
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const thumb = toJpeg(img, 420, 58000), image = toJpeg(img, 1100, 250000);
      if (!thumb || !image) throw new Error('too big');
      state.picture = { thumb, image };
      preview.src = thumb; preview.hidden = false;
      say($('post-msg'), '');
    } catch (e) {
      $('p-photo').value = '';
      say($('post-msg'), 'تعذر قراءة الصورة. اختر صورة JPG أو PNG.', true);
    } finally { URL.revokeObjectURL(url); }
  }

  function postError(error) {
    const m = String((error && error.message) || '');
    if (/duplicate_listing/.test(m)) return 'هذا المنشور موجود بالفعل.';
    if (/daily_limit/.test(m)) return 'وصلت للحد اليومي للنشر بوسيلة التواصل هذه. حاول غداً.';
    if (/busy_try_later/.test(m)) return 'ضغط كبير على النشر الآن. حاول بعد ساعة.';
    return 'تعذر النشر. راجع الحقول وحاول مرة أخرى.';
  }
  async function post(e) {
    e.preventDefault();
    const msg = $('post-msg');
    if ($('hp').value) return;
    if (!$('agree').checked) return say(msg, 'وافق على الشروط أولاً.', true);
    let last = 0;
    try { last = Number(localStorage.getItem('mdm1_last_post') || 0); } catch (err) {}
    if (Date.now() - last < 60000) return say(msg, 'انتظر دقيقة بين كل منشور والذي بعده.', true);
    const title = $('p-title').value.trim(), body = $('p-body').value.trim();
    const country = $('p-country').value.trim(), contact = $('p-contact').value.trim();
    if (title.length < 3 || body.length < 10 || country.length < 2 || contact.length < 3)
      return say(msg, 'أكمل الحقول: العنوان 3 أحرف على الأقل، والتفاصيل 10 أحرف على الأقل.', true);
    const price = $('p-price').value === '' ? null : Number($('p-price').value);
    const id = uuid(), token = uuid() + '-' + secureRandomId();
    const row = {
      id, type: $('p-type').value, category: $('p-cat').value, title, body, country,
      city: $('p-city').value.trim() || null, contact, owner_hash: await sha256Hex(token),
      seller_kind: $('p-kind').value, seller_name: $('p-name').value.trim() || null,
      price, currency: price == null ? null : $('p-currency').value
    };
    if (state.picture) {
      if (!state.user) return say(msg, 'سجّل الدخول لإضافة صورة، أو احذف الصورة وانشر بدونها.', true);
      Object.assign(row, state.picture);
    }
    $('p-submit').disabled = true;
    say(msg, 'جارٍ النشر...');
    const { error } = await sb.from('ads').insert(row);
    $('p-submit').disabled = false;
    if (error) return say(msg, postError(error), true);
    try { localStorage.setItem('mdm1_last_post', String(Date.now())); } catch (err) {}
    const m = myTokens(); m[id] = token; writeStore('mdm1_my_ads', m);
    if (state.user) state.ownIds.add(id);
    $('post-form').reset(); state.picture = null; $('p-preview').hidden = true; syncTypes();
    say(msg, 'تم النشر. يظهر منشورك الآن ويبقى 30 يوماً.');
    load();
  }

  function syncTypes() {
    const cat = $('p-cat').value;
    [...$('p-type').options].forEach(o => { o.textContent = typeLabel(cat, o.value); });
  }
  function buildChips() {
    const wrap = $('mk-chips');
    [['', ['🗂️', 'الكل']], ...Object.entries(CATS)].forEach(([key, [icon, name]]) => {
      const b = button(icon + ' ' + name, key === state.cat ? 'on' : '', () => {
        state.cat = key;
        [...wrap.children].forEach(c => c.classList.toggle('on', c === b));
        load();
      });
      wrap.append(b);
    });
  }
  function setView(view) {
    state.view = state.view === view ? 'all' : view;
    [['b-fav', 'fav'], ['b-mine', 'mine']].forEach(([id, v]) => {
      $(id).classList.toggle('on', state.view === v);
      $(id).setAttribute('aria-pressed', String(state.view === v));
    });
    load();
    if (state.view !== 'all') $('mk-heading').scrollIntoView({ block: 'start' });
  }
  function toggle(id) {
    const box = $(id), open = box.hidden;
    $('mk-post').hidden = true; $('mk-account').hidden = true;
    box.hidden = !open;
    if (open) box.scrollIntoView({ block: 'start' });
  }

  async function setUser(user) {
    state.user = user || null;
    $('a-in').hidden = !user; $('a-out').hidden = Boolean(user);
    $('a-who').textContent = user ? user.email || '' : '';
    $('b-account').textContent = user ? '👤 حسابي' : '👤 تسجيل الدخول';
    $('p-photo').disabled = !user;
    $('p-photo-note').textContent = user ? 'تُصغَّر الصورة تلقائياً قبل الرفع.' : 'إضافة صورة تحتاج تسجيل الدخول أولاً (زر "تسجيل الدخول" بالأعلى).';
    state.ownIds = new Set();
    if (user) {
      const { data } = await sb.rpc('my_ad_ids');
      if (Array.isArray(data)) state.ownIds = new Set(data);
      if (state.view === 'mine') load();
    }
  }
  function initAccount() {
    $('a-google').onclick = async () => {
      say($('a-msg'), 'جارٍ فتح Google...');
      const r = await window.signInWithProvider('google');
      if (r && r.error) say($('a-msg'), 'تعذر الدخول بـ Google الآن. استخدم رابط البريد.', true);
    };
    $('a-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      say($('a-msg'), 'جارٍ الإرسال...');
      const r = await window.sendMagicLink($('a-email').value);
      if (r && r.error) return say($('a-msg'), r.error.code === 'cooldown' ? r.error.message : 'تعذر إرسال الرابط الآن. حاول لاحقاً أو استخدم Google.', true);
      say($('a-msg'), 'أرسلنا رابط الدخول إلى بريدك.');
    });
    $('a-signout').onclick = () => window.signOutMember();
    // Deferred: calling the database from inside the auth callback can deadlock supabase-js.
    sb.auth.onAuthStateChange((ev, session) => {
      const user = session && session.user;
      if (ev !== 'INITIAL_SESSION' && (user && user.id) === (state.user && state.user.id)) return;
      setTimeout(() => setUser(user), 0);
    });
  }

  async function openFromLink() {
    const id = new URLSearchParams(location.search).get('item');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const { data } = await sb.from('ads').select(LIST_COLS).eq('id', id).maybeSingle();
    if (data) openItem(data);
  }

  document.addEventListener('DOMContentLoaded', () => {
    sb = window.supabase;
    if (!sb || !sb.auth || typeof sb.from !== 'function') { $('mk-offline').hidden = false; $('mk-main').hidden = true; return; }
    buildChips(); syncTypes(); initAccount();
    $('b-post').onclick = () => toggle('mk-post');
    $('b-account').onclick = () => toggle('mk-account');
    $('b-fav').onclick = () => setView('fav');
    $('b-mine').onclick = () => setView('mine');
    $('mk-more').onclick = () => load(true);
    $('p-cat').addEventListener('change', syncTypes);
    $('p-photo').addEventListener('change', pickPicture);
    $('post-form').addEventListener('submit', post);
    ['f-type', 'f-kind', 'f-sort'].forEach(id => $(id).addEventListener('change', () => load()));
    let timer = 0;
    ['f-q', 'f-country'].forEach(id => $(id).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(), 350); }));
    $('mk-view').addEventListener('click', (e) => { if (e.target === $('mk-view')) $('mk-view').close(); });
    load(); openFromLink();
  });
})();
