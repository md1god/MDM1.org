/* Office Workspace v2 — guided setup, unified connections and execution preview.
 * This layer wraps the existing runtime; it does not replace vault, auth,
 * connector or approval logic. No external action is called before confirmation.
 */
(function () {
  'use strict';
  var state = { mode: 'setup', step: 1, provider: 'auto', connectors: [], execute: null, title: '' };
  var providers = [
    { id: 'auto', icon: '🧭', name: 'تلقائي', desc: 'يختار مزوداً متاحاً حسب إعداداتك واختبار الاتصال.' },
    { id: 'local', icon: '🧠', name: 'محلي داخل المتصفح', desc: 'WebGPU؛ لا يحتاج مفتاحاً خارجياً، وقد يتأثر بقدرة الجهاز.' },
    { id: 'zen', icon: '⚡', name: 'OpenCode Zen', desc: 'مفتاحك في الخزنة المشفرة، مع اختبار اتصال قبل الاستخدام.' },
    { id: 'groq', icon: '🚀', name: 'Groq', desc: 'مفتاحك في الخزنة؛ قائمة النماذج تُقرأ من المزود.' },
    { id: 'openrouter', icon: '🔀', name: 'OpenRouter', desc: 'مفتاحك في الخزنة؛ يمكنك اختيار النماذج المجانية أو غيرها.' }
  ];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function auth() { return window.MDM1Auth && typeof window.MDM1Auth.status === 'function' ? window.MDM1Auth.status() : {}; }
  function vault() { try { return window.MDM1Office && window.MDM1Office.vaultStatus ? window.MDM1Office.vaultStatus() : {}; } catch (_) { return {}; } }
  function openPanel(focus) { if (window.MDM1Office && window.MDM1Office.openConnectionPanel) window.MDM1Office.openConnectionPanel(focus ? { focus: focus } : {}); }
  function modal() { return document.getElementById('workspaceV2Modal'); }
  function close() { var m = modal(); if (m) m.remove(); state.execute = null; }
  function providerReady(id) {
    if (id === 'local' || id === 'auto') return true;
    var s = window.MDM1Office && window.MDM1Office.settings;
    var v = vault();
    return Boolean((s && s[id + 'Key']) || (v && v.fields && v.fields.indexOf(id === 'zen' ? 'zenKey' : id + 'Key') >= 0));
  }
  function connectorCatalog() {
    try { var c = window.MDM1Office && window.MDM1Office.connectors && window.MDM1Office.connectors.catalog(); return c && Array.isArray(c.connectors) ? c.connectors : []; } catch (_) { return []; }
  }
  function render() {
    var m = modal(); if (!m) return;
    var body = m.querySelector('[data-v2-body]'), title = m.querySelector('[data-v2-title]'), back = m.querySelector('[data-v2-back]'), next = m.querySelector('[data-v2-next]');
    title.textContent = state.mode === 'execution' ? 'معاينة قبل التشغيل' : 'معالج بدء التشغيل';
    back.disabled = state.step === 1;
    next.textContent = state.step === 3 ? (state.mode === 'execution' ? 'تأكيد وتشغيل' : 'فتح الإعداد') : 'التالي';
    var a = auth(), v = vault();
    if (state.step === 1) {
      body.innerHTML = '<div class="v2-progress"><b>1</b><span>الحساب</span><i></i><b>2</b><span>المزوّد</span><i></i><b>3</b><span>المراجعة</span></div>' +
        '<h3>ابدأ بالحساب الذي سيملك إعداداتك</h3><p>نستخدم جلسة Google الحالية لهوية المزامنة وسجل المعاملات. لا نطلب كلمة سر مشتركة ولا نعرض مفاتيحك.</p>' +
        '<div class="v2-status ' + (a.googleReady ? 'ok' : 'warn') + '">' + (a.googleReady ? '✅ Google مرتبط: ' + esc(a.email || '') : '🔒 لا يوجد حساب Google مرتبط') + '</div>' +
        '<button type="button" class="v2-action" data-v2-google>' + (a.googleReady ? '✅ الحساب مرتبط' : '🔵 ربط حساب Google') + '</button>' +
        '<p class="v2-note">الربط لا ينفذ أي مهمة أو نشر. يمكنك تغيير الحساب من لوحة Google.</p>';
    } else if (state.step === 2) {
      body.innerHTML = '<div class="v2-progress"><b class="done">✓</b><span>الحساب</span><i></i><b>2</b><span>المزوّد</span><i></i><b>3</b><span>المراجعة</span></div>' +
        '<h3>اختر مزود النماذج</h3><p>اختر «تلقائي» للاستخدام اليومي، أو افتح إعداد المزود لإضافة مفتاحه إلى الخزنة المشفرة. لا تُرسل المفاتيح إلى هذا المعالج.</p>' +
        '<div class="v2-provider-grid">' + providers.map(function (p) { return '<button type="button" class="v2-provider ' + (state.provider === p.id ? 'selected' : '') + '" data-v2-provider="' + p.id + '"><strong>' + p.icon + ' ' + esc(p.name) + '</strong><span>' + esc(p.desc) + '</span><em>' + (providerReady(p.id) ? 'جاهز/متاح' : 'يحتاج إعداداً') + '</em></button>'; }).join('') + '</div>' +
        '<h3 class="v2-connectors-title">الموصلات التي تريد تجهيزها</h3><p class="v2-note">نبدأ بأقل صلاحية: قراءة فقط. اختيار الموصل لا يربطه ولا يرسل طلباً؛ الربط الفعلي يفتح مسار المصادقة الموجود.</p>' +
        '<div class="v2-connector-grid">' + connectorCatalog().map(function (c) { var chosen = state.connectors.indexOf(c.id) >= 0; return '<button type="button" class="v2-connector ' + (chosen ? 'selected' : '') + '" data-v2-connector="' + esc(c.id) + '"><strong>' + esc(c.icon || '🔌') + ' ' + esc(c.name) + '</strong><span>' + esc(c.auth && c.auth.method ? c.auth.method : 'مصادقة آمنة') + '</span><em>' + esc(c.defaultAccess || 'read') + ' · ' + esc(c.status || 'needs_setup') + '</em></button>'; }).join('') + '</div>' +
        '<button type="button" class="v2-link" data-v2-open-api>فتح إعدادات المزودات والخزنة والموصلات</button>';
    } else {
      var isExec = state.mode === 'execution';
      var titleText = isExec ? state.title : 'خطة الربط التي اخترتها';
      var actionText = isExec ? 'لن يبدأ الإجراء إلا بعد التأكيد أدناه.' : 'سيتم فتح شاشة الإعداد الحالية بعد تأكيدك، ولن تُحفظ أي قيمة قبل ضغط حفظ.';
      body.innerHTML = '<div class="v2-progress"><b class="done">✓</b><span>الحساب</span><i></i><b class="done">✓</b><span>المزوّد</span><i></i><b>3</b><span>المراجعة</span></div>' +
        '<h3>' + esc(titleText) + '</h3><p>' + actionText + '</p><div class="v2-review">' +
        (isExec ? '<div><strong>الإجراء</strong><span>' + esc(state.title) + '</span></div><div><strong>النطاق</strong><span>تشغيل محلي وتجهيز موافقات فقط؛ الإرسال أو النشر يبقى gated.</span></div><div><strong>الآثار الخارجية</strong><span>لا يوجد إرسال خارجي تلقائي. أي نشر أو رسالة يحتاج موافقة مستقلة.</span></div>' : '<div><strong>الحساب</strong><span>' + (auth().googleReady ? 'Google مرتبط' : 'سيُطلب تسجيل Google') + '</span></div><div><strong>مزود النماذج</strong><span>' + esc((providers.find(function (p) { return p.id === state.provider; }) || providers[0]).name) + '</span></div><div><strong>الخزنة</strong><span>' + (v.exists ? 'موجودة — القيم masked' : 'ستُنشأ فقط إذا اخترت ذلك من شاشة الإعداد') + '</span></div>') +
        '</div><label class="v2-check"><input type="checkbox" data-v2-ack> قرأت المعاينة وأفهم أن التنفيذ الخارجي يحتاج موافقة منفصلة.</label>';
    }
    body.querySelectorAll('[data-v2-provider]').forEach(function (b) { b.onclick = function () { state.provider = b.getAttribute('data-v2-provider'); render(); }; });
    body.querySelectorAll('[data-v2-connector]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-v2-connector'), i = state.connectors.indexOf(id); if (i >= 0) state.connectors.splice(i, 1); else state.connectors.push(id); render(); }; });
    var google = body.querySelector('[data-v2-google]'); if (google) google.onclick = function () { if (window.MDM1Auth && window.MDM1Auth.signInWithGoogle) window.MDM1Auth.signInWithGoogle(); };
    var api = body.querySelector('[data-v2-open-api]'); if (api) api.onclick = function () { openPanel('api'); };
    var ack = body.querySelector('[data-v2-ack]'); if (ack) { ack.onchange = function () { next.disabled = !ack.checked; }; next.disabled = !ack.checked; }
  }
  function create(mode, title, execute) {
    close(); state = { mode: mode || 'setup', step: 1, provider: 'auto', connectors: [], execute: execute || null, title: title || '' };
    var m = document.createElement('div'); m.id = 'workspaceV2Modal'; m.className = 'office-modal';
    m.innerHTML = '<div class="office-modal-card workspace-v2-modal" role="dialog" aria-modal="true" aria-labelledby="workspaceV2Title"><div class="v2-head"><h2 id="workspaceV2Title" data-v2-title>معالج بدء التشغيل</h2><button type="button" data-v2-close aria-label="إغلاق">✕</button></div><div data-v2-body></div><div class="modal-actions"><button type="button" class="office-btn" data-v2-back>رجوع</button><button type="button" class="office-btn primary" data-v2-next>التالي</button></div></div>';
    document.body.appendChild(m);
    m.querySelector('[data-v2-close]').onclick = close;
    m.addEventListener('click', function (e) { if (e.target === m) close(); });
    m.querySelector('[data-v2-back]').onclick = function () { if (state.step > 1) { state.step--; render(); } };
    m.querySelector('[data-v2-next]').onclick = function () {
      if (state.step < 3) { if (state.step === 1 && !auth().googleReady && state.mode !== 'execution') { alert('اربط Google أولاً حتى تكون الإعدادات والحسابات مرتبطة بهوية واضحة.'); return; } state.step++; render(); return; }
      if (state.mode === 'execution') { if (typeof state.execute === 'function') { var fn = state.execute; close(); fn(); } return; }
      close(); openPanel('api');
    };
    render();
  }
  function bind() {
    var start = document.getElementById('openOfficeV2StartBtn'); if (start) start.onclick = function () { create('setup'); };
    var c = document.getElementById('officeV2ConnectBtn'); if (c) c.onclick = function () { create('setup'); };
    var g = document.getElementById('officeV2GoogleBtn'); if (g) g.onclick = function () { create('setup'); };
    function guard(id, title, fn) { var b = document.getElementById(id); if (!b || b.dataset.v2Guarded) return; b.dataset.v2Guarded = '1'; b.onclick = function (e) { if (e) e.preventDefault(); create('execution', title, fn); }; }
    guard('oneClickEverythingBtn', 'تشغيل المكتب الكامل وماكينة الإيرادات', function () { if (window.MDM1Office && window.MDM1Office.revenue) window.MDM1Office.revenue.run(); });
    guard('quickRevenueBtn', 'تشغيل ماكينة الإيرادات', function () { if (window.MDM1Office && window.MDM1Office.revenue) window.MDM1Office.revenue.run(); });
    guard('runConnectorTasksBtn', 'تشغيل مهام الموصلات الجاهزة', function () { if (typeof window.runAllConnectorTasks === 'function') window.runAllConnectorTasks(); });
  }
  window.OfficeWorkspaceV2 = { open: create, close: close, refresh: bind };
  function boot() { bind(); window.setTimeout(bind, 700); window.setTimeout(bind, 1800); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
}());
