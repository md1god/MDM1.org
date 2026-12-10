/* مستكشف Explorer — PWA. App-specific identity, correct scope, offline, update on new version.
   No shared caches/keys with other apps. No secrets. */
(function () {
  'use strict';
  var VERSION = '20261210pwa232';
  var deferredPrompt = null, installed = false, versionCheckAt = 0, versionCheckPromise = null, updateNotice = null, dismissedUpdateVersion = '';
  var standalone = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  try { if (/[?&]u=/.test(location.search) && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* cosmetic */ }
  function secureContext() { return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'; }

  /* update: register with new version; activate next open; never reload aggressively */
  function checkRemoteVersion() {
    if (!navigator.onLine || !('serviceWorker' in navigator)) return Promise.resolve(false);
    var now = Date.now();
    if (versionCheckPromise) return versionCheckPromise;
    if (now - versionCheckAt < 60000) return Promise.resolve(false);
    versionCheckAt = now;
    versionCheckPromise = fetch('./VERSION?t=' + now, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (txt) {
      var remote = String(txt || '').trim();
      if (!/^20\d{6}pwa\d+[a-z0-9]*$/.test(remote) || remote === VERSION) return false;
      return navigator.serviceWorker.register('./sw.js?v=' + remote, { scope: './' }).then(function (reg) {
        var updated = reg && reg.update ? reg.update() : Promise.resolve(true);
        return Promise.resolve(updated).then(function () { showUpdateNotice(remote); return true; });
      });
    }).catch(function () { return false; }).then(function (result) { versionCheckPromise = null; return result; }, function (error) { versionCheckPromise = null; throw error; });
    return versionCheckPromise;
  }

  if ('serviceWorker' in navigator && secureContext()) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js?v=' + VERSION, { scope: './' }).catch(function () {});
      window.setInterval(checkRemoteVersion, 15 * 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkRemoteVersion(); });
      window.setTimeout(checkRemoteVersion, 20000);
    });
  }

  function tr(key, fallback) {
    return (window.MufassirI18n && typeof window.MufassirI18n.t === 'function') ? window.MufassirI18n.t(key) : fallback;
  }

  function showUpdateNotice(remote) {
    if (updateNotice || dismissedUpdateVersion === remote || !document.body) return;
    var box = document.createElement('aside'); box.className = 'mf-update-notice'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
    var title = document.createElement('strong'); title.textContent = tr('pwaUpdateTitle', 'يتوفر إصدار جديد من مستكشف');
    var desc = document.createElement('span'); desc.textContent = tr('pwaUpdateDesc', 'تم تجهيز تحديث جديد لتحسين الأداء والميزات.');
    var actions = document.createElement('div'); actions.className = 'mf-update-actions';
    var apply = document.createElement('button'); apply.type = 'button'; apply.className = 'mf-btn primary'; apply.textContent = tr('pwaUpdateNow', 'تحديث الآن');
    var later = document.createElement('button'); later.type = 'button'; later.className = 'mf-btn'; later.textContent = tr('pwaUpdateLater', 'لاحقاً');
    if (window.MufassirNotify) window.MufassirNotify.notify(title.textContent, desc.textContent, { tag: 'mufassir-update', hiddenOnly: true });
    actions.appendChild(apply); actions.appendChild(later); box.appendChild(title); box.appendChild(desc); box.appendChild(actions); document.body.appendChild(box); updateNotice = box;
    function close() { dismissedUpdateVersion = remote; if (box.parentNode) box.parentNode.removeChild(box); updateNotice = null; }
    later.addEventListener('click', close);
    apply.addEventListener('click', function () {
      apply.disabled = true; apply.setAttribute('aria-busy', 'true');
      /* Drop old app caches and reload through a fresh URL so neither the browser nor a CDN can hand back the previous shell. */
      var done = function () { window.location.replace(location.pathname + '?u=' + encodeURIComponent(remote) + location.hash); };
      try {
        var wipe = (window.caches && caches.keys) ? caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf('mufassir-pwa-') === 0 && k !== 'mufassir-pwa-' + remote; }).map(function (k) { return caches.delete(k); })); }) : Promise.resolve();
        var timer = setTimeout(done, 2500);
        wipe.then(function () { clearTimeout(timer); done(); }, done);
      } catch (e) { done(); }
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; updateButtons(); });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; installed = true; updateButtons(); toast(tr('pwaInstalledToast', 'تم تثبيت مستكشف.')); });

  function toast(text, ms) { var old = document.querySelector('.mf-toast'); if (old) old.remove(); var b = document.createElement('div'); b.className = 'mf-toast'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); b.textContent = text; document.body.appendChild(b); window.setTimeout(function () { if (b.parentNode) b.remove(); }, ms || 5000); }

  function updateButtons() {
    Array.prototype.forEach.call(document.querySelectorAll('.install-app-btn'), function (btn) {
      var label = (standalone || installed) ? tr('pwaInstalledBtn', '✅ التطبيق مثبّت') : tr('pwaInstallBtn', '⬇️ تثبيت التطبيق');
      if (btn.textContent !== label) btn.textContent = label; btn.disabled = standalone || installed;
      btn.title = (standalone || installed) ? tr('pwaInstalledTitle', 'يعمل مستكشف كتطبيق مستقل على هذا الجهاز') : tr('pwaInstallTitle', 'تثبيت مستكشف كتطبيق على هذا الجهاز');
    });
  }
  function install() {
    if (standalone || installed) { toast(tr('pwaAlreadyInstalled', 'مستكشف مثبّت بالفعل.')); return Promise.resolve({ ok: true }); }
    if (deferredPrompt && typeof deferredPrompt.prompt === 'function') {
      var promptEvent = deferredPrompt; deferredPrompt = null;
      promptEvent.prompt();
      return Promise.resolve(promptEvent.userChoice).then(function (c) {
        if (c && c.outcome === 'accepted') installed = true;
        updateButtons(); return { ok: !!(c && c.outcome === 'accepted'), outcome: c && c.outcome };
      }).catch(function () { updateButtons(); return { ok: false }; });
    }
    showInstallHelp(); return Promise.resolve({ ok: false });
  }
  function showInstallHelp() {
    var existing = document.getElementById('mufassirInstallHelp'); if (existing) { var oldClose = existing.querySelector('[data-install-close]'); if (oldClose) oldClose.click(); else existing.remove(); }
    var prevFocus = document.activeElement;
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var android = /android/i.test(navigator.userAgent);
    var steps = ios ? tr('pwaHelpIos', '<li>اضغط زر المشاركة في Safari.</li><li>اختر «إضافة إلى الشاشة الرئيسية» ثم اضغط «إضافة».</li>') : android ? tr('pwaHelpAndroid', '<li>افتح قائمة ⋮ في Chrome.</li><li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» واتبع التعليمات.</li>') : tr('pwaHelpDesktop', '<li>افتح قائمة المتصفح (⋮ أو ⋯).</li><li>اختر «تثبيت مستكشف» أو «تثبيت الصفحة كتطبيق».</li>');
    var modal = document.createElement('div'); modal.id = 'mufassirInstallHelp'; modal.className = 'mf-install-help';
    modal.innerHTML = '<section class="mf-install-help-card" role="dialog" aria-modal="true" aria-labelledby="mfInstallTitle"><h2 id="mfInstallTitle">' + tr('pwaHelpTitle', 'تثبيت مستكشف على جهازك') + '</h2><p>' + tr('pwaHelpDesc', 'يُثبّت كتطبيق ويب (PWA) من المتصفح، ويعمل دون اتصال بعد أول زيارة. لا يلزم تنزيل ملف APK أو EXE.') + '</p><ol>' + steps + '</ol><div class="mf-row-actions"><button class="mf-btn primary" id="mfInstallClose" data-install-close type="button">' + tr('pwaOk', 'حسناً') + '</button></div></section>';
    document.body.appendChild(modal);
    var onKeyDown = function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    var close = function () {
      document.removeEventListener('keydown', onKeyDown);
      if (modal.parentNode) modal.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
    modal.__mfClose = close;
    document.addEventListener('keydown', onKeyDown);
    var closeBtn = modal.querySelector('#mfInstallClose');
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    closeBtn.focus();
  }
  function bind() { updateButtons(); }

  // The app shell is rendered asynchronously after this script may have run.
  // Delegate clicks and watch for late-created install buttons.
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.install-app-btn') : null;
    if (btn && !btn.disabled) install();
  });
  if (typeof MutationObserver !== 'undefined' && document.body) {
    var observer = new MutationObserver(function (mutations) {
      var addedButton = mutations.some(function (mutation) {
        return Array.prototype.some.call(mutation.addedNodes, function (node) {
          return node.nodeType === 1 && (node.matches('.install-app-btn') || node.querySelector('.install-app-btn'));
        });
      });
      if (addedButton) updateButtons();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.MufassirPWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION };
  window.MDM1PWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION, download: function () { showInstallHelp(); return Promise.resolve({ ok: false }); }, showHelp: showInstallHelp };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
