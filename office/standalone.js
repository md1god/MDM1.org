/* MDM1 AI Office — runtime loader (pwa21)
   ----------------------------------------------------------------------------
   The browser runtime is maintained as nine source parts instead of one 270KB
   file. They are concatenated in order and evaluated as one program so all
   existing closures and state stay intact. The injected CSS now lives in
   styles.css; no stylesheet is generated from JavaScript. The ready promise is
   published synchronously so app.js never boots before the runtime exists. */
(function () {
  'use strict';
  var VERSION = '20261202pwa123';
  var PARTS = [
    './decision-policy.js',
    './conversation-intelligence.js',
    './autopilot-engine.js',
    './vault-gate.js',
    './standalone-core.part.js',
    './standalone-model.part.js',
    './standalone-domain.part.js',
    './standalone-api.part.js',
    './standalone-autopilot.part.js',
    './standalone-promo.part.js',
    './standalone-shift.part.js',
    './standalone-revenue.part.js',
    './standalone-engine.part.js',
    './standalone-ui.part.js'
  ];
  var resolveReady, rejectReady;
  var ready = new Promise(function (resolve, reject) { resolveReady = resolve; rejectReady = reject; });
  window.MDM1OfficeReady = ready;
  var loaderFetch = window.fetch ? window.fetch.bind(window) : null;

  function fail(error) {
    console.error('MDM1 Office runtime could not load:', error);
    rejectReady(error);
  }

  function loadEngineUi() {
    try {
      var el = document.createElement('script');
      el.src = './engine-ui.js?v=' + VERSION;
      el.defer = true;
      document.head.appendChild(el);
    } catch (error) { console.warn('engine ui not loaded', error); }
  }

  /* Phase 4: experimental browser-agents tab, injected like engine-ui.js. */
  function loadBrowserAgentsUi() {
    try {
      var el = document.createElement('script');
      el.src = './browser-agents.js?v=' + VERSION;
      el.defer = true;
      document.head.appendChild(el);
    } catch (error) { console.warn('browser agents ui not loaded', error); }
  }

  /* The office runtime is maintained as source parts that are concatenated in
     order and evaluated as ONE program (single IIFE + shared closures), exactly
     as the header note describes. Evaluating each part in isolation broke the
     runtime because the state/helpers live in one function scope. */
  function loadEngine() {
    if (!loaderFetch) { fail(new Error('fetch is unavailable in this browser.')); return; }
    var sources = new Array(PARTS.length);
    var chain = Promise.resolve();
    PARTS.forEach(function (p, i) {
      chain = chain.then(function () {
        return loaderFetch(p + '?v=' + VERSION, { cache: 'no-store' })
          .then(function (response) {
            if (!response.ok) throw new Error(p + ' HTTP ' + response.status);
            return response.text();
          })
          .then(function (text) { sources[i] = text; });
      });
    });
    return chain.then(function () { return sources.join('\n'); }).then(function (source) {
      (0, eval)(source + '\n//# sourceURL=' + 'office-standalone.js?v=' + VERSION);
      resolveReady(window.MDM1Office);
      loadEngineUi();
      loadBrowserAgentsUi();
    });
  }

  loadEngine();
})();
