/* المفسّر Al-Mufassir — research platform UI controller. Arabic default + English. No business features. */
(function () {
  'use strict';
  var U = window.MufassirUtil, I = window.MufassirI18n, S = window.MufassirSanitize || { esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); } };
  var esc = S.esc;
  var Projects = window.MufassirProjects, KB = window.MufassirKB, Quran = window.MufassirQuran, Research = window.MufassirResearch, Team = window.MufassirTeam, Tasks = window.MufassirTasks, FS = window.MufassirFS, AutoSync = window.MufassirAutoSync, Providers = window.MufassirProviders, Connectors = window.MufassirConnectors, Report = window.MufassirReport, Embed = window.MufassirEmbed, Secrets = window.MufassirSecrets, SafePath = window.MufassirSafePath, Handles = window.MufassirHandles;

  var state = { store: null, projects: null, kb: null, tasks: null, team: null, connectors: null, cloudSync: null, project: null, fs: null, section: 'home', embedderType: 'builtin', lastResearch: null, provider: null, quranCorpus: null, discoveryProfiles: [], memory: null, researchSources: null };

  function t(k) { return I.t(k); }
  function app() { return document.getElementById('app'); }
  var explorerCardUrl = new URL('explorer-card.jpg', document.baseURI).href;
  function toast(msg, kind) { var el = document.createElement('div'); el.className = 'mf-toast ' + (kind || ''); el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.textContent = msg; document.body.appendChild(el); setTimeout(function () { el.remove(); }, 4000); }
  async function copyText(text, successMessage) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(String(text));
      else { var area = document.createElement('textarea'); area.value = String(text); area.style.position = 'fixed'; area.style.opacity = '0'; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); }
      toast(successMessage || t('copied'), 'ok');
    } catch (e) { toast(t('copyFailed'), 'err'); }
  }

  // Protect async actions from accidental double taps without changing their
  // existing handlers. The short lock is deliberately released quickly so a
  // failed action can always be retried and keyboard users are not trapped.
  function installButtonGuard() {
    if (window.__mufassirButtonGuard) return;
    window.__mufassirButtonGuard = true;
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!button || button.disabled || button.dataset.guardLock === '1') return;
      if (button.type === 'submit' || button.dataset.noGuard === 'true') return;
      button.dataset.guardLock = '1';
      button.classList.add('mf-pressed');
      window.setTimeout(function () {
        button.dataset.guardLock = '0';
        button.classList.remove('mf-pressed');
      }, 650);
    }, true);
  }

  function openCloudSyncPanel() {
    var old = document.getElementById('mufassirCloudSyncPanel'); if (old) old.remove();
    var prevFocus = document.activeElement;
    var s = state.cloudSync ? state.cloudSync.status() : { signedIn: false };
    var modal = document.createElement('div'); modal.id = 'mufassirCloudSyncPanel'; modal.className = 'mf-install-help';
    modal.innerHTML = '<section class="mf-install-help-card mf-cloud-card" role="dialog" aria-modal="true" aria-labelledby="mfCloudTitle">' +
      '<h2 id="mfCloudTitle">' + esc(t('cloudTitle')) + '</h2>' +
      '<p>' + esc(t('cloudDesc')) + '</p>' +
      '<div class="mf-cloud-status" id="mfCloudStatus">' + (s.signedIn ? esc(t('cloudConnected')) + esc(s.email || '') : esc(t('cloudNotSignedIn'))) + '</div>' +
      (s.signedIn ? '<label for="mfSyncPass">' + esc(t('cloudPassLabel')) + '</label><input id="mfSyncPass" type="password" autocomplete="new-password" minlength="12" placeholder="' + esc(t('cloudPassPlaceholder')) + '" />' +
       '<p class="mf-cloud-warning">' + esc(t('cloudWarning')) + '</p>' +
       '<div class="mf-row-actions"><button class="mf-btn primary" id="mfSyncStart" type="button">' + esc(t('cloudStart')) + '</button><button class="mf-btn" id="mfPairStart" type="button">ربط هاتف عبر QR</button><button class="mf-btn" id="mfSyncSignout" type="button">' + esc(t('cloudSignOutBtn')) + '</button></div><div id="mfPairBox" class="mf-cloud-status" hidden></div>' :
       '<div class="mf-row-actions"><button class="mf-btn primary" id="mfSyncGoogle" type="button">' + esc(t('cloudSignInGoogle')) + '</button></div>') +
      '<div class="mf-row-actions"><button class="mf-btn" id="mfSyncClose" type="button">' + esc(t('close')) + '</button></div></section>';
    document.body.appendChild(modal);
    var onKeyDown = function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    var close = function () {
      document.removeEventListener('keydown', onKeyDown);
      if (pairTimer) clearInterval(pairTimer);
      if (activePairing && state.cloudSync && state.cloudSync.cancelPairing) { state.cloudSync.cancelPairing(activePairing).catch(function () {}); activePairing = null; }
      if (modal.parentNode) modal.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    modal.querySelector('#mfSyncClose').onclick = close;
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    var initialFocus = modal.querySelector('#mfSyncPass, #mfSyncGoogle, #mfSyncClose');
    if (initialFocus) initialFocus.focus();
    var google = modal.querySelector('#mfSyncGoogle');
    if (google) google.onclick = function () { google.disabled = true; try { if (window.sessionStorage) sessionStorage.setItem('mufassir.openCloudAfterAuth', '1'); } catch (e) {} state.cloudSync.signIn().catch(function (e) { try { sessionStorage.removeItem('mufassir.openCloudAfterAuth'); } catch (ignore) {} google.disabled = false; toast(e.message, 'err'); }); };
    var start = modal.querySelector('#mfSyncStart');
    if (start) start.onclick = async function () {
      var input = modal.querySelector('#mfSyncPass'), pass = input.value;
      if (pass.length < 12) { input.focus(); toast(t('cloudPassTooShort'), 'err'); return; }
      start.disabled = true; start.textContent = t('cloudSyncing');
      try { var r = await state.cloudSync.enableAuto(pass); modal.querySelector('#mfCloudStatus').textContent = t('cloudSyncedPrefix') + r.records + t('cloudRecordsSuffix'); input.value = ''; }
      catch (e) { modal.querySelector('#mfCloudStatus').textContent = t('cloudSyncIncomplete') + e.message; }
      finally { start.disabled = false; start.textContent = t('cloudSyncNow'); }
    };
    var pairStart = modal.querySelector('#mfPairStart');
    var pairTimer = null;
    var activePairing = null;
    if (pairStart) pairStart.onclick = async function () {
      pairStart.disabled = true;
      var box = modal.querySelector('#mfPairBox'); box.hidden = false; box.textContent = 'جارٍ إنشاء رمز ربط آمن…';
      try {
        var pair = await state.cloudSync.createPairing();
        activePairing = pair.token;
        var link = location.origin + location.pathname + '#pair=' + encodeURIComponent(pair.token);
        box.innerHTML = '<p>امسح الرمز بالهاتف خلال 3 دقائق. يجب تسجيل الدخول مسبقاً بحساب Google نفسه.</p><div id="mfPairQr" style="display:flex;justify-content:center;background:#fff;padding:14px;border-radius:12px;width:max-content;margin:12px auto"></div><p id="mfPairState" aria-live="polite">بانتظار تأكيد الهاتف…</p><button class="mf-btn" id="mfPairCancel" type="button">إلغاء الرمز</button>';
        if (!window.QRCode) throw new Error('مكتبة إنشاء QR المحلية غير محمّلة.');
        new window.QRCode(box.querySelector('#mfPairQr'), { text: link, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M });
        var stop = function () { if (pairTimer) { clearInterval(pairTimer); pairTimer = null; } };
        box.querySelector('#mfPairCancel').onclick = async function () { var cancel = box.querySelector('#mfPairCancel'); cancel.disabled = true; try { await state.cloudSync.cancelPairing(pair.token); stop(); activePairing = null; box.textContent = 'تم إلغاء رمز الربط على الخادم.'; pairStart.disabled = false; } catch (e) { cancel.disabled = false; box.querySelector('#mfPairState').textContent = 'تعذّر إلغاء الرمز على الخادم: ' + e.message; } };
        var deadline = Date.now() + 180000;
        pairTimer = setInterval(async function () {
          if (!modal.isConnected) { stop(); return; }
          if (Date.now() >= deadline) { stop(); box.querySelector('#mfPairState').textContent = 'انتهت صلاحية الرمز. أنشئ رمزاً جديداً.'; pairStart.disabled = false; return; }
          try {
            var status = await state.cloudSync.pairingStatus(pair.token);
            if (status && status.state === 'paired') { stop(); box.querySelector('#mfPairState').textContent = 'تم التحقق من رمز الربط. أدخل عبارة التشفير على الهاتف لبدء المزامنة.'; pairStart.disabled = false; activePairing = null; }
            else if (status && status.state === 'expired') { stop(); box.querySelector('#mfPairState').textContent = 'انتهت صلاحية الرمز.'; pairStart.disabled = false; }
          } catch (e) { box.querySelector('#mfPairState').textContent = 'تعذّر التحقق من الربط: ' + e.message; }
        }, 2500);
      } catch (e) { if (activePairing) { try { await state.cloudSync.cancelPairing(activePairing); } catch (cancelError) {} activePairing = null; } box.textContent = 'تعذّر إنشاء QR: ' + e.message; pairStart.disabled = false; }
    };
    var pendingPair = null;
    try {
      var match = (location.hash || '').match(/(?:^#|&)pair=([A-Za-z0-9_-]{40,50})(?:&|$)/);
      if (match) {
        pendingPair = decodeURIComponent(match[1]);
        if (window.sessionStorage) sessionStorage.setItem('mufassir.pendingPair', pendingPair);
        history.replaceState(null, '', location.pathname + location.search);
      } else if (window.sessionStorage) pendingPair = sessionStorage.getItem('mufassir.pendingPair');
    } catch (e) {}
    if (pendingPair && s.signedIn) {
      var accept = document.createElement('button'); accept.type = 'button'; accept.className = 'mf-btn primary'; accept.textContent = 'تأكيد ربط هذا الهاتف';
      modal.querySelector('.mf-cloud-card').insertBefore(accept, modal.querySelector('#mfSyncClose').parentNode);
      accept.onclick = async function () {
        accept.disabled = true;
        try {
          await state.cloudSync.consumePairing(pendingPair);
          if (window.sessionStorage) sessionStorage.removeItem('mufassir.pendingPair');
          accept.textContent = 'تم التحقق من رمز الربط';
          var status = modal.querySelector('#mfCloudStatus'); if (status) status.textContent = 'تم التحقق من الرمز. أدخل عبارة التشفير نفسها ثم ابدأ المزامنة.';
        } catch (e) { accept.disabled = false; accept.textContent = 'فشل الربط: ' + e.message; }
      };
    } else if (pendingPair && !s.signedIn) {
      var note = document.createElement('p'); note.className = 'mf-cloud-warning'; note.textContent = 'سجّل الدخول أولاً على هذا الهاتف بحساب Google نفسه المستخدم على الكمبيوتر، ثم افتح المزامنة واضغط تأكيد الربط.'; modal.querySelector('.mf-cloud-card').insertBefore(note, modal.querySelector('#mfSyncClose').parentNode);
    }
    var signout = modal.querySelector('#mfSyncSignout');
    if (signout) signout.onclick = async function () { state.cloudSync.disableAuto(); await state.cloudSync.signOut(); close(); toast(t('cloudSignedOutToast')); };
  }

  async function ensurePdfFont() {
    if (window.MufassirFontTtf) return window.MufassirFontTtf;
    try { var r = await fetch(new URL('fonts/Cairo-Arabic.ttf', document.baseURI).href); if (r.ok) window.MufassirFontTtf = new Uint8Array(await r.arrayBuffer()); } catch (e) {}
    return window.MufassirFontTtf;
  }

  async function boot() {
    try {
      installButtonGuard();
      I.apply();
    var MufassirStore = window.MufassirStore;
    state.store = await MufassirStore.open();
    state.cloudSync = window.MufassirCloudSync.create(state.store, window.MDM1Auth, { onStatus: function (s) { var el = document.getElementById('mfCloudStatus'); if (el && s.error) el.textContent = t('cloudSyncError') + s.error; } });
    state.projects = new Projects.Projects(state.store);
    state.tasks = new Tasks.Tasks(state.store);
    state.team = new Team.Team(state.store, state.tasks);
    state.kb = new KB.KB(state.store, Embed.createEmbedder({ type: 'builtin' }), { concurrency: 2 });
    state.memory = new window.MufassirWorkspaceMemory.WorkspaceMemory(state.store, state.kb);
    state.researchSources = window.MufassirResearchSources.create({ secrets: Secrets, relay: window.ExplorerRelay });
    var savedConnectors = await state.store.get('kv', 'mufassir.connectors');
    state.connectors = await Connectors.Connectors.load(function (u) { return fetch(new URL(u, document.baseURI).href); }, savedConnectors && savedConnectors.value);
    window.MUFASSIR_VENDOR = new URL('vendor', document.baseURI).href;
    var curId = await state.projects.current();
    if (curId) state.project = await state.projects.get(curId);
    render();
    if (window.MDM1Auth && window.MDM1Auth.ready) window.MDM1Auth.ready.then(function () { var el = document.getElementById('mfCloudStatus'); if (el) el.textContent = state.cloudSync.status().signedIn ? t('cloudConnected') + state.cloudSync.status().email : t('cloudNotSignedIn'); }).catch(function () {});
    await restoreWorkspace();
    if (state.fs && state.memory && state.project) { try { await state.memory.syncToWorkspace(state.project.id, state.fs); } catch (memorySyncError) { console.warn('Explorer workspace memory sync deferred', memorySyncError); } }
    // Re-open the pairing/sync panel after OAuth redirects complete.
    try {
      if (window.MDM1Auth && window.MDM1Auth.ready) await window.MDM1Auth.ready;
      var hasPairLink = /(?:^#|&)pair=[A-Za-z0-9_-]{40,50}(?:&|$)/.test(location.hash || '');
      var reopenCloud = hasPairLink || (window.sessionStorage && (sessionStorage.getItem('mufassir.openCloudAfterAuth') === '1' || sessionStorage.getItem('mufassir.pendingPair')));
      if (reopenCloud) {
        if (window.sessionStorage) sessionStorage.removeItem('mufassir.openCloudAfterAuth');
        openCloudSyncPanel();
      }
    } catch (e) {}
    // restore saved provider (no key in UI)
      try { var pp = await state.store.get('kv', 'mufassir.provider'); if (pp && pp.value) state.provider = pp.value; } catch (e) {}
      try { var dp = await state.store.get('kv', 'mufassir.discoveryProfiles'); if (dp && Array.isArray(dp.value)) state.discoveryProfiles = dp.value; } catch (e) {}
    } catch (error) {
      var root = app();
      if (!root) return;
      root.innerHTML = '<section class="mf-boot-error" role="alert"><h1>تعذر تحميل مستكشف</h1><p>حدث خطأ أثناء تهيئة التخزين المحلي. أعد تحميل الصفحة، وإذا استمر الخطأ جرّب نافذة خاصة أو امسح بيانات الموقع.</p><button class="mf-btn primary" type="button" id="retryBoot">إعادة المحاولة</button></section>';
      var retry = document.getElementById('retryBoot');
      if (retry) retry.addEventListener('click', function () { window.location.reload(); });
      console.error('Explorer boot failed', error);
    }
  }

  /* ---------------- render shell ---------------- */
  function render() {
    I.apply();
    var sections = [
      { id: 'home', icon: '🏠', label: t('home') },
      { id: 'projects', icon: '🗂️', label: t('projects') },
      { id: 'research', icon: '🔬', label: t('researchSpace') },
      { id: 'quran', icon: '📖', label: t('quran') },
      { id: 'sources', icon: '📚', label: t('sourcesNav') },
      { id: 'team', icon: '🧑‍🔬', label: t('team') },
      { id: 'tasks', icon: '🗓️', label: t('tasks') },
      { id: 'reports', icon: '📄', label: t('reports') },
      { id: 'connectors', icon: '🔌', label: t('connectors') },
      { id: 'pulls', icon: '🔀', label: t('pullRequests') },
      { id: 'settings', icon: '⚙️', label: t('settings') }
    ];
    app().innerHTML =
      '<header class="mf-topbar"><div class="mf-brand">' +
      '<img class="mf-logo" src="' + esc(explorerCardUrl) + '" alt="" width="52" height="52" /><div><h1>' + esc(t('appName')) + ' <small>' + esc(t('appNameEn')) + '</small></h1><p class="mf-tagline">' + esc(t('tagline')) + '</p></div></div>' +
      '<div class="mf-top-actions">' +
      (state.project ? '<span class="mf-current">' + esc(state.project.name) + '</span>' : '') +
      '<button class="mf-btn mf-install-btn install-app-btn" id="installAppBtn" type="button" title="' + esc(t('installAppTitle')) + '">' + esc(t('installApp')) + '</button>' +
      '<button class="mf-btn mf-sync-btn" id="cloudSyncBtn" type="button" title="' + esc(t('cloudSyncTitle')) + '">' + esc(t('cloudSyncBtn')) + '</button>' +
      '<button class="mf-btn" id="langToggle" title="' + esc(t('language')) + '">' + (I.getLang() === 'ar' ? 'EN' : 'عربي') + '</button>' +
      '</div></header>' +
      '<div class="mf-layout"><nav class="mf-nav" aria-label="' + esc(t('home')) + '">' +
      sections.map(function (s) { return '<button class="mf-nav-item' + (state.section === s.id ? ' active' : '') + '" data-section="' + s.id + '"' + (state.section === s.id ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + s.icon + '</span><span>' + esc(s.label) + '</span></button>'; }).join('') +
      '</nav><main class="mf-content" id="content"></main></div>' +
      '<footer class="mf-footer"><span>' + esc(t('offlineNote')) + '</span><span>' + esc(t('notReligiousAuthority')) + '</span></footer>';
    document.getElementById('langToggle').addEventListener('click', function () { I.toggle(); render(); });
    document.getElementById('cloudSyncBtn').addEventListener('click', openCloudSyncPanel);
    Array.prototype.forEach.call(document.querySelectorAll('.mf-nav-item'), function (b) { b.addEventListener('click', function () { state.section = b.getAttribute('data-section'); render(); }); });
      renderSection();
  }

  window.MufassirRefreshAfterSync = async function () {
    if (!state.projects) return;
    var id = await state.projects.current();
    state.project = id ? await state.projects.get(id) : null;
    render();
  };

  function needProject(content) { content.innerHTML = '<div class="mf-empty"><p>' + esc(t('noProjects')) + '</p><button class="mf-btn primary" id="goCreate">' + esc(t('createProject')) + '</button></div>'; var b = document.getElementById('goCreate'); if (b) b.addEventListener('click', function () { state.section = 'projects'; render(); }); return false; }

  async function renderSection() {
    var content = document.getElementById('content');
    if (!content) return;
    var sec = state.section;
    if (sec === 'home') return renderHome(content);
    if (sec === 'projects') return renderProjects(content);
    if (sec === 'connectors') return renderConnectors(content);
    if (sec === 'pulls') return renderPullRequests(content);
    if (sec === 'settings') return renderSettings(content);
    if (sec === 'quran') return renderQuran(content);
    // per-project sections
    if (!state.project) return needProject(content);
    if (sec === 'research') return renderResearch(content);
    if (sec === 'sources') return renderSources(content);
    if (sec === 'team') return renderTeam(content);
    if (sec === 'tasks') return renderTasks(content);
    if (sec === 'reports') return renderReports(content);
    return renderHome(content);
  }

  /* ---------------- HOME ---------------- */
  async function renderHome(content) {
    var projects = await state.projects.list();
    var tasksAll = state.project ? await state.tasks.list(state.project.id) : [];
    var docsAll = state.project ? await state.kb.listDocs(state.project.id) : [];
    var reportsAll = state.project ? await state.store.byProject('reports', state.project.id) : [];
    var counts = { queued: 0, running: 0, succeeded: 0, failed: 0 };
    tasksAll.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
    var chunks = state.project ? (await state.kb.listChunks(state.project.id)).length : 0;
    var provider = state.provider;
    var provStatus = provider ? esc(provider.type + ' · ' + (provider.model || '—')) : esc(t('noProvider'));
    content.innerHTML =
      '<section class="mf-home-hero"><div class="mf-home-hero-copy"><span class="mf-eyebrow">' + esc(t('appNameEn')) + ' · ' + esc(t('offlineNote')) + '</span><h2>' + esc(t('appName')) + '</h2><p>' + esc(t('tagline')) + '</p><p class="mf-note">' + esc(t('noFabrication')) + '</p><div class="mf-quick-actions"><button class="mf-btn primary" id="createBtn">' + esc(t('createProject')) + '</button><button class="mf-btn" id="startResearchBtn">' + esc(t('researchSpace')) + '</button><button class="mf-btn" id="openTeamBtn">' + esc(t('team')) + '</button></div></div><div class="mf-home-hero-art"><img src="' + esc(explorerCardUrl) + '" alt="" width="180" height="180" loading="eager" /><span>' + (state.project ? esc(state.project.name) : esc(t('noProjects'))) + '</span></div></section>' +
      '<div class="mf-home-status"><div><span>' + esc(t('projects')) + '</span><strong>' + projects.length + '</strong></div><div><span>' + esc(t('tasks')) + '</span><strong>' + (counts.queued + counts.running) + '</strong></div><div><span>' + esc(t('sourcesNav')) + '</span><strong>' + docsAll.length + '</strong></div><div><span>' + esc(t('reports')) + '</span><strong>' + reportsAll.length + '</strong></div></div>' +
      '<div class="mf-grid">' +
      card(t('recentProjects'), projects.length ? projects.slice(0, 8).map(function (p) { return '<button class="mf-list-item" data-open="' + esc(p.id) + '"><strong>' + esc(p.name) + '</strong><small>' + esc(p.status === 'archived' ? t('archive') : '') + ' ' + esc(p.updated) + '</small></button>'; }).join('') : '<p class="mf-muted">' + esc(t('noProjects')) + '</p>', '<button class="mf-btn primary" id="createBtn">' + esc(t('createProject')) + '</button>') +
      card(t('tasksStatus'), '<ul class="mf-stats"><li>' + esc(t('pending')) + ': ' + counts.queued + '</li><li>' + esc(t('working')) + ': ' + counts.running + '</li><li>' + esc(t('done')) + ': ' + counts.succeeded + '</li><li>' + esc(t('failed')) + ': ' + counts.failed + '</li></ul>') +
      card(t('recentReports'), reportsAll.slice(0, 5).map(function (r) { return '<div class="mf-list-item">' + esc(r.title) + '</div>'; }).join('') || '<p class="mf-muted">—</p>') +
      card(t('sourcesAdded'), '<p class="mf-big">' + docsAll.length + '</p>') +
      card(t('indexingStatus'), '<p>' + esc(t('indexed')) + ': ' + chunks + ' ' + esc(t('chunkUnit')) + '</p><p class="mf-muted">' + esc(t('embedderNote')) + '</p>') +
      card(t('modelStatus'), '<p>' + provStatus + '</p><p class="mf-muted">' + esc(t('offlineNote')) + '</p>') +
      '</div>';
    Array.prototype.forEach.call(document.querySelectorAll('#createBtn, #createHeroBtn'), function (cb) { cb.addEventListener('click', function () { state.section = 'projects'; render(); }); });
    var sr = document.getElementById('startResearchBtn'); if (sr) sr.addEventListener('click', function () { state.section = 'research'; render(); });
    var ot = document.getElementById('openTeamBtn'); if (ot) ot.addEventListener('click', function () { state.section = 'team'; render(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-open]'), function (b) { b.addEventListener('click', async function () { state.project = await state.projects.get(b.getAttribute('data-open')); await state.projects.setCurrent(state.project.id); stopAutoSync(); state.section = 'research'; render(); }); });
  }
  function card(title, body, extra) { return '<section class="mf-card"><h3>' + esc(title) + '</h3><div class="mf-card-body">' + body + '</div>' + (extra ? '<div class="mf-card-foot">' + extra + '</div>' : '') + '</section>'; }

  /* ---------------- PROJECTS ---------------- */
  async function renderProjects(content) {
    var projects = await state.projects.list();
    content.innerHTML =
      '<h2>' + esc(t('projects')) + '</h2>' +
      '<form class="mf-form" id="createForm"><h3>' + esc(t('newProject')) + '</h3>' +
      '<label>' + esc(t('projectName')) + '<input id="pName" required /></label>' +
      '<label>' + esc(t('goal')) + '<input id="pGoal" /></label>' +
      '<label>' + esc(t('description')) + '<textarea id="pDesc" rows="3"></textarea></label>' +
      '<label class="mf-check"><input type="checkbox" id="pStructure" checked /> ' + esc(t('workspaceStructure')) + ': ' + esc((window.MufassirProjects.DEFAULT_STRUCTURE || []).join('، ')) + '</label>' +
      '<button class="mf-btn primary" type="submit">' + esc(t('createProject')) + '</button></form>' +
      '<h3>' + esc(t('recentProjects')) + '</h3><div class="mf-projects">' +
      (projects.length ? projects.map(projectRow).join('') : '<p class="mf-muted">' + esc(t('noProjects')) + '</p>') + '</div>';
    document.getElementById('createForm').addEventListener('submit', async function (e) {
      e.preventDefault(); var name = document.getElementById('pName').value.trim(); if (!name) return;
      var structureOn = document.getElementById('pStructure').checked;
      var project = await state.projects.create({ name: name, goal: document.getElementById('pGoal').value, description: document.getElementById('pDesc').value, structure: structureOn ? undefined : [] });
      await state.team.ensureSeed(project.id);
      state.project = project; stopAutoSync(); state.section = 'research'; render();
    });
    bindProjectActions();
  }
  function projectRow(p) {
    return '<div class="mf-project-row"><div><strong>' + esc(p.name) + '</strong><small>' + esc(p.goal || p.description || '') + '</small><small class="mf-muted">' + esc(p.status) + ' · ' + esc(p.workspace.type) + '</small></div>' +
      '<div class="mf-row-actions"><button class="mf-btn" data-open="' + esc(p.id) + '">' + esc(t('openProject')) + '</button>' +
      '<button class="mf-btn" data-archive="' + esc(p.id) + '">' + esc(t('archive')) + '</button>' +
      '<button class="mf-btn danger" data-delete="' + esc(p.id) + '">' + esc(t('delete')) + '</button></div></div>';
  }
  function bindProjectActions() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-open]'), function (b) { b.addEventListener('click', async function () { state.project = await state.projects.get(b.getAttribute('data-open')); await state.projects.setCurrent(state.project.id); stopAutoSync(); state.section = 'research'; render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-archive]'), function (b) { b.addEventListener('click', async function () { await state.projects.archive(b.getAttribute('data-archive')); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-delete]'), function (b) { b.addEventListener('click', async function () { if (!window.confirm(t('confirmDelete'))) return; try { await state.projects.remove(b.getAttribute('data-delete'), true); if (state.project && state.project.id === b.getAttribute('data-delete')) { stopAutoSync(); state.project = null; } render(); } catch (e) { toast(e && e.message ? e.message : 'تعذر حذف المشروع', 'err'); } }); });
  }

  /* ---------------- RESEARCH SPACE ---------------- */
  async function renderResearch(content) {
    var convos = await state.store.byProject('conversations', state.project.id);
    content.innerHTML =
      '<h2>' + esc(t('researchSpace')) + '</h2><p class="mf-muted">' + esc(state.project.name) + ' · ' + esc(t('conversationsSaved')) + '</p>' +
      '<form class="mf-ask" id="askForm"><textarea id="q" rows="3" maxlength="4000" placeholder="' + esc(t('askQuestion')) + '"></textarea>' +
      '<div class="mf-research-meta"><span id="researchCharCount">0 / 4000</span><span>' + esc(t('researchShortcut')) + '</span></div>' +
      '<label class="mf-note"><input type="checkbox" id="useQuranpedia"> تفعيل استرجاع كتب التفسير من Quranpedia (سيُرسل نص السؤال إلى api.quranpedia.net)</label><label class="mf-note"><input type="checkbox" id="useWorkspaceMemory" checked> الاستفادة من ذاكرة الأبحاث السابقة داخل مساحة العمل (لا تُعامل الذاكرة كدليل)</label><label class="mf-note"><input type="checkbox" id="useWebResearch"> تشغيل باحث الويب (يرسل عبارة البحث إلى Tavily باستخدام مفتاحك)</label><label class="mf-note"><input type="checkbox" id="useHadithResearch"> تشغيل باحث الحديث (الدرر السنية، وSunnah.com عند إدخال مرجع مجموعة ورقم)</label><label class="mf-note"><input type="checkbox" id="runUnderstandingAI"> تشغيل مختبر الاكتشاف متعدد العائلات (يتطلب حفظ عائلتين مختلفتين على الأقل في الإعدادات؛ لا تصويت بالأغلبية)</label>' +
      '<div class="mf-ask-row"><select id="mode" aria-label="' + esc(t('searchMode')) + '"><option value="hybrid">' + esc(t('hybrid')) + '</option><option value="keyword">' + esc(t('keyword')) + '</option><option value="semantic">' + esc(t('semantic')) + '</option></select>' +
      '<button class="mf-btn primary" type="submit" id="askBtn">' + esc(t('search')) + '</button>' +
      '<button class="mf-btn" type="button" id="teamBtn">' + esc(t('runTeam')) + '</button><button class="mf-btn" type="button" id="clearResearchBtn">' + esc(t('clear')) + '</button></div></form>' +
      '<div id="researchOut"></div>' +
      '<h3>' + esc(t('conversationsSaved')) + '</h3><div class="mf-convos">' + convos.slice(-10).reverse().map(function (c) { return '<button type="button" class="mf-convo" data-research-query="' + esc(c.question) + '"><strong>' + esc(c.question) + '</strong><small>' + esc(c.created) + ' · ' + esc(c.verified ? t('verified') : t('notVerified')) + '</small></button>'; }).join('') + '</div>';
    var question = document.getElementById('q'), count = document.getElementById('researchCharCount');
    var updateCount = function () { if (count) count.textContent = question.value.length + ' / 4000'; };
    question.addEventListener('input', updateCount);
    question.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); document.getElementById('askForm').requestSubmit(); } });
    document.getElementById('askForm').addEventListener('submit', async function (e) { e.preventDefault(); await runResearch(false); });
    document.getElementById('teamBtn').addEventListener('click', async function () { await runResearch(true); });
    document.getElementById('clearResearchBtn').addEventListener('click', function () { question.value = ''; updateCount(); document.getElementById('researchOut').innerHTML = ''; question.focus(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-research-query]'), function (button) { button.addEventListener('click', function () { question.value = button.getAttribute('data-research-query') || ''; updateCount(); question.focus(); }); });
  }

  async function runResearch(useTeam) {
    var q = document.getElementById('q').value.trim(); if (!q) return; var mode = document.getElementById('mode').value;
    var out = document.getElementById('researchOut'); out.innerHTML = '<p class="mf-working">' + esc(t('working')) + '</p>';
    try {
      var generate = buildGenerate(); var agentGenerate = buildAgentGenerate();
      try { state.quranCorpus = await Quran.load({ store: state.store }); } catch (quranLoadError) { state.quranCorpus = null; }
      var quranReferences = state.quranCorpus ? Quran.search(state.quranCorpus, q, 12).map(function (r) { return { surah_number: r.surah_number, surah_name: r.surah_name, ayah_number: r.ayah_number }; }) : [];
      var tafsirEvidence = [], tafsirWarnings = [];
      var useQuranpedia = document.getElementById('useQuranpedia');
      if (window.MufassirTafsirRAG && useQuranpedia && useQuranpedia.checked) {
        try {
          var tafsirClient = window.MufassirTafsirRAG.createClient();
          var retrieved = await tafsirClient.retrieve(q, state.quranCorpus, {
            quranSearch: function (corpus, query, limit) { return Quran.search(corpus, query, limit); },
            maxAyahs: 6, maxBooks: 5, concurrency: 3
          });
          tafsirEvidence = retrieved.evidence || [];
          tafsirWarnings = retrieved.warnings || [];
          quranReferences = quranReferences.concat(retrieved.refs || []);
        } catch (tafsirError) { tafsirWarnings.push('تعذر استرجاع كتب التفسير مباشرة: ' + (tafsirError.message || 'خطأ غير معروف')); }
      }
      var memoryContext = [], memoryWarning = null;
      var useMemory = document.getElementById('useWorkspaceMemory');
      if (state.memory && (!useMemory || useMemory.checked)) { var mem = await state.memory.retrieve(state.project.id, q, { fs: state.fs, k: 8 }); memoryContext = mem.hits || []; memoryWarning = mem.warning || null; }
      var specialistEvidence = [], specialistWarnings = [];
      var useWeb = document.getElementById('useWebResearch'), useHadith = document.getElementById('useHadithResearch');
      var webConnectorEnabled = state.connectors && state.connectors.checkAction('tavily-web-search', 'read').allowed;
      var dorarConnectorEnabled = state.connectors && state.connectors.checkAction('dorar-hadith', 'read').allowed;
      var sunnahConnectorEnabled = state.connectors && state.connectors.checkAction('sunnah-reference', 'read').allowed;
      if (useWeb && useWeb.checked) { if (!webConnectorEnabled) specialistWarnings.push('باحث الويب: موصل Tavily غير مفعّل؛ فعّله من صفحة الموصلات بعد نجاح اختبار الاتصال.'); else { try { specialistEvidence = specialistEvidence.concat(await state.researchSources.searchWeb(q, { maxResults: 6 })); } catch (webError) { specialistWarnings.push('باحث الويب: ' + (webError.message || String(webError))); } } }
      if (useHadith && useHadith.checked) { if (!dorarConnectorEnabled && !sunnahConnectorEnabled) specialistWarnings.push('باحث الحديث: لم يتم تفعيل موصل الدرر أو Sunnah.com بعد اختبار الاتصال.'); else { try { var hadithResult = await state.researchSources.searchHadith(q, { limit: 8, useDorar: dorarConnectorEnabled, useSunnah: sunnahConnectorEnabled }); specialistEvidence = specialistEvidence.concat(hadithResult.evidence || []); specialistWarnings = specialistWarnings.concat(hadithResult.warnings || []); } catch (hadithError) { specialistWarnings.push('باحث الحديث: ' + (hadithError.message || String(hadithError))); } } }
      var evidenceForAudit=specialistEvidence.filter(function(x){return x.sourceType==='web'||x.sourceType==='hadith';});
      var sourceIndependence=evidenceForAudit.length&&window.MufassirSourceIndependence?window.MufassirSourceIndependence.audit(evidenceForAudit):null;
      if(sourceIndependence&&sourceIndependence.warnings.length)specialistWarnings=specialistWarnings.concat(sourceIndependence.warnings);
      if(sourceIndependence)specialistWarnings.unshift('تدقيق استقلال المصادر: '+sourceIndependence.assessment+' · '+sourceIndependence.uniqueHostCount+' مضيفات فريدة · '+sourceIndependence.duplicateUrlGroups.length+' مجموعات روابط مكررة · '+sourceIndependence.matchingContentGroups.length+' مجموعات نص متطابق عبر نطاقات.');
      var allExternalEvidence = tafsirEvidence.concat(specialistEvidence);
      var specialistResearch = async function (agent) { var evidence = agent.roleKey === 'web-researcher' ? specialistEvidence.filter(function (x) { return x.sourceType === 'web'; }) : specialistEvidence.filter(function (x) { return x.sourceType === 'hadith'; }); return { evidence: evidence, warnings: specialistWarnings, independenceAudit: (agent.roleKey === 'web-researcher' || agent.roleKey === 'hadith-researcher' || agent.roleKey === 'hadith') ? sourceIndependence : null }; };
      var result, reviewer = null, subtasks = [];
      if (useTeam) { var r = await state.team.runResearch(state.project.id, q, { kb: state.kb, k: 8, generate: generate, researchGenerate: generate, agentGenerate: agentGenerate, projectProvider: state.provider, defaultProvider: state.provider, quranReferences: quranReferences, externalEvidence: allExternalEvidence, memoryContext: memoryContext, sourceIndependence: sourceIndependence, specialistResearch: specialistResearch, specialistRoles: [].concat(useWeb && useWeb.checked && webConnectorEnabled ? ['web-researcher'] : [], useHadith && useHadith.checked && dorarConnectorEnabled ? ['hadith'] : [], useHadith && useHadith.checked && (dorarConnectorEnabled || sunnahConnectorEnabled) ? ['hadith-researcher'] : []), includeInferenceAudit: true }); result = r.draft; reviewer = r.reviewer; subtasks = r.subtasks; }
      else { result = await Research.research(state.kb, state.project.id, q, { mode: mode, k: 8, generate: generate, quranReferences: quranReferences, externalEvidence: allExternalEvidence }); }
      result.tafsirEvidence = tafsirEvidence;
      result.tafsirWarnings = tafsirWarnings;
      result.specialistEvidence = specialistEvidence;
      result.specialistWarnings = specialistWarnings;
      result.sourceIndependence = sourceIndependence;
      result.memoryContext = memoryContext;
      result.memoryWarning = memoryWarning;
      var layerAI = document.getElementById('runUnderstandingAI');
      if (window.MufassirUnderstandingEngine) result.understanding = await window.MufassirUnderstandingEngine.run(q, state.quranCorpus, (result.evidence || []).concat(tafsirEvidence), { generate: null, modelLayers: false });
      if (layerAI && layerAI.checked && window.MufassirDiscovery) {
        var discoveryScope = window.MufassirUnderstandingEngine.scopeFor(q, state.quranCorpus);
        result.discovery = await window.MufassirDiscovery.run(q, discoveryScope, (result.evidence || []).concat(allExternalEvidence), state.discoveryProfiles, async function (profile, request) {
          if (!Providers.isLocal(profile) && !profile.consentSendData) throw new Error('موافقة إرسال البيانات غير مفعّلة لهذا المزوّد: ' + (profile.family || profile.model));
          return Providers.generate(profile, request);
        }, { priorMemory: memoryContext });
      }
      if (result.understanding && ['surah', 'explicit_refs'].indexOf(result.understanding.scope.type) !== -1 && state.quranCorpus) {
        quranReferences = (result.understanding.scope.ayahRefs || []).map(function (ref) {
          var surah = Quran.getSurah(state.quranCorpus, ref.surah_number);
          return { surah_number: ref.surah_number, surah_name: surah ? surah.name : null, ayah_number: ref.ayah_number };
        });
      }
      result.quranReferences = quranReferences;
      if (state.memory) { try { var memoryInput = result.discovery ? window.MufassirWorkspaceMemory.fromDiscovery(q, result.discovery, (result.evidence || []).concat(allExternalEvidence), U.uuid()) : { id: U.uuid(), recordType: 'research_run', question: q, text: String(result.finalAnswer || '').slice(0, 4000), claims: (result.claims || []).slice(0, 60).map(function (c,i) { return { id: c.id || ('claim-'+i), text: c.text, kind: c.category || 'research_claim', status: 'candidate', ayahRefs: (c.citations || []).map(function (x) { return x.surah_number && x.ayah_number ? x.surah_number+':'+x.ayah_number : null; }).filter(Boolean), evidenceIds: (c.citations || []).map(function (x) { return x.chunkId; }).filter(Boolean) }; }), modelNotes: (result.agentFindings || []).filter(function (f) { return f.aiExecuted && f.analysis; }).map(function (f) { return { family: f.roleKey || f.agent, provider: f.provider, model: f.model, status: f.status, summary: f.analysis }; }), evidenceRefs: (result.evidence || []).concat(allExternalEvidence).map(function (e) { return { id: e.chunkId || e.id, source: e.file || e.source || e.title, url: e.url || null, location: e.location || e.section || null }; }) }; memoryInput.text = memoryInput.text || String(result.finalAnswer || ''); var savedMemory = await state.memory.recordRun(state.project.id, memoryInput, state.fs); result.memoryStatus = { saved: true, workspaceSynced: !!(savedMemory.workspace && savedMemory.workspace.synced), path: savedMemory.workspace && savedMemory.workspace.path || null, error: savedMemory.workspace && savedMemory.workspace.error || savedMemory.indexError || null, total: (await state.memory.list(state.project.id)).length }; } catch (memoryError) { result.memoryStatus = { saved: false, error: memoryError.message || String(memoryError) }; } }
      result.quranVerses = quranReferences.map(function (ref) { var ayah = state.quranCorpus && Quran.getAyah(state.quranCorpus, ref.surah_number, ref.ayah_number); return ayah ? { surah_number: ref.surah_number, surah_name: ref.surah_name, ayah_number: ref.ayah_number, text: ayah.text } : null; }).filter(Boolean);
      state.lastResearch = result;
      // save conversation per project
      await state.store.put('conversations', { id: U.uuid(), projectId: state.project.id, question: q, created: U.now(), verified: result.verified, resultId: result.id });
      await state.projects.addLog(state.project.id, 'research.run', { question: q, verified: result.verified, team: useTeam });
      out.innerHTML = renderResearchResult(result, reviewer, subtasks);
      bindReportButtons(result);
    } catch (e) { out.innerHTML = '<p class="mf-error">' + esc(t('failed')) + ': ' + esc(e.message) + '</p>'; }
  }


  function renderDiscovery(result) {
    if (!result) return '';
    if (result.status === 'not_run') return '<section class="mf-understanding"><h3>الاكتشاف متعدد العائلات</h3><p class="mf-note">' + esc(result.note || result.reason) + '</p><p>العائلات المتاحة: ' + esc((result.availableFamilies || []).join('، ') || 'لا توجد عائلات محفوظة') + '</p></section>';
    var analyses = (result.analyses || []).map(function (a) {
      var claims = (a.claims || []).map(function (c) { return '<li><strong>' + esc(c.kind) + ':</strong> ' + esc(c.text) + (c.ayahRefs.length ? '<small> · آيات: ' + esc(c.ayahRefs.join('، ')) + '</small>' : '') + (c.evidenceIds.length ? '<small> · أدلة: ' + esc(c.evidenceIds.join('، ')) + '</small>' : '') + (c.rationale ? '<small> · مسوّغ: ' + esc(c.rationale) + '</small>' : '') + (c.inferenceAudit ? '<small> · تدقيق الاستنباط: ' + esc(c.inferenceAudit.status) + ' — ' + esc(c.inferenceAudit.note || '') + '</small>' + (c.inferenceAudit.formalCheck ? '<small> · الفحص الصوري: ' + esc(c.inferenceAudit.formalCheck.status) + ' · خطوات مفحوصة: ' + esc(c.inferenceAudit.formalCheck.checkedSteps || 0) + '</small>' : '') : '') + '</li>'; }).join('');
      return '<article class="mf-cat"><h4>باحث مستقل · ' + esc(a.family) + ' · ' + esc(a.model || a.status) + '</h4><p>' + esc(a.summary || a.error || '') + '</p>' + (claims ? '<ul>' + claims + '</ul>' : '') + (a.rejected && a.rejected.length ? '<small>ادعاءات مرفوضة بنيوياً: ' + a.rejected.length + '</small>' : '') + '</article>';
    }).join('');
    function reviewSection(label, review) {
      if (!review) return '';
      return '<article class="mf-cat"><h4>' + esc(label) + ' · ' + esc(review.status) + '</h4>' +
        ((review.findings || []).length ? '<ul>' + review.findings.map(function (f) { return '<li>' + esc(f.text) + ' <small>(' + esc(f.disposition || '') + ')</small></li>'; }).join('') + '</ul>' : '') +
        ((review.gaps || []).length ? '<p>الفجوات: ' + esc(review.gaps.join('؛ ')) + '</p>' : '') + '</article>';
    }
    var synthesis = result.synthesis || {};
    var finalHtml = '<article class="mf-cat"><h4>التركيب النهائي · ' + esc(synthesis.status || 'غير منفذ') + '</h4><p>' + esc(synthesis.overview || (synthesis.limitations || []).join('؛ ')) + '</p>' +
      ((synthesis.claims || []).length ? '<ul>' + synthesis.claims.map(function (c) { return '<li><strong>' + esc(c.status) + ':</strong> ' + esc(c.text) + '<small> · أصل الادعاء: ' + esc(c.sourceClaimIds.join('، ')) + '</small><small> · لماذا: ' + esc(c.why || '') + '</small></li>'; }).join('') + '</ul>' : '') +
      ((synthesis.disagreements || []).length ? '<strong>اختلافات محفوظة</strong><ul>' + synthesis.disagreements.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      ((synthesis.nextTests || []).length ? '<strong>اختبارات تالية</strong><ul>' + synthesis.nextTests.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</article>';
    return '<section class="mf-understanding"><h3>مختبر الاكتشاف متعدد العائلات</h3><p class="mf-note">' + esc(result.epistemicNote || '') + '</p><p class="mf-muted">العائلات: ' + esc((result.modelFamilies || []).map(function (x) { return x.family + ' (' + x.model + ')'; }).join(' · ')) + '</p>' +
      '<h4>التحليلات المستقلة (لم يرَ أي باحث نتائج الآخرين)</h4>' + analyses +
      (result.memoryContext && result.memoryContext.length ? '<p class="mf-note">استُخدمت ' + result.memoryContext.length + ' مقاطع من ذاكرة الأبحاث السابقة كخلفية غير إثباتية فقط.</p>' : '') +
      reviewSection('مدقق الأدلة', result.verification) + reviewSection('محاولة النقض', result.adversarial) + finalHtml + '</section>';
  }

  function renderUnderstanding(result) {
    if (!result || !Array.isArray(result.layers)) return '';
    var labels = { supported: 'مدعوم ضمن حدود الفحص', disputed: 'محل خلاف', insufficient: 'الأدلة غير كافية', not_applicable: 'غير منطبق' };
    var adjudication = result.adjudication || {};
    var adjudicationHtml = '<section class="mf-cat"><h4>المراجعة التركيبية بين الطبقات</h4><p>' + esc(adjudication.note || adjudication.status || 'لم تُنفذ') + '</p>' +
      ((adjudication.agreements || []).length ? '<strong>نقاط تقارب</strong><ul>' + adjudication.agreements.map(function (x) { return '<li>' + esc(x.statement) + ' <small>(' + esc((x.layerKeys || []).join('، ')) + ')</small></li>'; }).join('') + '</ul>' : '') +
      ((adjudication.disagreements || []).length ? '<strong>مواضع اختلاف</strong><ul>' + adjudication.disagreements.map(function (x) { return '<li>' + esc(x.issue) + ' — ' + esc(x.why_unresolved || '') + '</li>'; }).join('') + '</ul>' : '') +
      ((adjudication.synthesisClaims || []).length ? '<strong>تركيبات مقترحة غير معتمدة</strong><ul>' + adjudication.synthesisClaims.map(function (x) { return '<li>' + esc(x.text) + ' <small>(' + esc((x.layerKeys || []).join('، ')) + ')</small></li>'; }).join('') + '</ul>' : '') +
      ((adjudication.gaps || []).length ? '<strong>فجوات</strong><ul>' + adjudication.gaps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      ((adjudication.sharedReferenceMap || []).length ? '<details><summary>مراجع مشتركة بين الطبقات (ليست اتفاقاً دلالياً)</summary><ul>' + adjudication.sharedReferenceMap.map(function (x) { return '<li>' + esc(x.ayahRef) + ': ' + esc(x.layers.join('، ')) + '</li>'; }).join('') + '</ul></details>' : '') + '</section>';
    var cards = result.layers.map(function (layer) {
      var claims = (layer.claims || []).map(function (claim) {
        var refs = (claim.ayahRefs || []).map(function (r) { return r.surah_number + ':' + r.ayah_number; }).join('، ');
        var srcs = (claim.evidenceIds || []).join('، ');
        return '<li>' + esc(claim.text) + (refs ? '<small> · آيات: ' + esc(refs) + '</small>' : '') + (srcs ? '<small> · أدلة: ' + esc(srcs) + '</small>' : '') + '</li>';
      }).join('');
      var counter = (layer.counterevidence || []).map(function (x) { return '<li>' + esc(x.text) + '</li>'; }).join('');
      var model = layer.modelAnalysis ? '<p class="mf-muted">حالة تحليل النموذج: ' + esc(layer.modelAnalysis.status) + (layer.modelAnalysis.reason ? ' — ' + esc(layer.modelAnalysis.reason) : '') + '</p>' : '';
      var details = {};
      ['scopeStats', 'audit', 'metrics', 'reflection', 'reflectionQuestions', 'candidates', 'sampleSize'].forEach(function (key) { if (layer[key] != null) details[key] = layer[key]; });
      var detailsHtml = Object.keys(details).length ? '<details><summary>بيانات الفحص</summary><pre>' + esc(JSON.stringify(details, null, 2)) + '</pre></details>' : '';
      return '<article class="mf-cat"><h4>' + esc(layer.id + '. ' + layer.name) + ' <small>— ' + esc(labels[layer.status] || layer.status) + '</small></h4>' +
        '<p>' + esc(layer.method || '') + '</p>' + model +
        (claims ? '<strong>المخرجات</strong><ul>' + claims + '</ul>' : '') +
        (counter ? '<strong>أدلة مضادة / اعتراضات</strong><ul>' + counter + '</ul>' : '') + detailsHtml +
        ((layer.limitations || []).length ? '<details><summary>حدود الطبقة</summary><ul>' + layer.limitations.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>' : '') +
        '</article>';
    }).join('');
    return '<section class="mf-understanding"><h3>طبقات الفهم والتحليل</h3><p class="mf-muted">' +
      esc(result.scope.note || '') + (result.modelExecution && result.modelExecution.status === 'skipped-no-consented-provider' ? ' · لم يُشغّل النموذج: لا يوجد مزوّد مهيأ ومصرّح له.' : '') + ' · ' + esc(result.summary.total) + ' طبقة: ' + esc(result.summary.supported) + ' مدعومة بنطاق الفحص، ' +
      esc(result.summary.disputed) + ' محل خلاف، ' + esc(result.summary.insufficient) + ' غير كافية، ' + esc(result.summary.not_applicable) + ' غير منطبقة.</p>' +
      '<p class="mf-note">الحالة «مدعوم» تصف وجود مادة قابلة للفحص أو نجاح فحص محدد، ولا تعني تصديقاً تفسيرياً أو شرعياً. تحليل النموذج فرضية/استدلال يحتاج مراجعة.</p>' +
      cards + adjudicationHtml + '<details><summary>ضوابط المحرك</summary><ul>' + (result.policy || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details></section>';
  }

  function renderResearchResult(r, reviewer, subtasks) {
    var cats = {}; (r.claims || []).forEach(function (c) { (cats[c.category] = cats[c.category] || []).push(c); });
    var catHtml = Object.keys(cats).map(function (cat) { return '<div class="mf-cat"><h4>' + esc(cat) + '</h4><ul>' + cats[cat].map(function (c) { return '<li>' + esc(c.text) + ' ' + cites(c.citations) + '</li>'; }).join('') + '</ul></div>'; }).join('');
    var quranVerseItems = (r.quranVerses || []).map(function (ref) { return '<div class="mf-quran-citation"><strong>' + esc(ref.surah_name || ('سورة ' + ref.surah_number)) + ' · ' + esc(t('ayahLabel')) + ' ' + ref.ayah_number + '</strong><p>' + esc(ref.text || '') + '</p></div>'; });
    var quranHtml = quranVerseItems.length > 20 ? '<details><summary>عرض نص الآيات الكاملة (' + quranVerseItems.length + ')</summary>' + quranVerseItems.join('') + '</details>' : quranVerseItems.join('');
    var tafsirHtml = (r.tafsirEvidence || []).map(function (e) {
      return '<article class="mf-cat"><h4>' + esc(e.book || e.file || 'كتاب تفسير') + (e.author ? ' — ' + esc(e.author) : '') + '</h4><p>' + esc(e.text || '') + '</p><small>' + esc('سورة ' + e.surah_number + '، آية ' + e.ayah_number) + (e.part != null ? ' · الجزء ' + esc(e.part) : '') + (e.page != null ? ' · الصفحة ' + esc(e.page) : '') + '</small><p><a href="' + esc(e.sourceUrl || 'https://quranpedia.net') + '" target="_blank" rel="noopener noreferrer">المصدر: الموسوعة القرآنية Quranpedia</a></p></article>';
    }).join('');
    var tafsirWarningHtml = (r.tafsirWarnings || []).length ? '<p class="mf-muted">' + esc(r.tafsirWarnings.join('؛ ')) + '</p>' : '';
    return '<section class="mf-result">' +
      '<div class="mf-result-head"><span class="mf-badge ' + (r.verified ? 'ok' : 'warn') + '">' + esc(r.verified ? t('verified') : t('notVerified')) + '</span>' +
      '<span>' + esc(t('confidence')) + ': ' + (r.confidence != null ? Math.round(r.confidence * 100) + '%' : '—') + '</span>' +
      (reviewer ? '<span>' + esc(t('independentReviewer')) + esc(reviewer) + '</span>' : '') + '</div>' +
      '<h3>' + esc(t('findings')) + '</h3><div class="mf-findings">' + esc(r.finalAnswer || r.answerDraft || '').replace(/\n/g, '<br>') + '</div>' +
      (r.understanding ? renderUnderstanding(r.understanding) : '') +
      (r.discovery ? renderDiscovery(r.discovery) : '') +
      (catHtml ? '<h3>' + esc(t('categoriesSeparated')) + '</h3>' + catHtml : '') +
      (quranHtml ? '<h3>' + esc(t('quranVersesRetrieved')) + '</h3><div class="mf-quran-citations">' + quranHtml + '</div>' : '') +
      (tafsirHtml ? '<h3>نقول من كتب التفسير المسترجعة</h3><div class="mf-tafsir-evidence">' + tafsirHtml + '</div>' : '') + tafsirWarningHtml +
      ((r.specialistEvidence || []).length ? '<h3>مصادر باحثي الويب والحديث (مسترجعة لا مُصدّقة)</h3><ul class="mf-cites">' + r.specialistEvidence.map(function(e){return '<li><strong>'+esc(e.file||e.title||'مصدر خارجي')+'</strong>'+(e.url?' · <a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">فتح المصدر الأصلي</a>':'')+'<small>'+esc(e.snippet||e.text||'')+'</small>'+(e.narrator?'<small>الراوي: '+esc(e.narrator)+'</small>':'')+(e.grader?'<small>المحدّث: '+esc(e.grader)+'</small>':'')+(e.grade?'<small>الحكم المنقول: '+esc(e.grade)+' — يحتاج مراجعة سياقه ومصدره</small>':'')+(e.takhrij?'<small>التخريج: '+esc(e.takhrij)+'</small>':'')+'</li>';}).join('')+'</ul>' : '') +
      ((r.specialistWarnings || []).length ? '<p class="mf-note">تعذر بعض استرجاع المصادر: ' + esc(r.specialistWarnings.join('؛ ')) + '</p>' : '') +
      (r.memoryStatus ? '<p class="mf-note">ذاكرة البحث: ' + (r.memoryStatus.saved ? 'حُفظت في قاعدة المشروع' : 'تعذر الحفظ') + (r.memoryStatus.workspaceSynced ? ' وتمت مزامنتها إلى '+esc(r.memoryStatus.path) : '؛ لم تتم مزامنتها إلى مجلد مساحة العمل بعد') + (r.memoryStatus.error ? ' — '+esc(r.memoryStatus.error) : '') + '</p>' : '') +
      (r.memoryWarning ? '<p class="mf-note">' + esc(r.memoryWarning) + '</p>' : '') +
      (r.modelAnalysis && r.modelAnalysis.status === 'validated' && r.modelAnalysis.displayable === true ? '<div class="mf-model-analysis"><h4>' + esc(t('modelAnalysisHeading')) + '</h4><p>' + esc(r.modelAnalysis.text) + '</p></div>' : (r.modelAnalysis ? '<p class="mf-muted">' + esc(t('modelAnalysisBlocked')) + '</p>' : '')) +
      (r.missing && r.missing.length ? '<h4>' + esc(t('missingInfo')) + '</h4><ul>' + r.missing.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' : '') +
      (r.conflicts && r.conflicts.length ? '<h4>' + esc(t('potentialConflicts')) + '</h4><ul>' + r.conflicts.map(function (c) { return '<li>' + esc(c.note || c.claim) + '</li>'; }).join('') + '</ul>' : '') +
      '<h4>' + esc(t('sources')) + '</h4><ul class="mf-cites">' + (r.evidence || []).slice(0, 12).map(function (e) { return '<li>' + citeLine(e) + '</li>'; }).join('') + '</ul>' +
      '<div class="mf-report-actions"><button class="mf-btn primary" id="genReport">' + esc(t('generateReport')) + '</button></div>' +
      '</section>';
  }
  function cites(citations) { if (!citations || !citations.length) return ''; return '<span class="mf-citelist">[' + citations.map(function (c) { return esc((c.file || t('sourceFallback')) + (c.page != null ? ' ' + t('pageShort') + c.page : (c.section ? ' ' + c.section : ''))); }).join('؛ ') + ']</span>'; }
  function citeLine(e) { return '<strong>' + esc(e.file || t('sourceFallback')) + '</strong>' + (e.page != null ? ' — ' + esc(t('page')) + ' ' + e.page : '') + (e.section ? ' — ' + esc(t('section')) + ' ' + esc(e.section) : '') + (e.url ? ' · <a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">الأصل</a>' : '') + '<small>' + esc(e.snippet || '') + '</small>'; }
  function bindReportButtons(result) { var b = document.getElementById('genReport'); if (b) b.addEventListener('click', async function () { await generateReportFrom(result); }); }


  /* ---------------- QURAN CORPUS ---------------- */
  async function renderQuran(content) {
    content.innerHTML = '<h2>' + esc(t('quranTitle')) + '</h2><p class="mf-note">' + esc(t('quranWorkspaceNote')) + '</p><div id="quranWorkspace"><p class="mf-muted">' + esc(t('quranLoading')) + '</p></div>';
    var corpus = null;
    try { corpus = await Quran.load({ store: state.store }); }
    catch (e) {
      document.getElementById('quranWorkspace').innerHTML = '<p class="mf-error">' + esc(t('quranLoadError')) + esc(e.message) + '</p>';
    }
    if (!corpus) {
      document.getElementById('quranWorkspace').innerHTML =
        '<div class="mf-card"><h3>' + esc(t('quranImportTitle')) + '</h3>' +
        '<p>' + esc(t('quranImportDesc')) + '</p>' +
        '<p class="mf-muted">' + esc(t('quranImportNote')) + '</p>' +
        '<label class="mf-btn mf-quran-import">' + esc(t('quranChooseFileBtn')) + ' <input id="quranImportFile" type="file" accept=".html,.htm,text/html" /></label>' +
        '<div id="quranImportStatus" class="mf-muted" aria-live="polite"></div></div>';
      var importInput = document.getElementById('quranImportFile');
      if (importInput) importInput.addEventListener('change', async function () {
        var file = importInput.files && importInput.files[0]; if (!file) return;
        var status = document.getElementById('quranImportStatus');
        if (status) status.textContent = t('quranImporting');
        importInput.disabled = true;
        try {
          corpus = await Quran.importHtml(file, state.store);
          toast(t('quranImportSuccessPrefix') + corpus.surah_count + t('quranSurahsCount') + t('quranAnd') + corpus.ayah_count + t('quranAyahsCount') + t('quranImportLocalSuffix'));
          await renderQuran(content);
        } catch (e) {
          if (status) status.textContent = t('quranImportFailed') + e.message;
          importInput.disabled = false;
        }
      });
      return;
    }

    var options = corpus.surahs.map(function (s) {
      return '<option value="' + s.number + '">' + s.number + ' — ' + esc(s.name) + ' (' + s.ayah_count + ')</option>';
    }).join('');
    var hashLabel = corpus.source && corpus.source.sha256 ? ' · SHA-256: ' + corpus.source.sha256 : '';
    document.getElementById('quranWorkspace').innerHTML =
      '<div class="mf-card"><div class="mf-quran-stats"><strong>' + corpus.surah_count + esc(t('quranSurahsCount')) + '</strong><strong>' + corpus.ayah_count + esc(t('quranAyahsCount')) + '</strong></div>' +
      '<p class="mf-muted">' + esc(t('quranSourceLabel')) + esc(corpus.source && corpus.source.file_name || t('quranLocalFile')) + esc(hashLabel) + '</p>' +
      '<p class="mf-muted">' + esc(t('quranProvenanceLabel')) + esc(corpus.source && corpus.source.provenance || t('quranProvenanceUnknown')) + '</p>' +
      '<div class="mf-quran-controls"><label>' + esc(t('quranSurahLabel')) + '<select id="quranSurah">' + options + '</select></label>' +
      '<label>' + esc(t('quranSearchLabel')) + '<input id="quranQuery" type="search" aria-label="' + esc(t('quranSearchLabel')) + '" placeholder="' + esc(t('quranSearchPlaceholder')) + '" /></label>' +
      '<div class="mf-quran-search-actions"><button class="mf-btn primary" id="quranSearch" type="button">' + esc(t('search')) + '</button><button class="mf-btn" id="quranClearSearch" type="button">' + esc(t('clear')) + '</button></div></div>' +
      '<div id="quranSearchSummary" class="mf-quran-search-summary" aria-live="polite"></div><div id="quranSearchResults" class="mf-quran-results" aria-live="polite"></div></div>' +
      '<div class="mf-card"><h3>' + esc(t('quranCloudTitle')) + '</h3>' +
      '<p class="mf-muted">' + esc(t('quranCloudDesc')) + '</p>' +
      '<label class="mf-btn mf-quran-import">' + esc(t('quranCloudChooseBtn')) + ' <input id="quranCloudFile" type="file" accept=".html,.htm,text/html" /></label>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" id="quranCloudUpload" type="button">' + esc(t('quranCloudUploadBtn')) + '</button><button class="mf-btn" id="quranCloudSignIn" type="button">' + esc(t('quranCloudSignInBtn')) + '</button></div>' +
      '<div id="quranCloudStatus" class="mf-muted" aria-live="polite"></div></div>' +
      '<div id="quranSurahView"></div>' +
      '<div class="mf-row-actions"><button class="mf-btn" id="quranReimport" type="button">' + esc(t('quranReimportBtn')) + '</button></div>' +
      '<input id="quranReimportFile" type="file" accept=".html,.htm,text/html" hidden />';

    var cloudUploadButton = document.getElementById('quranCloudUpload');
    var cloudSignInButton = document.getElementById('quranCloudSignIn');
    var cloudStatus = document.getElementById('quranCloudStatus');
    if (cloudSignInButton) cloudSignInButton.addEventListener('click', function () {
      if (window.MDM1Auth && window.MDM1Auth.openPanel) window.MDM1Auth.openPanel();
      else if (cloudStatus) cloudStatus.textContent = t('quranAuthUnavailable');
    });
    if (cloudUploadButton) cloudUploadButton.addEventListener('click', async function () {
      var fileInput = document.getElementById('quranCloudFile');
      var file = fileInput && fileInput.files && fileInput.files[0];
      if (!file) { if (cloudStatus) cloudStatus.textContent = t('quranChooseHtmlFirst'); return; }
      cloudUploadButton.disabled = true;
      if (cloudStatus) cloudStatus.textContent = t('quranCheckingSession');
      try {
        if (!window.MDM1Auth) throw new Error(t('quranAuthUnavailableShort'));
        await window.MDM1Auth.ready;
        var token = await window.MDM1Auth.requireGoogle();
        var authConfig = window.OFFICE_CONFIG && window.OFFICE_CONFIG.auth || {};
        if (!authConfig.supabaseUrl || !authConfig.publishableKey) throw new Error(t('quranSupabaseIncomplete'));
        var form = new FormData();
        form.append('file', file, file.name);
        var endpoint = String(authConfig.supabaseUrl).replace(/\/+$/, '') + '/functions/v1/explorer-quran-import';
        var uploadResponse = await fetch(endpoint, {
          method: 'POST',
          headers: { apikey: authConfig.publishableKey, Authorization: 'Bearer ' + token },
          body: form
        });
        var payload = {};
        try { payload = await uploadResponse.json(); } catch (e) {}
        if (!uploadResponse.ok || payload.ok !== true) throw new Error(payload.error || (t('quranUploadFailed') + ' (HTTP ' + uploadResponse.status + ').'));
        if (cloudStatus) cloudStatus.textContent = payload.status === 'already_imported'
          ? t('quranAlreadyImported') + payload.corpus_id
          : t('quranServerImported') + payload.corpus_id + ' · SHA-256: ' + payload.source_sha256;
        toast(t('quranServerVerifiedToast'));
      } catch (error) {
        if (cloudStatus) cloudStatus.textContent = error && error.code === 'GOOGLE_REQUIRED'
          ? t('quranGoogleRequired')
          : t('quranUploadErrorPrefix') + (error && error.message || t('unknownError'));
      } finally {
        cloudUploadButton.disabled = false;
      }
    });

    function showSurah(number, focusAyah) {
      var surah = Quran.getSurah(corpus, number); if (!surah) return;
      var html = '<section class="mf-card mf-quran-surah"><h3>' + esc(surah.name) + '</h3><p class="mf-muted">' + esc(t('quranSurahNumberPrefix')) + surah.number + ' · ' + surah.ayah_count + esc(t('quranAyahsCount')) + '</p>';
      if (surah.basmala_display && surah.basmala_text) html += '<p class="mf-quran-basmala">' + esc(surah.basmala_text) + '</p>';
      html += '<div class="mf-quran-ayah-list">' + surah.ayahs.map(function (ayah) {
        return '<div class="mf-quran-ayah" id="quran-ayah-' + surah.number + '-' + ayah.number + '"><span class="mf-quran-number">' + ayah.number + '</span><span class="mf-quran-ayah-text">' + esc(ayah.text) + '</span><button type="button" class="mf-btn mf-quran-copy" data-copy-ayah="' + ayah.number + '" title="' + esc(t('copyAyah')) + '">⧉ ' + esc(t('copy')) + '</button></div>';
      }).join('') + '</div></section>';
      var view = document.getElementById('quranSurahView'); if (view) view.innerHTML = html;
      if (view) Array.prototype.forEach.call(view.querySelectorAll('[data-copy-ayah]'), function (button) {
        button.addEventListener('click', function () { var number = Number(button.getAttribute('data-copy-ayah')); var ayah = surah.ayahs.filter(function (x) { return x.number === number; })[0]; if (ayah) copyText(surah.name + ' — ' + t('ayahLabel') + ' ' + number + ': ' + ayah.text, t('ayahCopied')); });
      });
      if (focusAyah) {
        var target = document.getElementById('quran-ayah-' + surah.number + '-' + focusAyah);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    function runSearch() {
      var query = document.getElementById('quranQuery').value.trim();
      var box = document.getElementById('quranSearchResults');
      var summary = document.getElementById('quranSearchSummary');
      if (!query) { box.innerHTML = '<p class="mf-muted">' + esc(t('quranEnterQuery')) + '</p>'; if (summary) summary.textContent = ''; return; }
      var results = Quran.search(corpus, query, 40);
      if (summary) summary.textContent = results.length ? t('searchResultsCount') + ': ' + results.length : t('quranNoMatches');
      var mark = function (text) { var safe = esc(text); query.trim().split(/\s+/).filter(Boolean).slice(0, 8).forEach(function (term) { safe = safe.replace(new RegExp('(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>'); }); return safe; };
      box.innerHTML = results.length ? results.map(function (r) {
        return '<div class="mf-quran-result"><button type="button" class="mf-quran-result-main" data-quran-surah="' + r.surah_number + '" data-quran-ayah="' + r.ayah_number + '"><strong>' + esc(r.surah_name) + ' · ' + esc(t('ayahLabel')) + ' ' + r.ayah_number + '</strong><span>' + mark(r.text) + '</span><small>' + esc(r.match_type === 'phrase' ? t('matchPhrase') : r.match_type === 'all_terms' ? t('matchAllTerms') : t('matchPartial')) + '</small></button><button type="button" class="mf-btn mf-quran-copy" data-result-copy="' + r.surah_number + ':' + r.ayah_number + '">⧉ ' + esc(t('copy')) + '</button></div>';
      }).join('') : '<p class="mf-muted">' + esc(t('quranNoMatches')) + '</p>';
      Array.prototype.forEach.call(box.querySelectorAll('[data-quran-surah]'), function (button) {
        button.addEventListener('click', function () {
          var sn = Number(button.getAttribute('data-quran-surah')), an = Number(button.getAttribute('data-quran-ayah'));
          document.getElementById('quranSurah').value = String(sn); showSurah(sn, an);
        });
      });
      Array.prototype.forEach.call(box.querySelectorAll('[data-result-copy]'), function (button) { button.addEventListener('click', function () { var parts = button.getAttribute('data-result-copy').split(':'); var ayah = Quran.getAyah(corpus, Number(parts[0]), Number(parts[1])); var surah = Quran.getSurah(corpus, Number(parts[0])); if (ayah && surah) copyText(surah.name + ' — ' + t('ayahLabel') + ' ' + ayah.number + ': ' + ayah.text, t('ayahCopied')); }); });
    }
    document.getElementById('quranSurah').addEventListener('change', function () { showSurah(Number(this.value)); });
    document.getElementById('quranSearch').addEventListener('click', runSearch);
    document.getElementById('quranClearSearch').addEventListener('click', function () { document.getElementById('quranQuery').value = ''; document.getElementById('quranSearchResults').innerHTML = ''; document.getElementById('quranSearchSummary').textContent = ''; document.getElementById('quranQuery').focus(); });
    document.getElementById('quranQuery').addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
    document.getElementById('quranReimport').addEventListener('click', function () { document.getElementById('quranReimportFile').click(); });
    document.getElementById('quranReimportFile').addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0]; if (!file) return;
      try { corpus = await Quran.importHtml(file, state.store); toast(t('quranUpdatedToast')); await renderQuran(content); }
      catch (err) { toast(t('quranReplaceFailed') + err.message, 'err'); }
    });
    showSurah(1);
  }

  /* ---------------- SOURCES ---------------- */
  async function renderSources(content) {
    var docs = await state.kb.listDocs(state.project.id);
    var canPick = FS.HandleFS.supported();
    content.innerHTML =
      '<h2>' + esc(t('sourcesNav')) + '</h2>' +
      '<p class="mf-note">' + esc(t('noFabrication')) + '</p><p class="mf-note">' + esc(t('quranNote')) + '</p>' +
      '<div class="mf-card"><h3>' + esc(t('addSource')) + '</h3>' +
      '<div class="mf-row-actions"><label class="mf-btn">' + esc(t('addSource')) + '<input type="file" id="fileInput" multiple hidden /></label>' +
      '<label class="mf-btn">' + esc(t('linkFolder')) + ' (webkitdirectory)<input type="file" id="dirInput" webkitdirectory hidden /></label>' +
      (canPick ? '<button class="mf-btn primary" id="pickFolder">' + esc(t('linkFolder')) + '</button>' : '') +
      '</div><p class="mf-muted">' + esc(t('browserLimits')) + '</p>' +
      '<div class="mf-sync-row"><button class="mf-btn" id="syncNow">' + esc(t('syncNow')) + '</button><button class="mf-btn" id="reconnectFolder">' + esc(t('reconnectFolder')) + '</button><button class="mf-btn" id="unlinkFolder">' + esc(t('unlinkFolder')) + '</button><span id="syncStatus" class="mf-muted"></span></div>' +
      '<details class="mf-details"><summary>' + esc(t('secureBridge')) + '</summary>' +
      '<form id="bridgeForm" class="mf-form"><label>Bridge URL<input id="bUrl" value="http://127.0.0.1:8787" /></label><label>Token<input id="bToken" /></label><label>Root id<input id="bRoot" value="root0" /></label><button class="mf-btn" type="submit">' + esc(t('connect')) + '</button></form></details></div>' +
      '<div id="fsBrowser"></div><div id="indexProgress"></div>' +
      '<h3>' + esc(t('sourcesAdded')) + ' (' + docs.length + ')</h3><div class="mf-sources">' +
      docs.map(function (d) { return '<div class="mf-source"><div><strong>' + esc(d.name) + '</strong><small>' + esc(d.format) + ' · ' + d.chunkCount + ' ' + esc(t('chunkUnit')) + ' · ' + esc(d.status) + (d.quran ? ' · ⭐ ' + esc(t('quranTag')) : '') + '</small>' + (d.error ? '<small class="mf-error">' + esc(d.error) + '</small>' : '') + '</div><div class="mf-row-actions">' + (d.quran ? '' : '<button class="mf-btn" data-quran="' + esc(d.id) + '">' + esc(t('chooseQuranFile')) + '</button>') + '<button class="mf-btn danger" data-remove-doc="' + esc(d.id) + '">' + esc(t('delete')) + '</button></div></div>'; }).join('') + '</div>' +
      '<div class="mf-card"><h3>' + esc(t('searchKb')) + '</h3><form id="kbSearch"><input id="kbQ" placeholder="' + esc(t('searchKb')) + '" /><select id="kbMode"><option value="hybrid">' + esc(t('hybrid')) + '</option><option value="keyword">' + esc(t('keyword')) + '</option><option value="semantic">' + esc(t('semantic')) + '</option></select><button class="mf-btn" type="submit">' + esc(t('search')) + '</button></form><div id="kbResults"></div><p class="mf-muted">' + esc(t('embedderNote')) + '</p></div>';

    // file input (fallback upload)
    document.getElementById('fileInput').addEventListener('change', async function (e) { await ingestFiles(Array.prototype.slice.call(e.target.files)); });
    document.getElementById('dirInput').addEventListener('change', async function (e) { await ingestFiles(Array.prototype.slice.call(e.target.files)); });
    if (canPick) document.getElementById('pickFolder').addEventListener('click', async function () {
      try { state.fs = await FS.HandleFS.pick({ mode: 'readwrite' }); var ok = await state.fs.ensurePermission('readwrite'); if (!ok) { toast(t('failed'), 'err'); return; } await state.projects.update(state.project.id, { workspace: { type: 'local', localPath: state.fs.name } }); if (Handles) await Handles.saveHandle(state.store, state.project.id, state.fs.handle); state.linked = true; if (state.memory) await state.memory.syncToWorkspace(state.project.id,state.fs); await browse(''); toast(t('done')); startAutoSync(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); }
    });
    var bf = document.getElementById('bridgeForm'); bf.addEventListener('submit', async function (e) { e.preventDefault(); try { var B = FS.BridgeFS; var base = document.getElementById('bUrl').value; var token = document.getElementById('bToken').value; var rootId = document.getElementById('bRoot').value; state.fs = new B(base, token, rootId); var r = await state.fs.list(''); await state.projects.update(state.project.id, { workspace: { type: 'local', bridgeRoot: rootId } }); if (Handles) { await Handles.saveBridgeLink(state.store, state.project.id, { baseUrl: base, rootId: rootId, readonly: false }); if (Secrets) await Secrets.setSecret('bridgeToken:' + state.project.id, token, { sessionOnly: false }); } state.linked = true; if (state.memory) await state.memory.syncToWorkspace(state.project.id,state.fs); document.getElementById('fsBrowser').innerHTML = renderFsList(r, ''); bindFs(); toast(t('done')); startAutoSync(); } catch (e) { toast(e.message, 'err'); } });

    var sn = document.getElementById('syncNow'); if (sn) sn.addEventListener('click', manualSync);
    var rf = document.getElementById('reconnectFolder'); if (rf) rf.addEventListener('click', reconnectFolder);
    var uf = document.getElementById('unlinkFolder'); if (uf) uf.addEventListener('click', unlinkFolder);
    Array.prototype.forEach.call(document.querySelectorAll('[data-remove-doc]'), function (b) { b.addEventListener('click', async function () { if (!window.confirm(t('confirmDeleteFile'))) return; await state.kb.removeDocument(state.project.id, b.getAttribute('data-remove-doc')); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-quran]'), function (b) { b.addEventListener('click', async function () { await state.projects.update(state.project.id, { quranReference: { file: b.getAttribute('data-quran') } }); toast(t('done')); render(); }); });
    document.getElementById('kbSearch').addEventListener('submit', async function (e) { e.preventDefault(); var q = document.getElementById('kbQ').value; var mode = document.getElementById('kbMode').value; var hits = await state.kb.search(state.project.id, q, { mode: mode, k: 8 }); document.getElementById('kbResults').innerHTML = hits.map(function (h) { return '<div class="mf-hit"><strong>' + esc(h.file) + '</strong>' + (h.page != null ? ' ص' + h.page : '') + (h.section ? ' · ' + esc(h.section) : '') + '<p>' + esc(h.snippet) + '</p></div>'; }).join('') || '<p class="mf-muted">—</p>'; });

    if (!state.fs) await restoreWorkspace();
    if (state.fs) await browse('');
  }

  async function browse(rel) {
    var box = document.getElementById('fsBrowser'); if (!box || !state.fs) return;
    state.cwd = rel || '';
    try { var entries = await state.fs.list(rel); box.innerHTML = '<h4>' + esc(rel || '/') + '</h4>' + renderFsList(entries, rel); bindFs(); } catch (e) { box.innerHTML = '<p class="mf-error">' + esc(e.message) + '</p>'; }
  }
  function renderFsList(entries, rel) {
    return '<ul class="mf-fs">' + (rel ? '<li><button class="mf-btn" data-up="' + esc(parentRel(rel)) + '">⬆ ..</button></li>' : '') +
      entries.map(function (e) { return '<li class="mf-fs-' + e.kind + '">' + (e.kind === 'directory' ? '<button class="mf-link" data-dir="' + esc(e.path) + '">📁 ' + esc(e.name) + '</button>' : '<span>📄 ' + esc(e.name) + '</span>') + (e.kind !== 'directory' ? ' <button class="mf-btn" data-file="' + esc(e.path) + '">' + esc(t('index')) + '</button>' : ' <button class="mf-btn" data-dirindex="' + esc(e.path) + '">' + esc(t('index')) + '</button>') + (e.symlink ? ' <span class="mf-warn">symlink</span>' : '') + '</li>'; }).join('') + '</ul>' +
      '<div class="mf-index-actions"><button class="mf-btn primary" id="indexCurrent" title="' + esc(t('indexCurrentTitle')) + '">' + esc(t('index')) + ': ' + esc(rel || '/') + ' (' + esc(t('currentFolder')) + ')</button>' +
      '<button class="mf-btn" id="indexWhole" title="' + esc(t('indexWholeTitle')) + '">' + esc(t('index')) + ': ' + esc(t('wholeProject')) + '</button></div>';
  }
  function bindFs() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-dir]'), function (b) { b.addEventListener('click', function () { browse(b.getAttribute('data-dir')); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-up]'), function (b) { b.addEventListener('click', function () { browse(b.getAttribute('data-up')); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-file]'), function (b) { b.addEventListener('click', async function () { await indexOneFromFs(b.getAttribute('data-file')); }); });
    var ic = document.getElementById('indexCurrent'); if (ic) ic.addEventListener('click', async function () { await indexFolder(state.cwd || '', 'current'); });
    var iw = document.getElementById('indexWhole'); if (iw) iw.addEventListener('click', async function () { await indexFolder('', 'whole'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-dirindex]'), function (b) { b.addEventListener('click', async function () { await indexFolder(b.getAttribute('data-dirindex')); }); });
  }
  function parentRel(rel) { var i = String(rel).lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); }

  async function ingestFiles(files) {
    var prog = document.getElementById('indexProgress');
    for (var i = 0; i < files.length; i++) { var f = files[i]; var bytes = new Uint8Array(await f.arrayBuffer()); var rel = f.webkitRelativePath || f.name; try { await state.kb.indexDocument(state.project.id, { name: rel, bytes: bytes, sourceKey: rel, mtime: f.lastModified }, { onProgress: function (p) { if (prog) prog.textContent = p.done + '/' + p.total; } }); } catch (e) {} await state.kb.store; }
    await state.projects.addLog(state.project.id, 'sources.index', { count: files.length }); render();
  }

  async function indexOneFromFs(rel) { try { var bytes = await state.fs.readBytes(rel); await state.kb.indexDocument(state.project.id, { name: baseName(rel), bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), sourceKey: rel, path: rel }); toast(t('done')); render(); } catch (e) { toast(e.message, 'err'); } }

  function startAutoSync() { if (!state.fs || !state.project || !AutoSync) return; stopAutoSync(); state.autoSync = AutoSync.create(state.fs, state.kb, state.project.id, { rel: '', onState: function () { updateSyncStatus(); }, onSync: function () { updateSyncStatus(); } }).start(); updateSyncStatus(); }
  function stopAutoSync() { if (state.autoSync) { try { state.autoSync.stop(); } catch (e) {} state.autoSync = null; } updateSyncStatus(); }
  function updateSyncStatus() { var el = document.getElementById('syncStatus'); if (!el) return; var s = state.autoSync ? state.autoSync.getState() : { status: 'stopped', mode: '' }; el.textContent = s.status === 'stopped' ? '' : (s.mode + ' · ' + s.status + (s.lastError ? ' · ' + s.lastError : '')); }
  function manualSync() { if (state.autoSync) state.autoSync.syncNow(); else if (state.fs) scanIndex(''); }

  /* Phase 3: restore a previously linked local folder (handle persisted in IndexedDB; permission re-checked; data kept). */
  async function restoreWorkspace() {
    if (!state.project || !Handles) return;
    if (FS.HandleFS.supported()) {
      var r = await Handles.ensureRestored(state.store, state.project.id, 'readwrite', false);
      if (r && r.handle && Handles.isGranted(r.permission)) { state.fs = new FS.HandleFS(r.handle, {}); state.linked = true; return; }
      state.linked = false; state.pendingHandle = r && r.handle ? r.handle : null; return;   // not shown connected
    }
    // secure bridge restore (token entered fresh / from encrypted secrets; never a broad disk grant)
    var link = await Handles.getBridgeLink(state.store, state.project.id);
    if (link && link.baseUrl) { state.pendingBridge = link; }
  }
  /* explicit reconnect (user gesture) re-requests permission; never broadens scope */
  async function reconnectFolder() {
    if (!state.project) return;
    // secure bridge restore: re-establish with fresh/securely-stored token; no broad disk grant; data kept
    if (state.pendingBridge && state.pendingBridge.baseUrl) { try { var token = Secrets ? await Secrets.getSecret('bridgeToken:' + state.project.id) : ''; var bfs = new FS.BridgeFS(state.pendingBridge.baseUrl, token || '', state.pendingBridge.rootId, { readonly: state.pendingBridge.readonly }); await bfs.list(''); state.fs = bfs; state.linked = true; state.pendingBridge = null; startAutoSync(); render(); return; } catch (e) { toast(t('failed') + ': ' + e.message, 'err'); return; } }
    if (state.pendingHandle) { var perm = await Handles.requestPermission(state.pendingHandle, 'readwrite'); if (Handles.isGranted(perm)) { state.fs = new FS.HandleFS(state.pendingHandle, {}); state.linked = true; await Handles.saveHandle(state.store, state.project.id, state.pendingHandle); if (state.memory) await state.memory.syncToWorkspace(state.project.id,state.fs); state.pendingHandle = null; startAutoSync(); render(); return; } toast(t('failed') + ': ' + perm, 'err'); return; }
    // re-pick folder
    if (FS.HandleFS.supported()) { try { var hfs = await FS.HandleFS.pick({ mode: 'readwrite' }); if (await hfs.ensurePermission('readwrite')) { state.fs = hfs; state.linked = true; await Handles.saveHandle(state.store, state.project.id, hfs.handle); await state.projects.update(state.project.id, { workspace: { type: 'local', localPath: hfs.name } }); if (state.memory) await state.memory.syncToWorkspace(state.project.id,state.fs); startAutoSync(); render(); } } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); } return; }
    toast(t('failed'), 'err');
  }
  async function unlinkFolder() { stopAutoSync(); if (state.project && Handles) { await Handles.clearHandle(state.store, state.project.id); await Handles.clearBridgeLink(state.store, state.project.id); } state.fs = null; state.linked = false; state.pendingHandle = null; render(); /* index + conversations + results kept */ }

  /* FIX: single centralized, SAFE scan (no data loss on partial error). scanIndex delegates to KB.scanFolder. */
  async function indexFolder(rel, scopeLabel) { var res = await scanIndex(rel); render(); return res; }
  async function scanIndex(rel) {
    var prog = document.getElementById('indexProgress'); var folder = (rel == null ? '' : rel);
    if (!state.fs) { if (prog) prog.textContent = t('failed'); return { ok: false, error: 'no-fs' }; }
    var result = await state.kb.scanFolder(state.fs, state.project.id, folder, { onProgress: function (p) { if (prog) prog.textContent = t('working') + ' ' + p.processed + ' (+' + p.changed + ', ~' + p.failed + ')'; } });
    await state.projects.addLog(state.project.id, 'sources.indexFolder', { folder: folder, ok: result.ok, changed: result.changed, removed: result.removed, processed: result.processed, failed: result.failed.length, errors: result.errors.length });
    if (prog) prog.innerHTML = scanSummary(result);
    if (!result.ok && result.failed && result.failed.length) toast(t('failed') + ': ' + result.failed.length + ' — ' + esc(result.failed[0].message), 'err');
    return result;
  }
  function scanSummary(r) { return esc(t('scanScope') + (r.rel || '/')) + ' · ' + esc(t('scanProcessed')) + ' ' + r.processed + ' · ' + esc(t('scanChanged')) + ' ' + r.changed + ' · ' + esc(t('scanUnchanged')) + ' ' + r.unchanged + ' · ' + esc(t('scanIgnored')) + ' ' + r.ignored + ' · ' + esc(t('scanFailed')) + ' ' + r.failed.length + ' · ' + esc(t('scanRemoved')) + ' ' + r.removed + ' · ' + esc(r.ok ? t('scanOk') : t('scanPartial')); }
  function baseName(p) { var i = String(p).lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
  function extOf(n) { var m = String(n).toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }

  /* ---------------- TEAM ---------------- */
  async function renderTeam(content) {
    var team = await state.team.ensureSeed(state.project.id);
    var suggested = Team.SUGGESTED_ROLES;
    var presetOptions = '<option value="">' + esc(t('useProjectProvider')) + '</option>' + Providers.PROVIDER_PRESETS.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label) + '</option>'; }).join('');
    content.innerHTML = '<div class="mf-team-heading"><h2>' + esc(t('team')) + '</h2><span class="mf-badge mf-team-count" role="status" aria-label="' + esc(t('team')) + ': ' + team.length + '">' + team.length + ' 🧑‍🔬</span></div><p class="mf-muted">' + esc(t('teamDesc')) + '</p>' +
      '<div class="mf-team">' + team.map(function (a) {
        var selected = a.provider && a.provider.presetId ? a.provider.presetId : '';
        var agentModel = a.model || (a.provider && a.provider.model) || '';
        return '<div class="mf-agent" data-agent-card="' + esc(a.id) + '"><div class="mf-agent-main"><strong>' + esc((a.icon || '🧑‍🔬') + ' ' + a.name) + '</strong><small>' + esc(a.specialty) + '</small><small class="mf-muted">' + esc((a.roleKey || '')) + (a.independent ? ' · ' + esc(t('independentReviewerBadge')) : '') + '</small><small>' + esc(t('toolsLabel')) + esc((a.tools || []).join('، ')) + '</small><small>' + esc(t('permissionsLabel')) + esc(t('permRead')) + '=' + !!a.permissions.read + ' ' + esc(t('permWrite')) + '=' + !!a.permissions.write + ' ' + esc(t('permExternalSend')) + '=' + !!a.permissions.externalSend + '</small></div>' +
        '<div class="mf-agent-controls"><label>' + esc(t('agentProviderLabel')) + '<select data-agent-provider="' + esc(a.id) + '">' + presetOptions.replace('value="' + esc(selected) + '"', 'value="' + esc(selected) + '" selected') + '</select></label><label>' + esc(t('agentModelLabel')) + '<input data-agent-model="' + esc(a.id) + '" value="' + esc(agentModel) + '" placeholder="' + esc(t('providerModelLabel')) + '" /></label><label class="mf-check"><input type="checkbox" data-agent-consent="' + esc(a.id) + '"' + ((a.provider && a.provider.consentSendData) ? ' checked' : '') + ' /> ' + esc(t('agentExternalConsent')) + '</label><button class="mf-btn" type="button" data-save-agent="' + esc(a.id) + '">' + esc(t('saveAgentModel')) + '</button></div>' +
        '<button class="mf-btn danger" type="button" data-rm-agent="' + esc(a.id) + '">' + esc(t('delete')) + '</button></div>'; }).join('') + '</div>' +
      '<form class="mf-form" id="addAgent"><h3>' + esc(t('addResearcher')) + '</h3><label>' + esc(t('nameLabel')) + '<input id="aName" required /></label><label>' + esc(t('specialtyLabel')) + '<input id="aSpec" /></label><label>' + esc(t('skillsLabel')) + '<input id="aSkills" /></label><label>' + esc(t('accessibleSourcesLabel')) + '<input id="aSources" value="project-kb" /></label><label class="mf-check"><input type="checkbox" id="aIndep" /> ' + esc(t('independentReviewerBadge')) + '</label><button class="mf-btn primary" type="submit">' + esc(t('addBtn')) + '</button></form>' +
      '<details class="mf-details"><summary>' + esc(t('suggestedRoles')) + '</summary><ul>' + suggested.map(function (x) { return '<li>' + esc(x.name) + ' — ' + esc(x.specialty) + '</li>'; }).join('') + '</ul></details>';
    document.getElementById('addAgent').addEventListener('submit', async function (e) { e.preventDefault(); await state.team.add(state.project.id, { name: document.getElementById('aName').value, specialty: document.getElementById('aSpec').value, skills: split(document.getElementById('aSkills').value), accessibleSources: split(document.getElementById('aSources').value), independent: document.getElementById('aIndep').checked }); render(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-save-agent]'), function (b) { b.addEventListener('click', async function () { var id = b.getAttribute('data-save-agent'); var presetId = document.querySelector('[data-agent-provider="' + id + '"]').value; var model = document.querySelector('[data-agent-model="' + id + '"]').value.trim(); var consent = document.querySelector('[data-agent-consent="' + id + '"]').checked; var preset = Providers.getPreset(presetId); var provider = preset ? Object.assign({}, preset, { id: Providers.providerId(presetId, state.project.id), presetId: presetId, model: model, consentSendData: consent }) : null; await state.team.update(id, { provider: provider, model: model || null }); toast(t('agentModelSaved'), 'ok'); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-rm-agent]'), function (b) { b.addEventListener('click', async function () { await state.team.remove(b.getAttribute('data-rm-agent')); render(); }); });
  }
  function split(s) { return String(s || '').split(/[,،]/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /* ---------------- TASKS ---------------- */
  async function renderTasks(content) {
    var tasks = await state.tasks.list(state.project.id);
    content.innerHTML = '<h2>' + esc(t('tasks')) + '</h2><p class="mf-muted">' + esc(t('tasksDesc')) + '</p>' +
      '<div class="mf-tasks">' + (tasks.length ? tasks.slice().reverse().map(function (x) { return '<div class="mf-task mf-' + esc(x.status) + '"><div><strong>' + esc(x.title) + '</strong><small>' + esc(x.id) + '</small><small>' + esc(t('agentLabel')) + esc(x.agent || '—') + ' · ' + esc(x.created) + '</small>' + (x.error ? '<small class="mf-error">' + esc(x.error) + '</small>' : '') + '</div><span class="mf-badge">' + esc(x.status) + '</span><small>' + esc(t('attemptsLabel')) + (x.attempts ? x.attempts.length : 0) + '</small></div>'; }).join('') : '<p class="mf-muted">—</p>') + '</div>';
  }

  /* ---------------- REPORTS ---------------- */
  async function renderReports(content) {
    var reports = await state.store.byProject('reports', state.project.id);
    content.innerHTML = '<h2>' + esc(t('reports')) + '</h2>' +
      (state.lastResearch ? '<button class="mf-btn primary" id="genReport2">' + esc(t('generateReport')) + '</button>' : '<p class="mf-muted">' + esc(t('runResearchFirst')) + '</p>') +
      '<h3>' + esc(t('recentReports')) + '</h3><div class="mf-reports">' + (reports.length ? reports.slice().reverse().map(function (r) { return '<div class="mf-report"><strong>' + esc(r.title) + '</strong><small>' + esc(r.created) + ' · ' + esc(r.verified ? t('verified') : t('notVerified')) + '</small>' + reportActions(r.id) + '</div>'; }).join('') : '<p class="mf-muted">—</p>') + '</div>';
    var g = document.getElementById('genReport2'); if (g) g.addEventListener('click', async function () { await generateReportFrom(state.lastResearch); });
    bindExports(reports);
  }
  function reportActions(id) { return '<div class="mf-row-actions">' + ['md', 'txt', 'pdf', 'docx'].map(function (f) { return '<button class="mf-btn" data-export="' + f + '" data-rid="' + esc(id) + '">' + esc(f.toUpperCase()) + '</button>'; }).join('') + (state.fs ? '<button class="mf-btn" data-savelocal="' + esc(id) + '">' + esc(t('saveLocal')) + '</button>' : '') + '</div>'; }
  function bindExports(reports) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-export]'), function (b) { b.addEventListener('click', async function () { var r = reports.filter(function (x) { return x.id === b.getAttribute('data-rid'); })[0]; if (!r) return; var fmt = b.getAttribute('data-export'); try { if (fmt === 'pdf') await ensurePdfFont(); var out = await Report.exportReport(r, fmt, { fontTtf: window.MufassirFontTtf }); download(out); } catch (e) { toast(e.message, 'err'); } }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-savelocal]'), function (b) { b.addEventListener('click', async function () { var r = reports.filter(function (x) { return x.id === b.getAttribute('data-savelocal'); })[0]; if (!r || !state.fs) return; try { var res = await Report.saveLocal(state.fs, r, 'md', { fontTtf: window.MufassirFontTtf, confirm: true }); toast(t('done') + ' ' + res.savedPath); } catch (e) { toast(e.message, 'err'); } }); });
  }

  async function generateReportFrom(result) {
    if (!result) { toast('—'); return; }
    var report = Report.buildReport(result, { quranVerses: result.quranVerses || [] }); await state.store.put('reports', Object.assign({ id: report.id }, report, { projectId: state.project.id })); await state.projects.addLog(state.project.id, 'report.created', { id: report.id });
    // also save markdown into project workspace Reports if local fs available
    if (state.fs) { try { await Report.saveLocal(state.fs, report, 'md', { confirm: true }); } catch (e) {} }
    state.section = 'reports'; render();
  }

  function download(out) { var blob = out.text ? new Blob([out.data], { type: out.mime }) : new Blob([out.data], { type: out.mime }); var url = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = url; a.download = out.filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); }

  /* ---------------- CONNECTORS ---------------- */
  async function renderConnectors(content) {
    var list = state.connectors.list(); var tools = state.connectors.tools(); var principles = state.connectors.principles();
    content.innerHTML = '<h2>' + esc(t('connectors')) + '</h2>' +
      '<p class="mf-muted">' + esc(t('connectorsDesc')) + '</p>' +
      '<ul class="mf-principles">' + principles.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
      '<div class="mf-connectors">' + list.map(function (c) { var healthLabel=c.health?(c.health.ok?'اختبار الاتصال: ناجح':'اختبار الاتصال: فاشل'):'لم يُختبر الاتصال'; return '<div class="mf-connector"><div><strong>' + esc((c.icon || '🔌') + ' ' + c.name) + '</strong><small>' + esc(c.category || '') + ' · ' + esc(c.status) + ' · ' + esc(c.risk || '') + '</small><small class="mf-muted">' + esc(healthLabel) + (c.health&&c.health.latencyMs!=null?' · '+esc(c.health.latencyMs)+' ms':'') + (c.health&&!c.health.ok?' · '+esc(c.health.error||''):'') + '</small></div><div><label class="mf-check"><input type="checkbox" data-conn="' + esc(c.id) + '"' + (c.enabled ? ' checked' : '') + ' /> ' + esc(t('enabledLabel')) + '</label>' + (c.settingsSection?'<button class="mf-btn" type="button" data-config-conn="'+esc(c.id)+'">إعداد واختبار</button>':'') + '</div></div>'; }).join('') + '</div>' +
      (tools.length ? '<h3>' + esc(t('toolsHeading')) + '</h3><div class="mf-tools">' + tools.map(function (x) { return '<div class="mf-tool"><strong>' + esc(x.name || x.id) + '</strong><small>' + esc(x.description || '') + '</small><small class="mf-muted">' + esc((x.permissions || []).join('، ')) + '</small></div>'; }).join('') + '</div>' : '');
    Array.prototype.forEach.call(document.querySelectorAll('[data-conn]'), function (b) { b.addEventListener('change', async function () { var id = b.getAttribute('data-conn'), connector=list.filter(function(x){return x.id===id;})[0]; if(b.checked&&connector&&connector.requiresConnectionTest&&!(connector.health&&connector.health.ok)){b.checked=false;toast('لا يمكن تفعيل الموصل قبل نجاح اختبار الاتصال من الإعدادات.','err');state.section='settings';render();return;} try{state.connectors.setEnabled(id, b.checked); await state.store.put('kv', { id: 'mufassir.connectors', value: state.connectors.exportState() });}catch(error){b.checked=false;toast(error.message||String(error),'err');state.section='settings';render();} }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-config-conn]'),function(b){b.addEventListener('click',function(){state.section='settings';render();});});
  }

  /* ---------------- PULL REQUEST MONITOR ---------------- */
  async function renderPullRequests(content) {
    if (window.__mufassirPrTimer) { clearInterval(window.__mufassirPrTimer); window.__mufassirPrTimer = null; }
    content.innerHTML = '<div class="mf-section-head"><div><h2>' + esc(t('pullRequests')) + '</h2><p class="mf-muted">' + esc(t('pullRequestsDesc')) + '</p></div><button class="mf-btn primary" id="refreshPullRequests" type="button">' + esc(t('refreshPullRequests')) + '</button></div><div id="pullRequestStatus" class="mf-pr-status" role="status" aria-live="polite">' + esc(t('testingConnection')) + '</div><div id="pullRequestList" class="mf-pr-list"></div><section class="mf-card mf-api-audit"><h3>' + esc(t('apiAuditTitle')) + '</h3><p>' + esc(t('apiAuditNoIntegration')) + '</p><p class="mf-muted">' + esc(t('apiAuditSafe')) + '</p><p class="mf-warn">' + esc(t('apiAuditWarning')) + '</p></section>';
    var status = document.getElementById('pullRequestStatus'), list = document.getElementById('pullRequestList');
    async function load() {
      var button = document.getElementById('refreshPullRequests'); if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
      try {
        var response = await fetch('https://api.github.com/repos/md1god/MDM1.org/pulls?state=open&per_page=30', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
        var remaining = response.headers.get('x-ratelimit-remaining'); if (!response.ok) throw new Error('HTTP ' + response.status + (response.status === 403 ? ' — ' + t('pullRequestsRateLimit') + (remaining || '0') : ''));
        var pulls = await response.json();
        var details = await Promise.all(pulls.map(async function (pr) {
          try { var cr = await fetch('https://api.github.com/repos/md1god/MDM1.org/commits/' + encodeURIComponent(pr.head.sha) + '/check-runs?per_page=100', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); var cj = cr.ok ? await cr.json() : { check_runs: [] }; return Object.assign({}, pr, { checks: cj.check_runs || [] }); } catch (e) { return Object.assign({}, pr, { checks: [] }); }
        }));
        list.innerHTML = details.length ? details.map(function (pr) {
          var failed = pr.checks.filter(function (c) { return ['failure','timed_out','cancelled','action_required'].indexOf(c.conclusion) !== -1; }).length;
          var pending = pr.checks.filter(function (c) { return !c.conclusion || ['queued','in_progress'].indexOf(c.status) !== -1; }).length;
          var passed = pr.checks.filter(function (c) { return ['success','skipped','neutral'].indexOf(c.conclusion) !== -1; }).length;
          var state = failed ? 'fail' : (pending ? 'pending' : (passed ? 'pass' : 'unknown'));
          var stateText = failed ? t('checksFailing') : (pending ? t('checksPending') : (passed ? t('checksPassing') : t('checksUnknown')));
          var mergeText = pr.mergeable_state === 'clean' ? t('mergeReady') : (pr.mergeable_state === 'dirty' ? t('mergeBlocked') : (pr.mergeable_state === 'unstable' ? t('checksPending') : t('mergeConflict')));
          return '<article class="mf-pr-card ' + state + '"><div class="mf-pr-main"><div class="mf-pr-title"><span class="mf-pr-number">#' + pr.number + '</span><strong>' + esc(pr.title) + '</strong></div><small>' + esc(pr.head.ref) + ' → ' + esc(pr.base.ref) + '</small><div class="mf-pr-chips"><span class="mf-badge ' + state + '">' + esc(stateText) + '</span><span class="mf-badge">' + esc(mergeText) + '</span><span class="mf-badge">' + pr.checks.length + ' checks</span></div></div><a class="mf-btn" href="' + esc(pr.html_url) + '" target="_blank" rel="noopener noreferrer">' + esc(t('openOnGitHub')) + '</a></article>'; }).join('') : '<div class="mf-empty">' + esc(t('noOpenPullRequests')) + '</div>';
        status.textContent = t('lastUpdated') + ': ' + new Date().toLocaleTimeString() + (remaining ? ' · ' + t('pullRequestsRateLimit') + remaining : '');
      } catch (error) { status.textContent = t('pullRequestsApiError') + (error.message || String(error)); list.innerHTML = '<div class="mf-card mf-error" role="alert">' + esc(status.textContent) + '</div>'; }
      finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); } }
    }
    document.getElementById('refreshPullRequests').addEventListener('click', load); await load(); window.__mufassirPrTimer = setInterval(load, 60000);
  }

  /* ---------------- PULL REQUEST MONITOR ---------------- */
  async function renderPullRequests(content) {
    if (window.__mufassirPrTimer) { clearInterval(window.__mufassirPrTimer); window.__mufassirPrTimer = null; }
    content.innerHTML = '<div class="mf-section-head"><div><h2>' + esc(t('pullRequests')) + '</h2><p class="mf-muted">' + esc(t('pullRequestsDesc')) + '</p></div><button class="mf-btn primary" id="refreshPullRequests" type="button">' + esc(t('refreshPullRequests')) + '</button></div><div id="pullRequestStatus" class="mf-pr-status" role="status" aria-live="polite">' + esc(t('testingConnection')) + '</div><div id="pullRequestList" class="mf-pr-list"></div><section class="mf-card mf-api-audit"><h3>' + esc(t('apiAuditTitle')) + '</h3><p>' + esc(t('apiAuditNoIntegration')) + '</p><p class="mf-muted">' + esc(t('apiAuditSafe')) + '</p><p class="mf-warn">' + esc(t('apiAuditWarning')) + '</p></section>';
    var status = document.getElementById('pullRequestStatus'), list = document.getElementById('pullRequestList');
    async function load() {
      var button = document.getElementById('refreshPullRequests'); if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
      try {
        var response = await fetch('https://api.github.com/repos/md1god/MDM1.org/pulls?state=open&per_page=30', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
        var remaining = response.headers.get('x-ratelimit-remaining'); if (!response.ok) throw new Error('HTTP ' + response.status + (response.status === 403 ? ' — ' + t('pullRequestsRateLimit') + (remaining || '0') : ''));
        var pulls = await response.json();
        var details = await Promise.all(pulls.map(async function (pr) {
          try { var cr = await fetch('https://api.github.com/repos/md1god/MDM1.org/commits/' + encodeURIComponent(pr.head.sha) + '/check-runs?per_page=100', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); var cj = cr.ok ? await cr.json() : { check_runs: [] }; return Object.assign({}, pr, { checks: cj.check_runs || [] }); } catch (e) { return Object.assign({}, pr, { checks: [] }); }
        }));
        list.innerHTML = details.length ? details.map(function (pr) {
          var failed = pr.checks.filter(function (c) { return ['failure','timed_out','cancelled','action_required'].indexOf(c.conclusion) !== -1; }).length;
          var pending = pr.checks.filter(function (c) { return !c.conclusion || ['queued','in_progress'].indexOf(c.status) !== -1; }).length;
          var passed = pr.checks.filter(function (c) { return ['success','skipped','neutral'].indexOf(c.conclusion) !== -1; }).length;
          var state = failed ? 'fail' : (pending ? 'pending' : (passed ? 'pass' : 'unknown'));
          var stateText = failed ? t('checksFailing') : (pending ? t('checksPending') : (passed ? t('checksPassing') : t('checksUnknown')));
          var mergeText = pr.mergeable_state === 'clean' ? t('mergeReady') : (pr.mergeable_state === 'dirty' ? t('mergeBlocked') : (pr.mergeable_state === 'unstable' ? t('checksPending') : t('mergeConflict')));
          return '<article class="mf-pr-card ' + state + '"><div class="mf-pr-main"><div class="mf-pr-title"><span class="mf-pr-number">#' + pr.number + '</span><strong>' + esc(pr.title) + '</strong></div><small>' + esc(pr.head.ref) + ' → ' + esc(pr.base.ref) + '</small><div class="mf-pr-chips"><span class="mf-badge ' + state + '">' + esc(stateText) + '</span><span class="mf-badge">' + esc(mergeText) + '</span><span class="mf-badge">' + pr.checks.length + ' checks</span></div></div><a class="mf-btn" href="' + esc(pr.html_url) + '" target="_blank" rel="noopener noreferrer">' + esc(t('openOnGitHub')) + '</a></article>'; }).join('') : '<div class="mf-empty">' + esc(t('noOpenPullRequests')) + '</div>';
        status.textContent = t('lastUpdated') + ': ' + new Date().toLocaleTimeString() + (remaining ? ' · ' + t('pullRequestsRateLimit') + remaining : '');
      } catch (error) { status.textContent = t('pullRequestsApiError') + (error.message || String(error)); list.innerHTML = '<div class="mf-card mf-error" role="alert">' + esc(status.textContent) + '</div>'; }
      finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); } }
    }
    document.getElementById('refreshPullRequests').addEventListener('click', load); await load(); window.__mufassirPrTimer = setInterval(load, 60000);
  }

  /* ---------------- PULL REQUEST MONITOR ---------------- */
  async function renderPullRequests(content) {
    if (window.__mufassirPrTimer) { clearInterval(window.__mufassirPrTimer); window.__mufassirPrTimer = null; }
    content.innerHTML = '<div class="mf-section-head"><div><h2>' + esc(t('pullRequests')) + '</h2><p class="mf-muted">' + esc(t('pullRequestsDesc')) + '</p></div><button class="mf-btn primary" id="refreshPullRequests" type="button">' + esc(t('refreshPullRequests')) + '</button></div><div id="pullRequestStatus" class="mf-pr-status" role="status" aria-live="polite">' + esc(t('testingConnection')) + '</div><div id="pullRequestList" class="mf-pr-list"></div><section class="mf-card mf-api-audit"><h3>' + esc(t('apiAuditTitle')) + '</h3><p>' + esc(t('apiAuditNoIntegration')) + '</p><p class="mf-muted">' + esc(t('apiAuditSafe')) + '</p><p class="mf-warn">' + esc(t('apiAuditWarning')) + '</p></section>';
    var status = document.getElementById('pullRequestStatus'), list = document.getElementById('pullRequestList');
    async function load() {
      var button = document.getElementById('refreshPullRequests'); if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
      try {
        var response = await fetch('https://api.github.com/repos/md1god/MDM1.org/pulls?state=open&per_page=30', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
        var remaining = response.headers.get('x-ratelimit-remaining'); if (!response.ok) throw new Error('HTTP ' + response.status + (response.status === 403 ? ' — ' + t('pullRequestsRateLimit') + (remaining || '0') : ''));
        var pulls = await response.json();
        var details = await Promise.all(pulls.map(async function (pr) {
          try { var cr = await fetch('https://api.github.com/repos/md1god/MDM1.org/commits/' + encodeURIComponent(pr.head.sha) + '/check-runs?per_page=100', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); var cj = cr.ok ? await cr.json() : { check_runs: [] }; return Object.assign({}, pr, { checks: cj.check_runs || [] }); } catch (e) { return Object.assign({}, pr, { checks: [] }); }
        }));
        list.innerHTML = details.length ? details.map(function (pr) {
          var failed = pr.checks.filter(function (c) { return ['failure','timed_out','cancelled','action_required'].indexOf(c.conclusion) !== -1; }).length;
          var pending = pr.checks.filter(function (c) { return !c.conclusion || ['queued','in_progress'].indexOf(c.status) !== -1; }).length;
          var passed = pr.checks.filter(function (c) { return ['success','skipped','neutral'].indexOf(c.conclusion) !== -1; }).length;
          var state = failed ? 'fail' : (pending ? 'pending' : (passed ? 'pass' : 'unknown'));
          var stateText = failed ? t('checksFailing') : (pending ? t('checksPending') : (passed ? t('checksPassing') : t('checksUnknown')));
          var mergeText = pr.mergeable_state === 'clean' ? t('mergeReady') : (pr.mergeable_state === 'dirty' ? t('mergeBlocked') : (pr.mergeable_state === 'unstable' ? t('checksPending') : t('mergeConflict')));
          return '<article class="mf-pr-card ' + state + '"><div class="mf-pr-main"><div class="mf-pr-title"><span class="mf-pr-number">#' + pr.number + '</span><strong>' + esc(pr.title) + '</strong></div><small>' + esc(pr.head.ref) + ' → ' + esc(pr.base.ref) + '</small><div class="mf-pr-chips"><span class="mf-badge ' + state + '">' + esc(stateText) + '</span><span class="mf-badge">' + esc(mergeText) + '</span><span class="mf-badge">' + pr.checks.length + ' checks</span></div></div><a class="mf-btn" href="' + esc(pr.html_url) + '" target="_blank" rel="noopener noreferrer">' + esc(t('openOnGitHub')) + '</a></article>'; }).join('') : '<div class="mf-empty">' + esc(t('noOpenPullRequests')) + '</div>';
        status.textContent = t('lastUpdated') + ': ' + new Date().toLocaleTimeString() + (remaining ? ' · ' + t('pullRequestsRateLimit') + remaining : '');
      } catch (error) { status.textContent = t('pullRequestsApiError') + (error.message || String(error)); list.innerHTML = '<div class="mf-card mf-error" role="alert">' + esc(status.textContent) + '</div>'; }
      finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); } }
    }
    document.getElementById('refreshPullRequests').addEventListener('click', load); await load(); window.__mufassirPrTimer = setInterval(load, 60000);
  }

  /* ---------------- SETTINGS ---------------- */
  async function renderSettings(content) {
    var p = state.provider ? Providers.normalize(state.provider) : {};
    content.innerHTML = '<h2>' + esc(t('settings')) + '</h2>' +
      '<div class="mf-card"><h3>' + esc(t('language')) + '</h3><button class="mf-btn" id="langToggle2">' + esc(I.getLang() === 'ar' ? t('english') : t('arabic')) + '</button><p class="mf-muted">' + esc(t('langPersistNote')) + '</p></div>' +
      '<div class="mf-card"><h3>' + esc(t('modelProvider')) + '</h3>' +
      '<p class="mf-muted">' + esc(t('providerCatalogNote')) + '</p>' +
      '<form class="mf-form" id="providerForm">' +
      '<label>' + esc(t('providerPresetLabel')) + '<select id="provPreset"><option value="">' + esc(t('customProvider')) + '</option>' + Providers.PROVIDER_PRESETS.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + esc(t('providerTypeLabel')) + '<select id="provType">' + Providers.PROVIDER_TYPES.map(function (x) { return '<option value="' + x + '"' + (p.type === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + esc(t('providerBaseUrlLabel')) + '<input id="provBase" value="' + esc(p.baseUrl || '') + '" placeholder="' + esc(t('providerBaseUrlPlaceholder')) + '" /></label>' +
      '<label>' + esc(t('providerModelLabel')) + '<select id="provModel"><option value="">' + esc(t('providerModelLabel')) + '</option></select></label>' +
      '<label>عائلة النموذج (اسم مستقل، مثل Qwen أو Claude أو Gemini أو Llama) <input id="provFamily" value="' + esc(p.family || '') + '" placeholder="Qwen / Claude / Gemini / Llama" /></label>' + '<div class="mf-row-actions"><button class="mf-btn" type="button" id="refreshModels">تحديث النماذج المتاحة</button></div>' +
      '<label>' + esc(t('providerKeyLabel')) + '<input id="provKey" type="password" autocomplete="off" placeholder="••••••••" /></label>' +
      '<label class="mf-check"><input type="checkbox" id="provConsent"' + (p.consentSendData ? ' checked' : '') + ' /> ' + esc(t('externalConsent')) + '</label>' +
      '<label class="mf-check"><input type="checkbox" id="provSession" /> ' + esc(t('providerSessionOnly')) + '</label>' +
      '<div class="mf-row-actions"><button class="mf-btn" type="button" id="testConn">' + esc(t('testConnection')) + '</button><button class="mf-btn primary" type="submit">' + esc(t('saveProvider')) + '</button></div><div id="provResult"></div></form>' +
      '<div id="providerHealth" class="mf-provider-health" aria-live="polite"></div><div id="providerDisclosure" class="mf-provider-disclosure"></div>' +
      '<div class="mf-card"><h3>مصادر البحث المتخصص</h3><p class="mf-muted">' + (window.ExplorerRelay && window.ExplorerRelay.enabled() ? 'الوسيط الخادمي مفعّل: مفاتيح Tavily والدرر وSunnah.com يجب أن تُضبط في Supabase Edge Function Secrets؛ مفاتيح المتصفح المحلية لا تستخدم في هذا المسار.' : 'المفاتيح تحفظ في الخزنة المحلية وتستخدم مباشرة من المتصفح؛ قد يفشل الاتصال بسبب CORS.') + '</p><div class="mf-row-actions"><button class="mf-btn" type="button" id="testExplorerRelay">فحص هوية بوابة الخادم</button><a href="https://supabase.com/dashboard/project/jiehqdwohhxsmanxzvat/functions/secrets" target="_blank" rel="noopener">إدارة أسرار الخادم</a></div><div id="explorerRelayHealth" class="mf-provider-health" aria-live="polite"></div><label>مفتاح Tavily للبحث في الويب <input id="researchTavilyKey" type="password" autocomplete="off" placeholder="tvly-…" /></label><label>رمز API الدرر السنية <input id="researchDorarKey" type="password" autocomplete="off" placeholder="Bearer token" /></label><label>مفتاح Sunnah.com API <input id="researchSunnahKey" type="password" autocomplete="off" /></label><label class="mf-check"><input type="checkbox" id="researchKeysSession" /> حفظ مفاتيح المصادر في الجلسة فقط</label><div class="mf-row-actions"><button class="mf-btn" type="button" id="saveResearchKeys">حفظ المفاتيح</button><button class="mf-btn" type="button" id="testResearchSources">اختبار اتصال المصادر فعلياً</button></div><div id="researchSourcesHealth" class="mf-provider-health" aria-live="polite"></div><p class="mf-muted"><a href="https://docs.tavily.com/documentation/api-reference/endpoint/search" target="_blank" rel="noopener noreferrer">توثيق Tavily</a> · <a href="https://dorar.net/api-services/hadith" target="_blank" rel="noopener noreferrer">طلب API الدرر السنية</a> · <a href="https://sunnah.com/developers" target="_blank" rel="noopener noreferrer">طلب مفتاح Sunnah.com</a></p><p class="mf-note">الدرر السنية وSunnah.com لا يقدمان وصولاً مفتوحاً بلا اعتماد/مفتاح. لم يتم جلب أي حديث تلقائياً دون إعداد المصدر.</p></div>' +
      '<div class="mf-row-actions"><button class="mf-btn" type="button" id="addDiscoveryProfile">إضافة المزوّد الحالي إلى مجموعة الاكتشاف</button></div><p class="mf-muted">نماذج الاكتشاف المحفوظة: <span id="discoveryProfilesList">' + esc((state.discoveryProfiles || []).map(function (x) { return x.family + ' · ' + x.model; }).join(' | ') || 'لا توجد عائلات بعد') + '</span></p>' +
      '<p class="mf-muted">' + esc(t('noProvider')) + '</p><p class="mf-muted">' + esc(t('offlineNote')) + '</p></div>' +
      '<div class="mf-card"><h3>' + esc(t('privacyNote')) + '</h3><p class="mf-muted">' + esc(t('browserLimits')) + '</p>' +
      '<div class="mf-row-actions"><button class="mf-btn" id="exportProject">' + esc(t('exportProject')) + '</button><button class="mf-btn" id="importProject">' + esc(t('importProject')) + '</button><input type="file" id="importFile" accept="application/json" hidden /></div></div>';

    document.getElementById('langToggle2').addEventListener('click', function () { I.toggle(); render(); });
    document.getElementById('saveResearchKeys').addEventListener('click', async function () { if(window.ExplorerRelay&&window.ExplorerRelay.enabled()){toast('الوسيط الخادمي مفعّل؛ لا تحفظ مفاتيح المزودين في المتصفح. أضفها في Supabase Edge Function Secrets.','err');return;} var button=this;button.disabled=true;try{var sessionOnly=document.getElementById('researchKeysSession').checked;var values=[['researchSource:tavily','researchTavilyKey'],['researchSource:dorar','researchDorarKey'],['researchSource:sunnah','researchSunnahKey']];var saved=0;for(var i=0;i<values.length;i++){var value=document.getElementById(values[i][1]).value.trim();if(!value)continue;await Secrets.setSecret(values[i][0],value,{sessionOnly:sessionOnly});var sourceId=values[i][0].split(':')[1],connectorId={tavily:'tavily-web-search',dorar:'dorar-hadith',sunnah:'sunnah-reference'}[sourceId];if(state.connectors&&connectorId)state.connectors.setHealth(connectorId,{ok:false,error:'تم تغيير بيانات الاعتماد؛ أعد اختبار الاتصال.'});document.getElementById(values[i][1]).value='';saved++;}if(state.connectors)await state.store.put('kv',{id:'mufassir.connectors',value:state.connectors.exportState()});toast(saved?'حُفظ '+saved+' مفتاح/رمز محلياً فقط؛ أُبطلت نتيجة الاختبار السابقة ويجب إعادة اختبار الاتصال.':'لم تدخل مفاتيح جديدة.','ok');}catch(e){toast(e.message||String(e),'err');}finally{button.disabled=false;}});
    document.getElementById('testExplorerRelay').addEventListener('click',async function(){var out=document.getElementById('explorerRelayHealth'),button=this;button.disabled=true;out.textContent='جارٍ التحقق من جلسة الحساب والبوابة الخادمية...';try{var r=await window.ExplorerRelay.whoami();out.textContent='الحساب: '+r.email+' · '+(r.allowed?'مصرّح':'غير مضاف إلى قائمة السماح')+' · '+(r.allowlistConfigured?'قائمة السماح مضبوطة':'يلزم ضبط EXPLORER_ALLOWED_EMAILS في Supabase Secrets');if(r.allowed){var h=await window.ExplorerRelay.call('health',{});out.textContent+=' · مصادر: Tavily '+(h.sources.tavily?'مفتاح مضبوط':'مفتاح مفقود')+'، الدرر '+(h.sources.dorar?'مفتاح مضبوط':'مفتاح مفقود')+'، Sunnah '+(h.sources.sunnah?'مفتاح مضبوط':'مفتاح مفقود')+' · مزودو النماذج: '+Object.keys(h.providers).filter(function(k){return h.providers[k];}).join('، ')+' · المفاتيح الناقصة: '+Object.keys(h.providers).filter(function(k){return !h.providers[k];}).join('، ');}}catch(e){out.textContent='فشل فحص البوابة: '+(e.message||String(e));}finally{button.disabled=false;}});
    document.getElementById('testResearchSources').addEventListener('click',async function(){var button=this,output=document.getElementById('researchSourcesHealth');button.disabled=true;button.textContent='جارٍ اختبار الاتصال...';output.textContent='يتم الآن إرسال طلب حقيقي إلى كل مصدر؛ قد يفشل بسبب المفتاح أو الصلاحيات أو CORS أو الشبكة.';try{var report=await state.researchSources.testAllConnections();var connectorIds={tavily:'tavily-web-search',dorar:'dorar-hadith',sunnah:'sunnah-reference'};report.results.forEach(function(x){if(state.connectors&&connectorIds[x.source])state.connectors.setHealth(connectorIds[x.source],{ok:x.ok,latencyMs:x.latencyMs,error:x.error});});if(state.connectors)await state.store.put('kv',{id:'mufassir.connectors',value:state.connectors.exportState()});output.innerHTML=report.results.map(function(x){return '<div class="mf-provider-health-item '+(x.ok?'ok':'warn')+'"><strong>'+esc(x.source)+' · '+(x.ok?'متصل فعلياً':'فشل الاتصال')+'</strong><small>'+esc(x.ok?('HTTP response validated · '+x.latencyMs+' ms · results '+x.resultCount):(x.error||'unknown error')+(x.hint?' · '+x.hint:''))+'</small></div>';}).join('');}catch(e){output.textContent='فشل تشغيل الاختبارات: '+(e.message||String(e));}finally{button.disabled=false;button.textContent='اختبار اتصال المصادر فعلياً';}});
    if(window.ExplorerRelay&&window.ExplorerRelay.enabled()){['researchTavilyKey','researchDorarKey','researchSunnahKey','researchKeysSession'].forEach(function(id){var el=document.getElementById(id);if(el){el.disabled=true;if(el.type==='password')el.placeholder='المفتاح يُضبط في Supabase Edge Function Secrets';}});function updateProviderKeyMode(){var remote=Providers.usesRelay(readProviderForm()),key=document.getElementById('provKey'),session=document.getElementById('provSession');if(key){key.disabled=remote;key.placeholder=remote?'مفتاح الخادم في Supabase Secrets':'API key للمزود المخصص/المحلي';}if(session)session.disabled=remote;}updateProviderKeyMode();['provPreset','provType','provBase'].forEach(function(id){var el=document.getElementById(id);if(el)el.addEventListener('change',updateProviderKeyMode);});}
    var pf = document.getElementById('providerForm');
    pf.addEventListener('submit', async function (e) { e.preventDefault(); try { var models = await saveProvider(); fillModelChoices(models, state.provider && state.provider.model || ''); await refreshProviderHealth(state.provider); toast('تم قبول اتصال المزوّد واكتشاف ' + models.length + ' نموذجاً. اختر النموذج عند الحاجة.', 'ok'); } catch (err) { toast(err.message || String(err), 'err'); } });
    var presetSelect = document.getElementById('provPreset');
    function fillModelChoices(models, selected, keepMissing) { var model = document.getElementById('provModel'); if (!model) return; var all = (models || []).slice(); if (selected && all.indexOf(selected) < 0 && keepMissing) all.unshift(selected); model.innerHTML = '<option value="">' + esc(t('providerModelLabel')) + '</option>' + all.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join(''); model.value = selected && all.indexOf(selected) >= 0 ? selected : ''; }
    function applyPreset(id) { var preset = Providers.getPreset(id); if (!preset) return; document.getElementById('provType').value = preset.type; document.getElementById('provBase').value = preset.baseUrl; var keepSavedModel = p.presetId === id && !!p.model; fillModelChoices([], keepSavedModel ? p.model : '', keepSavedModel); refreshProviderHealth(readProviderForm()); }
    async function loadProviderModels() { var button = document.getElementById('refreshModels'); var resultEl = document.getElementById('provResult'); if (resultEl) resultEl.textContent = 'جارٍ التحقق من المفتاح واكتشاف النماذج…'; if (button) { button.disabled = true; button.textContent = 'جارٍ الاتصال…'; } try { var models = await saveProvider(); fillModelChoices(models, state.provider && state.provider.model || ''); document.getElementById('provResult').textContent = 'اتصال ناجح: تم التحقق من الموصل واكتشاف ' + models.length + ' نموذجاً. لم يتم اختيار نموذج تلقائياً.'; } catch (e) { document.getElementById('provResult').textContent = 'فشل الاتصال أو اكتشاف النماذج: ' + (e.message || e); } finally { if (button) { button.disabled = false; button.textContent = 'تحديث النماذج المتاحة'; } } }
    document.getElementById('refreshModels').addEventListener('click', loadProviderModels);
    document.getElementById('addDiscoveryProfile').addEventListener('click', async function () {
      var button = this; button.disabled = true;
      try {
        var current = state.provider, family = String(document.getElementById('provFamily').value || '').trim();
        if (!current || !current.baseUrl || !current.model) throw new Error('احفظ واختبر المزوّد الحالي أولاً.');
        if (!family) throw new Error('اكتب اسم عائلة النموذج بوضوح قبل إضافته.');
        if (!Providers.isLocal(current) && !current.consentSendData) throw new Error('يجب تفعيل موافقة إرسال البيانات لهذا المزوّد الخارجي.');
        var suffix = family.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '-').replace(/^-|-$/g, '');
        var profile = Object.assign({}, current, { id: 'discovery:' + suffix + ':' + current.id, family: family, enabled: true });
        var sourceKeyName = Providers.keyName(current.id);
        if (await Providers.hasKey(current.id)) {
          var secret = await Secrets.getSecret(sourceKeyName);
          if (secret) {
            if (Secrets.isSessionOnly && Secrets.isSessionOnly(sourceKeyName)) await Secrets.setSession(Providers.keyName(profile.id), secret);
            else await Providers.setKey(profile.id, secret);
          }
        }
        var profiles = (state.discoveryProfiles || []).filter(function (x) { return String(x.family || '').toLowerCase() !== family.toLowerCase(); });
        profiles.push(profile); state.discoveryProfiles = profiles;
        await state.store.put('kv', { id: 'mufassir.discoveryProfiles', value: profiles });
        document.getElementById('discoveryProfilesList').textContent = profiles.map(function (x) { return x.family + ' · ' + x.model; }).join(' | ');
        toast('تمت إضافة عائلة النموذج إلى مجموعة الاكتشاف.', 'ok');
      } catch (error) { toast(error.message || String(error), 'err'); }
      finally { button.disabled = false; }
    });
    if (presetSelect) presetSelect.addEventListener('change', function () { applyPreset(presetSelect.value); });
    document.getElementById('testConn').addEventListener('click', async function () { var button = document.getElementById('testConn'); var prov = readProviderForm(); var key = document.getElementById('provKey').value.trim(); if (key) prov.apiKey = key; document.getElementById('provResult').textContent = t('testingConnection'); button.disabled = true; button.textContent = t('testingConnection'); try { var res = await Providers.testConnection(prov); if (Array.isArray(res.models) && res.models.length) fillModelChoices(res.models, prov.model || ''); if(state.connectors){state.connectors.setHealth('ai-model-providers',{ok:res.ok,latencyMs:res.latencyMs,error:res.error});await state.store.put('kv',{id:'mufassir.connectors',value:state.connectors.exportState()});} document.getElementById('provResult').innerHTML = '<pre>' + esc(JSON.stringify(res, null, 2)) + '</pre>'; await refreshProviderHealth(prov, res); } catch (e) { document.getElementById('provResult').innerHTML = '<pre>' + esc(JSON.stringify({ ok: false, error: e.message || String(e) }, null, 2)) + '</pre>'; } finally { button.disabled = false; button.textContent = t('testConnection'); } });
    ['provType', 'provBase', 'provModel', 'provConsent'].forEach(function (id) { var input = document.getElementById(id); if (input) input.addEventListener('input', function () { refreshProviderHealth(readProviderForm()); }); });
    var currentPreset = Providers.PROVIDER_PRESETS.filter(function (x) { return p.presetId === x.id || (p.type === x.type && p.baseUrl === x.baseUrl); })[0]; if (currentPreset) { presetSelect.value = currentPreset.id; applyPreset(currentPreset.id); } else { fillModelChoices(p.model ? [p.model] : [], p.model || ''); refreshProviderHealth(p); }
    document.getElementById('exportProject').addEventListener('click', async function () { var bundle = await state.projects.exportBundle(state.project.id); download({ data: JSON.stringify(bundle, null, 2), mime: 'application/json', filename: 'mufassir-project-' + state.project.id + '.json', text: true }); });
    document.getElementById('importProject').addEventListener('click', function () { document.getElementById('importFile').click(); });
    document.getElementById('importFile').addEventListener('change', async function (e) { var f = e.target.files[0]; if (!f) return; try { var bundle = JSON.parse(await f.text()); var proj = await state.projects.importBundle(bundle); state.project = proj; render(); } catch (err) { toast(err.message, 'err'); } });
  }

  async function refreshProviderHealth(provider, result) {
    var health = document.getElementById('providerHealth'), disclosure = document.getElementById('providerDisclosure');
    if (!health || !disclosure) return;
    provider = provider || {};
    var configured = !!(provider.baseUrl || provider.type === 'local-webllm');
    var local = Providers.isLocal(provider);
    var hasKey = false;
    try { hasKey = !!(provider.id && await Providers.hasKey(provider.id)); } catch (e) {}
    var stateLabel = result ? (result.ok ? 'متصل' : 'فشل الاختبار') : (configured ? 'لم يُختبر بعد' : 'غير مضبوط');
    var stateClass = result ? (result.ok ? 'ok' : 'warn') : '';
    var keyInput = document.getElementById('provKey');
    health.innerHTML = '<div class="mf-provider-health-item ' + stateClass + '"><strong>' + esc(stateLabel) + '</strong><small>الحالة الحالية</small></div>' +
      '<div class="mf-provider-health-item"><strong>' + esc(local ? 'محلي' : 'خارجي') + '</strong><small>وجهة البيانات</small></div>' +
      '<div class="mf-provider-health-item"><strong>' + esc(result && result.latencyMs != null ? result.latencyMs + ' ms' : '—') + '</strong><small>زمن آخر اختبار</small></div>' +
      '<div class="mf-provider-health-item"><strong>' + esc(local ? 'لا يحتاج' : (hasKey || (keyInput && keyInput.value) ? 'موجود' : 'مفقود')) + '</strong><small>مفتاح API</small></div>';
    var d = Providers.disclosure(provider);
    disclosure.textContent = (d.note || '') + (result && result.hint ? ' التلميح: ' + result.hint : '');
  }

  function readProviderForm() { var family = (document.getElementById('provFamily') && document.getElementById('provFamily').value.trim()) || ''; var presetId = (document.getElementById('provPreset') && document.getElementById('provPreset').value) || ''; var saved = state.provider || {}; var savedId = saved.presetId === (presetId || null) && saved.id ? saved.id : null; return { id: savedId || Providers.providerId(presetId, state.project ? state.project.id : 'global'), presetId: presetId || null, type: document.getElementById('provType').value, baseUrl: document.getElementById('provBase').value.trim(), model: document.getElementById('provModel').value.trim(), family: family, consentSendData: document.getElementById('provConsent').checked, enabled: true }; }
  async function saveProvider() {
    var prov = readProviderForm(); var key = document.getElementById('provKey').value.trim(); var sessionOnly = document.getElementById('provSession').checked;
    if (!prov.baseUrl) throw new Error('أدخل رابط المزود أولاً.');
    if (key) prov.apiKey = key;
    var models;
    try { models = await Providers.listModels(prov); }
    catch (error) {
      if (Number(error && error.status) === 429) {
        if (key) await Providers.setKey(prov.id, key, { sessionOnly: sessionOnly });
        delete prov.apiKey;
        prov.model = '';
        state.provider = prov; await state.store.put('kv', { id: 'mufassir.provider', value: prov });
        if (state.project) await state.projects.update(state.project.id, { settings: { provider: prov.type, model: '', externalConsent: prov.consentSendData } });
        if (state.connectors) { state.connectors.setHealth('ai-model-providers', { ok: false, error: 'HTTP 429 — provider rate limit', latencyMs: null }); await state.store.put('kv', { id: 'mufassir.connectors', value: state.connectors.exportState() }); }
        document.getElementById('provKey').value = '';
        throw new Error('تم حفظ المفتاح في الخزنة، لكن المزود أعاد HTTP 429 (حد الطلبات/الحصة). أعد تحديث قائمة النماذج بعد انتهاء الحد؛ لم نعتبر الاتصال ناجحاً.');
      }
      throw error;
    }
    if (!Array.isArray(models) || !models.length) throw new Error('لم يقبل المزود الاتصال أو لم يُرجع قائمة نماذج. لم يتم حفظ المفتاح.');
    if (prov.model && models.indexOf(prov.model) < 0) prov.model = '';
    if (key) await Providers.setKey(prov.id, key, { sessionOnly: sessionOnly });
    delete prov.apiKey;
    state.provider = prov; await state.store.put('kv', { id: 'mufassir.provider', value: prov });
    if (state.project) await state.projects.update(state.project.id, { settings: { provider: prov.type, model: prov.model || '', externalConsent: prov.consentSendData } });
    if (state.connectors) { state.connectors.setHealth('ai-model-providers', { ok: true, latencyMs: null, error: null }); await state.store.put('kv', { id: 'mufassir.connectors', value: state.connectors.exportState() }); }
    document.getElementById('provKey').value = '';
    return models;
  }

  /* Build generate() callback; ONLY for configured provider + consent. No silent external calls. */
  function buildGenerate() {
    var prov = state.provider; if (!prov || !prov.baseUrl || !prov.model) return null;
    var isLocal = Providers.isLocal(prov); if (!isLocal && !prov.consentSendData) return null; if (!isLocal && !(state.connectors && state.connectors.checkAction('ai-model-providers','read').allowed)) return async function(){ throw new Error('موصل مزود النماذج غير مفعّل؛ اختبر الاتصال ثم فعّله من صفحة الموصلات.'); };   // require explicit consent + enabled connector for external
    var prompt2 = function (ctx) {
      var ev = (ctx.evidence || []).slice(0, 8).map(function (e, i) { return '[' + (i + 1) + '] ' + (e.file || '') + (e.page != null ? ' ص' + e.page : '') + ': ' + (e.snippet || e.text || ''); }).join('\n');
      var refs = (ctx.quranReferences || []).slice(0, 12).map(function (r) { return 'سورة ' + r.surah_name + ' (' + r.surah_number + '):' + r.ayah_number; }).join('، ');
      return { system: 'أنت مساعد بحث علمي. لا تختلق مصادر أو أرقام صفحات. اعتمد فقط على الأدلة المرفقة. لا تكتب نص أي آية ولا تنقلها من الذاكرة؛ اذكر مرجع سورة:آية فقط، فالتطبيق يعرض النص الأصلي من المصحف المحلي. افصل النص الأصلي عن التحليل. اذكر النقص. لا تصدر فتاوى.', prompt: 'السؤال: ' + ctx.question + '\n\nمراجع الآيات المسترجعة من المصحف المحلي (دون نصوص): ' + (refs || 'لا توجد آيات مطابقة') + '\n\nالأدلة:\n' + ev + '\n\nأجب بإجابة موثّقة موجزة، وافصل التحليل عن النص الأصلي، وبيّن النقص والاختلاف.' };
    };
    return async function (ctx) { var p = ctx && ctx.prompt ? { system: ctx.system || 'أنت مساعد بحث علمي ملتزم بالأدلة المرفقة.', prompt: ctx.prompt } : prompt2(ctx || {}); var out = await Providers.generate(prov, { system: p.system, prompt: p.prompt, maxTokens: ctx && ctx.maxTokens ? ctx.maxTokens : 1200 }); return { text: out.text, provider: out.provider, model: out.model }; };
  }
  /* agent-style generate(cfg, req): per-agent provider/model; external requires consent; no full-file dump. */
  function buildAgentGenerate() {
    return async function (cfg, req) {
      req = req || {}; var prov = (cfg && (cfg.baseUrl || cfg.type === 'local-webllm')) ? cfg : state.provider;
      if (!prov || (!prov.baseUrl && prov.type !== 'local-webllm')) throw new Error('no-model');
      var local = Providers.isLocal(prov); if (!local && !prov.consentSendData && !cfg.consentSendData) throw new Error('external-consent-required'); if (!local && !(state.connectors && state.connectors.checkAction('ai-model-providers','read').allowed)) throw new Error('موصل مزود النماذج غير مفعّل؛ اختبر الاتصال ثم فعّله من صفحة الموصلات.');
      var out = await Providers.generate(prov, { system: req.system || '', prompt: req.prompt || '', maxTokens: req.maxTokens || 1200 }); return { text: out.text, provider: out.provider, model: out.model };
    };
  }

  /* start */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
