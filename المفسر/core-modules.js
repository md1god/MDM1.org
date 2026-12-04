/* Core CEO — built-in work sections: Orders & projects, Support inbox, Notifications, Change log.
   Loaded after app.js. Data stays in this browser (localStorage keys office.mod.*).
   Every card can be handed to the AI team with one button ("نفّذ بالفريق"). */
(function () {
  'use strict';
  var DAY = 86400000;
  function read(key) { try { var a = JSON.parse(localStorage.getItem('office.mod.' + key) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function write(key, a) { try { localStorage.setItem('office.mod.' + key, JSON.stringify(a.slice(0, 500))); } catch (e) {} document.dispatchEvent(new CustomEvent('coremod:change')); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function openTask(agent, title, desc) { if (window.CoreSettings && window.CoreSettings.openTask) window.CoreSettings.openTask(agent, title, desc); }
  function log(msg) { if (window.CoreSettings && window.CoreSettings.log) window.CoreSettings.log(msg); }
  function fmtDate(ts) { try { return new Date(ts).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }
  function num(v) { var n = parseFloat(String(v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function money(n) { return n.toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function input(ph, type, extra) { return el('input', Object.assign({ type: type || 'text', placeholder: ph, 'aria-label': ph }, extra || {})); }
  function head(title, sub) { return el('div', { class: 'panel-header' }, [el('div', {}, [el('h2', { text: title }), el('p', { text: sub })])]); }
  function panel(id) { var p = document.getElementById('tab-' + id); if (p) p.textContent = ''; return p; }

  /* ---------------- Orders & projects ---------------- */
  var STAGES = [['new', '📥 طلب جديد'], ['doing', '⚙️ قيد التنفيذ'], ['review', '🔍 مراجعة وتسليم'], ['paid', '✅ مدفوع ومكتمل']];
  function renderProjects() {
    var p = panel('projects'); if (!p) return; var items = read('projects');
    p.appendChild(head('📦 الطلبات والمشاريع', 'سجّل أي طلب (لك أو لعميل)، وحوّله للفريق بضغطة، وتابعه حتى التسليم والدفع.'));
    var t = input('اسم الطلب / المشروع', 'text', { maxlength: '120' }), c = input('العميل (اختياري)', 'text', { maxlength: '80' }), a = input('المبلغ', 'number', { min: '0', step: 'any', class: 'cm-amt' }), d = input('موعد التسليم', 'date');
    var add = function () { var v = t.value.trim(); if (!v) { t.focus(); return; } items.unshift({ id: uid(), t: v, c: c.value.trim(), a: num(a.value), d: d.value, s: 'new', at: Date.now() }); write('projects', items); log('طلب جديد: ' + v); renderProjects(); };
    t.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    p.appendChild(el('div', { class: 'cs-add' }, [t, c, a, d, el('button', { type: 'button', class: 'btn btn-primary', text: '+ إضافة طلب', onclick: add })]));
    var open = items.filter(function (i) { return i.s !== 'paid'; }), paid = items.filter(function (i) { return i.s === 'paid'; });
    p.appendChild(el('div', { class: 'cm-stats' }, [
      el('div', { class: 'card-box' }, [el('small', { text: 'طلبات مفتوحة' }), el('strong', { text: String(open.length) })]),
      el('div', { class: 'card-box' }, [el('small', { text: 'قيمة المفتوح' }), el('strong', { text: money(open.reduce(function (s, i) { return s + num(i.a); }, 0)) })]),
      el('div', { class: 'card-box' }, [el('small', { text: 'المحصّل' }), el('strong', { text: money(paid.reduce(function (s, i) { return s + num(i.a); }, 0)) })])]));
    var board = el('div', { class: 'cm-board' });
    STAGES.forEach(function (st, si) {
      var col = el('div', { class: 'cm-col' }, [el('h4', { text: st[1] + ' (' + items.filter(function (i) { return i.s === st[0]; }).length + ')' })]);
      items.filter(function (i) { return i.s === st[0]; }).forEach(function (it) {
        var late = it.d && it.s !== 'paid' && new Date(it.d + 'T23:59:59').getTime() < Date.now();
        var go = function (dir) { it.s = STAGES[si + dir][0]; write('projects', items); log('نقل «' + it.t + '» إلى ' + STAGES[si + dir][1]); renderProjects(); };
        col.appendChild(el('div', { class: 'card-box cm-item' + (late ? ' late' : '') }, [
          el('div', { class: 'cm-main' }, [el('strong', { text: it.t }), el('small', { text: [it.c, it.a ? money(num(it.a)) : '', it.d ? (late ? '⚠️ متأخر ' : '📅 ') + it.d : ''].filter(Boolean).join(' • ') })]),
          el('div', { class: 'cm-btns' }, [
            si > 0 ? el('button', { type: 'button', class: 'btn btn-secondary', text: '▶', title: 'المرحلة السابقة', 'aria-label': 'المرحلة السابقة', onclick: function () { go(-1); } }) : null,
            si < STAGES.length - 1 ? el('button', { type: 'button', class: 'btn btn-secondary', text: '◀', title: 'المرحلة التالية', 'aria-label': 'المرحلة التالية', onclick: function () { go(1); } }) : null,
            el('button', { type: 'button', class: 'btn btn-cyan', text: '▶️ نفّذ بالفريق', onclick: function () { openTask('', 'تنفيذ: ' + it.t, 'نفّذ هذا الطلب' + (it.c ? ' للعميل ' + it.c : '') + ': ' + it.t + (it.d ? '\nالتسليم المطلوب: ' + it.d : '') + '\nسلّم النتيجة جاهزة للمراجعة.'); } }),
            el('button', { type: 'button', class: 'btn btn-reject', text: '🗑️', 'aria-label': 'حذف', onclick: function () { if (!confirm('حذف «' + it.t + '»؟')) return; items.splice(items.indexOf(it), 1); write('projects', items); renderProjects(); } })])]));
      });
      board.appendChild(col);
    });
    p.appendChild(board);
  }

  /* ---------------- Support inbox ---------------- */
  var supFilter = 'open';
  function renderSupport() {
    var p = panel('support'); if (!p) return; var items = read('tickets');
    p.appendChild(head('🎧 الدعم والطلبات الواردة', 'ضع هنا أي رسالة أو شكوى أو استفسار يصلك (واتساب، إيميل، تليجرام…) واطلب من الفريق صياغة الرد.'));
    var f = input('من (اسم أو رقم)', 'text', { maxlength: '80' }), s = input('الموضوع', 'text', { maxlength: '120' }), m = el('textarea', { rows: '2', placeholder: 'نص الرسالة', maxlength: '2000', 'aria-label': 'نص الرسالة' });
    var pri = el('select', { 'aria-label': 'الأولوية' }, [el('option', { value: 'normal', text: 'عادية' }), el('option', { value: 'high', text: '🔥 عاجلة' })]);
    p.appendChild(el('div', { class: 'cs-add' }, [f, s, pri, m, el('button', { type: 'button', class: 'btn btn-primary', text: '+ تسجيل', onclick: function () {
      if (!s.value.trim() && !m.value.trim()) { s.focus(); return; }
      items.unshift({ id: uid(), f: f.value.trim(), s: s.value.trim() || 'بدون موضوع', m: m.value.trim(), p: pri.value, st: 'open', at: Date.now() }); write('tickets', items); log('رسالة دعم جديدة'); renderSupport(); } })]));
    var tabs = el('div', { class: 'cs-chips' }, [['open', 'مفتوحة'], ['closed', 'مغلقة']].map(function (x) { return el('button', { type: 'button', class: 'btn ' + (supFilter === x[0] ? 'btn-primary' : 'btn-secondary'), text: x[1] + ' (' + items.filter(function (i) { return i.st === x[0]; }).length + ')', onclick: function () { supFilter = x[0]; renderSupport(); } }); }));
    p.appendChild(tabs);
    var list = el('div', { class: 'cm-list' }), shown = items.filter(function (i) { return i.st === supFilter; });
    if (!shown.length) list.appendChild(el('p', { class: 'cs-hint', text: 'لا توجد رسائل هنا.' }));
    shown.forEach(function (it) {
      list.appendChild(el('div', { class: 'card-box cm-item' + (it.p === 'high' ? ' late' : '') }, [
        el('div', { class: 'cm-main' }, [el('strong', { text: (it.p === 'high' ? '🔥 ' : '') + it.s }), el('small', { text: (it.f ? it.f + ' • ' : '') + fmtDate(it.at) }), it.m ? el('p', { class: 'cm-msg', text: it.m }) : null]),
        el('div', { class: 'cm-btns' }, [
          el('button', { type: 'button', class: 'btn btn-cyan', text: '✍️ اطلب رد من الفريق', onclick: function () { openTask('', 'رد على: ' + it.s, 'اكتب ردًا مهذبًا ومختصرًا على هذه الرسالة' + (it.f ? ' من ' + it.f : '') + ':\n' + it.m); } }),
          el('button', { type: 'button', class: 'btn btn-secondary', text: it.st === 'open' ? '✔️ إغلاق' : '↩️ إعادة فتح', onclick: function () { it.st = it.st === 'open' ? 'closed' : 'open'; write('tickets', items); renderSupport(); } }),
          el('button', { type: 'button', class: 'btn btn-reject', text: '🗑️', 'aria-label': 'حذف', onclick: function () { items.splice(items.indexOf(it), 1); write('tickets', items); renderSupport(); } })])]));
    });
    p.appendChild(list);
  }

  /* ---------------- Notifications ---------------- */
  function collect() {
    var out = [], pend = parseInt((document.getElementById('pendingCountBadge') || {}).textContent, 10) || 0, memos = parseInt((document.getElementById('memoCountBadge') || {}).textContent, 10) || 0;
    if (pend) out.push({ ic: '⏳', t: pend + ' موافقة بانتظارك', tab: 'approvals', hot: true });
    if (memos) out.push({ ic: '📨', t: memos + ' مذكرة داخلية جديدة', tab: 'memos' });
    var urgent = read('tickets').filter(function (i) { return i.st === 'open' && i.p === 'high'; }).length, openT = read('tickets').filter(function (i) { return i.st === 'open'; }).length;
    if (urgent) out.push({ ic: '🔥', t: urgent + ' رسالة دعم عاجلة', tab: 'support', hot: true });
    if (openT) out.push({ ic: '🎧', t: openT + ' رسالة دعم مفتوحة', tab: 'support' });
    read('projects').forEach(function (i) {
      if (i.s === 'paid' || !i.d) return; var left = new Date(i.d + 'T23:59:59').getTime() - Date.now();
      if (left < 0) out.push({ ic: '⚠️', t: 'متأخر: ' + i.t, tab: 'projects', hot: true });
      else if (left < 2 * DAY) out.push({ ic: '📅', t: 'يُسلَّم قريبًا: ' + i.t, tab: 'projects' });
    });
    var review = read('projects').filter(function (i) { return i.s === 'review'; }).length; if (review) out.push({ ic: '🔍', t: review + ' طلب بانتظار مراجعتك', tab: 'projects' });
    return out;
  }
  function renderNotifications() {
    var p = panel('notifications'); if (!p) return; var list = collect();
    p.appendChild(head('🔔 مركز الإشعارات', 'كل اللي محتاج انتباهك في مكان واحد. اضغط على أي بند للانتقال إليه.'));
    var box = el('div', { class: 'cm-list' });
    if (!list.length) box.appendChild(el('div', { class: 'card-box', text: '✅ لا يوجد شيء يحتاج انتباهك الآن.' }));
    list.forEach(function (n) { box.appendChild(el('button', { type: 'button', class: 'card-box cm-notif' + (n.hot ? ' late' : ''), onclick: function () { if (window.switchTab) window.switchTab(n.tab); } }, [el('span', { text: n.ic + ' ' + n.t }), el('small', { text: 'فتح ←' })])); });
    p.appendChild(box);
  }
  function updateBadge() {
    var b = document.getElementById('notifCountBadge'); if (!b) return; var n = collect().filter(function (x) { return x.hot; }).length;
    b.textContent = String(n); b.classList.toggle('hidden', !n);
  }

  /* ---------------- Change log ---------------- */
  function renderChangelog() {
    var p = panel('changelog'); if (!p) return; var items = read('log');
    var ver = ''; try { var m = /[?&]v=([\w]+)/.exec(Array.prototype.map.call(document.scripts, function (s) { return s.src; }).filter(function (u) { return /core-settings\.js/.test(u); })[0] || ''); ver = m ? m[1] : ''; } catch (e) {}
    p.appendChild(head('🧾 سجل التغييرات', 'يسجّل تغييرات الإعدادات والطلبات على هذا الجهاز، وتقدر تضيف ملاحظاتك. نسخة التطبيق: ' + (ver || '—')));
    var n = input('اكتب ملاحظة أو قرارًا تريد تسجيله', 'text', { maxlength: '200' });
    var add = function () { var v = n.value.trim(); if (!v) return; items.unshift({ at: Date.now(), msg: '📝 ' + v }); write('log', items); renderChangelog(); };
    n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    p.appendChild(el('div', { class: 'cs-add' }, [n, el('button', { type: 'button', class: 'btn btn-primary', text: '+ تسجيل', onclick: add }), el('button', { type: 'button', class: 'btn btn-secondary', text: 'مسح السجل', onclick: function () { if (confirm('مسح كل السجل؟')) { write('log', []); renderChangelog(); } } })]));
    var list = el('div', { class: 'cm-list' }); if (!items.length) list.appendChild(el('p', { class: 'cs-hint', text: 'السجل فارغ.' }));
    items.slice(0, 100).forEach(function (it) { list.appendChild(el('div', { class: 'card-box cm-notif' }, [el('span', { text: it.msg }), el('small', { text: fmtDate(it.at) })])); });
    p.appendChild(list);
  }

  var R = { projects: renderProjects, support: renderSupport, notifications: renderNotifications, changelog: renderChangelog };
  function register() {
    if (typeof TAB_RENDERERS !== 'undefined') Object.keys(R).forEach(function (k) { TAB_RENDERERS[k] = (TAB_RENDERERS[k] || []).concat([R[k]]); });
    updateBadge(); setInterval(updateBadge, 30000); document.addEventListener('coremod:change', updateBadge);
    var land = window.CoreSettings && window.CoreSettings.landing && window.CoreSettings.landing();
    var deep = /[?&](tab|share|shortcut)=/.test(location.search) || location.hash.length > 1;
    if (land && !deep && typeof window.switchTab === 'function') { window.switchTab(land); if (R[land]) R[land](); else if (/^cs-/.test(land) && window.CoreSettings.renderSection) window.CoreSettings.renderSection(land.slice(3)); }
  }
  register();
  window.CoreModules = { render: R, notifications: collect };
})();
