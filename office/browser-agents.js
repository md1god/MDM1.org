/* MDM1 Office — 🌐 وكلاء المتصفح tab (Phase 4, experimental).
   Injected like engine-ui.js; no index.html edit. Hidden behind a flag:
   settings.experimentalBrowserExtension === true. Desktop only. */
(function () {
  'use strict';
  var PANEL = `<section id="tab-browser-agents" class="tab-panel">
    <div class="panel-header"><div><h2>🌐 وكلاء المتصفح (تجريبي — سطح المكتب فقط)</h2>
    <p>جلسات يشرف عليها المستخدم عبر إضافة MV3. لا أتمتة خارجية، لا تحايل على كشف الأتمتة، لا كوكيز ولا تخزين، ولا قراءة حقول كلمة المرور.</p></div></div>
    <div id="baMsg" style="font-size:12px;min-height:16px;margin-bottom:8px;color:var(--muted)"></div>
    <div id="baFlagBox" class="card-box" style="margin-bottom:16px;">
      <h3>⚙️ العلَم التجريبي</h3>
      <label class="office-check"><input id="baEnable" type="checkbox" /> تفعيل وكلاء المتصفح (تجريبي)</label>
      <p style="font-size:12px;color:var(--muted)">الافتراضي مغلق. الإضافة تعمل على Chrome/Edge لسطح المكتب فقط؛ Chrome على أندرويد بلا إضافات.</p>
    </div>
    <div id="baBody" class="hidden">
      <div class="card-box" style="margin-bottom:16px;">
        <h3>🔗 الاقتران بأقل صلاحيات</h3>
        <div class="sim-form-grid">
          <div><label>معرّف الإضافة</label><input type="text" id="baExtId" placeholder="من صفحة تفاصيل الإضافة" /></div>
          <div style="display:flex;align-items:flex-end"><button type="button" class="btn btn-primary" id="baPair" style="width:100%">🔑 توليد رمز لمرة واحدة والاقتران</button></div>
        </div>
        <div id="baPairStatus" class="office-status" style="margin-top:8px"></div>
      </div>
      <div class="card-box" style="margin-bottom:16px;">
        <h3>👤 الحسابات بمقابض بلا أسرار</h3>
        <div id="baAccounts" class="approvals-list"></div>
      </div>
      <div class="card-box" style="margin-bottom:16px;">
        <h3>📋 قوائم السماح والحدود</h3>
        <div class="sim-form-grid">
          <div><label>نطاقات مسموحة (سطر لكل نطاق)</label><textarea id="baAllow" rows="3" dir="ltr" style="width:100%"></textarea></div>
          <div><label>جهات اتصال مسموحة (سطر لكل مقبض)</label><textarea id="baContacts" rows="3" style="width:100%"></textarea></div>
        </div>
        <button type="button" class="btn btn-secondary" id="baSaveLists" style="margin-top:8px">💾 حفظ القوائم</button>
      </div>
      <div class="card-box" style="margin-bottom:16px;">
        <h3>🟢 الجلسات والموافقات والسجل</h3>
        <div id="baSessions" class="approvals-list"></div>
        <button type="button" class="btn btn-danger" id="baStop" style="margin-top:8px">🛑 إيقاف كل الجلسات</button>
      </div>
    </div>
  </section>`;

  function inject() {
    if (document.getElementById('tab-browser-agents')) return true;
    var anchorNav = document.querySelector('.nav-item[data-tab="incident"]');
    var anchorPanel = document.getElementById('tab-incident');
    if (!anchorNav || !anchorPanel) return false;
    var btn = document.createElement('button');
    btn.className = 'nav-item'; btn.setAttribute('data-tab', 'browser-agents');
    btn.innerHTML = '<span class="nav-icon">🌐</span><span>وكلاء المتصفح</span>';
    anchorNav.parentNode.insertBefore(btn, anchorNav);
    anchorPanel.insertAdjacentHTML('beforebegin', PANEL);
    btn.addEventListener('click', function () { switchTab('browser-agents'); });
    TAB_RENDERERS['browser-agents'] = [renderAgents];
    if (typeof buildMobileMore === 'function') buildMobileMore();
    bind();
    return true;
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var ready = typeof TAB_RENDERERS !== 'undefined' && typeof switchTab === 'function' && typeof api === 'function' && typeof D !== 'undefined';
    if (ready) { try { if (inject()) clearInterval(timer); } catch (e) { clearInterval(timer); } }
    else if (tries > 400) clearInterval(timer);
  }, 300);

  /* `settings` lives inside the Office runtime closure; this injected tab gets
     it through the public MDM1Office handle instead of assuming a global. */
  function officeSettings() { return (window.MDM1Office && window.MDM1Office.settings) || {}; }
  function persistSettings() { try { if (window.MDM1Office && window.MDM1Office.saveSettings) window.MDM1Office.saveSettings(); } catch (e) { /* ignore */ } }

  function flagOn() { return Boolean(officeSettings().experimentalBrowserExtension === true); }
  function msg(text, bad) { var el = document.getElementById('baMsg'); if (el) { el.textContent = text || ''; el.style.color = bad ? '#ff6b6b' : 'var(--cyan)'; } }
  function bind() {
    var enable = document.getElementById('baEnable');
    if (enable) {
      enable.checked = flagOn();
      enable.addEventListener('change', function () {
        if (enable.checked && !window.confirm('ميزة تجريبية: سطح مكتب فقط، بإشرافك، بلا أتمتة خارجية. هل تريد التفعيل؟')) { enable.checked = false; return; }
        officeSettings().experimentalBrowserExtension = enable.checked;
        persistSettings();
        applyFlag();
      });
    }
    applyFlag();
    var pair = document.getElementById('baPair');
    if (pair) pair.addEventListener('click', function () {
      var id = String(document.getElementById('baExtId').value || '').trim();
      var status = document.getElementById('baPairStatus');
      if (!/^[a-p]{32}$/.test(id)) { status.textContent = 'أدخل معرّف إضافة صالحاً (32 حرفاً).'; return; }
      var code = '';
      var byte = new Uint8Array(1);
      while (code.length < 6) {
        crypto.getRandomValues(byte);
        if (byte[0] < 250) code += String(Math.floor(byte[0] / 25));
      }
      if (!window.chrome || !chrome.runtime || !chrome.runtime.sendMessage) { status.textContent = 'الاقتران يتطلب إضافة MV3 مثبّتة على Chrome/Edge لسطح المكتب.'; return; }
      chrome.runtime.sendMessage(id, { type: 'pair', code: code, exp: Date.now() + 60000 }, function (res) {
        status.textContent = res && res.ok ? '✅ تم الاقتران.' : '❌ فشل الاقتران: ' + ((res && res.code) || 'unknown');
      });
    });
    var save = document.getElementById('baSaveLists');
    if (save) save.addEventListener('click', function () {
      officeSettings().browserAgentAllowlist = String(document.getElementById('baAllow').value || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 50);
      officeSettings().browserAgentContacts = String(document.getElementById('baContacts').value || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 100);
      persistSettings();
      msg('تم حفظ القوائم محلياً.');
    });
    var stop = document.getElementById('baStop');
    if (stop) stop.addEventListener('click', function () {
      if (!window.confirm('إيقاف كل جلسات الوكلاء وإغلاقها؟')) return;
      if (window.chrome && chrome.runtime) chrome.runtime.sendMessage({ type: 'stop' }, function () {});
      msg('تم إيقاف الجلسات.');
    });
  }
  function applyFlag() {
    var body = document.getElementById('baBody');
    if (!body) return;
    if (flagOn()) { body.classList.remove('hidden'); return; }
    body.classList.add('hidden');
    msg('الميزة تجريبية ومغلقة افتراضياً — فعّلها أعلاه بعد قراءة التحذير.');
  }
  async function renderAgents() {
    if (!document.getElementById('tab-browser-agents')) return;
    var accounts = document.getElementById('baAccounts');
    var handles = (window.OFFICE_CONFIG && window.OFFICE_CONFIG.connectors && window.OFFICE_CONFIG.connectors.handles) || [];
    var known = ['cred:facebook:main', 'cred:instagram:main', 'cred:telegram:main', 'cred:whatsapp:main'];
    if (accounts) accounts.innerHTML = handles.concat(known).filter(function (h, i, a) { return h && a.indexOf(h) === i; })
      .map(function (h) { return '<div class="approval-card"><strong>' + esc(String(h)) + '</strong><div style="font-size:11px;color:var(--muted)">مقبض فقط — القيمة في الخزنة المشفّرة.</div></div>'; }).join('');
    var allow = document.getElementById('baAllow'), contacts = document.getElementById('baContacts');
    var cfg = officeSettings();
    if (allow) allow.value = (cfg.browserAgentAllowlist || []).join('\n');
    if (contacts) contacts.value = (cfg.browserAgentContacts || []).join('\n');
    if (!flagOn()) return;
    try {
      var st = await api('/api/engine/state');
      var sessions = document.getElementById('baSessions');
      var intents = (st.engine && st.engine.intents || []).filter(function (i) { return i.kind === 'browser_action' || i.kind === 'fill_credential' || i.kind === 'need_credential'; }).slice(0, 20);
      if (sessions) sessions.innerHTML = intents.length ? intents.map(function (i) {
        return '<div class="approval-card"><strong>' + esc(i.kind) + '</strong> <span style="font-size:11px">' + esc(i.status) + '</span><div style="font-size:11px;color:var(--muted)">' + esc(i.handle || i.target || '') + '</div></div>';
      }).join('') : '<div style="font-size:12px;color:var(--muted)">لا توجد جلسات أو موافقات معلّقة.</div>';
    } catch (e) { msg('تعذّر تحميل الجلسات: ' + e.message, true); }
  }
})();
