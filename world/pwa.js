/* MDM1 World — install button (PWA) + service worker. Free: no accounts, keys or stores involved. */
(function () {
  'use strict';
  var deferredPrompt = null, installed = false;
  var ua = String(navigator.userAgent || '');
  var standalone = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var inWebView = /; wv\)/i.test(ua) || /\bwv\b/i.test(ua) || (/iphone|ipad|ipod/i.test(ua) && !/safari/i.test(ua));
  var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';

  if ('serviceWorker' in navigator && secure) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/world/sw.js', { scope: '/world/' }).catch(function () { /* optional */ });
    });
  }

  function toast(text, ms) {
    var old = document.querySelector('.world-toast'); if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'world-toast'; box.setAttribute('role', 'status'); box.textContent = text;
    document.body.appendChild(box);
    setTimeout(function () { if (box.parentNode) box.remove(); }, ms || 6000);
  }

  function os() {
    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    return 'desktop';
  }

  function updateButtons() {
    Array.prototype.forEach.call(document.querySelectorAll('.install-app-btn'), function (btn) {
      if (standalone || installed) { btn.hidden = true; return; }
      btn.hidden = false;
      var label = '⬇️ تحميل التطبيق';
      if (btn.textContent !== label) btn.textContent = label;
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; updateButtons(); });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; installed = true; updateButtons(); toast('✅ تم تثبيت التطبيق على جهازك.'); });

  function help() {
    var old = document.getElementById('worldInstallModal'); if (old) old.remove();
    var kind = os(), steps;
    if (inWebView) {
      steps = '<p>أنت تستخدم التطبيق الآن. لتثبيت نسخة مستقلة على جهازك افتح <code>mdm1.org/world</code> في متصفح Chrome (أندرويد) أو Safari (آيفون) ثم اضغط «تحميل التطبيق».</p>';
    } else if (kind === 'ios') {
      steps = '<ol><li>اضغط زر المشاركة <strong>⎋</strong> في Safari.</li><li>اختر <strong>إضافة إلى الشاشة الرئيسية</strong>.</li><li>اضغط <strong>إضافة</strong>.</li></ol>';
    } else if (kind === 'android') {
      steps = '<ol><li>افتح قائمة المتصفح <strong>⋮</strong> في Chrome.</li><li>اختر <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</li><li>أكّد التثبيت.</li></ol>';
    } else {
      steps = '<ol><li>في شريط العنوان اضغط أيقونة <strong>التثبيت ⊕</strong>.</li><li>أو من قائمة المتصفح اختر <strong>تثبيت Core Code</strong>.</li></ol>';
    }
    var modal = document.createElement('div');
    modal.id = 'worldInstallModal'; modal.className = 'world-modal';
    modal.innerHTML = '<div class="world-modal-card" role="dialog" aria-modal="true" aria-label="تحميل التطبيق"><h2>⬇️ تحميل Core Code</h2>' + steps +
      '<p class="world-note" style="margin:8px 0 0">التطبيق مجاني ويعمل بملء الشاشة، وكل الروابط تفتح داخله.</p>' +
      '<button type="button" class="world-btn" id="worldInstallClose" style="width:100%;margin-top:14px">إغلاق</button></div>';
    document.body.appendChild(modal);
    var close = function () { if (modal.parentNode) modal.remove(); };
    modal.querySelector('#worldInstallClose').onclick = close;
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
  }

  function install() {
    if (standalone || installed) { toast('التطبيق مثبّت بالفعل.'); return; }
    if (deferredPrompt && typeof deferredPrompt.prompt === 'function') {
      deferredPrompt.prompt();
      return Promise.resolve(deferredPrompt.userChoice).then(function (c) {
        deferredPrompt = null;
        if (c && c.outcome === 'accepted') installed = true;
        updateButtons();
      }).catch(help);
    }
    help();
  }

  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.install-app-btn'), function (btn) {
      if (btn.getAttribute('data-bound') === '1') return;
      btn.setAttribute('data-bound', '1'); btn.addEventListener('click', install);
    });
    updateButtons();
  }
  window.MDM1WorldPWA = { install: install, help: help };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();

/* In-app browser view (address bar, back/forward/reload) used by every app button on /world/. */
(function () {
  var s = document.createElement('script');
  s.src = '/world/browser.js?v=world2';
  s.defer = true;
  document.head.appendChild(s);
})();
