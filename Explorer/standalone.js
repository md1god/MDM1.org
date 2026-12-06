/* MDM1 AI Office — load the generated runtime as ONE classic script.
   The *.part.js files are lexical fragments of one IIFE, not standalone scripts.
   scripts/build-office-standalone.js concatenates them safely at build time. */
(function () {
  'use strict';
  var VERSION = '20261206pwa176';
  var CACHE_BUST = 'bundlefix3';
  var failed = false;
  var resolveReady, rejectReady;
  var ready = new Promise(function (resolve, reject) {
    resolveReady = resolve;
    rejectReady = reject;
  });
  window.MDM1OfficeReady = ready;
  window.MDM1OfficeReadyResolve = resolveReady;
  window.MDM1OfficeReadyReject = rejectReady;

  function appendLocalScript(src, onload, onerror) {
    try {
      var el = document.createElement('script');
      var separator = src.indexOf('?') === -1 ? '?' : '&';
      el.src = src + separator + 'fix=' + CACHE_BUST;
      el.async = false;
      if (onload) el.onload = onload;
      if (onerror) el.onerror = onerror;
      document.head.appendChild(el);
    } catch (error) {
      if (onerror) onerror(error);
    }
  }
  function fail(error) {
    if (failed) return;
    failed = true;
    var detail = error && (error.message || error.type)
      ? (error.message || error.type)
      : String(error || 'Unknown startup error');
    console.error('MDM1 Office runtime could not load:', error);
    rejectReady(new Error(detail));
  }
  function loadOptionalUi(src) {
    appendLocalScript(src + '?v=' + VERSION, null, function (error) {
      console.warn('Optional Office UI module unavailable:', src, error);
    });
  }

  var timer = window.setTimeout(function () {
    fail(new Error('انتهت مهلة تحميل محرك المكتب الموحّد (standalone-bundle.js).'));
  }, 30000);
  appendLocalScript('./standalone-bundle.js?v=' + VERSION, function () {
    window.clearTimeout(timer);
    try {
      if (!window.MDM1Office || !window.MDM1Office.ready ||
          typeof window.MDM1Office.openConnectionPanel !== 'function') {
        throw new Error('ملف المحرك الموحّد حُمّل، لكن واجهة MDM1Office لم تُنشأ. تحقق من سلامة تجميع الملفات.');
      }
      resolveReady(window.MDM1Office);
      if (!window.__MDM1OfficeHeadless) {
        loadOptionalUi('./engine-ui.js');
        loadOptionalUi('./browser-agents.js');
      }
    } catch (error) {
      fail(error);
    }
  }, function (error) {
    window.clearTimeout(timer);
    fail(new Error('تعذر تحميل ملف محرك المكتب الموحّد: standalone-bundle.js'));
  });
})();
