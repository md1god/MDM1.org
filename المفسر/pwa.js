/* المفسّر Al-Mufassir — PWA. App-specific identity, correct scope, offline, update on new version.
   No shared caches/keys with other apps. No secrets. */
(function () {
  'use strict';
  var VERSION = '20261204pwa153';
  var deferredPrompt = null, installed = false;
  var standalone = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  function secureContext() { return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'; }

  /* update: register with new version; activate next open; never reload aggressively */
  function checkRemoteVersion() {
    if (!navigator.onLine || !('serviceWorker' in navigator)) return;
    fetch('./VERSION?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (txt) {
      var remote = String(txt || '').trim();
      if (!/^20\d{6}pwa\d+[a-z0-9]*$/.test(remote) || remote === VERSION) return;
      navigator.serviceWorker.register('./sw.js?v=' + remote, { scope: './' }).then(function (reg) { if (reg && reg.update) reg.update(); }).catch(function () {});
    }).catch(function () {});
  }

  if ('serviceWorker' in navigator && secureContext()) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js?v=' + VERSION, { scope: './' }).catch(function () {});
      window.setInterval(checkRemoteVersion, 15 * 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkRemoteVersion(); });
      window.setTimeout(checkRemoteVersion, 20000);
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; updateButtons(); });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; installed = true; updateButtons(); toast('تم تثبيت المفسّر.'); });

  function toast(text, ms) { var old = document.querySelector('.mf-toast'); if (old) old.remove(); var b = document.createElement('div'); b.className = 'mf-toast'; b.setAttribute('role', 'status'); b.textContent = text; document.body.appendChild(b); window.setTimeout(function () { if (b.parentNode) b.remove(); }, ms || 5000); }

  function updateButtons() {
    Array.prototype.forEach.call(document.querySelectorAll('.install-app-btn'), function (btn) {
      var label = (standalone || installed) ? 'التطبيق مثبّت' : 'تثبيت المفسّر';
      if (btn.textContent !== label) btn.textContent = label; btn.disabled = standalone || installed;
    });
  }
  function install() {
    if (standalone || installed) { toast('المفسّر مثبّت بالفعل.'); return Promise.resolve({ ok: true }); }
    if (deferredPrompt && typeof deferredPrompt.prompt === 'function') { deferredPrompt.prompt(); return Promise.resolve(deferredPrompt.userChoice).then(function (c) { deferredPrompt = null; if (c && c.outcome === 'accepted') installed = true; updateButtons(); }).catch(function () {}); }
    toast('استخدم قائمة المتصفح (تثبيت/إضافة إلى الشاشة الرئيسية) لتثبيت المفسّر.', 8000); return Promise.resolve({ ok: false });
  }
  function bind() { Array.prototype.forEach.call(document.querySelectorAll('.install-app-btn'), function (btn) { if (btn.getAttribute('data-pwa-bound') === '1') return; btn.setAttribute('data-pwa-bound', '1'); btn.addEventListener('click', install); }); updateButtons(); }

  window.MufassirPWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION };
  window.MDM1PWA = { install: install, toast: toast, isStandalone: standalone, version: VERSION, download: function () { return Promise.resolve({ ok: false }); }, showHelp: install };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
