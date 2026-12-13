/* MDM1 — per-app PWA download button.
   Every app/tool page carries its own manifest (see data/app-manifests.json),
   so this button installs THAT app only, with its own name and identity.
   If the browser offers no install prompt, it explains how to install or
   downloads an offline HTML copy of the page. */
(function () {
  'use strict';
  if (window.__mdm1AppPwa) return;
  window.__mdm1AppPwa = true;

  var script = document.currentScript;
  var appName = (script && script.getAttribute('data-app-name')) || document.title || 'تطبيق MDM1';
  var appUrl = (script && script.getAttribute('data-app-url')) || (location.origin + location.pathname);
  var slug = (script && script.getAttribute('data-app-slug')) || 'mdm1-app';
  var deferred = null;
  var box = null;
  var panel = null;

  function style() {
    if (document.getElementById('mdm1-app-pwa-style')) return;
    var s = document.createElement('style');
    s.id = 'mdm1-app-pwa-style';
    s.textContent =
      '#mdm1-app-pwa{position:fixed;bottom:1.1rem;left:1.1rem;z-index:996;display:flex;align-items:center;gap:4px;' +
      'padding:7px 10px;border-radius:999px;border:1px solid rgba(201,168,76,.5);background:rgba(6,5,4,.93);' +
      'color:#f0c060;font:600 12.5px/1.2 system-ui,"Segoe UI",Tahoma,sans-serif;backdrop-filter:blur(8px);' +
      'box-shadow:0 6px 22px rgba(0,0,0,.42)}' +
      '#mdm1-app-pwa button{background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:2px 4px}' +
      '#mdm1-app-pwa button:hover{color:#ffe08a}' +
      '#mdm1-app-pwa-panel{position:fixed;bottom:4rem;left:1.1rem;z-index:996;width:min(330px,calc(100vw - 2rem));' +
      'padding:13px 15px;border-radius:12px;border:1px solid rgba(201,168,76,.45);background:#0d0b08;color:#efe6cf;' +
      'font:13px/1.75 system-ui,"Segoe UI",Tahoma,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.55)}' +
      '#mdm1-app-pwa-panel[hidden]{display:none}' +
      '#mdm1-app-pwa-panel strong{color:#f0c060}' +
      '#mdm1-app-pwa-panel .mdm1-dl{margin-top:9px;width:100%;padding:8px 10px;border-radius:8px;border:1px solid rgba(201,168,76,.45);' +
      'background:rgba(201,168,76,.16);color:#ffe8b3;font:inherit;font-weight:700;cursor:pointer}';
    document.head.appendChild(s);
  }

  function hide() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    box = null; panel = null;
  }

  function downloadOfflineCopy() {
    var status = panel && panel.querySelector('.mdm1-dl-status');
    if (status) status.textContent = 'جارٍ تجهيز نسخة دون اتصال…';
    fetch(appUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (text) {
      var blob = new Blob([text], { type: 'text/html;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = slug + '.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      if (status) status.textContent = '✅ حُفظت نسخة HTML. افتحها من جهازك دون اتصال.';
    }).catch(function (e) {
      if (status) status.textContent = '❌ تعذّر التحميل: ' + (e.message || e);
    });
  }

  function togglePanel() {
    if (panel) { panel.hidden = !panel.hidden; return; }
    style();
    panel = document.createElement('div');
    panel.id = 'mdm1-app-pwa-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'تثبيت التطبيق');
    var title = document.createElement('strong');
    title.textContent = appName;
    var line = document.createElement('div');
    line.textContent = 'ثبّت هذا التطبيق وحده كتطبيق مستقل:';
    var how = document.createElement('div');
    how.textContent = 'على الكمبيوتر (Chrome/Edge): أيقونة التثبيت في شريط العنوان. على أندرويد: قائمة ⋮ ثم «تثبيت التطبيق». على آيفون: مشاركة ثم «إضافة إلى الشاشة الرئيسية».';
    var dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'mdm1-dl';
    dl.textContent = '⬇️ تحميل نسخة HTML للاستخدام دون اتصال';
    dl.addEventListener('click', downloadOfflineCopy);
    var status = document.createElement('div');
    status.className = 'mdm1-dl-status';
    panel.appendChild(title);
    panel.appendChild(line);
    panel.appendChild(how);
    panel.appendChild(dl);
    panel.appendChild(status);
    document.body.appendChild(panel);
  }

  function show() {
    if (box || !document.body) return;
    style();
    box = document.createElement('div');
    box.id = 'mdm1-app-pwa';
    var main = document.createElement('button');
    main.type = 'button';
    main.textContent = '⬇️ تحميل التطبيق';
    main.title = 'تثبيت ' + appName + ' أو تحميل نسخة دون اتصال';
    main.setAttribute('aria-label', main.title);
    main.addEventListener('click', function () {
      if (deferred && typeof deferred.prompt === 'function') {
        try { deferred.prompt(); return; } catch (e) { deferred = null; }
      }
      togglePanel();
    });
    var close = document.createElement('button');
    close.type = 'button';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'إخفاء زر التحميل');
    close.addEventListener('click', hide);
    box.appendChild(main);
    box.appendChild(close);
    document.body.appendChild(box);
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferred = event;
  });
  window.addEventListener('appinstalled', hide);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
