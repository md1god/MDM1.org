/* مستكشف Explorer — PWA. App-specific identity, correct scope, offline, update on new version.
   No shared caches/keys with other apps. No secrets. */
(function () {
  'use strict';
  var VERSION = '20261220nova001';
  var deferredPrompt = null, installed = false, versionCheckAt = 0, versionCheckPromise = null;
  var updatePending = false, reloadStarted = false, updateBlocked = false, reloadRetryTimer = null;
  var standalone = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  try { if (/[?&]u=/.test(location.search) && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* cosmetic */ }
  function secureContext() { return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'; }

  function hasUnsafeActivity() {
    if (updateBlocked || document.visibilityState !== 'visible') return true;
    if (document.querySelector('[data-update-lock="true"], [data-unsaved="true"]')) return true;
    var active = document.activeElement;
    if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return true;
    var media = document.querySelectorAll('audio, video');
    for (var i = 0; i < media.length; i++) {
      if (!media[i].paused && !media[i].ended) return true;
    }
    return false;
  }

  function tryAutoReload() {
    if (!updatePending || reloadStarted) return;
    if (hasUnsafeActivity()) {
      if (!reloadRetryTimer) reloadRetryTimer = window.setTimeout(function () {
        reloadRetryTimer = null;
        tryAutoReload();
      }, 5000);
      return;
    }
    reloadStarted = true;
    window.location.reload();
  }

  function checkRemoteVersion() {
    if (!navigator.onLine || !('serviceWorker' in navigator)) return Promise.resolve(false);
    var now = Date.now();
    if (versionCheckPromise) return versionCheckPromise;
    if (now - versionCheckAt < 20000) return Promise.resolve(false);
    versionCheckAt = now;
    versionCheckPromise = fetch('./VERSION?t=' + now, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (txt) {
      var remote = String(txt || '').trim();
      if (!/^20\d{6}pwa\d+[a-z0-9]*$/.test(remote) || remote === VERSION) return false;
      updatePending = true;
      return navigator.serviceWorker.register('./sw.js?v=' + remote, { scope: './', updateViaCache: 'none' }).then(function (reg) {
        var updated = reg && reg.update ? reg.update() : Promise.resolve();
        return Promise.resolve(updated).then(function () {
          var controller = navigator.serviceWorker.controller;
          if (controller && controller.scriptURL && controller.scriptURL.indexOf('v=' + remote) !== -1) tryAutoReload();
          return true;
        });
      });
    }).catch(function () { return false; }).then(function (result) { versionCheckPromise = null; return result; }, function (error) { versionCheckPromise = null; throw error; });
    return versionCheckPromise;
  }

  if ('serviceWorker' in navigator && secureContext()) {
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (updatePending) tryAutoReload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js?v=' + VERSION, { scope: './', updateViaCache: 'none' }).catch(function () {});
      window.setInterval(checkRemoteVersion, 30 * 1000);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
          checkRemoteVersion();
          tryAutoReload();
        }
      });
      window.addEventListener('focus', checkRemoteVersion);
      window.addEventListener('online', checkRemoteVersion);
      document.addEventListener('focusout', function () { window.setTimeout(tryAutoReload, 0); });
      document.addEventListener('pause', tryAutoReload, true);
      document.addEventListener('ended', tryAutoReload, true);
      window.setTimeout(checkRemoteVersion, 10000);
    });
  }

  function tr(key, fallback) {
    return (window.MufassirI18n && typeof window.MufassirI18n.t === 'function') ? window.MufassirI18n.t(key) : fallback;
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

  window.MufassirPWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION, deferUpdate: function () { updateBlocked = true; }, resumeUpdate: function () { updateBlocked = false; tryAutoReload(); } };
  window.MDM1PWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION, download: function () { showInstallHelp(); return Promise.resolve({ ok: false }); }, showHelp: showInstallHelp };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
