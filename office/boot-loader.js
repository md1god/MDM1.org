(function () {
  var V = (document.currentScript && document.currentScript.src.match(/[?&]v=([^&]+)/) || [])[1] || '';

    // Wait for the runtime parts, then for boot() to finish the private gate.
    // MDM1OfficeReady only means the parts loaded; MDM1Office.ready means the
    // passphrase/identity gate passed and /api/* calls are allowed.
    Promise.resolve(window.MDM1OfficeReady).then(function () {
      return (window.MDM1Office && window.MDM1Office.ready) || Promise.resolve();
    }).then(function () {
      var s = document.createElement('script');
      s.src = 'app.js?v=' + V + '';
      s.onload = function () { var m = document.createElement('script'); m.src = 'core-modules.js?v=' + V + ''; document.body.appendChild(m); var scene = document.createElement('script'); scene.src = 'office-3d.js?v=' + V + ''; document.body.appendChild(scene); var v2 = document.createElement('script'); v2.src = 'workspace-v2.js?v=' + V + ''; document.body.appendChild(v2); };
      document.body.appendChild(s);
      var auditor = document.createElement('script');
      auditor.src = 'security-auditor.js?v=' + V + '';
      document.body.appendChild(auditor);
    }).catch(function (error) {
      console.error('MDM1 Office could not start:', error);
      var panel = document.getElementById('officeStartupFailure');
      if (!panel) {
        panel = document.createElement('section');
        panel.id = 'officeStartupFailure';
        panel.setAttribute('role', 'alert');
        panel.style.cssText = 'position:fixed;z-index:100000;inset:12px 12px auto 12px;padding:16px;border:1px solid #d69e36;border-radius:12px;background:#17130b;color:#fff;direction:rtl;font:14px/1.8 sans-serif';
        document.body.appendChild(panel);
      }
      panel.textContent = 'لم يبدأ المكتب لأن أحد ملفات التشغيل أو بوابة الخزنة لم يكتمل. التفاصيل: ' + String(error && error.message || error || 'خطأ غير محدد') + '. لم تُحذف أي بيانات أو مفاتيح.';
      var retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = 'إعادة تحميل المكتب';
      retry.style.cssText = 'display:block;margin-top:10px;padding:9px 16px;border:0;border-radius:8px;background:#c9a84c;color:#17130b;font-weight:700';
      retry.onclick = function () { location.reload(); };
      panel.appendChild(retry);
    });
  
})();
