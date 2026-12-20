/* المفسّر Al-Mufassir — research platform UI controller. Arabic default + English. No business features. */
(function () {
  'use strict';
  var U = window.MufassirUtil, I = window.MufassirI18n, S = window.MufassirSanitize || { esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); } };
  var esc = S.esc;
  /* Only http(s) links may reach an href: javascript:/data: URLs from sources or APIs are dropped. */
  function safeHref(u, fallback) { try { var p = new URL(String(u || ''), 'https://invalid.local/'); if ((p.protocol === 'https:' || p.protocol === 'http:') && p.hostname !== 'invalid.local') return p.href; } catch (e) {} return fallback || '#'; }
  var Projects = window.MufassirProjects, KB = window.MufassirKB, Quran = window.MufassirQuran, Understanding = window.MufassirUnderstanding, Research = window.MufassirResearch, Team = window.MufassirTeam, Tasks = window.MufassirTasks, FS = window.MufassirFS, AutoSync = window.MufassirAutoSync, Providers = window.MufassirProviders, Connectors = window.MufassirConnectors, Report = window.MufassirReport, Embed = window.MufassirEmbed, Secrets = window.MufassirSecrets, SafePath = window.MufassirSafePath, Handles = window.MufassirHandles;

  var state = { store: null, projects: null, kb: null, tasks: null, team: null, connectors: null, cloudSync: null, project: null, fs: null, section: 'home', embedderType: 'builtin', lastResearch: null, provider: null, providers: [], quranCorpus: null, hadithCorpus: null, hadithImports: [], understandingLayers: (Understanding ? Understanding.list().map(function (x) { return x.key; }) : ['literal','linguistic','analytical','critical','metacognitive']) };
  var renderToken = 0;                     // invalidates a stale async render after rapid navigation
  var topbarObserver = null;

  /* Keep the sticky section bar below the sticky header. The header wraps to
     two rows on narrow screens, so its height is measured instead of assumed. */
  function syncTopbarHeight() {
    var bar = document.querySelector('.mf-topbar');
    if (!bar) return;
    var apply = function () {
      var height = Math.ceil(bar.getBoundingClientRect().height);
      if (height > 0) document.documentElement.style.setProperty('--mf-topbar-h', height + 'px');
    };
    apply();
    if (window.ResizeObserver) {
      if (topbarObserver) topbarObserver.disconnect();
      topbarObserver = new ResizeObserver(apply);
      topbarObserver.observe(bar);
    }
  }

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
      if (!button || button.disabled || button.type === 'submit' || button.dataset.noGuard === 'true') return;
      if (button.dataset.guardLock === '1') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      button.dataset.guardLock = '1';
      button.classList.add('mf-pressed');
      window.setTimeout(function () {
        button.dataset.guardLock = '0';
        button.classList.remove('mf-pressed');
      }, 650);
    }, true);
    document.addEventListener('keydown', function (event) {
      if (!(event.ctrlKey || event.metaKey) || String(event.key || '').toLowerCase() !== 'k') return;
      event.preventDefault();
      state.section = 'research';
      render();
      window.setTimeout(function () { var q = document.getElementById('q') || document.getElementById('pName'); if (q) { q.focus(); if (q.select) q.select(); } }, 30);
    });
  }

  function openCloudSyncPanel() {
    var old = document.getElementById('mufassirCloudSyncPanel');
    if (old) { if (typeof old.__mfClose === 'function') old.__mfClose(); else old.remove(); }
    var prevFocus = document.activeElement;
    var s = state.cloudSync ? state.cloudSync.status() : { signedIn: false };
    var modal = document.createElement('div');
    modal.id = 'mufassirCloudSyncPanel';
    modal.className = 'mf-install-help';
    modal.innerHTML = '<section class="mf-install-help-card mf-cloud-card" role="dialog" aria-modal="true" aria-labelledby="mfCloudTitle">' +
      '<h2 id="mfCloudTitle">مزامنة الحساب التلقائية</h2>' +
      '<p>تتم مزامنة بياناتك تلقائيا بين أجهزتك عند تسجيل الدخول بحساب Google نفسه. لا تحتاج إلى كلمة مزامنة أو رمز ربط أو بدء يدوي.</p>' +
      '<div class="mf-cloud-status" id="mfCloudStatus" aria-live="polite">' +
        (s.signedIn ? (s.error ? 'تم ربط Google، لكن تعذر إكمال المزامنة: ' + esc(s.error) : 'متصل بحساب Google: ' + esc(s.email || '') + ' — المزامنة التلقائية نشطة.') : 'اربط حساب Google لتفعيل المزامنة التلقائية.') +
      '</div>' +
      '<div class="mf-row-actions">' +
        (s.signedIn ? '<button class="mf-btn" id="mfSyncSignout" type="button">تسجيل الخروج</button>' :
          '<button class="mf-btn primary" id="mfSyncGoogle" type="button">متابعة عبر Google</button>') +
        '<button class="mf-btn" id="mfSyncClose" type="button">' + esc(t('close')) + '</button>' +
      '</div></section>';
    document.body.appendChild(modal);
    var onKeyDown = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {
        var focusables = Array.prototype.filter.call(modal.querySelectorAll('button,a[href],[tabindex]:not([tabindex="-1"])'), function (el) { return !el.disabled && el.offsetParent !== null; });
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    var close = function () {
      document.removeEventListener('keydown', onKeyDown);
      if (modal.parentNode) modal.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
    modal.__mfClose = close;
    document.addEventListener('keydown', onKeyDown);
    modal.querySelector('#mfSyncClose').onclick = close;
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    var initialFocus = modal.querySelector('#mfSyncGoogle, #mfSyncSignout, #mfSyncClose');
    if (initialFocus) initialFocus.focus();
    var google = modal.querySelector('#mfSyncGoogle');
    if (google) google.onclick = function () {
      google.disabled = true;
      try { if (window.sessionStorage) sessionStorage.setItem('mufassir.openCloudAfterAuth', '1'); } catch (e) {}
      state.cloudSync.signIn().catch(function (e) {
        try { sessionStorage.removeItem('mufassir.openCloudAfterAuth'); } catch (ignore) {}
        google.disabled = false;
        toast(e.message, 'err');
      });
    };
    var signout = modal.querySelector('#mfSyncSignout');
    if (signout) signout.onclick = async function () {
      signout.disabled = true;
      try {
        await state.cloudSync.signOut();
        close();
        toast(t('cloudSignedOutToast'));
      } catch (e) {
        signout.disabled = false;
        toast(e.message, 'err');
      }
    };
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
    state.cloudSync = window.MufassirCloudSync.create(state.store, window.MDM1Auth, { onStatus: function (s) { var el = document.getElementById('mfCloudStatus'); if (el) el.textContent = s.error ? t('cloudSyncError') + s.error : (s.signedIn ? 'متصل بحساب Google: ' + (s.email || '') + ' — المزامنة التلقائية نشطة.' : 'اربط حساب Google لتفعيل المزامنة التلقائية.'); var btn = document.getElementById('cloudSyncBtn'); if (btn) { btn.textContent = s.signedIn ? 'Google متصل' : 'حساب Google'; if (s.error) { btn.classList.add('mf-sync-error'); btn.title = t('cloudSyncError') + s.error; } else { btn.classList.remove('mf-sync-error'); btn.title = s.signedIn ? (s.email || 'المزامنة التلقائية تعمل') : 'اربط حساب Google'; } } } });
    state.projects = new Projects.Projects(state.store);
    state.tasks = new Tasks.Tasks(state.store);
    state.team = new Team.Team(state.store, state.tasks);
    state.kb = new KB.KB(state.store, Embed.createEmbedder({ type: 'builtin' }), { concurrency: 2 });
    var savedConnectors = await state.store.get('kv', 'mufassir.connectors');
    state.connectors = await Connectors.Connectors.load(function (u) { return fetch(new URL(u, document.baseURI).href); }, savedConnectors && savedConnectors.value);
    window.MUFASSIR_VENDOR = new URL('vendor', document.baseURI).href;
    var curId = await state.projects.current();
    if (curId) state.project = await state.projects.get(curId);
    try { var savedLayers = await state.store.get('kv', 'mufassir.understandingLayers'); if (savedLayers && savedLayers.value && savedLayers.value.length) { var validLayers = savedLayers.value.filter(function (k) { return Understanding && Understanding.get(k); }); if (validLayers.length) { var known = savedLayers.known; var added = Understanding.list().filter(function (x) { return known ? known.indexOf(x.key) === -1 : x.id > 31; }).map(function (x) { return x.key; }); state.understandingLayers = validLayers.concat(added.filter(function (k) { return validLayers.indexOf(k) === -1; })); } } } catch (e) {}
    // Restore the workspace + saved provider BEFORE the first paint so the UI never
    // shows a stale "not linked / no provider" state that later flips.
    await restoreWorkspace();
    try { var pp = await state.store.get('kv', 'mufassir.provider'); if (pp && pp.value) state.provider = pp.value; } catch (e) {}
    render();
    if (window.MDM1Auth && window.MDM1Auth.ready) window.MDM1Auth.ready.then(function () { var el = document.getElementById('mfCloudStatus'); if (el) el.textContent = state.cloudSync.status().signedIn ? t('cloudConnected') + state.cloudSync.status().email : t('cloudNotSignedIn'); if (state.cloudSync && state.cloudSync.restoreStored) state.cloudSync.restoreStored().catch(function () {}); }).catch(function () {});
    // Re-open account status after the first Google OAuth redirect.
    try {
      if (window.MDM1Auth && window.MDM1Auth.ready) await window.MDM1Auth.ready;
      var reopenCloud = window.sessionStorage && sessionStorage.getItem('mufassir.openCloudAfterAuth') === '1';
      if (reopenCloud) {
        sessionStorage.removeItem('mufassir.openCloudAfterAuth');
        openCloudSyncPanel();
      }
    } catch (e) {}
      try { var pl = await state.store.get('kv', 'mufassir.providers'); state.providers = (pl && Array.isArray(pl.value)) ? pl.value : []; } catch (e) { state.providers = []; }
      if (state.provider && state.provider.baseUrl && !state.providers.some(function (x) { return sameProvider(x, state.provider); })) state.providers.unshift(state.provider);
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
      { id: 'text-observatory', icon: '🔎', label: 'مرصد النص' },
      { id: 'hadith-observatory', icon: '📜', label: 'مرصد الحديث' },
      { id: 'cymatics', icon: '🌀', label: 'السايماتكس' },
      { id: 'sono', icon: '✨', label: 'التلألؤ الصوتي' },
      { id: 'muqattaat', icon: '🔤', label: 'الحروف المقطعة' },
      { id: 'understanding', icon: '🧠', label: 'طبقات الفهم' },
      { id: 'discovery', icon: '🧭', label: 'الاكتشاف' },
      { id: 'nova', icon: '🧬', label: 'مختبر NOVA' },
      { id: 'sources', icon: '📚', label: t('sourcesNav') },
      { id: 'team', icon: '🧑‍🔬', label: t('team') },
      { id: 'tasks', icon: '🗓️', label: t('tasks') },
      { id: 'reports', icon: '📄', label: t('reports') },
      { id: 'connectors', icon: '🔌', label: t('connectors') },
      { id: 'settings', icon: '⚙️', label: t('settings') }
    ];
    /* Keep the current section across a safe automatic PWA reload in this tab. */
    if (!state.sectionRestored) {
      state.sectionRestored = true;
      try {
        var savedSection = sessionStorage.getItem('mufassir.activeSection');
        if (sections.some(function (item) { return item.id === savedSection; })) state.section = savedSection;
      } catch (e) {}
    }
    try { sessionStorage.setItem('mufassir.activeSection', state.section); } catch (e) {}
    var oldNav = document.querySelector('.mf-nav'), navLeft = oldNav ? oldNav.scrollLeft : 0;
    app().innerHTML =
      '<a class="mf-skip-link" href="#content">' + esc(t('skipToContent')) + '</a><header class="mf-topbar"><div class="mf-brand">' +
      '<div><h1>' + esc(t('appName')) + ' <small>' + esc(t('appNameEn')) + '</small></h1><p class="mf-tagline">' + esc(t('tagline')) + '</p></div></div>' +
      (state.project ? '<span class="mf-current">' + esc(state.project.name) + '</span>' : '') +
      '</header>' +
      '<div class="mf-layout"><nav class="mf-nav" aria-label="' + esc(t('home')) + '">' +
      sections.map(function (s) { return '<button class="mf-nav-item' + (state.section === s.id ? ' active' : '') + '" data-section="' + s.id + '"' + (state.section === s.id ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + s.icon + '</span><span>' + esc(s.label) + '</span></button>'; }).join('') +
      '</nav><main class="mf-content" id="content"></main></div>' +
      '<footer class="mf-footer"><span>' + esc(t('offlineNote')) + '</span><span>' + esc(t('notReligiousAuthority')) + '</span><span dir="ltr" class="mf-muted">v' + esc((document.querySelector('meta[name=app-version]') || {}).content || '') + '</span></footer>';
    Array.prototype.forEach.call(document.querySelectorAll('.mf-nav-item'), function (b) { b.addEventListener('click', function () { state.section = b.getAttribute('data-section'); if (state.section === 'projects' && state.cloudSync && state.cloudSync.pull) state.cloudSync.pull(); render(); }); });
    var newNav = document.querySelector('.mf-nav'); if (newNav && navLeft) newNav.scrollLeft = navLeft;   /* a redraw must not snap the tab strip back */
    syncTopbarHeight();
    return renderSection(++renderToken);
  }

  window.MufassirRefreshAfterSync = async function () {
    if (!state.projects) return;
    try {
      var syncedProviders = await state.store.get('kv', 'mufassir.providers');
      var syncedPrimary = await state.store.get('kv', 'mufassir.provider');
      state.providers = syncedProviders && Array.isArray(syncedProviders.value) ? syncedProviders.value : [];
      state.provider = syncedPrimary && syncedPrimary.value ? syncedPrimary.value : null;
    } catch (e) {}
    var id = await state.projects.current();
    state.project = id ? await state.projects.get(id) : null;
    /* A background sync must never yank the page: sections that show no synced project data stay untouched,
       the others are redrawn at the same scroll position. */
    if (['settings', 'connectors', 'quran', 'text-observatory', 'cymatics', 'sono', 'muqattaat', 'understanding', 'discovery'].indexOf(state.section) >= 0) return;
    var y = window.pageYOffset || 0;
    await render();
    window.scrollTo(0, y);
  };

  function needProject(content) { content.innerHTML = '<div class="mf-empty"><p>' + esc(t('noProjects')) + '</p><button class="mf-btn primary" id="goCreate">' + esc(t('createProject')) + '</button></div>'; var b = document.getElementById('goCreate'); if (b) b.addEventListener('click', function () { state.section = 'projects'; render(); }); return false; }

  async function renderSection(token) {
    var content = document.getElementById('content');
    if (!content) return;
    if (token != null && token !== renderToken) return;    // superseded by a newer navigation
    var sec = state.section;
    if (window.MufassirResonance) window.MufassirResonance.stop();
    try {
      if (sec === 'cymatics' || sec === 'sono') {
        var Resonance = window.MufassirResonance;
        if (!Resonance) Resonance = await loadResearchModule('MufassirResonance', 'research/resonance.js?v=20261220pwa303');
        return Resonance.mount(content, sec, {
        surahs: SURAH_NAMES,
        playerElement: function () { return recitation && !recitation.bar.hidden ? recitation.audio : null; },
        playerLabel: function () { return recitation ? recitation.title.textContent : ''; },
        playRecitation: function (number, style) { ensureRecitation().load(number, style, true); },
        letterAt: function () {
          if (!recitation || recitation.bar.hidden) return null;
          var n = recitation.number, a = recitation.audio, key = n + ':' + recitation.style;
          if (letterTrack.key !== key) {
            letterTrack = { key: key, number: n, letters: null, ayahs: null, timing: null, mode: 'loading' };
            (async function () {
              try {
                var corpus = state.quranCorpus || await Quran.load({ store: state.store }); state.quranCorpus = corpus;
                var surah = Quran.getSurah(corpus, n), RS = window.MufassirResonance;
                if (surah && letterTrack.key === key) {
                  var basmala = 'بسم الله الرحمن الرحيم';
                  letterTrack.ayahs = surah.ayahs.map(function (x, i) { var txt = x.text; if (i === 0 && n !== 1 && n !== 9 && Quran.normalizeForSearch(txt).indexOf(basmala) === 0) { txt = Quran.normalizeForSearch(txt).slice(basmala.length); } return RS.normalizeLetters(txt); });
                  letterTrack.letters = [].concat.apply([], letterTrack.ayahs);
                  letterTrack.mode = 'proportional';
                  if (RS.buildLetterTimeline) letterTrack.timeline = RS.buildLetterTimeline(letterTrack.ayahs, 8);
                }
                var tm = await loadAyahTiming(n, recitation.style);
                if (tm && letterTrack.key === key) letterTrack.timing = tm;
              } catch (e) { /* letters are optional colour only */ }
            })();
          }
          if (!letterTrack.ayahs) return null;
          var res = window.MufassirResonance.alignLetter(letterTrack.timing, letterTrack.ayahs, a.currentTime, a.duration);
          letterTrack.mode = res.mode === 'none' ? letterTrack.mode : res.mode;
          var RSx = window.MufassirResonance;
          if (res.mode !== 'ayah-timing' && letterTrack.timeline && RSx.letterAtFraction && a.duration) { letterTrack.mode = 'weighted-estimate'; return RSx.letterAtFraction(letterTrack.timeline, a.currentTime / a.duration); }
          return res.letter;
        },
        alignment: function () { return letterTrack.mode || 'unknown'; },
        onObservation: async function (reading) {
          var NB = await getNovaBridge();
          if (!NB || !state.project || !state.store) return;
          NB.configureStore(state.store);
          return NB.saveObservation({
            projectId: state.project.id,
            kind: 'audio-signal-observation',
            modality: ['audio', 'acoustic-measurements'],
            title: reading.label || 'قياسات صوتية',
            timestamp: new Date(reading.at).toISOString(),
            source: { type: 'local-audio-analysis', screen: sec },
            raw: reading.frames.length <= 4000 ? { frames: reading.frames } : { frameCount: reading.frames.length, storage: 'summary-only; original frames exceed archive record budget' },
            measurements: reading.summary,
            provenance: { engine: 'MufassirResonance', alignment: letterTrack.mode || 'unknown', frameCount: reading.frames.length },
            limitations: ['القياسات الصوتية وصفية؛ لا تثبت لغة أو معنى أو تواصلاً واعياً.'].concat(reading.frames.length > 4000 ? ['لم تُضمّن كل الإطارات الخام لتجاوزها حد حجم السجل؛ حُفظ الملخص وعدد الإطارات فقط.'] : [])
          });
        },
        generate: function (system, prompt) {
          var list = providerList().filter(usable);
          if (!list.length) { var ce = new Error('اربط مزوّداً وفعّل موافقة الإرسال من «الموصلات»'); ce.code = 'CONSENT_REQUIRED'; return Promise.reject(ce); }
          // Try every usable provider and model in order: one failing model must not disable the reading.
          return runWithProviders(list, { system: system, prompt: prompt, maxTokens: 1500, temperature: 0.3 }).then(async function (o) {
            var result = { text: o.text, model: (o.usedProvider || '') + (o.usedModel ? ' / ' + o.usedModel : ''), attempts: o.attempts };
            var NB = await getNovaBridge();
            if (NB && state.project && state.store) {
              NB.configureStore(state.store);
              NB.saveObservation({
                projectId: state.project.id,
                kind: 'audio-measurement-analysis',
                modality: ['audio', 'model-analysis'],
                title: 'تحليل قياسات صوتية: ' + (recitation ? recitation.title.textContent : 'تسجيل صوتي'),
                source: { type: 'model-analysis', screen: sec },
                raw: { prompt: prompt, response: result.text },
                provenance: { model: result.model, attempts: result.attempts, engine: 'MufassirResonance' },
                limitations: ['مخرجات النموذج فرضيات على قياسات؛ ليست دليلاً أو تفسيراً.']
              }).catch(function (error) { if (window.console && console.warn) console.warn('[NOVA] تعذر حفظ تحليل الصوت', error); });
            }
            return result;
          });
        }
        });
      }
      if (sec === 'home') return await renderHome(content);
      if (sec === 'projects') return await renderProjects(content);
      if (sec === 'connectors') return await renderConnectors(content);
      if (sec === 'settings') return await renderSettings(content);
      if (sec === 'quran') return await renderQuran(content);
      if (sec === 'text-observatory') return await renderTextObservatory(content);
      if (sec === 'hadith-observatory') return await renderHadithObservatory(content);
      if (sec === 'muqattaat') return await renderMuqattaat(content);
      if (sec === 'understanding') return await renderUnderstanding(content);
      if (sec === 'discovery') return await renderDiscovery(content);
      if (sec === 'nova') return await renderNova(content);
      // per-project sections
      if (!state.project) return needProject(content);
      if (sec === 'research') return await renderResearch(content);
      if (sec === 'sources') return await renderSources(content);
      if (sec === 'team') return await renderTeam(content);
      if (sec === 'tasks') return await renderTasks(content);
      if (sec === 'reports') return await renderReports(content);
      return await renderHome(content);
    } catch (e) {
      if (token != null && token !== renderToken) return;
      content.innerHTML = '<div class="mf-empty" role="alert"><h2>' + esc(t('sectionLoadFailed')) + '</h2><p class="mf-muted">' + esc(e && e.message ? e.message : String(e)) + '</p><button class="mf-btn primary" type="button" id="mfSectionRetry">' + esc(t('retry')) + '</button></div>';
      var retryBtn = document.getElementById('mfSectionRetry');
      if (retryBtn) retryBtn.addEventListener('click', function () { render(); });
    }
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
    var provStatus = provider ? esc(provider.type + ' · ' + (provider.model || '—') + ((state.providers || []).length > 1 ? ' (+' + ((state.providers || []).length - 1) + ')' : '')) : esc(t('noProvider'));
    content.innerHTML =
      '<img src="' + esc(explorerCardUrl) + '?v=20261209image3" alt="" width="1024" height="756" style="display:block;width:100%;height:auto;border-radius:14px;margin-bottom:1rem">' +
      '<section class="mf-home-hero"><div class="mf-home-hero-copy"><span class="mf-eyebrow">' + esc(t('appNameEn')) + ' · ' + esc(t('offlineNote')) + '</span><h2>' + esc(t('appName')) + '</h2><p>' + esc(t('tagline')) + '</p><p class="mf-note">' + esc(t('noFabrication')) + '</p><div class="mf-quick-actions"><button class="mf-btn primary" id="createBtn">' + esc(t('createProject')) + '</button><button class="mf-btn" id="startResearchBtn">' + esc(t('researchSpace')) + '</button><button class="mf-btn" id="openTeamBtn">' + esc(t('team')) + '</button></div></div><div class="mf-home-hero-art"><img src="' + esc(explorerCardUrl) + '" alt="" width="180" height="180" loading="eager" /><span>' + (state.project ? esc(state.project.name) : esc(t('noProjects'))) + '</span></div></section>' +
      '<div class="mf-home-status"><div><span>' + esc(t('projects')) + '</span><strong>' + projects.length + '</strong></div><div><span>' + esc(t('tasks')) + '</span><strong>' + (counts.queued + counts.running) + '</strong></div><div><span>' + esc(t('sourcesNav')) + '</span><strong>' + docsAll.length + '</strong></div><div><span>' + esc(t('reports')) + '</span><strong>' + reportsAll.length + '</strong></div></div>' +
      '<div class="mf-grid">' +
      card(t('recentProjects'), projects.length ? projects.slice(0, 8).map(function (p) { return '<button class="mf-list-item" data-open="' + esc(p.id) + '"><strong>' + esc(p.name) + '</strong><small>' + esc(p.status === 'archived' ? t('archive') : '') + ' ' + esc(p.updated) + '</small></button>'; }).join('') : '<p class="mf-muted">' + esc(t('noProjects')) + '</p>', '<button class="mf-btn primary" id="createCardBtn">' + esc(t('createProject')) + '</button>') +
      card(t('tasksStatus'), '<ul class="mf-stats"><li>' + esc(t('pending')) + ': ' + counts.queued + '</li><li>' + esc(t('working')) + ': ' + counts.running + '</li><li>' + esc(t('done')) + ': ' + counts.succeeded + '</li><li>' + esc(t('failed')) + ': ' + counts.failed + '</li></ul>') +
      card(t('recentReports'), reportsAll.slice(0, 5).map(function (r) { return '<div class="mf-list-item">' + esc(r.title) + '</div>'; }).join('') || '<p class="mf-muted">—</p>') +
      card(t('sourcesAdded'), '<p class="mf-big">' + docsAll.length + '</p>') +
      card(t('indexingStatus'), '<p>' + esc(t('indexed')) + ': ' + chunks + ' ' + esc(t('chunkUnit')) + '</p><p class="mf-muted">' + esc(t('embedderNote')) + '</p>') +
      card(t('modelStatus'), '<p>' + provStatus + '</p><p class="mf-muted">' + esc(t('offlineNote')) + '</p>') +
      '</div>';
    Array.prototype.forEach.call(document.querySelectorAll('#createBtn, #createCardBtn'), function (cb) { cb.addEventListener('click', function () { state.section = 'projects'; render(); }); });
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
      '<div class="mf-card"><div class="mf-row-actions">' + (FS.HandleFS.supported() ? '<button class="mf-btn" type="button" id="pFolderPick">' + esc(t('projectFolderPick')) + '</button>' : '') + '</div><p class="mf-muted" id="pFolderName">' + esc(FS.HandleFS.supported() ? t('projectFolderNone') : t('projectFolderUnsupported')) + '</p></div>' +
      '<button class="mf-btn primary" type="submit">' + esc(t('createProject')) + '</button></form>' +
      '<h3>' + esc(t('recentProjects')) + '</h3><div class="mf-projects">' +
      (projects.length ? projects.map(projectRow).join('') : '<p class="mf-muted">' + esc(t('noProjects')) + '</p>') + '</div>';
    var pendingFolder = null, pfBtn = document.getElementById('pFolderPick');
    if (pfBtn) pfBtn.addEventListener('click', async function () {
      try { var pk = await FS.HandleFS.pick({ mode: 'readwrite' }); if (!(await pk.ensurePermission('readwrite'))) { toast(t('failed'), 'err'); return; } pendingFolder = pk; document.getElementById('pFolderName').textContent = t('projectFolderChosen') + pk.name; }
      catch (err) { if (err.name !== 'AbortError') toast(err.message, 'err'); }
    });
    document.getElementById('createForm').addEventListener('submit', async function (e) {
      e.preventDefault(); var name = document.getElementById('pName').value.trim(); if (!name) return;
      var structureOn = document.getElementById('pStructure').checked;
      var project = await state.projects.create({ name: name, goal: document.getElementById('pGoal').value, description: document.getElementById('pDesc').value, structure: structureOn ? undefined : [] });
      await state.team.ensureSeed(project.id);
      state.project = project; stopAutoSync(); state.fs = null; state.linked = false; state.section = 'research';
      if (pendingFolder) {
        try {
          state.fs = pendingFolder; project = await state.projects.update(project.id, { workspace: { type: 'local', localPath: pendingFolder.name } }) || project; state.project = project;
          if (Handles) await Handles.saveHandle(state.store, project.id, pendingFolder.handle);
          state.linked = true; startAutoSync();
        } catch (linkErr) { state.fs = null; state.linked = false; toast(linkErr && linkErr.message || String(linkErr), 'err'); }
      }
      render();
    });
    bindProjectActions();
  }
  function projectRow(p) {
    var statusLabel = p.status === 'archived' ? t('statusArchived') : (p.status === 'active' ? t('statusActive') : p.status);
    var wsType = p.workspace && p.workspace.type;
    var wsLabel = wsType === 'local' ? t('workspaceLocal') : (wsType === 'bridge' ? t('workspaceBridge') : (wsType === 'inapp' ? t('workspaceInapp') : wsType));
    return '<div class="mf-project-row" data-status="' + esc(p.status || '') + '" data-workspace="' + esc(wsType || '') + '"><div><strong>' + esc(p.name) + '</strong><small>' + esc(p.goal || p.description || '') + '</small><small class="mf-muted">' + esc(statusLabel) + ' · ' + esc(wsLabel) + '</small></div>' +
      '<div class="mf-row-actions"><button class="mf-btn" data-open="' + esc(p.id) + '">' + esc(t('openProject')) + '</button>' +
      '<button class="mf-btn" data-archive="' + esc(p.id) + '">' + esc(t('archive')) + '</button>' +
      '<button class="mf-btn danger" data-delete="' + esc(p.id) + '">' + esc(t('delete')) + '</button></div></div>';
  }
  function bindProjectActions() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-open]'), function (b) { b.addEventListener('click', async function () { state.project = await state.projects.get(b.getAttribute('data-open')); await state.projects.setCurrent(state.project.id); stopAutoSync(); state.section = 'research'; render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-archive]'), function (b) { b.addEventListener('click', async function () { await state.projects.archive(b.getAttribute('data-archive')); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-delete]'), function (b) { b.addEventListener('click', async function () { if (!window.confirm(t('confirmDelete'))) return; try { await state.projects.remove(b.getAttribute('data-delete'), true); if (state.project && state.project.id === b.getAttribute('data-delete')) { stopAutoSync(); state.project = null; } render(); } catch (e) { toast(e && e.message ? e.message : t('deleteProjectFailed'), 'err'); } }); });
  }


  /* ---------------- NOVA EXPERIMENT LAB ---------------- */
  async function renderNova(content) {
    if (!state.project) return needProject(content);
    try {
      await Promise.all([
        loadResearchModule('ExplorerNovaBridge', 'research/nova-bridge.js?v=20261220pwa303'),
        loadResearchModule('ExplorerNovaRuntime', 'research/nova-runtime-client.js?v=20261220pwa303')
      ]);
    } catch (loadError) {
      content.innerHTML = '<div class="mf-empty"><h2>تعذر تحميل مختبر NOVA</h2><p class="mf-muted">' + esc(loadError && loadError.message ? loadError.message : 'فشل تحميل ملفات المختبر') + '</p></div>';
      return;
    }
    var bridge = window.ExplorerNovaBridge.create({ store: state.store, projectId: state.project.id });
    var example = {
      format: 'nova.graph/0.1',
      module: 'explorer_demo',
      graphs: [{ name: 'main', nodes: [
        { id: 'left', op: 'core.const', version: 1, inputs: {}, outputs: { value: 'i32' }, attributes: { value: 19 } },
        { id: 'right', op: 'core.const', version: 1, inputs: {}, outputs: { value: 'i32' }, attributes: { value: 23 } },
        { id: 'sum', op: 'core.i32.add.checked', version: 1, inputs: { left: 'left.value', right: 'right.value' }, outputs: { value: 'i32' }, attributes: {} }
      ], outputs: { answer: 'sum.value' } }]
    };
    content.innerHTML =
      '<h2>مختبر NOVA</h2><p class="mf-muted">المشروع الحالي: ' + esc(state.project.name) + '</p>' +
      '<section class="mf-card"><h3>الاتصال بالمفسّر المحلي</h3>' +
      '<p class="mf-muted">الخدمة تعمل على جهازك فقط عبر 127.0.0.1. الرمز يبقى في ذاكرة هذه الصفحة ولا يُحفظ في المشروع أو المتصفح.</p>' +
      '<label>عنوان الخدمة<input id="novaEndpoint" value="http://127.0.0.1:8765" dir="ltr" autocomplete="off"></label>' +
      '<label>رمز الوصول المحلي<input id="novaToken" type="password" autocomplete="off" spellcheck="false"></label>' +
      '<div class="mf-row-actions"><button class="mf-btn" type="button" id="novaHealth">فحص الاتصال</button><span id="novaStatus" class="mf-muted" role="status" aria-live="polite">لم يتم الاتصال بعد.</span></div></section>' +
      '<section class="mf-card"><h3>تنفيذ رسم NOVA</h3><p class="mf-muted">مثال أولي يحسب 19 + 23. عدّل الرسم إذا أردت تجربة عمليات NOVA المدعومة.</p>' +
      '<label>وحدة NOVA بصيغة JSON<textarea id="novaGraph" rows="16" dir="ltr" spellcheck="false"></textarea></label>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" type="button" id="novaRun">تنفيذ وحفظ النتيجة</button></div>' +
      '<pre id="novaResult" class="mf-code" aria-live="polite">لم يتم تنفيذ أي رسم.</pre></section>' +
      '<section class="mf-card"><h3>حفظ ملاحظة خام</h3><p class="mf-muted">احفظ القياسات كما وردت دون إسناد معنى مسبق لها. أضف الوحدات ومصدر القياس داخل البيانات الوصفية.</p>' +
      '<label>عنوان الملاحظة<input id="novaObservationTitle" value="ملاحظة إشارة خام"></label>' +
      '<label>مصدر القياس<input id="novaObservationSource" value="manual-observation"></label>' +
      '<label>بيانات JSON<textarea id="novaObservation" rows="5" dir="ltr" spellcheck="false">{"signal":[],"unit":"unknown","sampleRate":null,"conditions":{}}</textarea></label>' +
      '<button class="mf-btn" type="button" id="novaSaveObservation">حفظ الملاحظة في المشروع</button></section>' +
      '<section class="mf-card"><h3>سجل تجارب هذا المشروع</h3><div id="novaRecords" class="mf-list"><p class="mf-muted">جارٍ تحميل السجل…</p></div></section>';

    var graphInput = document.getElementById('novaGraph');
    graphInput.value = JSON.stringify(example, null, 2);
    var endpointInput = document.getElementById('novaEndpoint');
    var tokenInput = document.getElementById('novaToken');
    var status = document.getElementById('novaStatus');
    var result = document.getElementById('novaResult');
    var healthButton = document.getElementById('novaHealth');
    var runButton = document.getElementById('novaRun');
    var saveButton = document.getElementById('novaSaveObservation');

    function config() { return { endpoint: endpointInput.value.trim(), token: tokenInput.value }; }
    function busy(button, value) { button.disabled = value; }
    async function refreshRecords() {
      var records = await bridge.list();
      var host = document.getElementById('novaRecords');
      if (!host) return;
      host.innerHTML = records.length ? records.map(function (record) {
        return '<article class="mf-list-item"><strong>' + esc(record.title) + '</strong><small>' +
          esc(record.kind) + ' · ' + esc(record.source) + ' · ' + esc(record.createdAt) +
          ' · الدليل: غير متحقق</small><button class="mf-btn" type="button" data-nova-record="' + esc(record.id) + '">عرض JSON</button><pre hidden data-nova-payload="' + esc(record.id) + '">' +
          esc(JSON.stringify({ metadata: record.metadata, payload: record.payload }, null, 2)) + '</pre></article>';
      }).join('') : '<p class="mf-muted">لا توجد تجارب محفوظة في هذا المشروع بعد.</p>';
      Array.prototype.forEach.call(host.querySelectorAll('[data-nova-record]'), function (button) {
        button.addEventListener('click', function () {
          var pre = host.querySelector('[data-nova-payload="' + button.getAttribute('data-nova-record') + '"]');
          if (pre) { pre.hidden = !pre.hidden; button.textContent = pre.hidden ? 'عرض JSON' : 'إخفاء JSON'; }
        });
      });
    }

    healthButton.addEventListener('click', async function () {
      busy(healthButton, true); status.textContent = 'جارٍ فحص الخدمة…';
      try {
        var health = await window.ExplorerNovaRuntime.health(config());
        status.textContent = 'متصل — ' + String(health.service || 'NOVA') + ' v' + String(health.version || '?');
      } catch (error) { status.textContent = 'تعذر الاتصال: ' + String(error.message || error); }
      finally { busy(healthButton, false); }
    });

    runButton.addEventListener('click', async function () {
      busy(runButton, true); result.textContent = 'جارٍ التنفيذ…';
      try {
        var module = JSON.parse(graphInput.value);
        var saved = await window.ExplorerNovaRuntime.runAndSave({
          endpoint: endpointInput.value.trim(), token: tokenInput.value, module: module, graph: 'main',
          title: 'تنفيذ NOVA — ' + state.project.name, bridge: bridge
        });
        result.textContent = JSON.stringify(saved.result, null, 2);
        status.textContent = 'اكتمل التنفيذ وحُفظ السجل داخل المشروع.';
        await refreshRecords();
      } catch (error) {
        result.textContent = 'فشل التنفيذ أو الحفظ: ' + String(error.message || error);
      } finally { busy(runButton, false); }
    });

    saveButton.addEventListener('click', async function () {
      busy(saveButton, true);
      try {
        var payload = JSON.parse(document.getElementById('novaObservation').value);
        await bridge.save({
          kind: 'observation',
          title: document.getElementById('novaObservationTitle').value,
          source: document.getElementById('novaObservationSource').value,
          status: 'captured',
          metadata: { format: 'raw-observation/0.1', interpretation: 'none-assigned' },
          payload: payload
        });
        toast('تم حفظ الملاحظة الخام في المشروع.', 'ok');
        await refreshRecords();
      } catch (error) { toast('تعذر حفظ الملاحظة: ' + String(error.message || error), 'err'); }
      finally { busy(saveButton, false); }
    });

    await refreshRecords();
  }

  /* ---------------- RESEARCH SPACE ---------------- */
  async function renderResearch(content) {
    var convos = await state.store.byProject('conversations', state.project.id);
    content.innerHTML =
      '<h2>' + esc(t('researchSpace')) + '</h2><p class="mf-muted">' + esc(state.project.name) + ' · ' + esc(t('conversationsSaved')) + '</p>' +
      '<form class="mf-ask" id="askForm"><textarea id="q" aria-label="' + esc(t('askQuestion')) + '" rows="3" maxlength="4000" placeholder="' + esc(t('askQuestion')) + '"></textarea>' +
      '<div class="mf-research-meta"><span id="researchCharCount">0 / 4000</span><span>' + esc(t('researchShortcut')) + '</span></div>' +
      '<label class="mf-note"><input type="checkbox" id="useQuranpedia"> ' + esc(t('quranpediaConsent')) + '</label>' +
      '<div class="mf-ask-row"><button class="mf-btn" type="button" id="layersBtn">' + esc(t('understandingTitle')) + '</button><select id="mode" aria-label="' + esc(t('searchMode')) + '"><option value="hybrid">' + esc(t('hybrid')) + '</option><option value="keyword">' + esc(t('keyword')) + '</option><option value="semantic">' + esc(t('semantic')) + '</option></select>' +
      '<button class="mf-btn primary" type="submit" id="askBtn">' + esc(t('search')) + '</button>' +
      '<button class="mf-btn" type="button" id="teamBtn">' + esc(t('runTeam')) + '</button><button class="mf-btn" type="button" id="clearResearchBtn">' + esc(t('clear')) + '</button></div></form>' +
      '<div id="researchOut"></div>' +
      '<h3>' + esc(t('conversationsSaved')) + '</h3><div class="mf-convos">' + convos.slice(-10).reverse().map(function (c) { return '<button type="button" class="mf-convo" data-research-query="' + esc(c.question) + '"><strong>' + esc(c.question) + '</strong><small>' + esc(c.created) + ' · ' + esc(c.verified ? t('verified') : t('notVerified')) + '</small></button>'; }).join('') + '</div>';
    var question = document.getElementById('q'), count = document.getElementById('researchCharCount');
    var updateCount = function () { if (count) count.textContent = question.value.length + ' / 4000'; };
    question.addEventListener('input', updateCount);
    question.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); document.getElementById('askForm').requestSubmit(); } });
    document.getElementById('askForm').addEventListener('submit', async function (e) { e.preventDefault(); await runResearch(false); });
    document.getElementById('layersBtn').addEventListener('click', function () { state.section = 'understanding'; render(); });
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
      var tafsirEvidence = [], tafsirWarnings = [], tafsirClient = null;
      var useQuranpedia = document.getElementById('useQuranpedia');
      if (window.MufassirTafsirRAG && useQuranpedia && useQuranpedia.checked) {
        try {
          tafsirClient = window.MufassirTafsirRAG.createClient();
          var retrieved = await tafsirClient.retrieve(q, state.quranCorpus, {
            quranSearch: function (corpus, query, limit) { return Quran.search(corpus, query, limit); },
            maxAyahs: 6, maxBooks: 5, concurrency: 3
          });
          tafsirEvidence = retrieved.evidence || [];
          tafsirWarnings = retrieved.warnings || [];
          quranReferences = quranReferences.concat(retrieved.refs || []);
        } catch (tafsirError) { tafsirWarnings.push('تعذر استرجاع كتب التفسير مباشرة: ' + (tafsirError.message || 'خطأ غير معروف')); }
      }
      var retrieveGapEvidence = tafsirClient ? async function (gapQuery) {
        var extra = await tafsirClient.retrieve(gapQuery, state.quranCorpus, {
          quranSearch: function (corpus, query, limit) { return Quran.search(corpus, query, limit); },
          maxAyahs: 4, maxBooks: 3, concurrency: 2
        });
        tafsirWarnings = tafsirWarnings.concat(extra.warnings || []);
        (extra.refs || []).forEach(function (ref) {
          if (!quranReferences.some(function (x) { return x.surah_number === ref.surah_number && x.ayah_number === ref.ayah_number; })) quranReferences.push(ref);
        });
        return extra.evidence || [];
      } : null;
      var result, reviewer = null, subtasks = [];
      if (useTeam) {
        var r = await state.team.runResearch(state.project.id, q, {
          kb: state.kb, k: 8, generate: generate, researchGenerate: generate, agentGenerate: agentGenerate,
          projectProvider: state.provider, defaultProvider: state.provider, quranReferences: quranReferences,
          externalEvidence: tafsirEvidence, retrieveExternalEvidence: retrieveGapEvidence, maxExternalGapQueries: 2, understandingLayers: state.understandingLayers
        });
        result = r.draft; reviewer = r.reviewer; subtasks = r.subtasks;
      } else {
        result = await Research.research(state.kb, state.project.id, q, {
          mode: mode, k: 8, generate: generate, quranReferences: quranReferences,
          externalEvidence: tafsirEvidence, retrieveExternalEvidence: retrieveGapEvidence, maxExternalGapQueries: 2, understandingLayers: state.understandingLayers
        });
      }
      result.quranReferences = quranReferences.slice(0, 12);
      result.tafsirEvidence = tafsirEvidence;
      result.tafsirWarnings = tafsirWarnings;
      result.quranVerses = quranReferences.map(function (ref) { var ayah = state.quranCorpus && Quran.getAyah(state.quranCorpus, ref.surah_number, ref.ayah_number); return ayah ? { surah_number: ref.surah_number, surah_name: ref.surah_name, ayah_number: ref.ayah_number, text: ayah.text } : null; }).filter(Boolean);
      state.lastResearch = result;
      // save conversation per project
      await state.store.put('conversations', { id: U.uuid(), projectId: state.project.id, question: q, created: U.now(), verified: result.verified, resultId: result.id });
      await state.projects.addLog(state.project.id, 'research.run', { question: q, verified: result.verified, team: useTeam });
      out.innerHTML = renderResearchResult(result, reviewer, subtasks);
      bindReportButtons(result);
      bindCitationButtons(result);
    } catch (e) { out.innerHTML = '<p class="mf-error">' + esc(t('failed')) + ': ' + esc(e.message) + '</p>'; }
  }

  /* "سورة الأعراف (7)" when the imported Quran is loaded; falls back to the number only. */
  function surahLabel(number) {
    var c = state.quranCorpus, sr = c && Array.isArray(c.surahs) ? c.surahs.filter(function (x) { return x.number === Number(number); })[0] : null;
    return sr && sr.name ? sr.name + ' (' + number + ')' : String(number);
  }

  function renderResearchResult(r, reviewer, subtasks) {
    var cats = {}; (r.claims || []).forEach(function (c) { (cats[c.category] = cats[c.category] || []).push(c); });
    var catHtml = Object.keys(cats).map(function (cat) { return '<div class="mf-cat"><h4>' + esc(cat) + '</h4><ul>' + cats[cat].map(function (c) { return '<li>' + esc(c.text) + ' ' + cites(c.citations) + '</li>'; }).join('') + '</ul></div>'; }).join('');
    var quranHtml = (r.quranVerses || []).map(function (ref) { return '<div class="mf-quran-citation"><strong>' + esc(ref.surah_name || (t('surahWord') + ' ' + ref.surah_number)) + ' · ' + esc(t('ayahLabel')) + ' ' + esc(ref.ayah_number) + '</strong><p>' + esc(ref.text || '') + '</p></div>'; }).join('');
    var tafsirHtml = (r.tafsirEvidence || []).map(function (e) {
      return '<article class="mf-cat"><h4>' + esc(e.book || e.file || t('tafsirBookFallback')) + (e.author ? ' — ' + esc(e.author) : '') + '</h4><p>' + esc(e.text || '') + '</p><small>' + esc(t('surahWord') + ' ' + surahLabel(e.surah_number) + '، ' + t('ayahWordShort') + ' ' + e.ayah_number) + (e.part != null ? ' · ' + esc(t('partLabel')) + ' ' + esc(e.part) : '') + (e.page != null ? ' · ' + esc(t('page')) + ' ' + esc(e.page) : '') + '</small><p><a href="' + esc(safeHref(e.sourceUrl, 'https://quranpedia.net')) + '" target="_blank" rel="noopener noreferrer">' + esc(t('sourceQuranpedia')) + '</a></p></article>';
    }).join('');
    var tafsirWarningHtml = (r.tafsirWarnings || []).length ? '<p class="mf-muted">' + esc(r.tafsirWarnings.join('؛ ')) + '</p>' : '';
    var retrievalErrorHtml = (r.retrievalErrors || []).length
      ? '<h4>' + esc(t('retrievalErrorsTitle')) + '</h4><ul class="mf-muted">' + r.retrievalErrors.map(function (item) {
          return '<li>' + esc(item.query || t('unspecifiedQuery')) + ': ' + esc(item.error || t('unspecifiedError')) + '</li>';
        }).join('') + '</ul>' : '';
    var limitationsHtml = (r.limitations || []).length
      ? '<h4>' + esc(t('limitationsTitle')) + '</h4><ul class="mf-muted">' + r.limitations.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>' : '';
    var lensesHtml = (r.lenses || []).length
      ? '<h3>' + esc(t('lensesTitle')) + '</h3><div class="mf-lenses">' + r.lenses.map(function (lens) {
          var state = lens.status === 'applied' ? t('lensAppliedPrefix') + (lens.evidenceCount || 0)
            : (lens.status === 'failed' ? t('lensFailedPrefix') + (lens.error || '')
              : (lens.status === 'reflection-only' ? t('lensReflection')
                : (lens.status === 'hypothesis-only' ? t('lensHypothesis') : t('lensNoExtra'))));
          return '<article class="mf-cat"><h4>' + esc(lens.title || lens.key) + '</h4>' +
            (lens.agent ? '<small>' + esc(t('lensAgentPrefix')) + esc(lens.agent) + '</small>' : '') +
            '<p>' + esc(lens.rule || '') + '</p>' +
            (lens.query ? '<small>' + esc(t('lensQueryPrefix')) + esc(lens.query) + '</small>' : '') + '<p class="mf-muted">' + esc(state) + '</p>' +
            ((lens.evidence || []).length ? '<p>' + esc(t('witnessesLabel')) + cites(lens.evidence) + '</p>' : '') + '</article>';
        }).join('') + '</div>' : '';
    return '<section class="mf-result">' +
      '<div class="mf-result-head"><span class="mf-badge ' + (r.verified ? 'ok' : 'warn') + '">' + esc(r.verified ? t('verified') : t('notVerified')) + '</span>' +
      '<span>' + esc(t('confidence')) + ': ' + (r.confidence != null ? Math.round(r.confidence * 100) + '%' : '—') + '</span>' +
      (reviewer ? '<span>' + esc(t('independentReviewer')) + esc(reviewer) + '</span>' : '') + '</div>' +
      '<h3>' + esc(t('findings')) + '</h3><div class="mf-findings">' + esc(r.finalAnswer || r.answerDraft || '').replace(/\n/g, '<br>') + '</div>' +
      (catHtml ? '<h3>' + esc(t('categoriesSeparated')) + '</h3>' + catHtml : '') +
      (quranHtml ? '<h3>' + esc(t('quranVersesRetrieved')) + '</h3><div class="mf-quran-citations">' + quranHtml + '</div>' : '') +
      (tafsirHtml ? '<h3>' + esc(t('tafsirEvidenceTitle')) + '</h3><div class="mf-tafsir-evidence">' + tafsirHtml + '</div>' : '') + tafsirWarningHtml +
      retrievalErrorHtml + limitationsHtml + lensesHtml +
      (r.modelAnalysis && r.modelAnalysis.status === 'validated' && r.modelAnalysis.displayable === true
        ? '<div class="mf-model-analysis"><h4>' + esc(t('modelAnalysisHeading')) + '</h4><p class="mf-muted">' + esc(t('modelAnalysisDisclaimer')) + '</p><ul>' +
          (r.modelAnalysis.claims || []).map(function (claim) { return '<li>' + esc(claim.text) + ' ' + cites(claim.citations) + '</li>'; }).join('') + '</ul></div>'
        : (r.modelAnalysis ? '<p class="mf-muted">' + esc(t('modelAnalysisBlocked')) + '</p>' : '')) +
      (r.missing && r.missing.length ? '<h4>' + esc(t('missingInfo')) + '</h4><ul>' + r.missing.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' : '') +
      (r.conflicts && r.conflicts.length ? '<h4>' + esc(t('potentialConflicts')) + '</h4><ul>' + r.conflicts.map(function (c) { return '<li>' + esc(c.note || c.claim) + '</li>'; }).join('') + '</ul>' : '') +
      '<h4>' + esc(t('sources')) + '</h4><ul class="mf-cites">' + (r.evidence || []).slice(0, 12).map(function (e) { return '<li>' + citeLine(e) + '</li>'; }).join('') + '</ul>' +
      '<div class="mf-report-actions"><button class="mf-btn primary" id="genReport">' + esc(t('generateReport')) + '</button></div>' +
      '</section>';
  }
  function citeLabel(c) { return (c.file || t('sourceFallback')) + (c.page != null ? ' ' + t('pageShort') + c.page : (c.section ? ' ' + c.section : '')); }
  function citeButton(c, content) {
    if (!c || !c.chunkId) return content;
    return '<button type="button" class="mf-cite-open" data-chunk-id="' + esc(c.chunkId) + '" aria-label="' + esc(t('citeOpenLabel')) + '">' + content + '</button>';
  }
  function cites(citations) {
    if (!citations || !citations.length) return '';
    return '<span class="mf-citelist">[' + citations.map(function (c) { return citeButton(c, esc(citeLabel(c))); }).join('؛ ') + ']</span>';
  }
  function citeLine(e) {
    var content = '<strong>' + esc(e.file || t('sourceFallback')) + '</strong>' +
      (e.page != null ? ' — ' + esc(t('page')) + ' ' + esc(e.page) : '') +
      (e.section ? ' — ' + esc(t('section')) + ' ' + esc(e.section) : '') +
      '<small>' + esc(e.snippet || '') + '</small>';
    return citeButton(e, content);
  }
  function bindCitationButtons(result) {
    Array.prototype.forEach.call(document.querySelectorAll('.mf-cite-open'), function (button) {
      button.addEventListener('click', function () { openSourcePreview(result, button.getAttribute('data-chunk-id')); });
    });
  }
  async function openSourcePreview(result, chunkId) {
    var evidence = (result.evidence || []).filter(function (item) { return item.chunkId === chunkId; })[0] || null;
    if (!evidence) { toast('لم يُعثر على سجل هذا الاستشهاد.', 'err'); return; }
    var target = evidence, neighbors = [], doc = null;
    if (evidence.docId && state.store) {
      try {
        target = await state.store.get('chunks', chunkId) || evidence;
        doc = await state.store.get('docs', evidence.docId);
        var all = await state.store.all('chunks');
        neighbors = (all || []).filter(function (item) { return item.docId === evidence.docId; })
          .sort(function (a, b) { return (a.chunkIndex || 0) - (b.chunkIndex || 0); });
      } catch (error) { neighbors = []; target = evidence; }
    }
    var modal = document.createElement('div');
    modal.className = 'mf-source-preview-backdrop';
    modal.innerHTML = '<section class="mf-source-preview" role="dialog" aria-modal="true" aria-labelledby="mfSourcePreviewTitle">' +
      '<header><div><h2 id="mfSourcePreviewTitle">معاينة المصدر</h2><p class="mf-source-preview-meta"></p></div>' +
      '<button type="button" class="mf-btn mf-source-preview-close" aria-label="إغلاق">إغلاق</button></header>' +
      '<div class="mf-source-preview-context"></div></section>';
    document.body.appendChild(modal);
    var meta = modal.querySelector('.mf-source-preview-meta');
    var context = modal.querySelector('.mf-source-preview-context');
    var info = [doc && doc.name || evidence.file || 'مصدر خارجي'];
    if (evidence.page != null) info.push('الصفحة ' + evidence.page);
    if (evidence.section) info.push('القسم ' + evidence.section);
    if (evidence.charStart != null && evidence.charEnd != null) info.push('الموضع ' + evidence.charStart + '–' + evidence.charEnd);
    if (doc && doc.sourcePath) info.push('المسار ' + doc.sourcePath);
    meta.textContent = info.join(' · ');
    function appendChunk(item, isTarget) {
      var article = document.createElement('article');
      article.className = 'mf-source-preview-chunk' + (isTarget ? ' is-target' : '');
      var heading = document.createElement('h3');
      heading.textContent = (item.page != null ? 'صفحة ' + item.page + ' · ' : '') + (item.section || item.file || 'نص المصدر');
      var pre = document.createElement('pre');
      var text = String(item.text || '');
      var quote = isTarget ? String(evidence.snippet || '').replace(/(?:…|\\.{3})\s*$/, '').trim() : '';
      var at = quote ? text.indexOf(quote) : -1;
      if (at >= 0) {
        pre.appendChild(document.createTextNode(text.slice(0, at)));
        var mark = document.createElement('mark'); mark.textContent = quote; pre.appendChild(mark);
        pre.appendChild(document.createTextNode(text.slice(at + quote.length)));
      } else pre.textContent = text;
      article.appendChild(heading); article.appendChild(pre); context.appendChild(article);
    }
    if (neighbors.length) {
      var at = neighbors.findIndex(function (item) { return item.id === chunkId; });
      if (at >= 0) neighbors.slice(Math.max(0, at - 1), Math.min(neighbors.length, at + 2)).forEach(function (item) { appendChunk(item, item.id === chunkId); });
      else appendChunk(target, true);
    } else appendChunk(target, true);
    if (evidence.sourceUrl && /^https?:\/\//i.test(evidence.sourceUrl)) {
      var link = document.createElement('a'); link.href = evidence.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = 'فتح المصدر الأصلي في تبويب جديد'; link.className = 'mf-source-preview-link'; context.appendChild(link);
    }
    var previousFocus = document.activeElement;
    function close() { document.removeEventListener('keydown', onKey); modal.remove(); if (previousFocus && previousFocus.focus) previousFocus.focus(); }
    function onKey(event) { if (event.key === 'Escape') close(); }
    modal.querySelector('.mf-source-preview-close').addEventListener('click', close);
    modal.addEventListener('click', function (event) { if (event.target === modal) close(); });
    document.addEventListener('keydown', onKey);
    modal.querySelector('.mf-source-preview-close').focus();
  }
  function bindReportButtons(result) { var b = document.getElementById('genReport'); if (b) b.addEventListener('click', async function () { await generateReportFrom(result); }); }


  /* ---------------- QURAN CORPUS ---------------- */
  /* ---------------- MURATTAL AUDIO (Abdul Basit, Hafs) — streamed from mp3quran.net ---------------- */
  var RECITATION_BASE = 'https://server7.mp3quran.net/basit/';
  var RECITATION_BACKUP = 'https://archive.org/download/abdulbasit-murratal/';
  var RECITATION_STYLES = { murattal: '', mujawwad: 'Almusshaf-Al-Mojawwad/' };
  var SURAH_NAMES = 'الفاتحة,البقرة,آل عمران,النساء,المائدة,الأنعام,الأعراف,الأنفال,التوبة,يونس,هود,يوسف,الرعد,إبراهيم,الحجر,النحل,الإسراء,الكهف,مريم,طه,الأنبياء,الحج,المؤمنون,النور,الفرقان,الشعراء,النمل,القصص,العنكبوت,الروم,لقمان,السجدة,الأحزاب,سبأ,فاطر,يس,الصافات,ص,الزمر,غافر,فصلت,الشورى,الزخرف,الدخان,الجاثية,الأحقاف,محمد,الفتح,الحجرات,ق,الذاريات,الطور,النجم,القمر,الرحمن,الواقعة,الحديد,المجادلة,الحشر,الممتحنة,الصف,الجمعة,المنافقون,التغابن,الطلاق,التحريم,الملك,القلم,الحاقة,المعارج,نوح,الجن,المزمل,المدثر,القيامة,الإنسان,المرسلات,النبأ,النازعات,عبس,التكوير,الانفطار,المطففين,الانشقاق,البروج,الطارق,الأعلى,الغاشية,الفجر,البلد,الشمس,الليل,الضحى,الشرح,التين,العلق,القدر,البينة,الزلزلة,العاديات,القارعة,التكاثر,العصر,الهمزة,الفيل,قريش,الماعون,الكوثر,الكافرون,النصر,المسد,الإخلاص,الفلق,الناس'.split(',');
  /* The player lives in its own bar outside #content, so changing section, re-rendering or syncing never destroys it:
     recitation keeps playing until the user pauses or closes it. */
  var recitation = null, letterTrack = { number: 0, letters: null };
  function surahName(n) { return SURAH_NAMES[n - 1] || ('' + n); }
  /* per-ayah start/end (seconds) from mp3quran's public timing API; used only if its last end matches the real audio length */
  async function loadAyahTiming(n, style) {
    var read = style === 'mujawwad' ? 53 : 51;
    try {
      var res = await fetch('https://www.mp3quran.net/api/v3/ayat_timing?surah=' + n + '&read=' + read, { cache: 'force-cache' });
      if (!res.ok) return null;
      var arr = await res.json();
      if (!Array.isArray(arr) || !arr.length) return null;
      var out = arr.map(function (x) { return { a: Number(x.ayah), s: Number(x.start_time) / 1000, e: Number(x.end_time) / 1000 }; }).filter(function (x) { return isFinite(x.s) && isFinite(x.e) && x.e > x.s; });
      return out.length ? out : null;
    } catch (e) { return null; }
  }
  function ensureRecitation() {
    if (recitation) return recitation;
    var bar = document.createElement('div');
    bar.id = 'mfRecBar'; bar.className = 'mf-rec-bar'; bar.hidden = true;
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'مشغّل التلاوة');
    bar.innerHTML = '<div class="mf-rec-head"><strong id="mfRecTitle"></strong><button type="button" id="mfRecClose" class="mf-btn" aria-label="إيقاف وإغلاق المشغّل">✕</button></div>' +
      '<audio id="mfRecAudio" controls preload="metadata"></audio><div id="mfRecStatus" class="mf-muted" aria-live="polite"></div>';
    document.body.appendChild(bar);
    var r = recitation = { bar: bar, audio: bar.querySelector('#mfRecAudio'), title: bar.querySelector('#mfRecTitle'), status: bar.querySelector('#mfRecStatus'), style: 'murattal', number: 1, sources: [], wanted: false, onChange: null };
    function changed() { if (r.onChange) r.onChange(); }
    function setSession() {
      if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
      try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'سورة ' + surahName(r.number), artist: 'الشيخ عبد الباسط عبد الصمد', album: r.style === 'mujawwad' ? 'المصحف المجوّد' : 'المصحف المرتل' }); } catch (e) { /* optional */ }
    }
    r.useSource = function (src) {
      if (src.cors) r.audio.crossOrigin = 'anonymous'; else r.audio.removeAttribute('crossorigin');
      r.audio.src = src.url;
    };
    r.load = function (number, style, play) {
      if (number < 1 || number > 114) return;
      r.number = number; if (style) r.style = style;
      var file = ('00' + number).slice(-3) + '.mp3';
      var main = RECITATION_BASE + RECITATION_STYLES[r.style] + file;
      /* cors:true sources can be analysed by the cymatics screens; the last, plain one only plays */
      r.sources = [{ url: main, cors: true }];
      if (r.style === 'murattal') r.sources.push({ url: RECITATION_BACKUP + file, cors: true });
      if (!r.audio.__resSource) r.sources.push({ url: main, cors: false });
      r.wanted = !!play; r.status.textContent = '';
      r.title.textContent = (r.style === 'mujawwad' ? 'مجوّد' : 'مرتل') + ' — ' + number + ' · ' + surahName(number);
      r.bar.hidden = false; document.body.classList.add('mf-rec-open');
      r.useSource(r.sources.shift());
      if (play) { var started = r.audio.play(); if (started) started.catch(function () {}); }
      setSession(); changed();
    };
    r.close = function () { r.wanted = false; try { r.audio.pause(); } catch (e) {} r.bar.hidden = true; document.body.classList.remove('mf-rec-open'); };
    r.audio.addEventListener('play', function () { r.wanted = true; });
    r.audio.addEventListener('ended', function () { r.load(r.number + 1, null, true); });
    r.audio.addEventListener('error', function () {
      var failed = r.audio.currentSrc || r.audio.src;
      if (r.sources.length) {
        r.status.textContent = 'جارٍ تجربة مصدر بديل…';
        r.useSource(r.sources.shift());
        if (r.wanted) { var again = r.audio.play(); if (again) again.catch(function () {}); }
        return;
      }
      r.status.innerHTML = 'تعذر تشغيل التلاوة (رمز ' + (r.audio.error ? r.audio.error.code : 0) + '). <a href="' + esc(encodeURI(failed)) + '" target="_blank" rel="noopener">افتح ملف الصوت مباشرة</a>';
    });
    bar.querySelector('#mfRecClose').addEventListener('click', r.close);
    if ('mediaSession' in navigator) {
      [['play', function () { r.audio.play(); }], ['pause', function () { r.audio.pause(); }],
       ['previoustrack', function () { r.load(r.number - 1, null, true); }], ['nexttrack', function () { r.load(r.number + 1, null, true); }]]
        .forEach(function (h) { try { navigator.mediaSession.setActionHandler(h[0], h[1]); } catch (e) { /* unsupported action */ } });
    }
    return r;
  }
  function mountRecitation(box) {
    var r = ensureRecitation();
    box.innerHTML = '<div class="mf-card"><h3>المصحف المرتل والمجود — الشيخ عبد الباسط عبد الصمد</h3><p class="mf-muted">البث من mp3quran.net ويحتاج اتصالاً بالإنترنت. يستمر التشغيل أثناء التنقل بين الأقسام حتى توقفه من المشغّل السفلي.</p>' +
      '<label>التلاوة<select id="recStyle"><option value="murattal">مرتل</option><option value="mujawwad">مجود</option></select></label>' +
      '<label>السورة<select id="recSurah">' + SURAH_NAMES.map(function (n, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + ' — ' + n + '</option>'; }).join('') + '</select></label>' +
      '<div class="mf-row-actions"><button class="mf-btn" id="recPlay" type="button">▶ تشغيل</button><button class="mf-btn" id="recPrev" type="button">السورة السابقة</button><button class="mf-btn" id="recNext" type="button">السورة التالية</button></div></div>';
    var select = box.querySelector('#recSurah'), style = box.querySelector('#recStyle');
    function sync() { select.value = String(r.number); style.value = r.style; }
    sync(); r.onChange = sync;
    select.addEventListener('change', function () { r.load(Number(select.value), style.value, true); });
    style.addEventListener('change', function () { r.load(Number(select.value), style.value, true); });
    box.querySelector('#recPlay').addEventListener('click', function () { if (r.bar.hidden || !r.audio.src) r.load(Number(select.value), style.value, true); else { r.wanted = true; var p = r.audio.play(); if (p) p.catch(function () {}); } });
    box.querySelector('#recPrev').addEventListener('click', function () { r.load(r.number - 1, style.value, true); });
    box.querySelector('#recNext').addEventListener('click', function () { r.load(r.number + 1, style.value, true); });
  }

  async function renderQuran(content) {
    content.innerHTML = '<h2>' + esc(t('quranTitle')) + '</h2><p class="mf-note">' + esc(t('quranWorkspaceNote')) + '</p><div id="quranRecitation"></div><div id="quranWorkspace"><p class="mf-muted">' + esc(t('quranLoading')) + '</p></div>';
    mountRecitation(content.querySelector('#quranRecitation'));
    var corpus = null, loadError = null;
    try { corpus = await Quran.load({ store: state.store }); }
    catch (e) {
      loadError = e;
    }
    if (!corpus) {
      var ws0 = document.getElementById('quranWorkspace'); if (!ws0) return;
      ws0.innerHTML =
        (loadError ? '<p class="mf-error">' + esc(t('quranLoadError')) + esc(loadError.message) + '</p>' : '') +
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
    var ws1 = document.getElementById('quranWorkspace'); if (!ws1) return;
    ws1.innerHTML =
      '<div class="mf-card"><div class="mf-quran-stats"><strong>' + corpus.surah_count + esc(t('quranSurahsCount')) + '</strong><strong>' + corpus.ayah_count + esc(t('quranAyahsCount')) + '</strong></div>' +
      '<p class="mf-muted">' + esc(t('quranSourceLabel')) + esc(corpus.source && corpus.source.file_name || t('quranLocalFile')) + esc(hashLabel) + '</p>' +
      '<p class="mf-muted">' + esc(t('quranProvenanceLabel')) + esc(corpus.source && corpus.source.provenance || t('quranProvenanceUnknown')) + '</p>' +
      '<div class="mf-quran-controls"><label>' + esc(t('quranSurahLabel')) + '<select id="quranSurah">' + options + '</select></label>' +
      '<label>' + esc(t('quranSearchLabel')) + '<input id="quranQuery" type="search" aria-label="' + esc(t('quranSearchLabel')) + '" placeholder="' + esc(t('quranSearchPlaceholder')) + '" /></label>' +
      '<div class="mf-quran-search-actions"><button class="mf-btn primary" id="quranSearch" type="button">' + esc(t('search')) + '</button><button class="mf-btn" id="quranClearSearch" type="button">' + esc(t('clear')) + '</button></div></div>' +
      '<div id="quranSearchSummary" class="mf-quran-search-summary" aria-live="polite"></div><div id="quranSearchResults" class="mf-quran-results" aria-live="polite"></div></div>' +
      '<div class="mf-card"><h3>تحقق من اقتباس</h3><p class="mf-muted">أدخل رقم السورة والآية والنص المقتبس؛ يُقارَن بالمصحف المستورد حرفياً.</p><div class="mf-row"><label>رقم السورة<input id="vqSurah" type="number" min="1" max="114" /></label><label>رقم الآية<input id="vqAyah" type="number" min="1" /></label></div><label>النص المقتبس<textarea id="vqQuote" rows="2"></textarea></label><button class="mf-btn primary" id="vqBtn" type="button">تحقق</button><div id="vqResult" class="mf-muted" aria-live="polite"></div></div>' +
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
      var mark = function (text) { var raw = String(text == null ? '' : text); var terms = query.split(/\s+/).filter(Boolean).slice(0, 8).map(function (term) { return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }); if (!terms.length) return esc(raw); var re = new RegExp('(' + terms.join('|') + ')', 'gi'); return raw.split(re).map(function (piece, idx) { return idx % 2 ? '<mark>' + esc(piece) + '</mark>' : esc(piece); }).join(''); };
      box.innerHTML = results.length ? results.map(function (r) {
        return '<div class="mf-quran-result"><button type="button" class="mf-quran-result-main" data-quran-surah="' + esc(r.surah_number) + '" data-quran-ayah="' + esc(r.ayah_number) + '"><strong>' + esc(r.surah_name) + ' · ' + esc(t('ayahLabel')) + ' ' + esc(r.ayah_number) + '</strong><span>' + mark(r.text) + '</span><small>' + esc(r.match_type === 'phrase' ? t('matchPhrase') : r.match_type === 'all_terms' ? t('matchAllTerms') : t('matchPartial')) + '</small></button><button type="button" class="mf-btn mf-quran-copy" data-result-copy="' + esc(r.surah_number) + ':' + esc(r.ayah_number) + '">⧉ ' + esc(t('copy')) + '</button></div>';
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
    document.getElementById('vqBtn').addEventListener('click', function () { var out = document.getElementById('vqResult'); var r = Quran.verifyQuote(corpus, Number(document.getElementById('vqSurah').value), Number(document.getElementById('vqAyah').value), document.getElementById('vqQuote').value); var msgs = { exact_substring: 'مطابق حرفياً لنص الآية المستورد.', quote_rejected: 'غير مطابق: النص ليس جزءاً حرفياً من هذه الآية.', invalid_reference: 'مرجع غير صالح: تحقق من رقم السورة والآية.', empty_quote: 'أدخل النص المقتبس.', quote_too_short: 'الاقتباس قصير جداً للتحقق.' }; out.textContent = (r.ok ? '✅ ' : '❌ ') + (msgs[r.status] || r.status); });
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
      '<div class="mf-row-actions"><label class="mf-btn">' + esc(t('addSource')) + '<input type="file" id="fileInput" multiple hidden /></label><label class="mf-btn primary">استيراد كتب التفسير إلى RAG<input type="file" id="tafsirInput" accept=".txt,.md,.html,.pdf,.docx" multiple hidden /></label>' +
      '<label class="mf-btn">' + esc(t('linkFolder')) + ' (webkitdirectory)<input type="file" id="dirInput" webkitdirectory hidden /></label>' +
      (canPick ? '<button class="mf-btn primary" id="pickFolder">' + esc(t('linkFolder')) + '</button>' : '') +
      '</div><p class="mf-muted">' + esc(t('browserLimits')) + '</p>' +
      '<div class="mf-sync-row"><button class="mf-btn" id="syncNow">' + esc(t('syncNow')) + '</button><button class="mf-btn" id="reconnectFolder">' + esc(t('reconnectFolder')) + '</button><button class="mf-btn" id="unlinkFolder">' + esc(t('unlinkFolder')) + '</button><span id="syncStatus" class="mf-muted"></span></div>' +
      '<details class="mf-details"><summary>' + esc(t('secureBridge')) + '</summary>' +
      '<form id="bridgeForm" class="mf-form"><label>Bridge URL<input id="bUrl" value="http://127.0.0.1:8787" /></label><label>Token<input id="bToken" type="password" autocomplete="off" /></label><label>Root id<input id="bRoot" value="root0" /></label><button class="mf-btn" type="submit">' + esc(t('connect')) + '</button></form></details></div>' +
      '<div id="fsBrowser"></div><div id="indexProgress"></div>' +
      '<h3>' + esc(t('sourcesAdded')) + ' (' + docs.length + ')</h3><div class="mf-sources">' +
      docs.map(function (d) { return '<div class="mf-source"><div><strong>' + esc(d.name) + '</strong><small>' + esc(d.format) + ' · ' + esc(d.chunkCount) + ' ' + esc(t('chunkUnit')) + ' · ' + esc(d.status) + (d.quran ? ' · ⭐ ' + esc(t('quranTag')) : '') + '</small>' + (d.error ? '<small class="mf-error">' + esc(d.error) + '</small>' : '') + '</div><div class="mf-row-actions">' + (d.quran ? '' : '<button class="mf-btn" data-quran="' + esc(d.id) + '">' + esc(t('chooseQuranFile')) + '</button>') + '<button class="mf-btn danger" data-remove-doc="' + esc(d.id) + '">' + esc(t('delete')) + '</button></div></div>'; }).join('') + '</div>' +
      '<div class="mf-card"><h3>' + esc(t('searchKb')) + '</h3><form id="kbSearch"><input id="kbQ" aria-label="' + esc(t('searchKb')) + '" placeholder="' + esc(t('searchKb')) + '" /><select id="kbMode" aria-label="' + esc(t('searchMode')) + '"><option value="hybrid">' + esc(t('hybrid')) + '</option><option value="keyword">' + esc(t('keyword')) + '</option><option value="semantic">' + esc(t('semantic')) + '</option></select><button class="mf-btn" type="submit">' + esc(t('search')) + '</button></form><div id="kbResults"></div><p class="mf-muted">' + esc(t('embedderNote')) + '</p></div>';

    // file input (fallback upload)
    document.getElementById('fileInput').addEventListener('change', async function (e) { await ingestFiles(Array.prototype.slice.call(e.target.files)); });
    document.getElementById('tafsirInput').addEventListener('change', async function (e) { await ingestFiles(Array.prototype.slice.call(e.target.files), { sourceType: 'tafsir', sourceFamily: 'tafsir' }); });
    document.getElementById('dirInput').addEventListener('change', async function (e) { await ingestFiles(Array.prototype.slice.call(e.target.files)); });
    if (canPick) document.getElementById('pickFolder').addEventListener('click', async function () {
      try { var picked = await FS.HandleFS.pick({ mode: 'readwrite' }); var ok = await picked.ensurePermission('readwrite'); if (!ok) { toast(t('failed'), 'err'); return; } state.fs = picked; await state.projects.update(state.project.id, { workspace: { type: 'local', localPath: state.fs.name } }); if (Handles) await Handles.saveHandle(state.store, state.project.id, state.fs.handle); state.linked = true; await browse(''); toast(t('done')); startAutoSync(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); }
    });
    var bf = document.getElementById('bridgeForm'); bf.addEventListener('submit', async function (e) { e.preventDefault(); try { var B = FS.BridgeFS; var base = document.getElementById('bUrl').value; var token = document.getElementById('bToken').value; var rootId = document.getElementById('bRoot').value; var bridge = new B(base, token, rootId); var r = await bridge.list(''); state.fs = bridge; await state.projects.update(state.project.id, { workspace: { type: 'local', bridgeRoot: rootId } }); if (Handles) { await Handles.saveBridgeLink(state.store, state.project.id, { baseUrl: base, rootId: rootId, readonly: false }); if (Secrets) await Secrets.setSecret('bridgeToken:' + state.project.id, token, { sessionOnly: false }); } state.linked = true; document.getElementById('fsBrowser').innerHTML = renderFsList(r, ''); bindFs(); toast(t('done')); startAutoSync(); } catch (e) { toast(e.message, 'err'); } });

    var sn = document.getElementById('syncNow'); if (sn) sn.addEventListener('click', manualSync);
    var rf = document.getElementById('reconnectFolder'); if (rf) rf.addEventListener('click', reconnectFolder);
    var uf = document.getElementById('unlinkFolder'); if (uf) uf.addEventListener('click', unlinkFolder);
    Array.prototype.forEach.call(document.querySelectorAll('[data-remove-doc]'), function (b) { b.addEventListener('click', async function () { if (!window.confirm(t('confirmDeleteFile'))) return; await state.kb.removeDocument(state.project.id, b.getAttribute('data-remove-doc')); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-quran]'), function (b) { b.addEventListener('click', async function () { await state.projects.update(state.project.id, { quranReference: { file: b.getAttribute('data-quran') } }); toast(t('done')); render(); }); });
    document.getElementById('kbSearch').addEventListener('submit', async function (e) { e.preventDefault(); var q = document.getElementById('kbQ').value; var mode = document.getElementById('kbMode').value; var hits = await state.kb.search(state.project.id, q, { mode: mode, k: 8 }); document.getElementById('kbResults').innerHTML = hits.map(function (h) { return '<div class="mf-hit"><strong>' + esc(h.file) + '</strong>' + (h.page != null ? ' ص' + esc(h.page) : '') + (h.section ? ' · ' + esc(h.section) : '') + '<p>' + esc(h.snippet) + '</p></div>'; }).join('') || '<p class="mf-muted">—</p>'; });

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
      entries.map(function (e) { return '<li class="mf-fs-' + esc(e.kind) + '">' + (e.kind === 'directory' ? '<button class="mf-link" data-dir="' + esc(e.path) + '">📁 ' + esc(e.name) + '</button>' : '<span>📄 ' + esc(e.name) + '</span>') + (e.kind !== 'directory' ? ' <button class="mf-btn" data-file="' + esc(e.path) + '">' + esc(t('index')) + '</button>' : ' <button class="mf-btn" data-dirindex="' + esc(e.path) + '">' + esc(t('index')) + '</button>') + (e.symlink ? ' <span class="mf-warn">symlink</span>' : '') + '</li>'; }).join('') + '</ul>' +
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

  async function ingestFiles(files, sourceMeta) {
    var prog = document.getElementById('indexProgress');
    var failures = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i]; var rel = f.webkitRelativePath || f.name;
      try {
        var maxBytes = KB && KB.MAX_FILE_BYTES ? KB.MAX_FILE_BYTES : 64 * 1024 * 1024;
        if (f.size != null && f.size > maxBytes) throw new Error('الملف كبير جداً (' + Math.ceil(f.size / 1048576) + 'MB)؛ الحد الأقصى ' + Math.ceil(maxBytes / 1048576) + 'MB لكل ملف.');
        var bytes = new Uint8Array(await f.arrayBuffer());
        await state.kb.indexDocument(state.project.id, { name: rel, bytes: bytes, sourceKey: rel, mtime: f.lastModified, sourceType: sourceMeta && sourceMeta.sourceType, sourceFamily: sourceMeta && sourceMeta.sourceFamily }, { onProgress: function (p) { if (prog) prog.textContent = p.done + '/' + p.total; } });
      } catch (e) { failures.push({ file: rel, message: e && e.message ? e.message : String(e) }); }
    }
    if (failures.length) toast(t('failed') + ': ' + failures.length + '/' + files.length + ' — ' + failures[0].message, 'err');
    await state.projects.addLog(state.project.id, 'sources.index', { count: files.length, failed: failures.length }); render();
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
    if (state.pendingHandle) { var perm = await Handles.requestPermission(state.pendingHandle, 'readwrite'); if (Handles.isGranted(perm)) { state.fs = new FS.HandleFS(state.pendingHandle, {}); state.linked = true; await Handles.saveHandle(state.store, state.project.id, state.pendingHandle); state.pendingHandle = null; startAutoSync(); render(); return; } toast(t('failed') + ': ' + perm, 'err'); return; }
    // re-pick folder
    if (FS.HandleFS.supported()) { try { var hfs = await FS.HandleFS.pick({ mode: 'readwrite' }); if (await hfs.ensurePermission('readwrite')) { state.fs = hfs; state.linked = true; await Handles.saveHandle(state.store, state.project.id, hfs.handle); await state.projects.update(state.project.id, { workspace: { type: 'local', localPath: hfs.name } }); startAutoSync(); render(); } } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); } return; }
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
  function scanSummary(r) { return esc(t('scanScope') + (r.rel || '/')) + ' · ' + esc(t('scanProcessed')) + ' ' + esc(r.processed) + ' · ' + esc(t('scanChanged')) + ' ' + esc(r.changed) + ' · ' + esc(t('scanUnchanged')) + ' ' + esc(r.unchanged) + ' · ' + esc(t('scanIgnored')) + ' ' + r.ignored + ' · ' + esc(t('scanFailed')) + ' ' + r.failed.length + ' · ' + esc(t('scanRemoved')) + ' ' + r.removed + ' · ' + esc(r.ok ? t('scanOk') : t('scanPartial')); }
  function baseName(p) { var i = String(p).lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
  function extOf(n) { var m = String(n).toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }

  /* ---------------- TEAM ---------------- */
  async function renderTeam(content) {
    var team = await state.team.ensureSeed(state.project.id);
    var suggested = Team.SUGGESTED_ROLES;
    var connected = providerList();
    var connKey = function (p) { return p.presetId || p.id; };
    var presetOptions = '<option value="">' + esc(t('useProjectProvider')) + '</option>' + (connected.length ? connected.map(function (p) { return '<option value="' + esc(connKey(p)) + '">' + esc('🟢 ' + providerName(p)) + '</option>'; }).join('') : Providers.PROVIDER_PRESETS.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label) + '</option>'; }).join(''));
    function modelsOf(key, current) { var p = connected.filter(function (x) { return connKey(x) === key; })[0]; var list = p && p.models && p.models.length ? p.models.slice() : (p && p.model ? [p.model] : []); if (!p) { var pr = Providers.getPreset(key); list = pr ? pr.models.slice() : []; } if (current && list.indexOf(current) < 0) list.unshift(current); return list; }
    function modelOptions(key, current) { if (!key) return '<option value="">' + esc(t('useProjectProvider')) + '</option>'; return '<option value="">—</option>' + modelsOf(key, current).map(function (m) { return '<option value="' + esc(m) + '"' + (m === current ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join(''); }
    content.innerHTML = '<div class="mf-team-heading"><h2>' + esc(t('team')) + '</h2><span class="mf-badge mf-team-count" role="status" aria-label="' + esc(t('team')) + ': ' + team.length + '">' + team.length + ' 🧑‍🔬</span></div><p class="mf-muted">' + esc(t('teamDesc')) + '</p>' +
      '<div class="mf-team">' + team.map(function (a) {
        var selected = a.provider && a.provider.presetId ? a.provider.presetId : '';
        var agentModel = a.model || (a.provider && a.provider.model) || '';
        return '<div class="mf-agent" data-agent-card="' + esc(a.id) + '"><div class="mf-agent-main"><strong>' + esc((a.icon || '🧑‍🔬') + ' ' + a.name) + '</strong><small>' + esc(a.specialty) + '</small><small class="mf-muted">' + esc((a.roleKey || '')) + (a.independent ? ' · ' + esc(t('independentReviewerBadge')) : '') + '</small><small>' + esc(t('toolsLabel')) + esc((a.tools || []).join('، ')) + '</small><small>' + esc(t('permissionsLabel')) + esc(t('permRead')) + '=' + !!a.permissions.read + ' ' + esc(t('permWrite')) + '=' + !!a.permissions.write + ' ' + esc(t('permExternalSend')) + '=' + !!a.permissions.externalSend + '</small></div>' +
        '<div class="mf-agent-controls"><label>' + esc(t('agentProviderLabel')) + '<select data-agent-provider="' + esc(a.id) + '">' + presetOptions.replace('value="' + esc(selected) + '"', 'value="' + esc(selected) + '" selected') + '</select></label><label>' + esc(t('agentModelLabel')) + '<select data-agent-model="' + esc(a.id) + '">' + modelOptions(selected, agentModel) + '</select></label><label class="mf-check"><input type="checkbox" data-agent-consent="' + esc(a.id) + '"' + ((a.provider && a.provider.consentSendData) ? ' checked' : '') + ' /> ' + esc(t('agentExternalConsent')) + '</label><button class="mf-btn" type="button" data-save-agent="' + esc(a.id) + '">' + esc(t('saveAgentModel')) + '</button></div>' +
        '<button class="mf-btn danger" type="button" data-rm-agent="' + esc(a.id) + '">' + esc(t('delete')) + '</button></div>'; }).join('') + '</div>' +
      '<form class="mf-form" id="addAgent"><h3>' + esc(t('addResearcher')) + '</h3><label>' + esc(t('nameLabel')) + '<input id="aName" required /></label><label>' + esc(t('specialtyLabel')) + '<input id="aSpec" /></label><label>' + esc(t('skillsLabel')) + '<input id="aSkills" /></label><label>' + esc(t('accessibleSourcesLabel')) + '<input id="aSources" value="project-kb" /></label><label class="mf-check"><input type="checkbox" id="aIndep" /> ' + esc(t('independentReviewerBadge')) + '</label><button class="mf-btn primary" type="submit">' + esc(t('addBtn')) + '</button></form>' +
      '<details class="mf-details"><summary>' + esc(t('suggestedRoles')) + '</summary><ul>' + suggested.map(function (x) { return '<li>' + esc(x.name) + ' — ' + esc(x.specialty) + '</li>'; }).join('') + '</ul></details>';
    document.getElementById('addAgent').addEventListener('submit', async function (e) { e.preventDefault(); await state.team.add(state.project.id, { name: document.getElementById('aName').value, specialty: document.getElementById('aSpec').value, skills: split(document.getElementById('aSkills').value), accessibleSources: split(document.getElementById('aSources').value), independent: document.getElementById('aIndep').checked }); render(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-agent-provider]'), function (sel) { sel.addEventListener('change', function () { var id = sel.getAttribute('data-agent-provider'); var m = document.querySelector('[data-agent-model="' + id + '"]'); m.innerHTML = modelOptions(sel.value, ''); var c = connected.filter(function (x) { return connKey(x) === sel.value; })[0]; if (c) { m.value = c.model || ''; var chk = document.querySelector('[data-agent-consent="' + id + '"]'); if (chk && c.consentSendData) chk.checked = true; } }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-save-agent]'), function (b) { b.addEventListener('click', async function () { var id = b.getAttribute('data-save-agent'); var presetId = document.querySelector('[data-agent-provider="' + id + '"]').value; var model = document.querySelector('[data-agent-model="' + id + '"]').value.trim(); var consent = document.querySelector('[data-agent-consent="' + id + '"]').checked; var conn = connected.filter(function (x) { return connKey(x) === presetId; })[0]; var preset = Providers.getPreset(presetId); var provider = conn ? Object.assign({}, conn, { models: undefined, lastStatus: undefined, modelsAt: undefined, model: model || conn.model, consentSendData: consent }) : (preset ? Object.assign({}, preset, { id: Providers.providerId(presetId, state.project.id), presetId: presetId, model: model, consentSendData: consent }) : null); await state.team.update(id, { provider: provider, model: model || null }); toast(t('agentModelSaved'), 'ok'); render(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-rm-agent]'), function (b) { b.addEventListener('click', async function () { await state.team.remove(b.getAttribute('data-rm-agent')); render(); }); });
  }
  function split(s) { return String(s || '').split(/[,،]/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /* ---------------- TASKS ---------------- */
  async function renderTasks(content) {
    var tasks = await state.tasks.list(state.project.id);
    content.innerHTML = '<h2>' + esc(t('tasks')) + '</h2><p class="mf-muted">' + esc(t('tasksDesc')) + '</p>' +
      '<div class="mf-tasks">' + (tasks.length ? tasks.slice().reverse().map(function (x) { var st = x.status === 'queued' ? t('taskQueued') : (x.status === 'running' ? t('taskRunning') : (x.status === 'succeeded' ? t('taskSucceeded') : (x.status === 'failed' ? t('taskFailed') : x.status))); return '<div class="mf-task mf-' + esc(x.status) + '"><div><strong>' + esc(x.title) + '</strong><small>' + esc(x.id) + '</small><small>' + esc(t('agentLabel')) + esc(x.agent || '—') + ' · ' + esc(x.created) + '</small>' + (x.error ? '<small class="mf-error">' + esc(x.error) + '</small>' : '') + '</div><span class="mf-badge">' + esc(st) + '</span><small>' + esc(t('attemptsLabel')) + (x.attempts ? x.attempts.length : 0) + '</small></div>'; }).join('') : '<p class="mf-muted">—</p>') + '</div>';
  }

  /* ---------------- REPORTS ---------------- */
  async function renderReports(content) {
    var allReports = await state.store.byProject('reports', state.project.id);
    var reports = allReports.filter(function (r) { return !r || (r.format !== 'NOVA-OBS/0.1' && r.type !== 'nova-experiment'); });
    var NB = await getNovaBridge(), observations = [];
    if (NB) {
      NB.configureStore(state.store);
      observations = await NB.listObservations(state.project.id);
    }
    content.innerHTML = '<h2>' + esc(t('reports')) + '</h2>' +
      (state.lastResearch ? '<button class="mf-btn primary" id="genReport2">' + esc(t('generateReport')) + '</button>' : '<p class="mf-muted">' + esc(t('runResearchFirst')) + '</p>') +
      '<h3>' + esc(t('recentReports')) + '</h3><div class="mf-reports">' + (reports.length ? reports.slice().reverse().map(function (r) { return '<div class="mf-report"><strong>' + esc(r.title) + '</strong><small>' + esc(r.created) + ' · ' + esc(r.verified ? t('verified') : t('notVerified')) + '</small>' + reportActions(r.id) + '</div>'; }).join('') : '<p class="mf-muted">—</p>') + '</div>' +
      '<section class="mf-card"><h3>🧬 أرشيف NOVA للتجارب والملاحظات</h3><p class="mf-muted">سجلات القياسات والنتائج الخام والفرضيات المحفوظة في هذا المشروع. السجلات غير مراجعة ولا تمثل إثباتاً.</p>' +
      '<p><strong>' + observations.length + '</strong> سجل محفوظ</p>' +
      (observations.length ? '<div class="mf-reports">' + observations.map(function (r) { return '<div class="mf-report"><strong>' + esc(r.title || 'ملاحظة') + '</strong><small>' + esc(r.created || '') + ' · ' + esc(r.payload && r.payload.kind || 'observation') + ' · غير مُراجع</small></div>'; }).join('') + '</div><button class="mf-btn" id="novaExportArchive" type="button">⬇️ تصدير أرشيف NOVA JSON</button>' : '<p class="mf-muted">لم تُحفظ ملاحظات NOVA بعد. تُضاف تلقائياً عند تشغيل تحليل الصوت أو مختبر الاكتشاف.</p>') +
      '</section>';
    var g = document.getElementById('genReport2'); if (g) g.addEventListener('click', async function () { await generateReportFrom(state.lastResearch); });
    var exportNova = document.getElementById('novaExportArchive');
    if (exportNova && NB) exportNova.addEventListener('click', async function () {
      try {
        var archive = await NB.exportProject(state.project.id);
        download({ text: true, data: '\ufeff' + JSON.stringify(archive, null, 2), mime: 'application/json;charset=utf-8', filename: 'nova-observations-' + new Date().toISOString().slice(0, 10) + '.json' });
      } catch (error) { toast(error && error.message || String(error), 'err'); }
    });
    bindExports(reports);
  }
  function reportActions(id) { return '<div class="mf-row-actions">' + ['md', 'txt', 'csv', 'pdf', 'docx'].map(function (f) { return '<button class="mf-btn" data-export="' + f + '" data-rid="' + esc(id) + '">' + esc(f.toUpperCase()) + '</button>'; }).join('') + (state.fs ? '<button class="mf-btn" data-savelocal="' + esc(id) + '">' + esc(t('saveLocal')) + '</button>' : '') + '</div>'; }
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
  var AGENT_TOOLS = [
    ['🔢', 'فحص الإحصاء في المصحف', 'عدّ وتواقع ووجود كلمات/حروف على نص المصحف المحلي؛ ينفّذها الكود لا النموذج (corpus-tools).'],
    ['🧩', 'مطابقة القيود', 'مستخرِج ومطابِق وخصم من عائلات نماذج مختلفة يختبرون هل يطابق النص قيود الدعوى فعلاً.'],
    ['🔎', 'مدقق الاستدلال', 'يفحص قفزات الاستنتاج ويفصل المشاهدة عن التأويل.'],
    ['🧪', 'مختبر استقلال المصادر', 'يكشف النقل من مصدر واحد المقدَّم كمصادر متعددة.'],
    ['🌐', 'باحث الويب والحديث', 'Tavily والدرر السنية وSunnah.com؛ نتائجها فرضيات لا أدلة، ويحتاج مفتاحاً من هذه الصفحة.'],
    ['🧮', 'مقارنة التشغيلات', 'يقارن تشغيلين محفوظين ويُظهر ما ثبت وما تغيّر.']
  ];
  var AGENT_SKILLS = [
    ['manager', 'مدير البحث'], ['quran-text', 'النص القرآني'], ['tafsir', 'التفسير'], ['arabic-language', 'اللغة العربية'], ['nahw-sarf', 'النحو والصرف'],
    ['balagha', 'البلاغة'], ['quran-topics', 'الموضوعات القرآنية'], ['hadith', 'الحديث'], ['history', 'التاريخ والسياق'], ['statistics', 'الإحصاء'],
    ['librarian', 'أمين المصادر'], ['citation-checker', 'مدقق المراجع'], ['reviewer', 'المراجع المستقل']
  ];
  async function renderConnectors(content) {
    content.innerHTML = '<h2>' + esc(t('connectors')) + '</h2>' +
      '<p class="mf-muted">هنا كل ما يربط مستكشف بالعالم الخارجي: مزوّدو النماذج التي يستعملها الوكلاء، وخدمات البحث، وأدوات الوكلاء ومهاراتهم. المفاتيح تُحفظ مشفّرة في متصفحك فقط.</p>' +
      '<div id="providerPanels"></div>' +
      '<div class="mf-card"><h3>🛠️ أدوات الوكلاء</h3><p class="mf-muted">أدوات مدمجة تعمل داخل التطبيق دون ربط خارجي، ما عدا الباحثين الخارجيين.</p>' +
      AGENT_TOOLS.map(function (x) { return '<div class="mf-tool"><strong>' + esc(x[0] + ' ' + x[1]) + '</strong><small>' + esc(x[2]) + '</small></div>'; }).join('') + '</div>' +
      '<div class="mf-card"><h3>🎓 مهارات الوكلاء</h3><p class="mf-muted">لكل وكيل تعليمات تخصّص مستقلة؛ تُسنَد من «الفريق».</p><div class="mf-chips">' +
      AGENT_SKILLS.map(function (x) { return '<span class="mf-badge">' + esc(x[1]) + '</span>'; }).join(' ') + '</div></div>';
    await renderProviderPanels(document.getElementById('providerPanels'));
  }

  async function renderUnderstanding(content) {
    var layers = Understanding ? Understanding.list() : [];
    content.innerHTML = '<h2>' + esc(t('understandingTitle')) + '</h2><p class="mf-note">' + esc(t('understandingNote')) + '</p><div class="mf-layer-grid">' + layers.map(function (x) { return '<label class="mf-layer-card"><input type="checkbox" data-layer="' + esc(x.key) + '"' + (state.understandingLayers.indexOf(x.key) !== -1 ? ' checked' : '') + '><strong>' + esc(x.ar) + '</strong><small>' + esc(x.en) + '</small><span>' + esc(x.rule) + '</span></label>'; }).join('') + '</div><p id="layerSummary" class="mf-muted"></p>';
    function update() { var keys = Array.prototype.map.call(document.querySelectorAll('[data-layer]:checked'), function (x) { return x.getAttribute('data-layer'); }); if (!keys.length) keys = ['literal','critical','metacognitive']; state.understandingLayers = keys; if (state.store) state.store.put('kv', { id: 'mufassir.understandingLayers', value: keys, known: Understanding.list().map(function (x) { return x.key; }) }).catch(function () {}); document.getElementById('layerSummary').textContent = 'المفعّل: ' + keys.length + ' من ' + layers.length; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-layer]'), function (x) { x.addEventListener('change', update); }); update();
  }

  /* ---------------- DISCOVERY (independent multi-family analysts) ---------------- */
  function guessFamily(p) {
    /* Provider gateways are not model families; infer from the selected model ID only. */
    var m = String((p && (p.modelFamily || p.family || p.model)) || '').toLowerCase().trim();
    if (!m || m.indexOf('openrouter/') === 0 || m.indexOf('groq/') === 0 || m.indexOf('opencode/') === 0) return '';
    if (/claude|anthropic/.test(m)) return 'anthropic';
    if (/gemini|gemma/.test(m)) return 'google';
    if (/(^|[^a-z])(gpt|o1|o3|o4)([-.:]|$)/.test(m)) return 'openai';
    if (/llama|meta-llama/.test(m)) return 'meta';
    if (/qwen/.test(m)) return 'qwen';
    if (/deepseek/.test(m)) return 'deepseek';
    if (/mistral|mixtral|codestral/.test(m)) return 'mistral';
    if (/grok/.test(m)) return 'xai';
    if (/command-r/.test(m)) return 'cohere';
    if (/phi[-.:]|phi[0-9]/.test(m)) return 'microsoft';
    if (/kimi|moonshot/.test(m)) return 'moonshot';
    if (/glm|chatglm|zhipu/.test(m)) return 'zhipu';
    if (/minimax/.test(m)) return 'minimax';
    if (m.indexOf('yi-') >= 0 || m.indexOf('01-ai') >= 0) return '01-ai';
    return '';
  }
  var INFERENCE_LABELS = {
    'insufficient-derivation': ['استدلال غير مكتمل', 1], 'non-deductive-inference-not-proof': ['استدلال غير استنباطي — ليس برهاناً', 0],
    'invalid-formal-inference': ['اشتقاق منطقي غير صحيح', 1], 'formal-scheme-valid-source-semantics-unverified': ['مخطط صحيح شكلياً — الدلالة لم تُتحقق', 0],
    'traceable-deduction-needs-formal-review': ['قابل للتتبع — يحتاج مراجعة صورية', 0]
  };
  function inferenceBadge(a) {
    if (!a || !a.status) return '';
    var l = INFERENCE_LABELS[a.status] || [a.status, 0];
    return '<br><small class="' + (l[1] ? 'mf-warn' : 'mf-muted') + '">فحص الاستدلال: ' + esc(l[0]) + (a.totalPremises ? ' · المقدمات المسندة ' + esc(a.groundedPremises) + '/' + esc(a.totalPremises) : '') + ' · ليس برهاناً</small>';
  }
  function checkLines(c) {
    var CT = window.MufassirCorpusTools; if (!CT || !c.checkResults || !c.checkResults.length) return '';
    return '<br>' + c.checkResults.map(function (r) { var bad = r.status === 'contradicted'; return '<small class="' + (bad ? 'mf-warn' : 'mf-muted') + '">🔎 ' + esc(CT.describe(r)) + '</small>'; }).join('<br>');
  }
  function claimLine(c) { return '<li><strong>' + esc(c.text) + '</strong> <span class="mf-muted">(' + esc(c.kind || c.status || '') + ')</span>' + ((c.ayahRefs && c.ayahRefs.length) ? '<br><small>الآيات: ' + esc(c.ayahRefs.join('، ')) + '</small>' : '') + ((c.evidenceIds && c.evidenceIds.length) ? '<br><small>الأدلة: ' + esc(c.evidenceIds.join('، ')) + '</small>' : '') + (c.why || c.rationale ? '<br><small>' + esc(c.why || c.rationale) + '</small>' : '') + inferenceBadge(c.inferenceAudit) + (c.independentFamilies ? '<br><small class="mf-muted">تقارب مستقل: ' + esc(c.independentFamilies) + ' عائلة نموذج أخرى (مؤشر استكشافي، ليس برهاناً)</small>' : '') + (c.novelty === 'repeats-prior-memory' ? '<br><small class="mf-muted">يكرر ذاكرة بحث سابقة (ليست دليلاً)</small>' : '') + '</li>' + checkLines(c); }
  function reviewBlock(title, r) {
    if (!r) return '';
    return '<div class="mf-card"><h4>' + esc(title) + ' <small class="mf-muted">(' + esc(r.status || '') + (r.family ? ' · ' + esc(r.family) : '') + ')</small></h4>' +
      ((r.findings || []).length ? '<ul>' + r.findings.map(function (f) { return '<li>' + esc(f.text) + ' <small class="mf-muted">[' + esc(f.disposition || '') + ']</small></li>'; }).join('') + '</ul>' : '<p class="mf-muted">لا ملاحظات مقبولة.</p>') +
      ((r.gaps || []).length ? '<p><strong>الفجوات:</strong></p><ul>' + r.gaps.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }
  function renderDiscoveryResult(r) {
    var h = '<div class="mf-card"><h3>نتيجة الاكتشاف: ' + esc(r.status) + '</h3>';
    if (r.status === 'not_run') {
      var reasonLabels = {
        'missing-profile': 'ملف المزوّد غير موجود', 'disabled': 'المزوّد معطّل', 'missing-base-url': 'عنوان API غير مضبوط',
        'missing-model': 'لم يتم اختيار معرّف نموذج', 'unknown-family': 'عائلة النموذج غير معروفة؛ عيّنها من معرّف موثوق',
        'consent-required': 'موافقة إرسال البيانات الخارجية غير مفعّلة', 'duplicate-family': 'عائلة مكررة؛ لا تُحتسب مستقلة',
        'duplicate-model': 'النموذج نفسه مكرر', 'generator-unavailable': 'محرك توليد النماذج غير متاح',
        'requires-two-distinct-consented-model-families': 'يلزم نموذجان مؤهلان من عائلتين مختلفتين'
      };
      var diagnosticRows = (r.profileDiagnostics || []).map(function (p) {
        var details = (p.reasons || []).map(function (x) { return reasonLabels[x] || x; }).join('؛ ');
        return '<li><strong>' + esc(p.name) + '</strong> · ' + esc(p.model || 'بلا معرّف') + ' · العائلة: ' + esc(p.family) +
          ' · ' + (p.status === 'eligible' ? '<span class="mf-ok">مؤهل</span>' : '<span class="mf-warn">' + esc(details || 'مستبعد') + '</span>') + '</li>';
      }).join('');
      return h + '<p class="mf-warn">' + esc(r.note || '') + '</p><p class="mf-muted">العائلات المؤهلة: ' +
        esc((r.availableFamilies || []).join('، ') || 'لا شيء') + '</p>' +
        (diagnosticRows ? '<h4>تشخيص النماذج المحددة</h4><ul>' + diagnosticRows + '</ul>' : '') + '</div>';
    }
    h += '<p class="mf-note">' + esc(r.epistemicNote || '') + '</p>' + ((r.roleWarnings || []).length ? '<p class="mf-warn">' + esc(r.roleWarnings.join(' ')) + '</p>' : '') +
      '<p class="mf-muted">النماذج: ' + esc((r.modelFamilies || []).map(function (f) { return f.family + ' (' + f.model + ')'; }).join('، ')) + '</p></div>';
    h += '<h3>المحللون المستقلون</h3>' + (r.analyses || []).map(function (a) {
      var errLabel = a.error === 'invalid-analyst-schema' ? 'المخرجات ليست JSON صالحاً بعد إعادة محاولة واحدة' : (/fetch|network|CSP/i.test(a.error || '') ? 'تعذّر الاتصال بالمزوّد (شبكة/CSP)' : null);
      return '<div class="mf-card"><h4>' + esc(a.id) + ' · ' + esc(a.role || a.family) + ' · ' + esc(a.family) + (a.model ? ' · ' + esc(a.model) : '') + ' <small class="mf-muted">(' + esc(a.status || 'ok') + ')</small></h4>' +
        ((a.skills || []).length ? '<p class="mf-muted" style="margin:.2rem 0">المهارات: ' + esc(a.skills.join('، ')) + ' · الأدوات: ' + esc((a.tools || []).join('، ')) + '</p>' : '') +
        (a.failover && a.failover.length ? '<p class="mf-muted">انتقال تلقائي: ' + esc(a.failover.map(function (f) { return f.from + ' ← ' + f.reason; }).join(' | ')) + (a.primaryFamily ? ' · الأساسي: ' + esc(a.primaryFamily) : '') + '</p>' : '') +
        (a.error ? '<p class="mf-warn">' + esc(errLabel || a.error) + (errLabel ? ' <small class="mf-muted">(' + esc(a.error) + ')</small>' : '') + '</p>' : '') +
        ((a.claims || []).length ? '<ul>' + a.claims.map(claimLine).join('') + '</ul>' : '<p class="mf-muted">لا ادعاءات مقبولة.</p>') +
        ((a.rejected || []).length ? '<p class="mf-muted">رُفض ' + a.rejected.length + ' ادعاء لعدم صحة المرجع أو غياب الإسناد.</p>' : '') + '</div>';
    }).join('');
    h += reviewBlock('مدقق الأدلة', r.verification) + reviewBlock('المراجع المعارض', r.adversarial);
    if (r.constraintMatching) h += constraintBlock(r.constraintMatching);
    var s = r.synthesis || {};
    h += '<div class="mf-card"><h4>التركيب <small class="mf-muted">(' + esc(s.status || '') + (s.family ? ' · ' + esc(s.family) : '') + ')</small></h4>' + (s.overview ? '<p>' + esc(s.overview) + '</p>' : '') +
      ((s.claims || []).length ? '<ul>' + s.claims.map(claimLine).join('') + '</ul>' : '<p class="mf-muted">لا ادعاءات مركّبة مقبولة.</p>') +
      ((s.disagreements || []).length ? '<p><strong>خلافات بقيت:</strong></p><ul>' + s.disagreements.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      ((s.nextTests || []).length ? '<p><strong>اختبارات مقترحة:</strong></p><ul>' + s.nextTests.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      ((s.limitations || []).length ? '<p><strong>حدود:</strong></p><ul>' + s.limitations.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
    return h;
  }
  function constraintBlock(cm) {
    var h = '<div class="mf-card"><h4>مطابقة القيود <small class="mf-muted">(' + esc(cm.status || '') + ')</small></h4>';
    if (cm.roles) h += '<p class="mf-muted">مستخرج: ' + esc(cm.roles.extractor) + ' · مطابق: ' + esc(cm.roles.matcher) + ' · خصم: ' + esc(cm.roles.adversary) + '</p>';
    h += (cm.constraints || []).length ? '<ul>' + cm.constraints.map(function (c) { return '<li><strong>' + esc(c.id) + '</strong> ' + esc(c.text) + ' <small class="mf-muted">(' + esc(c.type) + ' · ' + esc((c.ayahRefs || []).join('، ')) + ')</small></li>'; }).join('') + '</ul>' : '';
    var rows = cm.table && cm.table.candidates || [];
    if (rows.length) h += '<div style="overflow:auto"><table class="mf-table"><thead><tr><th>المرشح</th><th>قوي</th><th>جزئي</th><th>بلا مطابق</th><th>مصادر</th><th>خطر الصدفة</th></tr></thead><tbody>' +
      rows.map(function (x) { return '<tr><td>' + esc(x.candidate) + '</td><td>' + x.strong + '/' + x.total + '</td><td>' + x.partial + '</td><td>' + x.unmatched + '</td><td>' + x.distinctSources + '</td><td>' + esc(x.coincidenceRisk) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    if (cm.table && (cm.table.alternatives || []).length) h += '<p><strong>مرشحون بدلاء:</strong> ' + cm.table.alternatives.map(function (x) { return esc(x.candidate) + ' (' + x.strong + ' قوي)'; }).join('، ') + '</p>';
    ((cm.table && cm.table.warnings || []).concat(cm.warnings || [])).forEach(function (w) { h += '<p class="mf-warn">' + esc(w) + '</p>'; });
    return h + (cm.table ? '<p class="mf-muted">' + esc(cm.table.note) + '</p>' : '') + '</div>';
  }
  /* Research memory list: prior runs are hypotheses, never evidence. Append-only: no delete here. */
  var memShowAll = false;
  async function renderMemoryList() {
    var box = document.getElementById('discMemory'); if (!box) return;
    var WM = window.MufassirWorkspaceMemory; if (!WM || !state.project) { box.innerHTML = ''; return; }
    var entries = []; try { entries = await new WM.WorkspaceMemory(state.store, state.kb).list(state.project.id); } catch (e) { entries = []; }
    box.innerHTML = '<h3>' + esc(t('memTitle')) + ' (' + entries.length + ')</h3><p class="mf-muted">' + esc(t('memNote')) + '</p>' +
      (entries.length ? (memShowAll ? entries.slice().reverse() : entries.slice(-10).reverse()).map(function (x) { return '<div class="mf-row">' + (x.recordType === 'run_comparison' ? '<span class="mf-badge">' + esc(t('compareBadge')) + '</span> ' : '<label class="mf-check"><input type="checkbox" data-mem-pick="' + esc(x.id) + '" aria-label="' + esc(t('comparePickLabel')) + '" /></label>') + '<strong>' + esc(String(x.question || '').slice(0, 120)) + '</strong> <span class="mf-badge">' + esc(x.status || '') + '</span> <small class="mf-muted">' + esc(String(x.created || '').slice(0, 10)) + '</small> <button class="mf-btn" type="button" data-mem-del="' + esc(x.id) + '">' + esc(t('delete')) + '</button></div>'; }).join('') : '<p class="mf-muted">' + esc(t('memEmpty')) + '</p>') +
      (entries.length > 10 ? '<div class="mf-row-actions"><button class="mf-btn" type="button" id="memToggleAll">' + (memShowAll ? esc(t('memShowRecent')) : esc(t('memShowAllPrefix')) + entries.length + ')') + '</button></div>' : '') +
      // Saved comparisons are not selectable, so require two comparable runs.
      (entries.filter(function (x) { return x.recordType !== 'run_comparison'; }).length > 1 ? '<div class="mf-row-actions"><button class="mf-btn" type="button" id="memCompare">' + esc(t('memCompareBtn')) + '</button></div><div id="memCompareOut" aria-live="polite"></div>' : '');
    var togBtn = box.querySelector('#memToggleAll'); if (togBtn) togBtn.addEventListener('click', function () { memShowAll = !memShowAll; renderMemoryList(); });
    var cmpBtn = box.querySelector('#memCompare');
    if (cmpBtn) cmpBtn.addEventListener('click', function () {
      var out = box.querySelector('#memCompareOut'), RC = window.MufassirRunCompare;
      var ids = Array.prototype.map.call(box.querySelectorAll('[data-mem-pick]:checked'), function (c) { return c.getAttribute('data-mem-pick'); });
      if (!RC) { out.innerHTML = '<p class="mf-warn">' + esc(t('compareModuleMissing')) + '</p>'; return; }
      if (ids.length !== 2) { out.innerHTML = '<p class="mf-warn">' + esc(t('comparePickTwo')) + '</p>'; return; }
      var A = entries.filter(function (e) { return e.id === ids[0]; })[0], B = entries.filter(function (e) { return e.id === ids[1]; })[0];
      if (A && B && String(A.created) > String(B.created)) { var tmp = A; A = B; B = tmp; }
      var r = RC.compare(A, B), md = RC.toMarkdown(A, B, r);
      out.innerHTML = '<pre class="mf-pre" style="white-space:pre-wrap">' + esc(md) + '</pre><button class="mf-btn" type="button" id="memCompareDl">' + esc(t('compareDownload')) + '</button> <button class="mf-btn" type="button" id="memCompareSave">' + esc(t('compareSave')) + '</button>';
      out.querySelector('#memCompareSave').addEventListener('click', async function () {
        this.disabled = true;
        try {
          await new WM.WorkspaceMemory(state.store, state.kb).recordRun(state.project.id, { recordType: 'run_comparison', status: 'unresolved', question: 'مقارنة: ' + String(A.question || '').slice(0, 80) + ' ↔ ' + String(B.question || '').slice(0, 80), text: md, sourceRunId: A.id + ',' + B.id }, state.fs || null);
          toast(t('compareSaved'), 'ok'); renderMemoryList();
        } catch (e) { this.disabled = false; toast(e && e.message || String(e), 'err'); }
      });
      out.querySelector('#memCompareDl').addEventListener('click', function () { download({ text: true, data: '\ufeff' + md, mime: 'text/markdown;charset=utf-8', filename: t('compareFilePrefix') + new Date().toISOString().slice(0, 10) + '.md' }); });
    });
    box.querySelectorAll('[data-mem-del]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!window.confirm(t('confirmMemDelete'))) return;
        try { await new WM.WorkspaceMemory(state.store, state.kb).forget(state.project.id, b.getAttribute('data-mem-del'), state.fs || null); toast('حُذف السجل', 'ok'); } catch (e) { toast(e && e.message || String(e), 'err'); }
        renderMemoryList();
      });
    });
  }

  async function renderDiscovery(content) {
    var Discovery = window.MufassirDiscovery, Engine = window.MufassirUnderstandingEngine;
    var list = providerList(), fam = {};
    try { var saved = await state.store.get('kv', 'mufassir.discovery.families'); fam = (saved && saved.value) || {}; } catch (e) { fam = {}; }
    function famOf(p) {
      var savedFamily = String(fam[p.id] == null ? '' : fam[p.id]).trim().toLowerCase();
      /* Migrate stale labels created by the old gateway-hostname heuristic. */
      if (savedFamily === 'openrouter' || savedFamily === 'groq' || savedFamily === 'opencode') return '';
      return fam[p.id] != null ? fam[p.id] : guessFamily(p);
    }
    content.innerHTML = '<h2>' + esc(t('discTitle')) + '</h2><p class="mf-note">' + esc(t('discNote')) + '</p>' +
      '<div class="mf-card"><h3>' + esc(t('discFamilies')) + '</h3>' + (list.length ? list.map(function (p, i) {
        return '<div class="mf-row"><label class="mf-check"><input type="checkbox" data-disc-use="' + i + '"' + (usable(p) ? ' checked' : ' disabled') + ' /> ' + esc(p.type + ' · ' + (p.model || '—')) + (usable(p) ? '' : ' (' + esc(t('discNeedsConsent')) + ')') + '</label>' +
          '<label>' + esc(t('discFamilyLabel')) + ' <input data-disc-family="' + i + '" value="' + esc(famOf(p)) + '" /></label></div>';
      }).join('') : '<p class="mf-muted">' + esc(t('discNoProviders')) + '</p>') +
      '<p class="mf-muted">' + esc(t('discFamilyNote')) + '</p></div>' +
      '<div class="mf-card"><h3>' + esc(t('discExternal')) + '</h3><label class="mf-check"><input type="checkbox" id="discWeb" /> ' + esc(t('discWeb')) + '</label><label class="mf-check"><input type="checkbox" id="discHadith" /> ' + esc(t('discHadith')) + '</label><p class="mf-muted">' + esc(t('discExternalNote')) + '</p>' +
        '<label class="mf-check"><input type="checkbox" id="discConstraints" /> مطابقة القيود: استخرج القيود من الآيات وقابلها بالأدلة مع مرشح بديل (فرضيات لا إثبات)</label></div>' +
      '<div class="mf-card"><h3>' + esc(t('impTitle')) + '</h3><p class="mf-muted">' + esc(t('impDesc')) + '</p>' +
        '<div class="mf-row-actions"><button class="mf-btn" type="button" id="discImpPrompt">' + esc(t('impCopyPrompt')) + '</button></div>' +
        '<label>' + esc(t('impFamily')) + ' <input id="discImpFamily" /></label><label>' + esc(t('impModel')) + ' <input id="discImpModel" /></label>' +
        '<label>' + esc(t('impResponse')) + ' <textarea id="discImpText" rows="4"></textarea></label><div class="mf-row-actions"><button class="mf-btn" type="button" id="discImpAdd" data-no-guard="true">' + esc(t('impAdd')) + '</button></div><div id="discImpList"></div></div>' +
      '<div class="mf-card"><label>' + esc(t('discQuestionLabel')) + '<textarea id="discQ" rows="3" placeholder="' + esc(t('discPlaceholder')) + '"></textarea></label><div class="mf-row-actions"><button class="mf-btn primary" id="discRun" type="button">' + esc(t('discRun')) + '</button></div></div><div id="discOut" aria-live="polite"></div>';
    content.insertAdjacentHTML('beforeend', '<div class="mf-card" id="discMemory"></div>'); renderMemoryList();
    var imported = [];
    function renderImported() {
      var box = document.getElementById('discImpList'); if (!box) return;
      box.innerHTML = imported.map(function (x, i) { return '<div class="mf-row"><strong>' + esc(x.family) + '</strong> · ' + esc(x.model || '—') + ' <small class="mf-muted">(' + x.text.length + esc(t('impCharsSuffix')) + '</small> <button class="mf-btn" type="button" data-imp-del="' + i + '">' + esc(t('delete')) + '</button></div>'; }).join('');
      box.querySelectorAll('[data-imp-del]').forEach(function (b) { b.addEventListener('click', function () { imported.splice(Number(b.getAttribute('data-imp-del')), 1); renderImported(); }); });
    }
    document.getElementById('discImpAdd').addEventListener('click', function () {
      var f = document.getElementById('discImpFamily').value.trim(), m = document.getElementById('discImpModel').value.trim(), tx = document.getElementById('discImpText').value.trim();
      if (!f || !tx) { toast(t('impNeedFamily'), 'err'); return; }
      if (imported.some(function (x) { return x.family.toLowerCase() === f.toLowerCase(); })) { toast(t('impDuplicateFamily'), 'err'); return; }
      imported.push({ family: f, model: m, text: tx }); document.getElementById('discImpText').value = ''; renderImported();
    });
    document.getElementById('discImpPrompt').addEventListener('click', async function () {
      var q = document.getElementById('discQ').value.trim(), out = document.getElementById('discOut');
      if (!q) { toast(t('impNeedQuestion'), 'err'); return; }
      if (!Discovery || !Discovery.externalPrompt || !Engine || !state.project) { toast(t('impNotReady'), 'err'); return; }
      try { state.quranCorpus = await Quran.load({ store: state.store }); } catch (e) { state.quranCorpus = null; }
      var scope = Engine.scopeFor(q, state.quranCorpus), hits = []; try { hits = await state.kb.search(state.project.id, q, { mode: 'hybrid', k: 8 }) || []; } catch (e) { hits = []; }
      var ev = hits.map(function (h) { return { chunkId: h.chunkId, file: h.file || '', section: h.section || '', kind: h.kind || h.category || 'project-source', text: h.text || h.snippet || '' }; });
      var prompt = Discovery.externalPrompt(q, scope, ev, []);
      try { await navigator.clipboard.writeText(prompt); toast(t('impPromptCopied'), 'ok'); }
      catch (e) { out.innerHTML = '<textarea rows="8" style="width:100%" readonly>' + esc(prompt) + '</textarea>'; toast(t('impCopyManual'), 'ok'); }
    });
    document.getElementById('discRun').addEventListener('click', async function () {
      var q = document.getElementById('discQ').value.trim(), out = document.getElementById('discOut'), btn = this;
      if (!q) return; if (!Discovery || !Engine) { out.innerHTML = '<p class="mf-warn">' + esc(t('discModuleMissing')) + '</p>'; return; }
      if (!state.project) { out.innerHTML = '<p class="mf-warn">' + esc(t('discNeedProject')) + '</p>'; return; }
      btn.disabled = true; out.innerHTML = '<p class="mf-working">' + esc(t('working')) + '</p>';
      try {
        var profiles = [], chosen = {};
        list.forEach(function (p, i) {
          var use = document.querySelector('[data-disc-use="' + i + '"]'), f = document.querySelector('[data-disc-family="' + i + '"]');
          chosen[p.id] = f ? f.value.trim() : ''; fam[p.id] = chosen[p.id];
          if (use && use.checked) profiles.push(Object.assign({}, p, { family: chosen[p.id] }));
        });
        try { await state.store.put('kv', { id: 'mufassir.discovery.families', value: fam }); } catch (e) { /* optional */ }
        try { state.quranCorpus = await Quran.load({ store: state.store }); } catch (e) { state.quranCorpus = null; }
        var scope = Engine.scopeFor(q, state.quranCorpus);
        var hits = []; try { hits = await state.kb.search(state.project.id, q, { mode: 'hybrid', k: 8 }) || []; } catch (e) { hits = []; }
        var evidence = hits.map(function (h) { return { chunkId: h.chunkId, file: h.file || '', section: h.section || '', kind: h.kind || h.category || 'project-source', text: h.text || h.snippet || '' }; });
        var extNotes = [], RS = window.MufassirResearchSources, SI = window.MufassirSourceIndependence, extStart = evidence.length;
        var wantWeb = !!(document.getElementById('discWeb') || {}).checked, wantHadith = !!(document.getElementById('discHadith') || {}).checked;
        if ((wantWeb || wantHadith) && RS) {
          var src = RS.create({ secrets: Secrets });
          function addExternal(rows) { (rows || []).forEach(function (r) { evidence.push({ chunkId: r.chunkId || r.id, file: r.file || r.title || '', section: r.url || '', kind: r.kind || 'external-source', sourceType: r.sourceType, url: r.url || '', verified: false, text: r.text || r.snippet || '' }); }); }
          if (wantWeb) { try { var w = await src.searchWeb(q, { maxResults: 5 }); addExternal(w); extNotes.push('الويب: ' + w.length + ' نتيجة (غير موثّقة)'); } catch (e) { extNotes.push('الويب: ' + (e && e.message || e)); } }
          if (wantHadith) { try { var h = await src.searchHadith(q, {}); addExternal(h.evidence); extNotes.push('الحديث: ' + h.evidence.length + ' نتيجة (غير موثّقة)'); (h.warnings || []).forEach(function (x) { extNotes.push(x); }); } catch (e) { extNotes.push('الحديث: ' + (e && e.message || e)); } }
        }
        if (SI && evidence.length - extStart >= 2) {
          var ia = SI.audit(evidence.slice(extStart));
          var siLabels = { 'no-sources': t('siNoSources'), 'duplicate-urls-found': t('siDuplicate'), 'matching-content-across-hosts': t('siMatching'), 'single-host-only': t('siSingleHost'), 'insufficient-content-for-comparison': t('siInsufficient') };
          extNotes.push(t('siLabel') + (siLabels[ia.assessment] || t('siDiverse')) + ' (' + ia.uniqueHostCount + t('siHostSuffix'));
          (ia.warnings || []).slice(0, 3).forEach(function (w) { extNotes.push(w); });
        }
        var strict = async function (profile, req) {   // one model per call: no silent fallback to another family
          if (!usable(profile)) { var ce = new Error('external-consent-required'); ce.code = 'CONSENT_REQUIRED'; throw ce; }
          var o;
          try { o = await Providers.generate(profile, { system: req.system || '', prompt: req.prompt || '', maxTokens: req.maxTokens || 1800, temperature: req.temperature }); }
          catch (genErr) { var hint = Providers.hintFor ? Providers.hintFor(genErr || {}, profile) : null; if (hint && genErr && genErr.message && genErr.message.indexOf(hint) < 0) genErr.message = genErr.message + ' — ' + hint; throw genErr; }
          return { text: o.text, provider: o.provider, model: o.model };
        };
        var WM = window.MufassirWorkspaceMemory, memory = WM ? new WM.WorkspaceMemory(state.store, state.kb) : null, prior = [], memNote = '';
        if (memory) { try { var got = await memory.retrieve(state.project.id, q, { k: 6, fs: state.fs || null }); prior = got.hits || []; if (got.warning) memNote = got.warning; } catch (e) { memNote = t('memRetrieveFailedPrefix') + (e && e.message || e); } }
        var result = await Discovery.run(q, scope, evidence, profiles, strict, { isAllowed: usable, priorMemory: prior, importedAnalyses: imported, corpus: state.quranCorpus || null, constraintMatching: !!(document.getElementById('discConstraints') || {}).checked });
        var NB = await getNovaBridge();
        if (NB && state.project && state.store) {
          try {
            NB.configureStore(state.store);
            await NB.saveDiscoveryResult({
              projectId: state.project.id,
              title: 'اكتشاف متعدد النماذج: ' + q.slice(0, 150),
              prompt: q,
              raw: {
                query: q,
                evidence: evidence,
                analyses: result && result.analyses || [],
                verification: result && result.verification || null,
                adversarial: result && result.adversarial || null,
                synthesis: result && result.synthesis || null,
                status: result && result.status || 'unknown'
              },
              modality: ['multi-model-text', 'research-hypothesis'],
              source: { type: 'discovery-orchestrator', evidenceCount: evidence.length },
              provenance: { modelFamilies: result && result.modelFamilies || [], projectId: state.project.id },
              limitations: ['النتائج فرضيات بحثية؛ لا يحوّل حفظها إلى دليل أو نتيجة مثبتة.']
            });
          } catch (saveError) {
            if (saveError && /1 MiB/.test(String(saveError.message || saveError))) {
              try {
                await NB.saveDiscoveryResult({
                  projectId: state.project.id,
                  title: 'ملخص اكتشاف متعدد النماذج: ' + q.slice(0, 150),
                  prompt: q,
                  raw: {
                    query: q,
                    status: result && result.status || 'unknown',
                    modelFamilies: result && result.modelFamilies || [],
                    synthesis: result && result.synthesis ? {
                      overview: result.synthesis.overview || '',
                      claims: (result.synthesis.claims || []).slice(0, 20),
                      disagreements: (result.synthesis.disagreements || []).slice(0, 20),
                      nextTests: (result.synthesis.nextTests || []).slice(0, 20),
                      limitations: (result.synthesis.limitations || []).slice(0, 20)
                    } : null,
                    note: 'حُفظ ملخص التشغيل فقط لأن السجل الكامل تجاوز حد 1 MiB.'
                  },
                  modality: ['multi-model-text', 'research-hypothesis'],
                  source: { type: 'discovery-orchestrator', evidenceCount: evidence.length },
                  provenance: { modelFamilies: result && result.modelFamilies || [], projectId: state.project.id },
                  limitations: ['حُفظ ملخص فقط؛ لم تُضمّن جميع الأدلة والمخرجات بسبب حد حجم السجل.', 'النتائج فرضيات بحثية وليست دليلاً مثبتاً.']
                });
              } catch (fallbackError) {
                if (window.console && console.warn) console.warn('[NOVA] تعذر حفظ ملخص الاكتشاف', fallbackError);
              }
            } else if (window.console && console.warn) console.warn('[NOVA] تعذر حفظ تشغيل الاكتشاف', saveError);
          }
        }
        if (window.MufassirNotify) window.MufassirNotify.notify('اكتمل الاكتشاف', q.slice(0, 80), { tag: 'mufassir-discovery', hiddenOnly: true });
        out.innerHTML = renderDiscoveryResult(result) + (extNotes.length ? '<p class="mf-muted">' + extNotes.map(esc).join('<br>') + '</p>' : '') + (prior.length ? '<p class="mf-muted">' + esc(t('priorMemoryPrefix') + prior.length + t('priorMemorySuffix')) + '</p>' : '') + (memNote ? '<p class="mf-warn">' + esc(memNote) + '</p>' : '');
        var DR = window.MufassirDiscoveryReport;
        if (DR && result) {
          out.insertAdjacentHTML('beforeend', '<div class="mf-card"><button class="mf-btn" type="button" id="discExport">⬇️ تصدير تقرير الاكتشاف (Markdown)</button></div>');
          var expBtn = document.getElementById('discExport');
          if (expBtn) expBtn.addEventListener('click', function () {
            var md = DR.build(q, result, { externalNotes: extNotes });
            download({ text: true, data: '\ufeff' + md, mime: 'text/markdown;charset=utf-8', filename: 'تقرير-الاكتشاف-' + new Date().toISOString().slice(0, 10) + '.md' });
          });
        }
        var followTests = result && result.synthesis && Array.isArray(result.synthesis.nextTests) ? result.synthesis.nextTests.filter(Boolean).slice(0, 6) : [];
        if (followTests.length) {
          out.insertAdjacentHTML('beforeend', '<div class="mf-card"><h4>🔁 جولة متابعة</h4><p class="mf-muted">اختر الاختبارات المقترحة التي تريد تشغيلها كجولة ثانية؛ تُرسل بنفس الإعدادات، وتُحفظ جولتها في الذاكرة لمقارنتها بالأولى.</p>' +
            followTests.map(function (x, i) { return '<label class="mf-check"><input type="checkbox" data-follow="' + i + '"' + (i < 2 ? ' checked' : '') + ' /> ' + esc(x) + '</label>'; }).join('') +
            '<div class="mf-row-actions"><button class="mf-btn primary" type="button" id="discFollow">▶️ شغّل جولة المتابعة</button></div></div>');
          document.getElementById('discFollow').addEventListener('click', function () {
            var picked = followTests.filter(function (_, i) { var c = document.querySelector('[data-follow="' + i + '"]'); return c && c.checked; }).slice(0, 3);
            if (!picked.length) { toast('اختر اختباراً واحداً على الأقل', 'err'); return; }
            var base = q.split('\n\nاختبار متابعة:')[0];
            document.getElementById('discQ').value = base + '\n\nاختبار متابعة: ' + picked.map(function (x) { return String(x).slice(0, 300); }).join(' | ');
            document.getElementById('discRun').click();
          });
        }
        if (memory && result && result.status !== 'not_run') { try { var rec = await memory.recordRun(state.project.id, WM.fromDiscovery(q, result, evidence, 'run-' + Date.now()), state.fs || null); out.insertAdjacentHTML('beforeend', '<p class="mf-muted">' + esc(t('runSavedMemory') + (rec.workspace && rec.workspace.synced ? t('runSavedWorkspace') : t('runSavedNoWorkspace'))) + '</p>'); renderMemoryList(); } catch (e) { out.insertAdjacentHTML('beforeend', '<p class="mf-warn">' + esc(t('memSaveFailedPrefix') + (e && e.message || String(e))) + '</p>'); } }
      } catch (err) { out.innerHTML = '<p class="mf-warn">' + esc(err && err.message || String(err)) + '</p>'; }
      finally { btn.disabled = false; }
    });
  }

  /* ---------------- SETTINGS ---------------- */
  /* Provider hub: connected + popular providers with "connect" and "get key" links, plus external research services. */
  function renderProviderHub() {
    var hub = document.getElementById('providerHub'); if (!hub) return;
    var list = providerList();
    function isConnected(preset) { return list.some(function (x) { return x.presetId === preset.id || (x.type === preset.type && x.baseUrl === preset.baseUrl); }); }
    function row(preset) {
      var on = isConnected(preset);
      return '<div class="mf-hub-row" style="display:flex;gap:.6rem;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:.55rem 0;border-top:1px solid var(--border)">' +
        '<div style="flex:1;min-width:14rem"><strong>' + esc(preset.label) + '</strong> ' + (on ? '<span class="mf-badge ok">متصل</span>' : '') + '<br><small class="mf-muted">' + esc(preset.desc || '') + '</small></div>' +
        '<div class="mf-row-actions">' + (preset.keyUrl ? '<a class="mf-btn" target="_blank" rel="noopener noreferrer" href="' + esc(preset.keyUrl) + '" data-hub-key="' + esc(preset.id) + '">احصل على المفتاح ↗</a>' : '') +
        '<button class="mf-btn' + (on ? '' : ' primary') + '" type="button" data-hub-connect="' + esc(preset.id) + '">' + (on ? 'تعديل' : '+ ربط') + '</button></div></div>';
    }
    var presets = Providers.PROVIDER_PRESETS;
    var connected = presets.filter(isConnected), others = presets.filter(function (x) { return !isConnected(x); });
    hub.innerHTML = '<h3>المزوّدون</h3><p class="mf-muted">اربط أي مزوّد: اضغط «احصل على المفتاح» لفتح صفحة المفتاح الرسمية، ثم «+ ربط» للصق المفتاح في النموذج أدناه. المفاتيح تُحفظ مشفّرة في متصفحك فقط.</p>' +
      (connected.length ? '<h4>متصل</h4>' + connected.map(row).join('') : '') +
      '<h4>مزوّدون شائعون</h4>' + others.map(row).join('') +
      '<h4>خدمات خارجية للباحثين</h4><p class="mf-muted">اختيارية: تغذّي باحث الويب وباحث الحديث. نتائجها فرضيات لا أدلة، ولا يُرسل إليها إلا نص البحث.</p>' +
      Providers.EXTERNAL_SERVICES.map(function (sv) {
        return '<div class="mf-hub-row" style="padding:.55rem 0;border-top:1px solid var(--border)"><strong>' + esc(sv.label) + '</strong><br><small class="mf-muted">' + esc(sv.desc) + '</small>' +
          '<div class="mf-row-actions" style="margin-top:.35rem"><a class="mf-btn" target="_blank" rel="noopener noreferrer" href="' + esc(sv.keyUrl) + '">احصل على المفتاح ↗</a>' +
          '<input type="password" autocomplete="off" placeholder="المفتاح" aria-label="مفتاح ' + esc(sv.label) + '" data-svc-input="' + esc(sv.id) + '" style="flex:1;min-width:10rem" /><button class="mf-btn" type="button" data-svc-save="' + esc(sv.id) + '">حفظ</button></div></div>';
      }).join('');
    hub.querySelectorAll('[data-hub-connect]').forEach(function (b) {
      b.addEventListener('click', function () {
        var sel = document.getElementById('provPreset'); if (!sel) return;
        sel.value = b.getAttribute('data-hub-connect'); sel.dispatchEvent(new Event('change'));
        var form = document.getElementById('providerForm'); if (form && form.scrollIntoView) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var key = document.getElementById('provKey'); if (key) key.focus();
      });
    });
    hub.querySelectorAll('[data-svc-save]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var id = b.getAttribute('data-svc-save'), input = hub.querySelector('[data-svc-input="' + id + '"]');
        var value = input && input.value.trim(); if (!value) return toast('أدخل المفتاح أولاً', 'err');
        try { await Secrets.setSecret('researchSource:' + id, value); input.value = ''; toast('حُفظ المفتاح في الخزنة المشفّرة', 'ok'); } catch (err) { toast(err.message || String(err), 'err'); }
      });
    });
  }

  function on(id, ev, fn) { var el = document.getElementById(id); if (el) el.addEventListener(ev, fn); }

  var lazyResearchLoads = Object.create(null);
  function loadResearchModule(globalName, src) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (lazyResearchLoads[globalName]) return lazyResearchLoads[globalName];
    lazyResearchLoads[globalName] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = function () {
        if (window[globalName]) resolve(window[globalName]);
        else reject(new Error('Research module did not register: ' + globalName));
      };
      script.onerror = function () { reject(new Error('Research module failed to load: ' + globalName)); };
      document.head.appendChild(script);
    });
    return lazyResearchLoads[globalName];
  }

  async function getNovaBridge() {
    try {
      await loadResearchModule('ExplorerNovaBridge', 'research/nova-bridge.js?v=20261220pwa303');
      return await loadResearchModule('MufassirNovaBridge', 'research/nova-obs.js?v=20261220pwa303');
    }
    catch (error) { if (window.console && console.warn) console.warn('[NOVA] جسر الأرشفة غير متاح', error); return null; }
  }


  async function renderHadithObservatory(content) {
    var UI = window.MufassirHadithUI;
    if (!UI) UI = await loadResearchModule('MufassirHadithUI', 'research/hadith-observatory-ui.js?v=20261219pwa267');
    return UI.render(content, { state: state, loadResearchModule: loadResearchModule, on: on });
  }

  /* Deterministic corpus observatory: measurements only, no model-generated claims. */
  async function renderTextObservatory(content) {
    var O = window.MufassirTextObservatory;
    if (!O) {
      try { O = await loadResearchModule('MufassirTextObservatory', 'research/text-observatory.js?v=20261219pwa267'); }
      catch (error) { console.warn('Text observatory module unavailable', error); }
    }
    if (!window.MufassirLetterTraditions) {
      try { await loadResearchModule('MufassirLetterTraditions', 'research/letter-traditions.js?v=20261219pwa267'); }
      catch (error) { console.warn('Letter traditions module unavailable', error); }
    }
    if (!window.MufassirLetterSystems) {
      try { await loadResearchModule('MufassirLetterSystems', 'research/letter-systems.js?v=20261219pwa267'); }
      catch (error) { console.warn('Letter systems module unavailable', error); }
    }
    content.innerHTML = '<h2>🔎 مرصد النص</h2><p class="mf-note">تحليل محلي حتمي للمصحف المستورد: تكرار المفردات والعبارات، انتشارها بين السور، ومؤشرات بنيوية. لا يستخدم نموذجاً ولا يفسّر المعاني. كل رقم قابل لإعادة الحساب من النص نفسه.</p><div id="textObsBody" class="mf-muted">جارٍ فحص المصحف المحلي…</div>';
    var body = document.getElementById('textObsBody');
    if (!O) { body.textContent = 'وحدة مرصد النص غير محمّلة.'; return; }
    var corpus = state.quranCorpus;
    if (!corpus) {
      try { corpus = await Quran.load({ store: state.store }); state.quranCorpus = corpus; }
      catch (e) { body.textContent = 'تعذّر تحميل المصحف المحلي: ' + (e.message || e); return; }
    }
    var check = O.validate(corpus);
    if (!check.ok) {
      body.innerHTML = '<div class="mf-card"><p class="mf-warn">لا توجد نسخة مصحف صالحة للتحليل المحلي.</p><p class="mf-muted">' + esc(check.errors.join('؛ ') || 'استورد النص أولاً من قسم القرآن.') + '</p><button class="mf-btn primary" id="obsGoQuran" type="button">الانتقال إلى استيراد المصحف</button></div>';
      on('obsGoQuran', 'click', function () { state.section = 'quran'; render(); });
      return;
    }
    var morphologyMarkup = '<div class="mf-card"><h3>التحليل الصرفي الموثّق — MAQAM</h3><p class="mf-muted">نزّل ملف MAQAM Dataset.csv من المستودع الرسمي واختره هنا. تتم المعالجة محلياً داخل المتصفح ولا يُرسل الملف إلى خادم. لا تُعرض التحليلات إلا للآيات التي تطابق كلماتها كاملة.</p><p><a href="https://github.com/CAMeL-Lab/MAQAM-Quranic-Corpus/blob/main/data/MAQAM%20Dataset.csv" target="_blank" rel="noopener noreferrer">مصدر البيانات الرسمي</a> · <a href="https://aclanthology.org/2026.arabicnlp-main.11/" target="_blank" rel="noopener noreferrer">الورقة البحثية</a> · CC BY 4.0</p><label>ملف MAQAM CSV<input id="maqamCsvFile" type="file" accept=".csv,text/csv" /></label><div id="maqamStatus" class="mf-muted" aria-live="polite">لم يتم تحميل بيانات صرفية بعد.</div><div id="maqamResults"></div><button class="mf-btn" id="maqamExport" type="button" disabled>تصدير التحليلات الصرفية JSON</button><button class="mf-btn" id="maqamCoverageCsv" type="button" disabled>تصدير ملخص التغطية CSV</button></div>';
    var Letters = window.MufassirLetterSystems;
    var Traditions = window.MufassirLetterTraditions;
    var traditionMarkup = Traditions ? '<div class="mf-card"><h3>مقارنة أبجد المشرقي والمغربي — الحروف العربية الـ28</h3><p class="mf-muted">تعرض هذه الوحدة الحروف العربية الـ28 فقط، وتقارن القيم المنشورة في الجدولين دون توسيع الأبجدية.</p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>الحرف</th><th>المشرقي</th><th>المغربي</th><th>الاختلاف</th></tr></thead><tbody>' + Traditions.compareTables().map(function(x){return '<tr><td>'+x.letter+'</td><td>'+x.mashriqi+'</td><td>'+x.maghribi+'</td><td>'+(x.changed?'نعم':'—')+'</td></tr>';}).join('') + '</tbody></table></div><label>قارن كلمة عربية بالنظامين<input id="abjadTraditionTerm" type="search" maxlength="100" value="محمد" /></label><button class="mf-btn" id="abjadTraditionRun" type="button">قارن القيم</button><pre id="abjadTraditionOut" class="mf-muted" aria-live="polite">المتوقع لكلمة محمد: 92 في الجدولين.</pre><p class="mf-muted">المصدر: Alain George (2009), <a href="https://doi.org/10.3366/E146535910900059X" target="_blank" rel="noopener noreferrer">Calligraphy, Colour and Light in the Blue Qur’an</a>.</p></div>' : '<div class="mf-card"><p class="mf-warn">وحدة مقارنة تقاليد الحروف غير محمّلة.</p></div>';
    var letterSystemsMarkup = Letters ? '<div class="mf-card"><h3>مختبر الحروف والأنظمة العددية — أبجد والأوفاق</h3><p class="mf-muted">حساب محلي وفق جدول أبجد المشرقي المعلن. يعرض قيم الحروف والتصادمات العددية، ويدقق المربعات رياضياً؛ لا يستنتج معنى أو غيباً من الأرقام.</p><label>اسم أو كلمة<input id="abjadTerm" type="search" maxlength="100" value="محمد" /></label><div class="mf-row-actions"><button class="mf-btn primary" id="abjadRun" type="button">احسب وافحص النظائر العددية</button></div><pre id="abjadOut" class="mf-muted" aria-live="polite">القيمة الافتراضية لمحمد وفق الجدول: 92.</pre><label>عدد تجارب المقارنة العشوائية (50–5000)<input id="abjadNullRuns" type="number" min="50" max="5000" step="50" value="500" /></label><button class="mf-btn" id="abjadNullRun" type="button">اختبر التصادمات بنموذج عشوائي</button><pre id="abjadNullOut" class="mf-muted" aria-live="polite">لا توجد تجربة بعد. يستخدم الاختبار بذرة ثابتة قابلة لإعادة الإنتاج.</pre><hr /><h4>مدقق المربع العددي</h4><label>أدخل صفاً في كل سطر وافصل الخانات بمسافات أو فواصل<textarea id="abjadSquare" rows="3">8 1 6&#10;3 5 7&#10;4 9 2</textarea></label><button class="mf-btn" id="abjadSquareRun" type="button">افحص المربع</button><pre id="abjadSquareOut" class="mf-muted" aria-live="polite">مثال 3×3: مجموع كل صف وعمود وقطر = 15.</pre></div>' : '<div class="mf-card"><p class="mf-warn">وحدة مختبر الحروف غير محمّلة.</p></div>';
    var Registry = window.MufassirExperimentRegistry;
    if (!Registry) Registry = await loadResearchModule('MufassirExperimentRegistry', 'research/text-observatory-experiments.js?v=20261220pwa293');
    var TextUI = window.MufassirTextObservatoryUI;
    if (!TextUI) TextUI = await loadResearchModule('MufassirTextObservatoryUI', 'research/text-observatory-ui.js?v=20261220pwa293');
    var metrics = O.summary(corpus);
    var profiles = O.surahProfiles(corpus);
    var lastRelations = null, lastStructural = null, lastStructuralTest = null, lastPermutation = null, lastPermutationPlan = null, lastPermutationRuns = null;
    body.innerHTML =
      '<div class="mf-card"><h3>بصمة مجموعة البيانات</h3><div class="mf-quran-stats"><strong>' + metrics.surahCount + ' سورة</strong><strong>' + metrics.ayahCount + ' آية</strong><strong>' + metrics.tokenCount + ' وحدة كلمة</strong><strong>' + metrics.uniqueNormalizedWords + ' مفردة مطبّعة فريدة</strong></div>' +
      '<p class="mf-muted">المصدر: ' + esc(metrics.sourceFile) + (metrics.sourceSha256 ? ' · SHA-256: ' + esc(metrics.sourceSha256) : '') + '</p><p class="mf-muted">' + esc(metrics.note) + '</p></div>' + morphologyMarkup + letterSystemsMarkup + traditionMarkup +
      '<div class="mf-card"><h3>استكشاف كلمة أو عبارة</h3><label>اكتب كلمة أو عبارة<input id="obsTerm" type="search" maxlength="100" placeholder="مثال: الله الرحمن الرحيم" /></label><div class="mf-row-actions"><button class="mf-btn primary" id="obsSearch" type="button">ابحث في الآيات</button></div><div id="obsSearchOut" aria-live="polite" class="mf-muted">تطابق كلمات متتابعة بعد التطبيع المعلن؛ النص الأصلي يظهر كما هو.</div></div>' +
      '<div id="obsDiscoveryControls"></div>' +
      '<div class="mf-card"><h3>مقاييس السور</h3><p class="mf-muted">نسبة الأنواع إلى الكلمات مؤشر تنوّع معجمي تقريبي يتأثر بطول السورة وبالتطبيع؛ لا يقيس الجودة أو الإعجاز.</p><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>السورة</th><th>الآيات</th><th>وحدات الكلمات</th><th>مفردات مطبّعة فريدة</th><th>النسبة</th></tr></thead><tbody>' + profiles.map(function (x) { return '<tr><td>' + x.number + ' — ' + esc(x.name) + '</td><td>' + x.ayahs + '</td><td>' + x.words + '</td><td>' + x.uniqueNormalizedWords + '</td><td>' + x.typeTokenRatio.toFixed(4) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="mf-row-actions"><button class="mf-btn" id="obsExport" type="button">تصدير نتائج المرصد JSON</button></div>';
    var ExperimentUI = await loadResearchModule('MufassirExperimentUI', 'research/text-observatory-experiment-ui.js?v=20261220pwa293');
    var experimentCallbacks = ExperimentUI.mount({
      host: body, Registry: Registry, O: O, corpus: corpus, metrics: metrics,
      download: download, toast: toast,
      loadPermutation: function () {
        return loadResearchModule('MufassirTextObservatoryPermutation', 'research/text-observatory-permutation.js?v=20261220pwa293');
      },
      loadStructuralTest: function () {
        return loadResearchModule('MufassirTextObservatoryStructuralTest', 'research/text-observatory-structural-test.js?v=20261220pwa293');
      }
    });
    TextUI.render(document.getElementById('obsDiscoveryControls'), corpus, O, {
      onExperiment: experimentCallbacks.onExperiment,
      onResults: function (result) {
        lastRelations = result.termRelations;
        lastStructural = result.structuralPatterns;
        lastStructuralTest = result.structuralPositionTest;
        lastPermutation = result.permutation;
        lastPermutationPlan = result.permutationPlan;
        lastPermutationRuns = result.permutationRuns;
      },
      loadPermutation: function () {
        return loadResearchModule('MufassirTextObservatoryPermutation', 'research/text-observatory-permutation.js?v=20261220pwa293');
      },
      loadStructuralTest: function () {
        return loadResearchModule('MufassirTextObservatoryStructuralTest', 'research/text-observatory-structural-test.js?v=20261220pwa293');
      }
    });
    on('abjadTraditionRun', 'click', function () {
      if (!Traditions) return;
      var term=document.getElementById('abjadTraditionTerm').value.trim(),out=document.getElementById('abjadTraditionOut');
      if(!term){out.textContent='اكتب كلمة أولاً.';return;}
      out.textContent=JSON.stringify(Traditions.compareWord(term),null,2);
    });
    on('abjadRun', 'click', function () {
      if (!Letters) return;
      var term = document.getElementById('abjadTerm').value.trim(), out = document.getElementById('abjadOut');
      if (!term) { out.textContent = 'اكتب اسماً أو كلمة أولاً.'; return; }
      var result = Letters.findSameValue(corpus, term, { limit: 25 });
      out.textContent = JSON.stringify(result, null, 2);
    });
    on('abjadNullRun', 'click', function () {
      if (!Letters) return;
      var term = document.getElementById('abjadTerm').value.trim(), out = document.getElementById('abjadNullOut');
      if (!term) { out.textContent = 'اكتب اسماً أو كلمة أولاً.'; return; }
      var runs = Number(document.getElementById('abjadNullRuns').value) || 500;
      out.textContent = 'جارٍ تنفيذ المقارنات العشوائية محلياً…';
      window.setTimeout(function () {
        try {
          var result = Letters.permutationAudit(corpus, term, { runs: runs, seed: 20261219 });
          out.textContent = JSON.stringify(result, null, 2);
        } catch (error) { out.textContent = 'تعذر إكمال الاختبار: ' + (error.message || String(error)); }
      }, 0);
    });
    on('abjadSquareRun', 'click', function () {
      if (!Letters) return;
      var raw = document.getElementById('abjadSquare').value.trim(), out = document.getElementById('abjadSquareOut');
      var grid = raw.split(/\r?\n/).filter(Boolean).map(function (line) { return line.trim().split(/[\s,،]+/).filter(Boolean).map(Number); });
      var result = Letters.auditSquare(grid);
      out.textContent = JSON.stringify(result, null, 2);
    });
    var maqamResult = null;
    on('maqamCsvFile', 'change', async function (event) {
      var file = event.target.files && event.target.files[0], status = document.getElementById('maqamStatus');
      var results = document.getElementById('maqamResults'), exportButton = document.getElementById('maqamExport');
      var csvButton = document.getElementById('maqamCoverageCsv');
      if (!file) return;
      if (file.size > 25000000) { status.textContent = 'الملف أكبر من الحد المسموح (25 MB).'; return; }
      status.textContent = 'جارٍ قراءة الملف محلياً…'; results.textContent = '';
      exportButton.disabled = true; csvButton.disabled = true; maqamResult = null;
      try {
        status.textContent = 'جارٍ تحميل وحدة التحليل الصرفي وقراءة الملف محلياً…';
        var Morph = await loadResearchModule('MufassirQuranMorphology', 'research/quran-morphology.js?v=20261220pwa293');
        maqamResult = Morph.align(corpus, await file.text());
        var s = maqamResult.stats;
        status.textContent = 'تغطية الآيات: ' + s.matchedAyahs + ' من ' + s.corpusAyahs + ' (' + maqamResult.coverage + '%). تغطية الكلمات: ' + s.matchedWords + ' من ' + s.corpusWords + ' (' + maqamResult.wordCoverage + '%). مطابقة الإملائي: ' + maqamResult.scriptCoverage.imlaay.coverage + '% (' + maqamResult.scriptCoverage.imlaay.matchedAyahs + ' آية). مطابقة العثماني: ' + maqamResult.scriptCoverage.uthmani.coverage + '% (' + maqamResult.scriptCoverage.uthmani.matchedAyahs + ' آية). تطابق العمودين: ' + maqamResult.scriptCoverage.both.matchedAyahs + ' آية. السور المغطاة: ' + s.matchedSurahs + '.';
        var reasonLabels = {
          missing_dataset_verse: 'لا توجد بيانات للآية',
          duplicate_word_index: 'ترقيم كلمة مكرر',
          non_contiguous_word_index: 'ترقيم الكلمات غير متصل',
          token_sequence_mismatch: 'اختلاف تسلسل الكلمات'
        };
        var reasons = Object.keys(maqamResult.mismatchReasons).map(function (key) {
          return '<tr><td>' + esc(reasonLabels[key] || key) + '</td><td>' + maqamResult.mismatchReasons[key] + '</td></tr>';
        }).join('');
        var perSurah = maqamResult.surahCoverage.map(function (v) {
          return '<tr><td>' + v.surah + (v.name ? ' — ' + esc(v.name) : '') + '</td><td>' + v.matchedAyahs + ' / ' + v.corpusAyahs + '</td><td>' + v.coverage + '%</td><td>' + v.matchedWords + ' / ' + v.corpusWords + '</td><td>' + v.wordCoverage + '%</td></tr>';
        }).join('');
        results.innerHTML = '<p class="mf-note">' + esc(maqamResult.note) + '</p>' +
          '<p class="mf-muted">صفوف الملف: ' + s.datasetRows + ' · صفوف صالحة: ' + s.validDatasetRows +
          ' · إحداثيات مرفوضة: ' + s.invalidCoordinateRows + ' · صفوف خارج المصحف: ' + s.orphanDatasetRows +
          ' · أرقام كلمات مكررة: ' + s.duplicateWordRows + '.</p>' +
          '<h4>أسباب عدم المطابقة — جميع الحالات</h4><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>السبب</th><th>العدد</th></tr></thead><tbody>' + reasons + '</tbody></table></div>' +
          '<h4>التغطية حسب السورة</h4><div style="overflow-x:auto;max-height:420px;overflow-y:auto"><table class="mf-table"><thead><tr><th>السورة</th><th>الآيات المطابقة</th><th>تغطية الآيات</th><th>الكلمات المطابقة</th><th>تغطية الكلمات</th></tr></thead><tbody>' + perSurah + '</tbody></table></div>' +
          '<h4>عينات عدم المطابقة</h4><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المرجع</th><th>السبب</th><th>صفوف المصدر</th></tr></thead><tbody>' +
          maqamResult.mismatchSamples.slice(0,20).map(function(v){return '<tr><td>'+esc(v.ref)+'</td><td>'+esc(reasonLabels[v.reason]||v.reason)+'</td><td>'+esc(v.sourceRows.join('، ')||'—')+'</td></tr>';}).join('') +
          '</tbody></table></div><p class="mf-muted">تفاصيل العينة محدودة بأول 100 حالة؛ ملخص الأسباب يحصي جميع الحالات. يعرض الجدول الصرفي أول 20 آية مطابقة فقط.</p>' +
          '<h4>عينة الكلمات المطابقة</h4><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>المرجع</th><th>الكلمة</th><th>الجذر كما ورد بالمصدر</th><th>الصيغة المعجمية</th><th>النوع الصرفي</th><th>Stem</th></tr></thead><tbody>' +
          maqamResult.matched.slice(0,20).map(function(v){return v.words.map(function(w){return '<tr><td>'+v.surah+':'+v.ayah+':'+w.wordIndex+'</td><td>'+esc(w.text)+'</td><td>'+esc(w.root||'غير متاح')+'</td><td>'+esc(w.lex||'غير متاح')+'</td><td>'+esc(w.pos||'غير متاح')+'</td><td>'+esc(w.stem||'غير متاح')+'</td></tr>';}).join('');}).join('') +
          '</tbody></table></div>' +
          '<h4>البحث والتصفية في جميع الكلمات المطابقة</h4><div class="mf-observe-filters">' +
          '<label>الكلمة<input id="maqamWordFilter" type="search" /></label>' +
          '<label>الجذر<input id="maqamRootFilter" type="search" /></label>' +
          '<label>الصيغة المعجمية<input id="maqamLexFilter" type="search" /></label>' +
          '<label>النوع الصرفي<input id="maqamPosFilter" type="search" /></label>' +
          '<label>عمود المطابقة<select id="maqamScriptFilter"><option value="">الكل</option><option value="imlaay">الإملائي</option><option value="uthmani">العثماني</option></select></label></div>' +
          '<p id="maqamFilterCount" class="mf-muted" aria-live="polite"></p><div id="maqamFilteredRows"></div>';
        function renderMaqamFilters() {
          var filtered = Morph.filterMatchedWords(maqamResult.matched, {
            word: document.getElementById('maqamWordFilter').value,
            root: document.getElementById('maqamRootFilter').value,
            lex: document.getElementById('maqamLexFilter').value,
            pos: document.getElementById('maqamPosFilter').value,
            script: document.getElementById('maqamScriptFilter').value
          }, { limit: 100 });
          document.getElementById('maqamFilterCount').textContent = 'النتائج المطابقة للفلاتر: ' + filtered.total +
            (filtered.truncated ? ' · يعرض أول 100 نتيجة؛ غيّر الفلاتر لتضييق البحث.' : '');
          document.getElementById('maqamFilteredRows').innerHTML = filtered.rows.length
            ? '<div style="overflow-x:auto;max-height:420px;overflow-y:auto"><table class="mf-table"><thead><tr><th>المرجع</th><th>الكلمة</th><th>الجذر</th><th>الصيغة</th><th>النوع</th><th>Stem</th><th>عمود المطابقة</th><th>صف المصدر</th></tr></thead><tbody>' +
              filtered.rows.map(function (v) {
                var scripts = v.scripts.length === 2 ? 'الإملائي والعثماني' : (v.scripts[0] === 'imlaay' ? 'الإملائي' : 'العثماني');
                return '<tr><td>' + v.surah + ':' + v.ayah + ':' + v.wordIndex + '</td><td>' + esc(v.text) +
                  '</td><td>' + esc(v.root || 'غير متاح') + '</td><td>' + esc(v.lex || 'غير متاح') +
                  '</td><td>' + esc(v.pos || 'غير متاح') + '</td><td>' + esc(v.stem || 'غير متاح') +
                  '</td><td>' + scripts + '</td><td>' + v.sourceRow + '</td></tr>';
              }).join('') + '</tbody></table></div>'
            : '<p class="mf-muted">لا توجد كلمات تطابق هذه الفلاتر.</p>';
        }
        ['maqamWordFilter','maqamRootFilter','maqamLexFilter','maqamPosFilter','maqamScriptFilter'].forEach(function (id) {
          var control = document.getElementById(id);
          control.addEventListener(id === 'maqamScriptFilter' ? 'change' : 'input', renderMaqamFilters);
        });
        renderMaqamFilters();
        exportButton.disabled = false; csvButton.disabled = false;
      } catch(error) {
        maqamResult = null;
        status.textContent = 'تعذرت قراءة بيانات MAQAM: ' + (error.message || String(error));
      }
    });
    on('maqamExport', 'click', function () {
      if (!maqamResult) return;
      download({ text:true, data:'\ufeff'+JSON.stringify(maqamResult,null,2), mime:'application/json;charset=utf-8', filename:'explorer-maqam-coverage-audit-'+new Date().toISOString().slice(0,10)+'.json' });
    });
    on('maqamCoverageCsv', 'click', function () {
      if (!maqamResult) return;
      function cell(value) { return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"'; }
      var rows = [['نوع السجل','السورة','اسم السورة','الآيات المطابقة','إجمالي الآيات','تغطية الآيات %','الكلمات المطابقة','إجمالي الكلمات','تغطية الكلمات %','المرجع','سبب عدم المطابقة']];
      maqamResult.surahCoverage.forEach(function (v) {
        rows.push(['تغطية سورة',v.surah,v.name,v.matchedAyahs,v.corpusAyahs,v.coverage,v.matchedWords,v.corpusWords,v.wordCoverage,'','']);
      });
      maqamResult.mismatchSamples.forEach(function (v) {
        rows.push(['عينة اختلاف','','','','','','','','',v.ref,v.reason]);
      });
      var csvText = '\ufeff' + rows.map(function (row) { return row.map(cell).join(','); }).join('\r\n');
      download({ text:true, data:csvText, mime:'text/csv;charset=utf-8', filename:'explorer-maqam-coverage-summary-'+new Date().toISOString().slice(0,10)+'.csv' });
    });
    on('obsSearch', 'click', function () {
      var term = document.getElementById('obsTerm').value.trim(), out = document.getElementById('obsSearchOut');
      if (!term) { out.textContent = 'اكتب كلمة أو عبارة أولاً.'; return; }
      var result = O.searchTerm(corpus, term, { limit: 100 });
      var dist = O.distribution(corpus, term);
      out.innerHTML = '<p><strong>«' + esc(result.term) + '»</strong>: ' + result.occurrences + ' تكراراً في ' + result.ayahCount + ' آية و' + result.surahCount + ' سورة.</p>' +
        (result.truncated ? '<p class="mf-warn">عُرض أول 100 موضع فقط؛ العدد الإجمالي أعلاه كامل.</p>' : '') +
        (dist.rows.length ? '<h4>توزيع التكرار حسب السورة</h4><div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>السورة</th><th>التكرارات</th><th>الآيات</th></tr></thead><tbody>' + dist.rows.map(function (x) { return '<tr><td>' + x.surah + ' — ' + esc(x.name) + '</td><td>' + x.occurrences + '</td><td>' + x.ayahCount + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
        (result.rows.length ? '<h4>مواضع النص</h4>' + result.rows.map(function (x) { return '<div class="mf-source-preview-chunk"><h4>' + esc(x.ref + ' · ' + x.surahName) + (x.occurrences > 1 ? ' · ' + x.occurrences + ' مرات في الآية' : '') + '</h4><pre>' + esc(x.text) + '</pre></div>'; }).join('') : '<p class="mf-muted">لا توجد مطابقة بهذه القاعدة.</p>');
    });
    on('obsExport', 'click', function () {
      var payload = { algorithm: O.ALGORITHM, normalization: O.NORMALIZATION, summary: metrics, topWords: O.topWords(corpus, { limit: 100 }), repeatedPhrases: O.repeatedPhrases(corpus, { minWords: 2, maxWords: 4, minAyahs: 2, minSurahs: 2, limit: 100 }), surahProfiles: profiles, termRelations: lastRelations, structuralPatterns: lastStructural, structuralPositionTest: lastStructuralTest, permutation: lastPermutation, permutationPlan: lastPermutationPlan, permutationRuns: lastPermutationRuns };
      download({ text: true, data: '\ufeff' + JSON.stringify(payload, null, 2), mime: 'application/json;charset=utf-8', filename: 'explorer-text-observatory-' + new Date().toISOString().slice(0, 10) + '.json' });
    });
  }

  /* Disconnected letters: a statistical lab. Tests; never interprets. */
  async function renderMuqattaat(content) {
    var MQ = window.MufassirMuqattaat, RS = window.MufassirResonance;
    if (!RS) { try { RS = await loadResearchModule('MufassirResonance', 'research/resonance.js?v=20261220pwa303'); } catch (error) { console.warn('Resonance module unavailable', error); } }
    if (!MQ) {
      try { MQ = await loadResearchModule('MufassirMuqattaat', 'research/muqattaat.js?v=20261219pwa267'); }
      catch (error) { console.warn('Muqattaat module unavailable', error); }
    }
    content.innerHTML = '<h2>🔤 الحروف المقطعة</h2><div class="mf-note">مختبر إحصائي لا يفسّر ولا يعطي أي حرف معنى. السؤال المختبَر: هل تتكرر حروف فاتحة كل سورة داخل سورتها أكثر من بقية السور؟ ثم تُعاد أي نتيجة عبر ثلاثة اختبارات متانة (استبعاد آية الفاتحة، بذرة محاكاة ثانية، حد أدنى للأثر) فلا تُعرض كمثبتة إلا إذا صمدت فيها كلها. ثم يقرأ الوكيل النتائج ويقترح تجارب.</div>' +
      '<div class="mf-card"><div class="mf-row-actions"><button class="mf-btn primary" id="mqRun" type="button">شغّل الاختبار على النص القرآني</button><button class="mf-btn" id="mqAgent" type="button" disabled>اطلب من الوكيل قراءة النتائج</button></div><div id="mqOut" aria-live="polite" class="mf-muted">لم يُشغَّل بعد.</div><pre id="mqAgentOut" class="mf-pre" style="white-space:pre-wrap"></pre></div>' +
      '<p class="mf-muted">للجانب الصوتي: شغّل مطلع السورة في «السايماتكس» أو «التلألؤ» بصوت أكثر من قارئ (كل تشغيل يُحفظ)، وسيقارنها الوكيل عند قراءة القياسات.</p>';
    var last = null, out = document.getElementById('mqOut');
    function fmt(x, d) { return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toString(); }
    on('mqRun', 'click', async function () {
      if (!MQ) { out.textContent = 'وحدة الحروف المقطعة غير محمّلة.'; return; }
      out.textContent = 'جارٍ التحميل والحساب…';
      try {
        var corpus = state.quranCorpus || await Quran.load({ store: state.store }); state.quranCorpus = corpus;
        var r = MQ.verify ? MQ.verify(corpus, { draws: 2000 }) : MQ.analyze(corpus, { draws: 3000 });
        if (!r.ok) { out.textContent = 'النص القرآني غير مكتمل (' + (r.surahCount || 0) + ' سورة)؛ استورد النص الكامل من قسم القرآن.'; return; }
        last = r; document.getElementById('mqAgent').disabled = false;
        var rows = r.rows.map(function (x) {
          var mark = RS && RS.letterSymbol ? x.letters.map(function (c) { var y = RS.letterSymbol(c); return '<span style="color:' + (y.color === '#050505' ? '#222' : y.color) + '" title="' + esc(y.colorName + ' ' + y.shapeName) + '">' + y.glyph + y.num + '</span>' + esc(c); }).join(' ') : esc(x.letters.join(' '));
          var verdict = x.verdict === 'supported-after-robustness'
            ? '<span title="صمدت في: تصحيح هولم، استبعاد آية الفاتحة، بذرة ثانية، أثر ≥1.25×">✅ مثبت إحصائياً</span>'
            : '<span title="لم تصمد في كل اختبارات المتانة: ' + esc(Object.keys(x.checks || {}).filter(function (k) { return !(x.checks || {})[k]; }).join('، ') || '—') + '">غير مثبت</span>';
          return '<tr><td>' + x.surah + ' ' + esc(SURAH_NAMES[x.surah - 1] || '') + '</td><td>' + esc(x.opening) + '</td><td>' + mark + '</td><td>' + fmt(x.enrichment, 2) + '×</td><td>' + fmt(x.p, 3) + '</td><td>' + fmt(x.pSetAdj != null ? x.pSetAdj : x.pAdj, 3) + '</td><td>' + verdict + '</td></tr>';
        }).join('');
        out.innerHTML = '<p>اختُبرت ' + r.surahsTested + ' سورة. دلالة اسمية (p&lt;0.05): <b>' + r.nominalSignificant + '</b> والمتوقع بالصدفة وحدها ≈ ' + r.expectedByChance + '. بعد التصحيح لتعدد الاختبارات: <b>' + r.significantAfterCorrection + '</b>. مثبتة بعد اختبارات المتانة الثلاثة (استبعاد آية الفاتحة + بذرة ثانية + أثر ≥1.25×): <b>' + (r.verifiedCount || 0) + '</b>.</p>' +
          '<div style="overflow-x:auto"><table class="mf-table"><thead><tr><th>السورة</th><th>الفاتحة</th><th>الحروف (رقم/لون)</th><th>التضخّم</th><th>p</th><th>p مصحّح</th><th>الحكم</th></tr></thead><tbody>' + rows + '</tbody></table></div><ul class="mf-muted">' + r.caveats.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>';
      } catch (e) { out.textContent = 'تعذّر الحساب: ' + (e && e.message || e); }
    });
    on('mqAgent', 'click', async function () {
      if (!last) return; var ag = document.getElementById('mqAgentOut'), btn = document.getElementById('mqAgent');
      var list = providerList().filter(usable);
      if (!list.length) { ag.textContent = 'اربط مزوّداً وفعّل موافقة الإرسال من «الموصلات».'; return; }
      var runs = []; try { runs = (JSON.parse(localStorage.getItem('mufassir.resonance.runs')) || []).slice(0, 8).map(function (x) { return { label: x.label, kind: x.kind, summary: x.summary }; }); } catch (e) { runs = []; }
      var system = 'أنت وكيل إحصاء في مختبر استكشاف القرآن. تقرأ نتائج اختبار تكرار حروف فواتح السور المقطعة. قواعد صارمة: (1) لا تعطِ أي حرف معنى ولا تربط بينه وبين رقم أو آية أو تفسير. (2) لكل ملاحظة اذكر التفسير البديل الأبسط (طول السورة، موضوعها، أسلوبها، شيوع الحرف) واختباراً يفرّق بينها. (3) فرّق بين الدلالة الاسمية والمصحّحة، ولا تسمِّ شيئاً اكتشافاً. (4) إن كانت النتائج ضمن الصدفة فقل ذلك صراحة. (5) اقترح ثلاث تجارب بالأرخص أولاً، منها مقارنة صوتية بين قرّاء إن وُجدت قياسات. (6) لا تسمِّ سورة نتيجة مثبتة إلا إذا كان حقل verdict فيها supported-after-robustness، واذكر فحوصها الأربعة (checks) عند ذكرها؛ وما عداه فرضية غير مثبتة مهما كبر التضخم.';
      var prompt = 'نتائج الاختبار (JSON):\n' + JSON.stringify({ nominal: last.nominalSignificant, expected: last.expectedByChance, corrected: last.significantAfterCorrection, verified: last.verifiedCount || 0, rows: last.rows.map(function (x) { return { s: x.surah, open: x.opening, nums: x.numbers, enr: Math.round(x.enrichment * 100) / 100, p: Math.round(x.p * 1000) / 1000, pSetAdj: Math.round((x.pSetAdj != null ? x.pSetAdj : x.pAdj) * 1000) / 1000, verdict: x.verdict || 'not-proven', checks: x.checks || null }; }) }) + (runs.length ? '\n\nقياسات صوتية محفوظة (JSON):\n' + JSON.stringify(runs) : '') + '\n\nاقرأ النتائج وفق القواعد.';
      btn.disabled = true; ag.textContent = 'الوكيل يقرأ…';
      try { var o = await runWithProviders(list, { system: system, prompt: prompt, maxTokens: 1500, temperature: 0.3 }); ag.textContent = (o.text || 'لم يرجع الوكيل نصاً.') + '\n\n— فرضيات من نموذج لغوي على إحصاء آلي، وليست دليلاً ولا تفسيراً.'; if (window.MufassirNotify) window.MufassirNotify.notify('انتهت قراءة الوكيل', 'نتائج الحروف المقطعة جاهزة.', { tag: 'mufassir-reading', hiddenOnly: true }); }
      catch (e) { ag.textContent = 'تعذّر تشغيل الوكيل: ' + (e && e.message || e); }
      btn.disabled = false;
    });
  }

  /* appearance: auto (follow the system) / light / dark; stored per device */
  function themeChoice() { try { var v = localStorage.getItem('mufassir.theme'); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function applyTheme(v) { var r = document.documentElement; if (v === 'light' || v === 'dark') r.setAttribute('data-theme', v); else r.removeAttribute('data-theme'); }
  applyTheme(themeChoice());

  async function renderSettings(content) {
    content.innerHTML = '<h2>' + esc(t('settings')) + '</h2>' +
      '<div class="mf-card" id="appAccountCard"><h3>' + esc(t('appAccountTitle')) + '</h3><div class="mf-row-actions">' +
      '<button class="mf-btn" id="mdm1AuthBtn" type="button">👤 ' + esc(t('accountBtn')) + '</button>' +
      '<button class="mf-btn mf-sync-btn" id="cloudSyncBtn" type="button" title="حساب Google">حساب Google</button>' +
      '<button class="mf-btn mf-install-btn install-app-btn" id="installAppBtn" type="button" title="' + esc(t('installAppTitle')) + '">' + esc(t('installApp')) + '</button>' +
      '<button class="mf-btn" id="langToggle" type="button" title="' + esc(t('language')) + '">' + (I.getLang() === 'ar' ? 'EN' : 'عربي') + '</button>' +
      '</div><p class="mf-muted">' + esc(t('langPersistNote')) + '</p></div>' +
      '<div class="mf-card" id="themeCard"><h3>🎨 ' + esc(I.getLang() === 'ar' ? 'المظهر' : 'Appearance') + '</h3><p class="mf-muted">' + esc(I.getLang() === 'ar' ? 'إن ظهرت الكتابة باهتة فجرّب «داكن» أو «فاتح»؛ بعض الهواتف تفرض وضعاً داكناً على المواقع.' : 'If text looks dim, pick Dark or Light; some phones force dark mode on websites.') + '</p><div class="mf-row-actions">' +
      [['auto', I.getLang() === 'ar' ? 'تلقائي' : 'Auto'], ['dark', I.getLang() === 'ar' ? 'داكن' : 'Dark'], ['light', I.getLang() === 'ar' ? 'فاتح' : 'Light']].map(function (x) { return '<button class="mf-btn' + (themeChoice() === x[0] ? ' primary' : '') + '" type="button" data-theme-pick="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div></div>' +
      '<div class="mf-card" id="notifyCard"><h3>🔔 ' + esc(I.getLang() === 'ar' ? 'الإشعارات' : 'Notifications') + '</h3><p class="mf-muted" id="notifyState" aria-live="polite"></p><div class="mf-row-actions"><button class="mf-btn primary" id="notifyToggle" type="button"></button><button class="mf-btn" id="notifyTest" type="button">' + esc(I.getLang() === 'ar' ? 'إشعار تجريبي' : 'Test') + '</button></div></div>' +
      '<div class="mf-card"><h3>' + esc(t('privacyNote')) + '</h3><p class="mf-muted">' + esc(t('browserLimits')) + '</p>' +
      '<div class="mf-row-actions"><button class="mf-btn" id="exportProject">' + esc(t('exportProject')) + '</button><button class="mf-btn" id="importProject">' + esc(t('importProject')) + '</button><input type="file" id="importFile" aria-label="' + esc(t('importProject')) + '" accept="application/json" hidden /></div>' +
      '<div class="mf-row-actions"><button class="mf-btn primary" id="backupAll">' + esc(t('backupAll')) + '</button><button class="mf-btn" id="restoreAll">' + esc(t('restoreAll')) + '</button><input type="file" id="restoreFile" aria-label="' + esc(t('restoreAll')) + '" accept="application/json" hidden /></div>' +
      '<p class="mf-muted" id="backupStatus" aria-live="polite">' + esc(t('backupNote')) + '</p></div>';

    (function () {
      var N = window.MufassirNotify, ar = I.getLang() === 'ar', st = document.getElementById('notifyState'), tg = document.getElementById('notifyToggle'), ts = document.getElementById('notifyTest');
      if (!st || !tg || !ts) return;
      var msg = { unsupported: ar ? 'متصفحك لا يدعم الإشعارات.' : 'Notifications are not supported here.', denied: ar ? 'الإشعارات محظورة من إعدادات المتصفح للموقع؛ فعّلها من هناك.' : 'Blocked in browser site settings.', on: ar ? 'مفعّلة: تصلك إشعارات التحديث وانتهاء الاكتشاف وقراءة الوكيل (عندما يكون التطبيق في الخلفية). محلية بلا خادم.' : 'On: update, discovery and reading alerts while in background.', off: ar ? 'متوقفة.' : 'Off.', ask: ar ? 'غير مفعّلة بعد.' : 'Not enabled yet.' };
      function paint() { var k = N ? N.status() : 'unsupported'; st.textContent = msg[k]; tg.textContent = k === 'on' ? (ar ? 'إيقاف' : 'Turn off') : (ar ? 'تفعيل الإشعارات' : 'Enable'); tg.disabled = k === 'unsupported' || k === 'denied'; ts.disabled = k !== 'on'; }
      tg.addEventListener('click', async function () { if (!N) return; if (N.status() === 'on') N.disable(); else await N.enable(); paint(); });
      ts.addEventListener('click', function () { if (N) N.notify(ar ? 'مستكشف' : 'Explorer', ar ? 'الإشعارات تعمل.' : 'Notifications work.', { tag: 'mufassir-test' }); });
      paint();
    }());
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-pick]'), function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-theme-pick'); try { localStorage.setItem('mufassir.theme', v); } catch (e) { /* optional */ } applyTheme(v); Array.prototype.forEach.call(document.querySelectorAll('[data-theme-pick]'), function (o2) { o2.classList.toggle('primary', o2 === b); }); }); });
    on('langToggle', 'click', function () { I.toggle(); render(); });
    on('cloudSyncBtn', 'click', openCloudSyncPanel);
    var accountBtn = document.getElementById('mdm1AuthBtn');
    if (accountBtn) accountBtn.addEventListener('click', function () { if (window.MDM1Auth && window.MDM1Auth.openPanel) window.MDM1Auth.openPanel(); else toast(t('authUnavailable'), 'err'); });
    on('exportProject', 'click', async function () { var bundle = await state.projects.exportBundle(state.project.id); download({ data: JSON.stringify(bundle, null, 2), mime: 'application/json', filename: 'mufassir-project-' + state.project.id + '.json', text: true }); });
    on('importProject', 'click', function () { document.getElementById('importFile').click(); });
    on('importFile', 'change', async function (e) { var f = e.target.files[0]; if (!f) return; try { var bundle = JSON.parse(await f.text()); var proj = await state.projects.importBundle(bundle); state.project = proj; render(); } catch (err) { toast(err.message, 'err'); } });
    var backupStatus = document.getElementById('backupStatus');
    on('backupAll', 'click', async function () {
      try {
        var backup = await state.projects.exportAll();
        download({ data: JSON.stringify(backup, null, 2), mime: 'application/json', filename: 'mufassir-backup-' + new Date().toISOString().slice(0, 10) + '.json', text: true });
        if (backupStatus) backupStatus.textContent = t('backupDonePrefix') + backup.projects.length + t('backupDoneSuffix');
      } catch (err) { toast(err.message || String(err), 'err'); }
    });
    on('restoreAll', 'click', function () { document.getElementById('restoreFile').click(); });
    on('restoreFile', 'change', async function (e) {
      var f = e.target.files[0]; if (!f) return;
      if (!window.confirm(t('confirmRestoreAll'))) { e.target.value = ''; return; }
      try {
        var backup = JSON.parse(await f.text());
        var res = await state.projects.importAll(backup);
        if (backupStatus) backupStatus.textContent = t('restoreDonePrefix') + res.imported + (res.failed.length ? t('restoreFailedPrefix') + res.failed.length : '');
        render();
      } catch (err) { toast(err.message || String(err), 'err'); }
      finally { e.target.value = ''; }
    });
  }

  /* Model providers and research services: shown once, in the Connectors section. */
  async function renderProviderPanels(host) {
    var p = state.provider ? Providers.normalize(state.provider) : {};
    host.innerHTML = '<div class="mf-card" id="providerHub"></div>' +
      '<div class="mf-card"><h3>' + esc(t('modelProvider')) + '</h3>' +
      '<p class="mf-muted">' + esc(t('providerCatalogNote')) + '</p>' +
      '<form class="mf-form" id="providerForm">' +
      '<label>' + esc(t('providerPresetLabel')) + '<select id="provPreset"><option value="">' + esc(t('customProvider')) + '</option>' + Providers.PROVIDER_PRESETS.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + esc(t('providerTypeLabel')) + '<select id="provType">' + Providers.PROVIDER_TYPES.map(function (x) { return '<option value="' + x + '"' + (p.type === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + esc(t('providerBaseUrlLabel')) + '<input id="provBase" value="' + esc(p.baseUrl || '') + '" placeholder="' + esc(t('providerBaseUrlPlaceholder')) + '" /></label>' +
      '<label>' + esc(t('providerModelLabel')) + '<select id="provModel"><option value="">' + esc(t('providerModelLabel')) + '</option></select></label>' + '<div class="mf-row-actions"><button class="mf-btn" type="button" id="refreshModels">' + esc(t('refreshModelsBtn')) + '</button></div>' +
      '<label>' + esc(t('providerKeyLabel')) + '<span style="display:flex;gap:6px;align-items:stretch"><input id="provKey" type="password" autocomplete="off" placeholder="••••••••" style="flex:1" /><a id="getKeyLink" class="mf-btn" target="_blank" rel="noopener noreferrer" hidden style="text-decoration:none;white-space:nowrap;display:inline-flex;align-items:center">🔑 ' + esc(t('getKey')) + '</a></span></label>' +
      '<label class="mf-check"><input type="checkbox" id="provConsent"' + (p.consentSendData ? ' checked' : '') + ' /> ' + esc(t('externalConsent')) + '</label>' +
      '<label class="mf-check"><input type="checkbox" id="provSession" /> ' + esc(t('providerSessionOnly')) + '</label>' +
      '<div class="mf-row-actions"><button class="mf-btn" type="button" id="testConn">' + esc(t('testConnection')) + '</button><button class="mf-btn primary" type="submit">' + esc(t('saveProvider')) + '</button></div><div id="provResult"></div></form>' +
      '<div id="providerHealth" class="mf-provider-health" aria-live="polite"></div><div id="providerDisclosure" class="mf-provider-disclosure"></div>' +
      '<p class="mf-muted">' + esc(t('noProvider')) + '</p><p class="mf-muted">' + esc(t('offlineNote')) + '</p></div>' +
      '<div class="mf-card"><h3>' + esc(t('connectedProvidersTitle')) + '</h3><p class="mf-muted">' + esc(t('connectedProvidersDesc')) + '</p><div id="connList"></div><div class="mf-row-actions"><button class="mf-btn primary" type="button" id="syncAll">' + esc(t('syncAllProviders')) + '</button></div><div id="syncResult" class="mf-muted"></div></div>';

    renderProviderHub();
    var pf = document.getElementById('providerForm');
    pf.addEventListener('submit', async function (e) { e.preventDefault(); try { var saved = await saveProvider(); renderConnected(); renderProviderHub(); await refreshProviderHealth(state.provider); toast(saved && saved.warning ? ('تم حفظ المزوّد، لكن إعدادات المشروع لم تتحدث: ' + saved.warning) : t('providerSaved'), saved && saved.warning ? 'warn' : 'ok'); } catch (err) { toast(err.message || String(err), 'err'); } });
    var presetSelect = document.getElementById('provPreset');
    function fillModelChoices(models, selected, keepMissing) { var model = document.getElementById('provModel'); if (!model) return; var all = (models || []).slice(); if (selected && all.indexOf(selected) < 0 && keepMissing) all.unshift(selected); model.innerHTML = '<option value="">' + esc(t('providerModelLabel')) + '</option>' + all.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join(''); model.value = selected && all.indexOf(selected) >= 0 ? selected : (all[0] || ''); }
    function applyPreset(id) { var preset = Providers.getPreset(id); if (!preset) return; document.getElementById('provType').value = preset.type; document.getElementById('provBase').value = preset.baseUrl || ''; var keepSavedModel = p.presetId === id && !!p.model; fillModelChoices(preset.models, keepSavedModel ? p.model : (preset.models[0] || ''), keepSavedModel); refreshProviderHealth(readProviderForm()); }
    async function loadProviderModels() { var button = document.getElementById('refreshModels'); var prov = readProviderForm(); var key = document.getElementById('provKey').value.trim(); if (key) prov.apiKey = key; var resultEl = document.getElementById('provResult'); if (resultEl) resultEl.textContent = t('loadingModels'); if (button) { button.disabled = true; button.textContent = t('loadingModels'); } try { var models = await Providers.listModels(prov); if (!models.length) throw new Error(t('providerReturnedNoModels')); fillModelChoices(models, document.getElementById('provModel').value || ''); document.getElementById('provResult').textContent = t('modelsFetchedPrefix') + models.length + t('modelsFetchedSuffix'); } catch (e) { document.getElementById('provResult').textContent = t('modelsFetchFailedPrefix') + (e.message || e); } finally { if (button) { button.disabled = false; button.textContent = t('refreshModelsBtn'); } } }
    on('refreshModels', 'click', loadProviderModels);
    function updateKeyLink() { var a = document.getElementById('getKeyLink'); if (!a) return; var url = Providers.keyUrlFor((document.getElementById('provType') || {}).value, (document.getElementById('provBase') || {}).value, presetSelect && presetSelect.value); if (url) { a.href = url; a.hidden = false; } else { a.removeAttribute('href'); a.hidden = true; } }
    ['provType', 'provBase', 'provPreset'].forEach(function (id) { var el = document.getElementById(id); if (el) { el.addEventListener('change', updateKeyLink); el.addEventListener('input', updateKeyLink); } });
    setTimeout(updateKeyLink, 0);
    if (presetSelect) presetSelect.addEventListener('change', function () { applyPreset(presetSelect.value); updateKeyLink(); });
    on('testConn', 'click', async function () {
      var button = document.getElementById('testConn'), prov = readProviderForm(), key = document.getElementById('provKey').value.trim();
      var resultEl = document.getElementById('provResult');
      resultEl.textContent = t('testingConnection'); button.disabled = true; button.textContent = t('testingConnection');
      var res;
      try { res = await Providers.testConnection(Object.assign({}, prov, { apiKey: key || undefined })); }
      catch (e) { res = { ok: false, error: e.message || String(e) }; }
      resultEl.innerHTML = '<pre>' + esc(JSON.stringify(res, null, 2)) + '</pre>';
      var savedProvider = (state.providers || []).filter(function (item) { return item.id === prov.id; })[0];
      if (savedProvider) {
        savedProvider.lastStatus = { ok: !!res.ok, at: Date.now(), error: res.error || null };
        try { await persistProviders(); renderConnected(); } catch (e) {}
      }
      await refreshProviderHealth(prov, res);
      button.disabled = false; button.textContent = t('testConnection');
    });
    ['provType', 'provBase', 'provModel', 'provConsent'].forEach(function (id) { var input = document.getElementById(id); if (input) input.addEventListener('input', function () { refreshProviderHealth(readProviderForm()); }); });
    var currentPreset = Providers.PROVIDER_PRESETS.filter(function (x) { return p.presetId === x.id || (p.type === x.type && p.baseUrl === x.baseUrl); })[0]; if (currentPreset) { presetSelect.value = currentPreset.id; applyPreset(currentPreset.id); } else { fillModelChoices(p.model ? [p.model] : [], p.model || ''); refreshProviderHealth(p); }
    renderConnected();
    on('syncAll', 'click', async function () { var b = document.getElementById('syncAll'), r = document.getElementById('syncResult'); b.disabled = true; r.textContent = t('testingAllProviders'); try { var res = await syncProviders(true); r.textContent = res.map(function (x) { var p = (state.providers || []).filter(function (y) { return y.id === x.id; })[0]; return (p ? providerName(p) : x.id) + ': ' + (x.ok ? t('providerConnectedShort') + (x.count != null ? x.count + t('providerModelCountSuffix') : 'ok)') : t('providerFailedShort') + (x.error || '').slice(0, 120)); }).join(' | '); } catch (e) { r.textContent = e.message || String(e); } finally { b.disabled = false; renderConnected(); } });
    if ((state.providers || []).length) syncProviders(false).then(renderConnected).catch(function () {});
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

  /* ---- several providers connected at once ---- */
  function sameProvider(a, b) { return !!a && !!b && ((a.presetId && a.presetId === b.presetId) || (a.id && a.id === b.id)); }
  function providerList() {
    var list = (state.providers || []).filter(function (x) { return x && (x.baseUrl || x.type === 'local-webllm') && x.enabled !== false; });
    var prim = state.provider;
    if (prim && prim.baseUrl) list = [prim].concat(list.filter(function (x) { return !sameProvider(x, prim); }));
    return list;
  }
  function usable(p) { return !!(p && (p.baseUrl || p.type === 'local-webllm') && (Providers.isLocal(p) || p.consentSendData)); }
  async function persistProviders() {
    var updatedAt = typeof state.store.nextSyncTimestamp === 'function' ? await state.store.nextSyncTimestamp() : Date.now();
    await state.store.put('kv', { id: 'mufassir.providers', value: state.providers || [], updatedAt: updatedAt });
    await state.store.put('kv', { id: 'mufassir.provider', value: state.provider || null, updatedAt: updatedAt });
  }
  function providerName(p) { var pr = Providers.PROVIDER_PRESETS.filter(function (x) { return x.id === p.presetId; })[0]; return pr ? pr.label.split(' — ')[0] : (p.type || 'custom'); }
  async function runWithProviders(list, req) {
    try { return await Providers.generateResilient(list, req); }
    catch (e) { if (e && e.errors) e.message = 'كل المزوّدات فشلت: ' + e.errors.map(function (x) { return x.provider + (x.model ? '/' + x.model : '') + ' → ' + (x.friendly || x.error); }).join(' | ').slice(0, 600); throw e; }
  }
  /* Refresh each provider's model list (and optionally ping it) in parallel; one failure never blocks the others. */
  async function syncProviders(withPing) {
    var list = state.providers || [];
    var results = await Promise.all(list.map(async function (p) {
      var out = { id: p.id, ok: false };
      try {
        var models = await Providers.listModels(p); p.models = models.slice(0, 300); p.modelsAt = Date.now(); out.ok = true; out.count = models.length;
        if (p.model && p.models.length && p.models.indexOf(p.model) < 0) { out.note = 'النموذج المحفوظ لم يعد في قائمة المزوّد'; }
      } catch (e) { out.error = e.message || String(e); }
      if (withPing) { var t2 = await Providers.testConnection(p); out.ping = t2; out.ok = out.ok && (t2.ok || t2.status === 429); if (!t2.ok && t2.status !== 429) out.error = t2.error; }
      /* Catalog refresh is not a live connection test; only an explicit ping may update health. */
      if (withPing) p.lastStatus = { ok: out.ok, at: Date.now(), error: out.error || null };
      return out;
    }));
    await persistProviders();
    return results;
  }
  function renderConnected() {
    var box = document.getElementById('connList'); if (!box) return;
    var list = providerList();
    if (!list.length) { box.innerHTML = '<p class="mf-muted">لا يوجد مزوّد محفوظ. احفظ مزوّداً أولاً من النموذج أعلاه.</p>'; return; }
    box.innerHTML = list.map(function (p, i) {
      var models = (p.models && p.models.length ? p.models : [p.model]).slice(); if (p.model && models.indexOf(p.model) < 0) models.unshift(p.model);
      var age = p.lastStatus && p.lastStatus.at ? Date.now() - Number(p.lastStatus.at) : Infinity;
      var recent = age >= 0 && age <= 5 * 60 * 1000;
      var st = !p.lastStatus ? '⚪ لم يُختبر' : (recent ? (p.lastStatus.ok ? '🟢 اجتاز الاختبار مؤخراً' : '🔴 فشل آخر اختبار: ' + (p.lastStatus.error || 'سبب غير محدد').slice(0, 90)) : (p.lastStatus.ok ? '⚪ آخر اختبار ناجح — أعد الاختبار للتحقق' : '⚪ آخر اختبار فشل — أعد الاختبار للتحقق'));
      return '<div class="mf-list-item" data-conn="' + esc(p.id) + '"><strong>' + esc(providerName(p)) + (i === 0 ? ' ⭐ الأساسي' : '') + '</strong><small>' + esc(st) + ' · ' + models.length + ' نموذج</small><small data-provider-key-state="' + esc(p.id) + '">جارٍ التحقق من المفتاح على هذا الجهاز…</small>' +
        '<select data-conn-model="' + esc(p.id) + '">' + models.map(function (m) { return '<option value="' + esc(m) + '"' + (m === p.model ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select>' +
        '<div class="mf-row-actions">' + (i === 0 ? '' : '<button class="mf-btn" type="button" data-conn-primary="' + esc(p.id) + '">اجعله الأساسي</button>') + '<button class="mf-btn" type="button" data-conn-del="' + esc(p.id) + '">حذف</button></div></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-provider-key-state]'), function (node) {
      var provider = list.filter(function (item) { return item.id === node.getAttribute('data-provider-key-state'); })[0];
      if (!provider) return;
      if (provider.type === 'local-webllm') { node.textContent = 'لا يحتاج مفتاح API — يعمل محلياً'; return; }
      Providers.hasKey(provider.id).then(function (has) {
        if (!node.isConnected) return;
        node.textContent = has ? '🔐 المفتاح محفوظ محلياً على هذا الجهاز' : '⚠️ الإعدادات متزامنة؛ أدخل مفتاح API على هذا الجهاز';
      }).catch(function () { if (node.isConnected) node.textContent = 'تعذر التحقق من المفتاح المحلي'; });
    });
    function find(id) { return (state.providers || []).filter(function (x) { return x.id === id; })[0]; }
    Array.prototype.forEach.call(box.querySelectorAll('[data-conn-model]'), function (el) { el.addEventListener('change', async function () { var p = find(el.getAttribute('data-conn-model')); if (!p) return; p.model = el.value; if (state.provider && sameProvider(state.provider, p)) state.provider = p; await persistProviders(); toast('تم حفظ النموذج', 'ok'); }); });
    Array.prototype.forEach.call(box.querySelectorAll('[data-conn-primary]'), function (el) { el.addEventListener('click', async function () { var p = find(el.getAttribute('data-conn-primary')); if (!p) return; state.provider = p; await persistProviders(); renderConnected(); }); });
    Array.prototype.forEach.call(box.querySelectorAll('[data-conn-del]'), function (el) { el.addEventListener('click', async function () { var id = el.getAttribute('data-conn-del'); var p = find(id); if (!p) return; state.providers = state.providers.filter(function (x) { return x.id !== id; }); try { await Providers.clearKey(id); } catch (e) {} if (state.provider && sameProvider(state.provider, p)) state.provider = state.providers[0] || null; await persistProviders(); if (!state.provider) await state.store.put('kv', { id: 'mufassir.provider', value: null }); renderConnected(); }); });
  }

  function readProviderForm() { var presetId = (document.getElementById('provPreset') && document.getElementById('provPreset').value) || ''; var saved = state.provider || {}; var formType = document.getElementById('provType').value, formBase = document.getElementById('provBase').value.trim().replace(/\/+$/, '').toLowerCase(); var known = (state.providers || []).filter(function (x) { return x.id && (presetId ? x.presetId === presetId : (!x.presetId && x.type === formType && String(x.baseUrl || '').replace(/\/+$/, '').toLowerCase() === formBase)); })[0]; var savedId = known ? known.id : (presetId && saved.presetId === presetId && saved.id ? saved.id : null); var customSlug = 'custom-' + formType + '-' + formBase.replace(/^[a-z]+:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); return { id: savedId || Providers.providerId(presetId || customSlug, state.project ? state.project.id : 'global'), presetId: presetId || null, type: document.getElementById('provType').value, baseUrl: document.getElementById('provBase').value.trim(), model: document.getElementById('provModel').value.trim(), consentSendData: document.getElementById('provConsent').checked, enabled: true, timeoutMs: ((presetId && Providers.getPreset(presetId)) || {}).timeoutMs || undefined }; }
  async function saveProvider() {
    var prov = readProviderForm(); var key = document.getElementById('provKey').value.trim(); var sessionOnly = document.getElementById('provSession').checked;
    if ((!prov.baseUrl && prov.type !== 'local-webllm') || !prov.model) throw new Error(t('providerNeedsUrlModel'));
    var check = await Providers.testConnection(Object.assign({}, prov, key ? { apiKey: key } : {}));
    /* 429 means the key was accepted but the quota is used up: keep it. */
    if (!check.ok && !(check.status === 429 && prov.type !== 'opencode')) { var detail = check.error || t('providerConnectionFailed'); if (check.hint) detail += ' — ' + check.hint; throw new Error(detail); }
    if (key) await Providers.setKey(prov.id, key, { sessionOnly: sessionOnly });
    state.provider = prov; state.providers = (state.providers || []).filter(function (x) { return !sameProvider(x, prov); }); state.providers.unshift(prov);
    try { prov.models = await Providers.listModels(Object.assign({}, prov, key ? { apiKey: key } : {})); prov.modelsAt = Date.now(); } catch (e) {}
    prov.lastStatus = { ok: true, at: Date.now(), error: null };
    await persistProviders();
    var warning = null;
    if (state.project) {
      try { await state.projects.update(state.project.id, { settings: { provider: prov.type, model: prov.model, externalConsent: prov.consentSendData } }); }
      catch (projectError) { warning = projectError && projectError.message || String(projectError); }
    }
    document.getElementById('provKey').value = '';
    return { ok: true, warning: warning };
  }

  /* Build generate() callback; ONLY for configured provider + consent. No silent external calls. */
  function buildGenerate() {
    var list = providerList().filter(usable); if (!list.length) return null;   // external providers need explicit consent
    var prompt2 = function (ctx) {
      var ev = (ctx.evidence || []).slice(0, 8).map(function (e) {
        return { chunkId: e.chunkId, file: e.file || '', page: e.page == null ? null : e.page, section: e.section || '', snippet: e.snippet || '' };
      });
      var refs = (ctx.quranReferences || []).slice(0, 12).map(function (r) { return 'سورة ' + r.surah_name + ' (' + r.surah_number + '):' + r.ayah_number; }).join('، ');
      return {
        system: 'أنت مساعد بحث علمي. لا تختلق مصادر أو أرقام صفحات. اعتمد حصراً على الأدلة المرفقة. لا تكتب نص أي آية ولا تنقلها من الذاكرة؛ اذكر مرجع سورة:آية فقط، فالتطبيق يعرض النص الأصلي من المصحف المحلي. أخرج JSON صالحاً فقط بلا Markdown وفق البنية: {"claims":[{"text":"استنتاج موجز","citations":[{"chunkId":"معرّف من الأدلة","snippet":"اقتباس حرفي من snippet"}]}]}. كل claim يجب أن يحتوي إحالة واحدة على الأقل. انسخ chunkId والاقتباس حرفياً من الأدلة؛ لا تخترع إحالات. إذا لم تكف الأدلة فأعد claims فارغة. لا تصدر فتاوى.',
        prompt: 'السؤال: ' + ctx.question + '\n\nمراجع الآيات المسترجعة من المصحف المحلي (دون نصوص): ' + (refs || 'لا توجد آيات مطابقة') + '\n\nالأدلة بصيغة JSON (المعرّف والاقتباس هما وحدهما المسموح الاستشهاد بهما):\n' + JSON.stringify(ev) + '\n\nأخرج JSON فقط وفق البنية المطلوبة، وافصل الفرضية عن النتيجة، وبيّن النقص والاختلاف داخل claim عند وجود دليل صريح فقط.'
      };
    };
    return async function (ctx) { var p = prompt2(ctx); var out = await runWithProviders(list, { system: p.system, prompt: p.prompt, maxTokens: 1200 }); return { text: out.text, provider: out.provider, model: out.model }; };
  }
  /* agent-style generate(cfg, req): per-agent provider/model; external requires consent; no full-file dump. */
  function buildAgentGenerate() {
    return async function (cfg, req) {
      req = req || {}; var own = (cfg && (cfg.baseUrl || cfg.type === 'local-webllm')) ? cfg : null;
      var all = (own ? [own] : []).concat(providerList().filter(function (x) { return !own || !sameProvider(x, own); }));
      if (!all.length) throw new Error('no-model');
      var list = all.filter(function (x) { return usable(x) || (x === own && cfg.consentSendData); });
      if (!list.length) throw new Error('external-consent-required');
      var out = await runWithProviders(list, { system: req.system || '', prompt: req.prompt || '', maxTokens: req.maxTokens || 1200 }); return { text: out.text, provider: out.provider, model: out.model };
    };
  }

  /* start */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
