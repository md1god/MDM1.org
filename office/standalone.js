/* MDM1 AI Office — safe runtime loader (no eval, no concatenated script injection).
   Runtime source parts are loaded as ORDERED, same-origin classic scripts so
   existing closures stay intact. A pre-generated standalone-bundle.js is also
   shipped as a cached offline fallback artifact; it is never injected as text. */
(function () {
  'use strict';
  var VERSION = '20261203pwa148';
  var PARTS = [
    './decision-policy.js', './conversation-intelligence.js', './autopilot-engine.js', './vault-gate.js',
    './standalone-core.part.js', './standalone-model.part.js', './standalone-domain.part.js', './standalone-api.part.js',
    './standalone-autopilot.part.js', './standalone-promo.part.js', './standalone-shift.part.js', './standalone-revenue.part.js',
    './standalone-engine.part.js', './standalone-ui.part.js', './resilience.js'
  ];
  var resolveReady, rejectReady;
  var ready = new Promise(function (resolve, reject) { resolveReady = resolve; rejectReady = reject; });
  window.MDM1OfficeReady = ready;
  window.MDM1OfficeReadyResolve = resolveReady;
  window.MDM1OfficeReadyReject = rejectReady;

  function appendLocalScript(src, onload, onerror) {
    try {
      var el = document.createElement('script');
      el.src = src;
      el.defer = true;
      el.async = false; /* preserve insertion order */
      if (onload) el.onload = onload;
      if (onerror) el.onerror = onerror;
      document.head.appendChild(el);
    } catch (error) { if (onerror) onerror(error); }
  }
  function loadEngineUi() { appendLocalScript('./engine-ui.js?v=' + VERSION); }
  function loadBrowserAgentsUi() { appendLocalScript('./browser-agents.js?v=' + VERSION); }
  function fail(error) { console.error('MDM1 Office runtime could not load:', error); rejectReady(error); }

  /* Organized safe module loading: ordered same-origin scripts, no eval. */
  var index = 0;
  function next() {
    if (index >= PARTS.length) {
      try { resolveReady(window.MDM1Office); loadEngineUi(); loadBrowserAgentsUi(); }
      catch (error) { fail(error); }
      return;
    }
    appendLocalScript(PARTS[index] + '?v=' + VERSION, function () { index++; next(); }, fail);
  }
  next();
})();
