/* Core CEO — Adjust settings / Reset settings.
   Themes (editable), role presets, density, button + navigation order/visibility, custom buttons,
   and a "describe how you use it" box that applies the settings by itself (local rules, no network).
   Everything is stored in this browser only (localStorage key office.ui.v1). */
(function () {
  'use strict';
  var KEY = 'office.ui.v1';
  var THEMES = {
    gold: { name: 'ذهبي ليلي · Gold night', vars: {} },
    pharaoh: { name: 'فاتح مريح · Soft light', plain: true, light: true, invert: true, vars: {} },
    ocean: { name: 'محيط · Ocean', vars: { bg: '#06101c', surface: '#0d1b2e', 'surface-2': '#12263f', border: 'rgba(80,160,230,.3)', text: '#e3f0ff', muted: '#8aa6c4', primary: '#3b9be8', 'primary-hover': '#6bb8f5', gold: '#3b9be8', 'gold-bright': '#7cc4ff', light: '#cfe6ff', cyan: '#5fd0ff' } },
    emerald: { name: 'زمرد · Emerald', vars: { bg: '#04110c', surface: '#0b1c15', 'surface-2': '#11291f', border: 'rgba(63,191,135,.3)', text: '#e6f7ee', muted: '#8fb5a3', primary: '#2fb37a', 'primary-hover': '#58d39c', gold: '#2fb37a', 'gold-bright': '#6ee7b0', light: '#cdeedd', cyan: '#5eead4' } },
    amethyst: { name: 'أميثيست · Amethyst', vars: { bg: '#0e0a17', surface: '#171126', 'surface-2': '#201736', border: 'rgba(167,139,250,.32)', text: '#efe9ff', muted: '#a79cc4', primary: '#8b5cf6', 'primary-hover': '#a78bfa', gold: '#8b5cf6', 'gold-bright': '#c4b5fd', light: '#ddd2ff', cyan: '#c4b5fd' } },
    contrast: { name: 'تباين عالٍ · High contrast', plain: true, vars: { bg: '#000000', surface: '#0a0a0a', 'surface-2': '#151515', border: 'rgba(255,255,255,.55)', text: '#ffffff', muted: '#d4d4d4', primary: '#ffd400', 'primary-hover': '#ffe34d', gold: '#ffd400', 'gold-bright': '#fff176', light: '#ffffff', cyan: '#00e5ff' } }
  };
  var EDITABLE = [['primary', 'اللون الرئيسي'], ['bg', 'الخلفية'], ['surface', 'البطاقات'], ['text', 'النص']];
  var TAB_LABELS = {
    office: 'المكتب المرئي', approvals: 'بانتظار الموافقة', chat: 'المحادثات والصوت', memos: 'البريد الداخلي', notifications: 'مركز الإشعارات',
    projects: 'الطلبات والمشاريع', crm: 'العملاء (CRM)', support: 'الدعم والطلبات الواردة', kpi: 'الترقيات و KPI', votes: 'التصويت الديمقراطي', org: 'هيكل الشركة', playbooks: 'قوالب المشاريع',
    pnl: 'الأرباح والخسائر', simulator: 'المحاكاة المالية',
    scheduler: 'المُجدول والتوسع', knowledge: 'المعرفة والملفات', integrations: 'التكاملات', sandbox: 'بيئة المطورين',
    snapshots: 'النسخ الاحتياطي', incident: 'إدارة الأزمات', audit: 'سجل التدقيق', changelog: 'سجل التغييرات'
  };
  var ROLES = {
    ceo: { name: 'مدير / مؤسس', pinned: ['approvals', 'chat', 'kpi', 'pnl'], hiddenNav: [], hiddenTop: [], landing: 'office' },
    marketing: { name: 'تسويق ومبيعات', pinned: ['projects', 'crm', 'notifications', 'kpi'], hiddenNav: ['sandbox', 'incident'], hiddenTop: [], landing: 'projects' },
    dev: { name: 'مطوّر', pinned: ['sandbox', 'integrations', 'audit', 'changelog'], hiddenNav: ['crm', 'votes', 'simulator', 'projects'], hiddenTop: ['promoBtn', 'shiftBtn'], landing: 'sandbox' },
    finance: { name: 'مالية وحسابات', pinned: ['pnl', 'projects', 'simulator', 'approvals'], hiddenNav: ['sandbox', 'playbooks'], hiddenTop: [], landing: 'pnl' },
    support: { name: 'دعم عملاء', pinned: ['support', 'crm', 'chat', 'notifications'], hiddenNav: ['sandbox', 'simulator'], hiddenTop: [], landing: 'support' },
    minimal: { name: 'مبسّط', pinned: ['approvals', 'chat'], hiddenNav: ['votes', 'org', 'playbooks', 'simulator', 'scheduler', 'knowledge', 'sandbox', 'integrations', 'incident', 'changelog', 'projects', 'support', 'memos', 'kpi', 'crm'], hiddenTop: ['quickWhatsappBtn', 'quickTelegramBtn', 'quickGoogleBtn', 'shiftBtn', 'promoBtn', 'openWorkflowModalBtn'], landing: 'office' }
  };
  var SAFE_TOP = { killSwitchTopBtn: 1, coreAdjustBtn: 1, coreResetBtn: 1 }; // emergency + settings buttons can be moved, never hidden

  function defaults() { return { theme: 'gold', custom: {}, font: 100, compact: false, role: '', landing: '', hiddenTop: [], orderTop: [], hiddenNav: [], orderNav: [], pinned: [], customButtons: [], hiddenAgents: [], sections: [], undo: null }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') { var d = defaults(); Object.keys(d).forEach(function (k) { if (s[k] !== undefined && typeof s[k] === typeof d[k]) d[k] = s[k]; }); return d; } } catch (e) {}
    return defaults();
  }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function arr(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; }
  function validColor(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); }

  /* ---------- theme / density ---------- */
  var root = document.documentElement;
  var VAR_NAMES = ['bg', 'surface', 'surface-2', 'border', 'text', 'muted', 'primary', 'primary-hover', 'gold', 'gold-bright', 'light', 'cyan'];
  function applyTheme() {
    VAR_NAMES.forEach(function (v) { root.style.removeProperty('--' + v); });
    var t = THEMES[S.theme] || THEMES.gold;
    Object.keys(t.vars).forEach(function (v) { root.style.setProperty('--' + v, t.vars[v]); });
    var c = S.custom || {};
    if (validColor(c.primary)) { root.style.setProperty('--primary', c.primary); root.style.setProperty('--gold', c.primary); root.style.setProperty('--gold-bright', c.primary); root.style.setProperty('--primary-hover', c.primary); }
    if (validColor(c.bg)) root.style.setProperty('--bg', c.bg);
    if (validColor(c.surface)) { root.style.setProperty('--surface', c.surface); root.style.setProperty('--surface-2', c.surface); }
    if (validColor(c.text)) { root.style.setProperty('--text', c.text); root.style.setProperty('--light', c.text); }
    root.dataset.uiBg = t.plain || validColor(c.bg) ? 'plain' : 'art';
    root.style.colorScheme = t.light ? 'light' : 'dark';
    root.classList.toggle('ui-light', !!t.light);
    root.classList.toggle('ui-invert', !!t.invert);
    var f = Math.min(140, Math.max(85, Number(S.font) || 100));
    root.style.setProperty('--ui-zoom', String(f / 100));
    root.classList.toggle('ui-compact', !!S.compact);
  }

  /* ---------- buttons + navigation ---------- */
  var NAV_ORIG = null;
  function navInit() {
    if (NAV_ORIG) return;
    var nav = document.querySelector('.nav-list'); if (!nav) return;
    NAV_ORIG = []; var cur = null;
    Array.prototype.forEach.call(nav.children, function (el) {
      if (el.classList.contains('nav-group-title')) { cur = { title: el, items: [] }; NAV_ORIG.push(cur); }
      else if (el.classList.contains('nav-item') && cur) cur.items.push(el);
    });
    if (!NAV_ORIG.length) NAV_ORIG = null;
  }
  function sortBy(items, order, idOf) {
    var idx = {}; order.forEach(function (id, i) { idx[id] = i; });
    return items.map(function (el, i) { return [el, i]; }).sort(function (a, b) {
      var ia = idx[idOf(a[0])], ib = idx[idOf(b[0])];
      if (ia === undefined && ib === undefined) return a[1] - b[1];
      if (ia === undefined) return 1; if (ib === undefined) return -1; return ia - ib;
    }).map(function (p) { return p[0]; });
  }
  function applyNav() {
    navInit(); if (!NAV_ORIG) return;
    var nav = document.querySelector('.nav-list'), hidden = arr(S.hiddenNav), pinned = arr(S.pinned).filter(function (t) { return hidden.indexOf(t) < 0; });
    var all = {}; NAV_ORIG.forEach(function (g) { g.items.forEach(function (el) { all[el.dataset.tab] = el; }); });
    Array.prototype.forEach.call(nav.querySelectorAll('.nav-group-title.pin-title'), function (el) { el.remove(); });
    var frag = [];
    if (pinned.length) {
      var pt = document.createElement('div'); pt.className = 'nav-group-title pin-title'; pt.textContent = '⭐ المفضلة'; frag.push(pt);
      pinned.forEach(function (t) { if (all[t]) frag.push(all[t]); });
    }
    NAV_ORIG.forEach(function (g) {
      var items = sortBy(g.items, arr(S.orderNav), function (el) { return el.dataset.tab; }).filter(function (el) { return pinned.indexOf(el.dataset.tab) < 0; });
      var visible = items.filter(function (el) { return hidden.indexOf(el.dataset.tab) < 0; });
      g.title.classList.toggle('hidden', !visible.length);
      frag.push(g.title); items.forEach(function (el) { frag.push(el); });
    });
    frag.forEach(function (el) { nav.appendChild(el); });
    Object.keys(all).forEach(function (t) { all[t].classList.toggle('hidden', hidden.indexOf(t) >= 0); });
  }
  function topContainers() {
    return [document.querySelector('.topbar-primary'), document.getElementById('officeQuickActions')].filter(Boolean);
  }
  function topButtons(box) { return Array.prototype.filter.call(box.children, function (el) { return el.id && el.tagName === 'BUTTON' && !el.dataset.coreCustom; }); }
  function applyTop() {
    var hidden = arr(S.hiddenTop);
    /* The revenue button is a new primary action. Existing saved orders must not
       push an unknown id to the far end, so promote it once without resetting
       the CEO's own arrangement. */
    var topOrder = arr(S.orderTop);
    if (topOrder.length && topOrder.indexOf('quickRevenueBtn') === -1) {
      topOrder.unshift('quickRevenueBtn');
      S.orderTop = topOrder; save();
    }
    topContainers().forEach(function (box) {
      sortBy(topButtons(box), topOrder, function (el) { return el.id; }).forEach(function (el) { box.appendChild(el); });
      topButtons(box).forEach(function (el) { el.classList.toggle('hidden', !SAFE_TOP[el.id] && hidden.indexOf(el.id) >= 0); });
    });
    var qa = document.getElementById('officeQuickActions');
    if (qa) {
      Array.prototype.forEach.call(qa.querySelectorAll('[data-core-custom]'), function (el) { el.remove(); });
      (S.customButtons || []).forEach(function (cb) {
        if (!cb || typeof cb.label !== 'string') return;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'quick-btn quick-custom'; b.dataset.coreCustom = '1';
        b.textContent = (cb.icon ? String(cb.icon).slice(0, 4) + ' ' : '') + String(cb.label).slice(0, 40);
        b.addEventListener('click', function () {
          if (cb.type === 'url' && /^https:\/\//i.test(cb.target || '')) window.open(cb.target, '_blank', 'noopener,noreferrer');
          else if (cb.type === 'tab' && typeof window.switchTab === 'function' && (TAB_LABELS[cb.target] || /^cs-/.test(cb.target))) window.switchTab(cb.target);
          else if (cb.type === 'task') openTask(cb.target, cb.label, cb.prompt || '');
        });
        qa.appendChild(b);
      });
    }
  }
  function openTask(agentId, title, desc) {
    var m = document.getElementById('taskModal'); if (!m) return;
    m.classList.remove('hidden');
    var sel = document.getElementById('taskAgentSelect');
    if (sel && agentId && Array.prototype.some.call(sel.options, function (o) { return o.value === agentId; })) sel.value = agentId;
    var ti = document.getElementById('taskTitleInput'), di = document.getElementById('taskDescInput');
    if (ti) ti.value = String(title || '').slice(0, 120); if (di) di.value = String(desc || '').slice(0, 2000);
    if (ti) ti.focus();
  }
  function agentList() {
    var list = [];
    try { if (typeof D !== 'undefined' && D && Array.isArray(D.agents)) list = D.agents.map(function (a) { return { id: a.id, name: (a.avatar || '') + ' ' + a.name }; }); } catch (e) {}
    if (!list.length) { var sel = document.getElementById('taskAgentSelect'); if (sel) list = Array.prototype.map.call(sel.options, function (o) { return { id: o.value, name: o.textContent }; }); }
    return list;
  }
  var agentStyle = null;
  function applyAgents() {
    if (!agentStyle) { agentStyle = document.createElement('style'); agentStyle.id = 'coreAgentHide'; document.head.appendChild(agentStyle); }
    agentStyle.textContent = arr(S.hiddenAgents).map(function (id) { var q = String(id).replace(/[^a-zA-Z0-9_-]/g, ''); return '.desk-card[data-agent-id="' + q + '"],.chat-agent-btn[data-agent-id="' + q + '"]{display:none!important}'; }).join('\n');
  }
  /* ---------- user-made sections (a simple list: title, note, status) ---------- */
  var STAT = [['todo', 'جديد'], ['doing', 'قيد التنفيذ'], ['done', 'تم']];
  function secKey(id) { return 'office.mod.sec.' + id; }
  function secItems(id) { try { var a = JSON.parse(localStorage.getItem(secKey(id)) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function secSave(id, items) { try { localStorage.setItem(secKey(id), JSON.stringify(items.slice(0, 300))); } catch (e) {} }
  function renderSection(id) {
    var p = document.getElementById('tab-cs-' + id), sec = (S.sections || []).filter(function (x) { return x.id === id; })[0]; if (!p || !sec) return;
    p.textContent = ''; var items = secItems(id);
    var t = el('input', { type: 'text', placeholder: 'العنوان', maxlength: '120', 'aria-label': 'العنوان' }), n = el('input', { type: 'text', placeholder: 'ملاحظة (اختياري)', maxlength: '300', 'aria-label': 'ملاحظة' });
    var add = function () { var v = t.value.trim(); if (!v) { t.focus(); return; } items.unshift({ t: v, n: n.value.trim(), s: 'todo', at: Date.now() }); secSave(id, items); renderSection(id); };
    t.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    p.appendChild(el('div', { class: 'panel-header' }, [el('div', {}, [el('h2', { text: (sec.icon || '📁') + ' ' + sec.name }), el('p', { text: 'قسم مخصص — أضف بنودك، وحوّل أي بند لمهمة ينفذها الفريق.' })])]));
    p.appendChild(el('div', { class: 'cs-add' }, [t, n, el('button', { type: 'button', class: 'btn btn-primary', text: '+ إضافة', onclick: add })]));
    var list = el('div', { class: 'cm-list' });
    if (!items.length) list.appendChild(el('p', { class: 'cs-hint', text: 'لا توجد بنود بعد.' }));
    items.forEach(function (it, i) {
      var st = STAT.filter(function (x) { return x[0] === it.s; })[0] || STAT[0];
      list.appendChild(el('div', { class: 'card-box cm-item st-' + st[0] }, [
        el('div', { class: 'cm-main' }, [el('strong', { text: it.t }), it.n ? el('small', { text: it.n }) : null]),
        el('div', { class: 'cm-btns' }, [
          el('button', { type: 'button', class: 'btn btn-secondary', text: st[1], title: 'غيّر الحالة', onclick: function () { it.s = STAT[(STAT.indexOf(st) + 1) % STAT.length][0]; secSave(id, items); renderSection(id); } }),
          el('button', { type: 'button', class: 'btn btn-cyan', text: '▶️ نفّذ بالفريق', onclick: function () { openTask('', it.t, it.n || ''); } }),
          el('button', { type: 'button', class: 'btn btn-reject', text: '🗑️', 'aria-label': 'حذف', onclick: function () { items.splice(i, 1); secSave(id, items); renderSection(id); } })])]));
    });
    p.appendChild(list);
  }
  function buildSections() {
    var nav = document.querySelector('.nav-list'), area = document.querySelector('.content-area'); if (!nav || !area) return;
    Array.prototype.forEach.call(nav.querySelectorAll('[data-cs-sec]'), function (e) { e.remove(); });
    Array.prototype.forEach.call(area.querySelectorAll('[data-cs-sec]'), function (e) { e.remove(); });
    navInit(); if (NAV_ORIG) NAV_ORIG = NAV_ORIG.filter(function (g) { return !g.title.dataset.csSec; });
    var secs = (S.sections || []).filter(function (x) { return x && /^[a-z0-9]+$/.test(x.id) && typeof x.name === 'string'; });
    if (!secs.length) return;
    var title = el('div', { class: 'nav-group-title', 'data-cs-sec': '1', text: 'أقسامي' }), grp = { title: title, items: [] };
    nav.appendChild(title);
    secs.forEach(function (sec) {
      var b = el('button', { class: 'nav-item', 'data-tab': 'cs-' + sec.id, 'data-cs-sec': '1', type: 'button' }, [el('span', { class: 'nav-icon', text: String(sec.icon || '📁').slice(0, 4) }), el('span', { text: String(sec.name).slice(0, 40) })]);
      b.addEventListener('click', function () { if (typeof window.switchTab === 'function') window.switchTab('cs-' + sec.id); renderSection(sec.id); });
      nav.appendChild(b); grp.items.push(b);
      var panel = el('section', { id: 'tab-cs-' + sec.id, class: 'tab-panel', 'data-cs-sec': '1' }); area.appendChild(panel); renderSection(sec.id);
    });
    if (NAV_ORIG) NAV_ORIG.push(grp);
    if (typeof window.buildMobileMore === 'function') { try { window.buildMobileMore(); } catch (e) {} }
  }
  function applyAll() { buildSections(); applyTheme(); applyNav(); applyTop(); applyAgents(); }

  /* ---------- the assistant: description -> settings ---------- */
  function norm(s) {
    return String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^؀-ۿa-z0-9\s]/g, ' ');
  }
  var ROLE_KW = [
    ['marketing', ['تسويق', 'مسوق', 'اعلان', 'محتوي', 'سوشيال', 'مبيعات', 'marketing', 'ads', 'sales', 'seo']],
    ['dev', ['مبرمج', 'مطور', 'برمجه', 'كود', 'developer', 'engineer', 'programmer', 'dev']],
    ['finance', ['مالي', 'محاسب', 'حسابات', 'finance', 'accountant', 'bookkeep']],
    ['support', ['دعم', 'خدمه العملاء', 'support', 'customer service', 'helpdesk']],
    ['minimal', ['بسيط', 'مبتدي', 'مبسط', 'minimal', 'simple', 'beginner']],
    ['ceo', ['مدير', 'مؤسس', 'صاحب', 'ceo', 'founder', 'owner', 'manager']]
  ];
  var THEME_KW = [
    ['pharaoh', ['فاتح', 'نهاري', 'ابيض', 'light', 'white']], ['ocean', ['ازرق', 'بحري', 'محيط', 'ocean', 'blue']],
    ['emerald', ['اخضر', 'زمردي', 'زمرد', 'green', 'emerald']], ['amethyst', ['بنفسجي', 'ارجواني', 'purple', 'violet']],
    ['contrast', ['تباين', 'ضعف نظر', 'contrast', 'accessib']], ['gold', ['داكن', 'ذهبي', 'ليلي', 'dark', 'gold']]
  ];
  var TAB_KW = {
    pnl: ['ارباح', 'خسائر', 'pnl', 'ماليه'], simulator: ['محاكا', 'simulat'], crm: ['crm', 'العملاء', 'عملاء'],
    projects: ['مشاريع', 'مشروع', 'طلبات', 'مبيعات', 'فواتير', 'projects', 'orders', 'pipeline'], support: ['دعم', 'support', 'تذاكر'], notifications: ['اشعار', 'تنبيه', 'notif'],
    votes: ['تصويت', 'vote'], org: ['هيكل', 'org'], memos: ['بريد', 'memo'], knowledge: ['معرفه', 'ملفات', 'knowledge'],
    sandbox: ['مطورين', 'sandbox', 'بيئه'], integrations: ['تكامل', 'integr'], incident: ['ازمات', 'طوارئ', 'incident'], audit: ['تدقيق', 'audit'],
    snapshots: ['نسخ', 'backup', 'احتياطي'], scheduler: ['جدول', 'schedul'], playbooks: ['قوالب', 'playbook'], kpi: ['kpi', 'ترقيات', 'اداء'], chat: ['محادث', 'chat'],
    approvals: ['موافق', 'approv'], changelog: ['تغييرات', 'changelog']
  };
  var HIDE_V = ['اخف', 'احذف', 'ازل', 'شيل', 'بدون', 'مش محتاج', 'hide', 'remove', 'without', 'don t', 'no need'];
  var PIN_V = ['ثبت', 'اظهر', 'اهم', 'اريد', 'عايز', 'محتاج', 'استخدم', 'pin', 'show', 'need', 'want', 'use'];
  function has(text, kws) { return kws.some(function (k) { return text.indexOf(k) >= 0; }); }
  function interpret(raw) {
    var t = norm(raw), out = { changes: [], patch: {} }, p = out.patch;
    if (!t.trim()) return out;
    for (var i = 0; i < ROLE_KW.length; i++) if (has(' ' + t + ' ', ROLE_KW[i][1].map(function (k) { return k.length < 4 ? ' ' + k + ' ' : k; }))) { p.role = ROLE_KW[i][0]; break; }
    if (p.role) {
      var r = ROLES[p.role]; p.pinned = r.pinned.slice(); p.hiddenNav = r.hiddenNav.slice(); p.hiddenTop = r.hiddenTop.slice(); p.landing = r.landing;
      out.changes.push('دور: ' + r.name + ' — تثبيت ' + r.pinned.map(function (x) { return TAB_LABELS[x]; }).join('، ') + (r.hiddenNav.length ? ' وإخفاء ' + r.hiddenNav.length + ' أقسام غير لازمة' : ''));
    }
    for (var j = 0; j < THEME_KW.length; j++) if (has(t, THEME_KW[j][1])) { p.theme = THEME_KW[j][0]; p.custom = {}; out.changes.push('ثيم: ' + THEMES[p.theme].name); break; }
    if (/(كبير|اكبر|واضح|large|bigger|big font)/.test(t)) { p.font = 120; out.changes.push('خط أكبر 120%'); }
    else if (/(اصغر|صغير|smaller|small font)/.test(t)) { p.font = 90; out.changes.push('خط أصغر 90%'); }
    if (/(مضغوط|مزدحم|compact|dense|اكثر معلومات)/.test(t)) { p.compact = true; out.changes.push('عرض مضغوط'); }
    else if (/(مريح|مساحه|spacious|relaxed)/.test(t)) { p.compact = false; out.changes.push('عرض مريح'); }
    // tab words: verbs switch the mode, tab keywords act in the current mode
    var hid = (p.hiddenNav || arr(S.hiddenNav)).slice(), pin = (p.pinned || arr(S.pinned)).slice(), mode = 'pin', touched = false;
    var toks = t.split(/\s+/).filter(Boolean);
    for (var k = 0; k < toks.length; k++) {
      var w = toks[k], w2 = w.replace(/^و(?=..)/, '').replace(/^ال(?=...)/, '');
      var phrase = toks.slice(k, k + 2).join(' ');
      if (HIDE_V.some(function (v) { return phrase.indexOf(v) === 0 || w2.indexOf(v) === 0; })) { mode = 'hide'; continue; }
      if (PIN_V.some(function (v) { return w2.indexOf(v) === 0; })) { mode = 'pin'; continue; }
      Object.keys(TAB_KW).forEach(function (tab) {
        if (!TAB_KW[tab].some(function (kw) { return w2.indexOf(kw) === 0 || w.indexOf(kw) === 0; })) return;
        touched = true;
        if (mode === 'hide') { if (hid.indexOf(tab) < 0) hid.push(tab); pin = pin.filter(function (x) { return x !== tab; }); out.changes.push('إخفاء: ' + TAB_LABELS[tab]); }
        else { hid = hid.filter(function (x) { return x !== tab; }); if (pin.indexOf(tab) < 0) pin.push(tab); out.changes.push('تثبيت: ' + TAB_LABELS[tab]); }
      });
    }
    if (touched) { p.hiddenNav = hid; p.pinned = pin.slice(0, 8); }
    var seen = {}; out.changes = out.changes.filter(function (c) { if (seen[c]) return false; seen[c] = 1; return true; });
    return out;
  }
  function logChange(msg) {
    try { var a = JSON.parse(localStorage.getItem('office.mod.log') || '[]'); if (!Array.isArray(a)) a = []; a.unshift({ at: Date.now(), msg: String(msg).slice(0, 200) }); localStorage.setItem('office.mod.log', JSON.stringify(a.slice(0, 200))); } catch (e) {}
  }
  function snapshot() { var c = clone(S); c.undo = null; return c; }
  function applyPatch(patch) {
    S.undo = snapshot(); logChange('تطبيق إعدادات من المساعد');
    Object.keys(patch).forEach(function (k) { if (k !== 'undo') S[k] = patch[k]; });
    save(); applyAll();
    if (patch.landing && typeof window.switchTab === 'function') window.switchTab(patch.landing);
  }
  function undo() { if (!S.undo) return false; var u = S.undo; S = Object.assign(defaults(), u); S.undo = null; save(); applyAll(); return true; }
  function resetAll() { logChange('إعادة ضبط الإعدادات'); S.undo = snapshot(); var u = S.undo; S = defaults(); S.undo = u; save(); applyAll(); }

  /* ---------- UI ---------- */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function toast(msg, withUndo) {
    var old = document.getElementById('coreToast'); if (old) old.remove();
    var t = el('div', { id: 'coreToast', class: 'core-toast', role: 'status' }, [el('span', { text: msg })]);
    if (withUndo && S.undo) t.appendChild(el('button', { type: 'button', class: 'btn btn-secondary', text: '↩️ تراجع', onclick: function () { undo(); t.remove(); if (modal) renderPane(); } }));
    document.body.appendChild(t); setTimeout(function () { if (t.parentNode) t.remove(); }, 9000);
  }
  var modal = null, pane = null, tabName = 'assistant';
  var TABS = [['assistant', '🧠 وصف استخدامك'], ['themes', '🎨 الثيمات'], ['buttons', '🔘 الأزرار والتنقل'], ['team', '👥 الفريق والأقسام'], ['look', '🔠 المظهر'], ['data', '💾 نسخ واستيراد']];
  function move(list, id, d) { var i = list.indexOf(id); if (i < 0) return; var j = i + d; if (j < 0 || j >= list.length) return; list.splice(i, 1); list.splice(j, 0, id); }
  function currentTopIds() { var ids = []; topContainers().forEach(function (b) { topButtons(b).forEach(function (x) { ids.push(x.id); }); }); return ids; }
  function currentNavIds() { return Array.prototype.map.call(document.querySelectorAll('.nav-list .nav-item'), function (b) { return b.dataset.tab; }); }
  function navLabel(id) { var b = document.querySelector('.nav-list .nav-item[data-tab="' + String(id).replace(/[^a-z0-9-]/g, '') + '"]'); return b ? b.textContent.trim() : id; }
  function btnLabel(id) { var b = document.getElementById(id); return b ? b.textContent.trim().replace(/\s+/g, ' ') : id; }
  function row(label, controls) { return el('div', { class: 'cs-row' }, [el('span', { class: 'cs-label', text: label }), el('span', { class: 'cs-ctl' }, controls)]); }
  function mini(text, title, fn) { return el('button', { type: 'button', class: 'cs-mini', title: title, 'aria-label': title, text: text, onclick: fn }); }
  function renderPane() {
    if (!pane) return; pane.textContent = '';
    modal.querySelectorAll('.cs-tab').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.cs === tabName ? 'true' : 'false'); });
    if (tabName === 'assistant') {
      var ta = el('textarea', { id: 'csDescribe', rows: '4', placeholder: 'مثال: أنا مسوّق، أستخدم العملاء والمشاريع كثيراً، اخفي التصويت والهيكل، وأريد ثيم فاتح وخط أكبر.\nOr in English: I am a developer, hide CRM, dark theme, compact view.' });
      var res = el('div', { id: 'csResult', class: 'cs-result', 'aria-live': 'polite' });
      pane.appendChild(el('p', { class: 'cs-hint', text: 'اوصف عملك وكيف تحب الواجهة، والمساعد يطبّق الإعدادات بنفسه (يشتغل على جهازك بدون إنترنت). تقدر تتراجع بعدها بزر واحد.' }));
      pane.appendChild(ta); pane.appendChild(el('div', { class: 'cs-actions' }, [
        el('button', { type: 'button', class: 'btn btn-primary', text: '✨ طبّق بنفسك', onclick: function () {
          var r = interpret(ta.value); res.textContent = '';
          if (!r.changes.length) { res.textContent = 'ما فهمتش تغيير محدد. جرّب تذكر دورك (مسوّق، مطوّر، مالية، دعم، مدير) أو لون الثيم أو أقسام تخفيها.'; return; }
          applyPatch(r.patch); res.appendChild(el('strong', { text: '✅ تم التطبيق:' }));
          var ul = el('ul'); r.changes.forEach(function (c) { ul.appendChild(el('li', { text: c })); }); res.appendChild(ul);
          if (S.undo) res.appendChild(el('button', { type: 'button', class: 'btn btn-secondary', text: '↩️ تراجع', onclick: function () { undo(); res.textContent = 'تم التراجع.'; } }));
        } })
      ]));
      pane.appendChild(res);
      var chips = el('div', { class: 'cs-chips' }); chips.appendChild(el('span', { class: 'cs-label', text: 'قوالب الأدوار الجاهزة:' }));
      Object.keys(ROLES).forEach(function (k) { chips.appendChild(el('button', { type: 'button', class: 'btn btn-secondary', text: ROLES[k].name, onclick: function () { var r = ROLES[k]; applyPatch({ role: k, pinned: r.pinned.slice(), hiddenNav: r.hiddenNav.slice(), hiddenTop: r.hiddenTop.slice(), landing: r.landing }); toast('تم تطبيق قالب: ' + r.name, true); } })); });
      pane.appendChild(chips);
    } else if (tabName === 'themes') {
      var grid = el('div', { class: 'cs-themes' });
      Object.keys(THEMES).forEach(function (k) {
        var v = Object.assign({ bg: '#070605', primary: '#c9a84c', surface: '#12100d', text: '#f2e6c8' }, THEMES[k].vars); if (THEMES[k].invert) v = { bg: '#f1ece0', primary: '#8a650d', surface: '#fffaf0', text: '#2a2113' };
        var card = el('button', { type: 'button', class: 'cs-theme' + (S.theme === k ? ' on' : ''), 'aria-pressed': S.theme === k ? 'true' : 'false', onclick: function () { S.theme = k; S.custom = {}; save(); applyTheme(); renderPane(); } }, [
          el('span', { class: 'cs-swatch', style: 'background:' + v.bg + ';border-color:' + v.primary }, [el('i', { style: 'background:' + v.primary }), el('i', { style: 'background:' + v.surface }), el('i', { style: 'background:' + v.text })]),
          el('span', { text: THEMES[k].name })]);
        grid.appendChild(card);
      });
      pane.appendChild(grid);
      pane.appendChild(el('h4', { text: 'تعديل الألوان (فوق الثيم المختار)' }));
      var base = Object.assign({ bg: '#070605', primary: '#c9a84c', surface: '#12100d', text: '#f2e6c8' }, (THEMES[S.theme] || {}).vars);
      EDITABLE.forEach(function (p) {
        var cur = validColor(S.custom[p[0]]) ? S.custom[p[0]] : (validColor(base[p[0]]) ? base[p[0]] : '#c9a84c');
        var inp = el('input', { type: 'color', value: cur, 'aria-label': p[1] });
        inp.addEventListener('input', function () { S.custom[p[0]] = inp.value; save(); applyTheme(); });
        pane.appendChild(row(p[1], [inp]));
      });
      pane.appendChild(el('button', { type: 'button', class: 'btn btn-secondary', text: 'مسح تعديلات الألوان', onclick: function () { S.custom = {}; save(); applyTheme(); renderPane(); } }));
    } else if (tabName === 'buttons') {
      pane.appendChild(el('h4', { text: 'أزرار الشريط العلوي' }));
      pane.appendChild(el('p', { class: 'cs-hint', text: 'رتّب بالأسهم، وأخفِ اللي ما تستخدمه. زر الطوارئ يفضل ظاهرًا دائمًا.' }));
      var order = arr(S.orderTop).length ? sortBy(currentTopIds(), S.orderTop, function (x) { return x; }) : currentTopIds();
      order.forEach(function (id) {
        var on = arr(S.hiddenTop).indexOf(id) < 0, cb = el('input', { type: 'checkbox', 'aria-label': 'إظهار ' + btnLabel(id) });
        cb.checked = on; if (SAFE_TOP[id]) cb.disabled = true;
        cb.addEventListener('change', function () { var h = arr(S.hiddenTop).filter(function (x) { return x !== id; }); if (!cb.checked) h.push(id); S.hiddenTop = h; save(); applyTop(); });
        pane.appendChild(row(btnLabel(id), [cb, mini('▲', 'أعلى', function () { var o = currentTopIdsOrdered(); move(o, id, -1); S.orderTop = o; save(); applyTop(); renderPane(); }), mini('▼', 'أسفل', function () { var o = currentTopIdsOrdered(); move(o, id, 1); S.orderTop = o; save(); applyTop(); renderPane(); })]));
      });
      pane.appendChild(el('h4', { text: 'أقسام القائمة الجانبية' }));
      pane.appendChild(el('p', { class: 'cs-hint', text: '⭐ تثبيت القسم يرفعه لمجموعة المفضلة أعلى القائمة.' }));
      currentNavIds().forEach(function (id) {
        var on = arr(S.hiddenNav).indexOf(id) < 0, lbl = TAB_LABELS[id] || navLabel(id), cb = el('input', { type: 'checkbox', 'aria-label': 'إظهار ' + lbl }); cb.checked = on;
        cb.addEventListener('change', function () { var h = arr(S.hiddenNav).filter(function (x) { return x !== id; }); if (!cb.checked) h.push(id); S.hiddenNav = h; save(); applyNav(); });
        var pinOn = arr(S.pinned).indexOf(id) >= 0;
        pane.appendChild(row(lbl, [cb, mini(pinOn ? '⭐' : '☆', pinOn ? 'إلغاء التثبيت' : 'تثبيت', function () { var p = arr(S.pinned).filter(function (x) { return x !== id; }); if (!pinOn) p.push(id); S.pinned = p.slice(0, 8); save(); applyNav(); renderPane(); }),
          mini('▲', 'أعلى', function () { var o = currentNavIds(); move(o, id, -1); S.orderNav = o; save(); applyNav(); renderPane(); }), mini('▼', 'أسفل', function () { var o = currentNavIds(); move(o, id, 1); S.orderNav = o; save(); applyNav(); renderPane(); })]));
      });
      pane.appendChild(el('h4', { text: 'أزرار مخصصة' }));
      (S.customButtons || []).forEach(function (cb, i) {
        pane.appendChild(row((cb.icon || '') + ' ' + cb.label + ' → ' + (cb.type === 'url' ? cb.target : cb.type === 'task' ? 'مهمة للفريق' : TAB_LABELS[cb.target] || navLabel(cb.target)), [mini('🗑️', 'حذف', function () { S.customButtons.splice(i, 1); save(); applyTop(); renderPane(); })]));
      });
      var lab = el('input', { type: 'text', placeholder: 'اسم الزر', maxlength: '40', 'aria-label': 'اسم الزر' }), ic = el('input', { type: 'text', placeholder: '🔗', maxlength: '4', class: 'cs-icon', 'aria-label': 'أيقونة' });
      var kind = el('select', { 'aria-label': 'نوع الإجراء' }, [el('option', { value: 'tab', text: 'فتح قسم' }), el('option', { value: 'task', text: 'إسناد مهمة جاهزة للفريق' }), el('option', { value: 'url', text: 'فتح رابط https' })]);
      var tgtAgent = el('select', { 'aria-label': 'الموظف', class: 'hidden' }, agentList().map(function (a) { return el('option', { value: a.id, text: a.name }); })), prompt = el('textarea', { rows: '2', placeholder: 'ماذا يفعل الفريق عند الضغط؟ مثال: اكتب منشورًا عن عرض اليوم', maxlength: '1500', class: 'hidden', 'aria-label': 'نص المهمة' });
      var tgtTab = el('select', { 'aria-label': 'القسم' }, Object.keys(TAB_LABELS).map(function (k) { return el('option', { value: k, text: TAB_LABELS[k] }); }));
      var tgtUrl = el('input', { type: 'url', placeholder: 'https://', 'aria-label': 'الرابط', class: 'hidden' });
      kind.addEventListener('change', function () { tgtTab.classList.toggle('hidden', kind.value !== 'tab'); tgtUrl.classList.toggle('hidden', kind.value !== 'url'); tgtAgent.classList.toggle('hidden', kind.value !== 'task'); prompt.classList.toggle('hidden', kind.value !== 'task'); });
      pane.appendChild(el('div', { class: 'cs-add' }, [ic, lab, kind, tgtTab, tgtUrl, tgtAgent, prompt, el('button', { type: 'button', class: 'btn btn-primary', text: '+ إضافة', onclick: function () {
        var label = lab.value.trim(); if (!label) { lab.focus(); return; }
        var target = kind.value === 'tab' ? tgtTab.value : kind.value === 'task' ? tgtAgent.value : tgtUrl.value.trim();
        if (kind.value === 'url' && !/^https:\/\/[^\s]+$/i.test(target)) { tgtUrl.focus(); toast('الرابط لازم يبدأ بـ https://'); return; }
        S.customButtons = (S.customButtons || []).concat([{ id: 'cb' + Date.now().toString(36), label: label, icon: ic.value.trim(), type: kind.value, target: target, prompt: kind.value === 'task' ? prompt.value.trim() : '' }]).slice(0, 12);
        save(); applyTop(); renderPane();
      } })]));
    } else if (tabName === 'team') {
      pane.appendChild(el('h4', { text: 'الموظفون والوظائف' }));
      pane.appendChild(el('p', { class: 'cs-hint', text: 'أخفِ أي وظيفة لا تحتاجها من المكتب والمحادثات (تقدر تُظهرها وقت ما تحب). لإضافة وظيفة جديدة استخدم زر «+ تعيين (HR)».' }));
      var ags = agentList(); if (!ags.length) pane.appendChild(el('p', { class: 'cs-hint', text: 'قائمة الموظفين لم تُحمّل بعد.' }));
      ags.forEach(function (a) {
        var on = arr(S.hiddenAgents).indexOf(a.id) < 0, cb = el('input', { type: 'checkbox', 'aria-label': 'إظهار ' + a.name }); cb.checked = on;
        cb.addEventListener('change', function () { var h = arr(S.hiddenAgents).filter(function (x) { return x !== a.id; }); if (!cb.checked) h.push(a.id); S.hiddenAgents = h; save(); applyAgents(); });
        pane.appendChild(row(a.name, [cb]));
      });
      pane.appendChild(el('h4', { text: 'أقسامي (أقسام تضيفها بنفسك)' }));
      (S.sections || []).forEach(function (sec, i) { pane.appendChild(row((sec.icon || '📁') + ' ' + sec.name, [mini('🗑️', 'حذف القسم وبياناته', function () { if (!confirm('حذف القسم «' + sec.name + '» وكل بنوده؟')) return; try { localStorage.removeItem(secKey(sec.id)); } catch (e) {} S.sections.splice(i, 1); save(); applyAll(); renderPane(); })])); });
      var sn = el('input', { type: 'text', placeholder: 'اسم القسم (مثال: الحجوزات)', maxlength: '40', 'aria-label': 'اسم القسم' }), si = el('input', { type: 'text', placeholder: '📁', maxlength: '4', class: 'cs-icon', 'aria-label': 'أيقونة' });
      pane.appendChild(el('div', { class: 'cs-add' }, [si, sn, el('button', { type: 'button', class: 'btn btn-primary', text: '+ إنشاء قسم', onclick: function () {
        var name = sn.value.trim(); if (!name) { sn.focus(); return; }
        S.sections = (S.sections || []).concat([{ id: Date.now().toString(36), name: name, icon: si.value.trim() || '📁' }]).slice(0, 10); save(); applyAll(); renderPane(); toast('تم إنشاء القسم — تلاقيه في القائمة تحت «أقسامي»');
      } })]));
    } else if (tabName === 'look') {
      var rng = el('input', { type: 'range', min: '90', max: '130', step: '5', value: String(S.font || 100), 'aria-label': 'حجم الخط' }), val = el('strong', { text: (S.font || 100) + '%' });
      rng.addEventListener('input', function () { S.font = Number(rng.value); val.textContent = S.font + '%'; save(); applyTheme(); });
      pane.appendChild(row('حجم المحتوى', [rng, val]));
      var cp = el('input', { type: 'checkbox', 'aria-label': 'عرض مضغوط' }); cp.checked = !!S.compact; cp.addEventListener('change', function () { S.compact = cp.checked; save(); applyTheme(); });
      pane.appendChild(row('عرض مضغوط (معلومات أكثر في الشاشة)', [cp]));
      var land = el('select', { 'aria-label': 'القسم الافتتاحي' }, [el('option', { value: '', text: 'المكتب المرئي (الافتراضي)' })].concat(Object.keys(TAB_LABELS).map(function (k) { return el('option', { value: k, text: TAB_LABELS[k] }); })));
      land.value = S.landing || ''; land.addEventListener('change', function () { S.landing = land.value; save(); });
      pane.appendChild(row('القسم اللي يفتح أول', [land]));
    } else if (tabName === 'data') {
      pane.appendChild(el('p', { class: 'cs-hint', text: 'يصدّر الإعدادات وبيانات الأقسام الجديدة (مشاريع، دعم، عقود…) كملف JSON على جهازك. لا يحتوي مفاتيح API.' }));
      pane.appendChild(el('div', { class: 'cs-actions' }, [
        el('button', { type: 'button', class: 'btn btn-secondary', text: '⬇️ تصدير', onclick: function () {
          var data = {}; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k === KEY || k.indexOf('office.mod.') === 0) data[k] = localStorage.getItem(k); } } catch (e) {}
          var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'core-ceo', version: 1, data: data }, null, 2)], { type: 'application/json' })); a.download = 'core-ceo-settings.json'; document.body.appendChild(a); a.click(); a.remove();
        } }),
        el('label', { class: 'btn btn-secondary' }, ['⬆️ استيراد', el('input', { type: 'file', accept: 'application/json', class: 'hidden', onchange: function (ev) {
          var f = ev.target.files && ev.target.files[0]; if (!f) return; var rd = new FileReader();
          rd.onload = function () { try { var j = JSON.parse(String(rd.result)); if (!j || j.app !== 'core-ceo' || typeof j.data !== 'object') throw 0; Object.keys(j.data).forEach(function (k) { if (k === KEY || k.indexOf('office.mod.') === 0) localStorage.setItem(k, String(j.data[k])); }); toast('تم الاستيراد — جارٍ إعادة التحميل'); setTimeout(function () { location.reload(); }, 700); } catch (e) { toast('الملف غير صالح'); } };
          rd.readAsText(f);
        } })])
      ]));
    }
  }
  function currentTopIdsOrdered() { var ids = currentTopIds(); return arr(S.orderTop).length ? sortBy(ids, S.orderTop, function (x) { return x; }) : ids; }
  function openSettings(tab) {
    if (tab) tabName = tab;
    if (!modal) {
      pane = el('div', { class: 'cs-pane' });
      var tabs = el('div', { class: 'cs-tabs', role: 'tablist' }, TABS.map(function (t) { return el('button', { type: 'button', class: 'cs-tab', role: 'tab', 'data-cs': t[0], text: t[1], onclick: function () { tabName = t[0]; renderPane(); } }); }));
      modal = el('div', { id: 'coreSettingsModal', class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Adjust settings' }, [el('div', { class: 'modal-card cs-card' }, [
        el('div', { class: 'cs-head' }, [el('h3', { text: '⚙️ Adjust settings — ضبط الإعدادات' }), mini('✕', 'إغلاق', closeSettings)]), tabs, pane,
        el('div', { class: 'cs-foot' }, [el('button', { type: 'button', class: 'btn btn-danger', text: '↩️ Reset settings', onclick: doReset }), el('button', { type: 'button', class: 'btn btn-primary', text: 'تم', onclick: closeSettings })])])]);
      modal.addEventListener('click', function (e) { if (e.target === modal) closeSettings(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal.parentNode) closeSettings(); });
    }
    document.body.appendChild(modal); renderPane();
    var first = modal.querySelector('.cs-tab'); if (first) first.focus();
  }
  function closeSettings() { if (modal && modal.parentNode) modal.remove(); }
  function doReset() {
    if (!confirm('إعادة كل إعدادات الشكل والأزرار والقائمة للوضع الافتراضي؟ (بياناتك وأقسامك لن تُمسح)')) return;
    resetAll(); toast('تمت إعادة الضبط', true); if (modal && modal.parentNode) renderPane();
  }

  function inject() {
    /* One settings entry only (the gear next to the logo). "Reset settings" lives
       inside the settings window footer, so no duplicate buttons in the header. */
    var tgl = document.getElementById('topbarToggle'), acts = document.getElementById('topbarActions');
    if (tgl && acts && !tgl.dataset.bound) {
      tgl.dataset.bound = '1';
      tgl.addEventListener('click', function () {
        var open = acts.classList.toggle('open');
        tgl.setAttribute('aria-expanded', open ? 'true' : 'false');
        tgl.textContent = open ? '⚡ إخفاء الإجراءات ▴' : '⚡ الإجراءات السريعة ▾';
      });
      acts.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('button') && window.matchMedia('(max-width:900px)').matches) {
          acts.classList.remove('open'); tgl.setAttribute('aria-expanded', 'false'); tgl.textContent = '⚡ الإجراءات السريعة ▾';
        }
      });
    }
    var brand = document.querySelector('.brand');
    if (brand && !document.getElementById('coreGearBtn')) brand.appendChild(el('button', { type: 'button', id: 'coreGearBtn', class: 'core-gear', 'aria-label': 'Adjust settings', title: 'Adjust settings', text: '⚙️', onclick: function () { openSettings(); } }));
    applyAll();
  }
  applyTheme();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject); else inject();
  window.CoreSettings = { open: openSettings, reset: resetAll, get: function () { return clone(S); }, log: logChange, openTask: openTask, renderSection: renderSection, interpret: interpret, apply: applyPatch, applyAll: applyAll, landing: function () { return S.landing || ''; } };
})();
