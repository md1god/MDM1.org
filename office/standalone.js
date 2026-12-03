/* MDM1 AI Office — runtime loader (pwa21)
   ----------------------------------------------------------------------------
   The browser runtime is maintained as source parts instead of one large file.
   Parts are concatenated and evaluated in order so existing closures stay intact.
*/
(function () {
  'use strict';
  var VERSION = '20261203pwa146';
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
    './standalone-ui.part.js',
    './resilience.js'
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

  function loadBrowserAgentsUi() {
    try {
      var el = document.createElement('script');
      el.src = './browser-agents.js?v=' + VERSION;
      el.defer = true;
      document.head.appendChild(el);
    } catch (error) { console.warn('browser agents ui not loaded', error); }
  }

  function loadPart(index, source) {
    if (index >= PARTS.length) {
      try {
        (0, eval)(source);
        resolveReady(window.MDM1Office);
        loadEngineUi();
        loadBrowserAgentsUi();
      } catch (error) { fail(error); }
      return;
    }
    if (!loaderFetch) { fail(new Error('fetch is unavailable in this browser.')); return; }
    loaderFetch(PARTS[index] + '?v=' + VERSION, { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error(PARTS[index] + ' HTTP ' + response.status);
        return response.text();
      })
      .then(function (text) {
        loadPart(index + 1, source + '\n' + text + '\n//# sourceURL=' + PARTS[index] + '\n');
      })
      .catch(fail);
  }

  loadPart(0, '');
})();
