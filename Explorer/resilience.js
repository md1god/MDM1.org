/* MDM1 AI Office — runtime resilience layer.
   - Shows the browser connection state.
   - Retries transient API failures without replaying POST mutations.
   - Adds bounded request timeouts to prevent permanent loading states.
*/
(function () {
  'use strict';

  var badgeId = 'officeNetworkBadge';
  var originalFetch = window.fetch ? window.fetch.bind(window) : null;

  function ensureBadge() {
    var badge = document.getElementById(badgeId);
    if (!badge) {
      var badges = document.querySelector('.status-badges');
      var container = badges || document.body;
      if (!container) return null;
      badge = document.createElement('div');
      badge.id = badgeId;
      badge.className = 'provider-badge';
      container.insertBefore(badge, container.firstChild);
    }
    return badge;
  }

  function updateNetworkState() {
    var badge = ensureBadge();
    if (!badge) return;
    var online = navigator.onLine !== false;
    badge.textContent = online ? '🟢 متصل' : '🔴 غير متصل';
    badge.className = 'provider-badge ' + (online ? 'live' : 'offline');
    badge.title = online ? 'الاتصال بالإنترنت متاح' : 'لا يوجد اتصال بالإنترنت — ستبقى الوظائف المحلية متاحة';
  }

  window.addEventListener('online', updateNetworkState);
  window.addEventListener('offline', updateNetworkState);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateNetworkState);
  else updateNetworkState();

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    return input && input.url ? input.url : '';
  }

  function isLocalApiUrl(rawUrl) {
    if (!rawUrl) return false;
    try {
      var base = (typeof window !== 'undefined' && window.location && window.location.href) || 'http://127.0.0.1/';
      var u = new URL(rawUrl, base);
      var sameOrigin = typeof window !== 'undefined' && window.location ? u.origin === window.location.origin : true;
      var isLocalHost = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(u.hostname);
      if ((sameOrigin || isLocalHost) && /^\/mufassir-api\//.test(u.pathname)) return true;
      if (sameOrigin && /^\/api\//.test(u.pathname)) return true;
      return false;
    } catch (e) {
      return /^\/(?:mufassir-api|api)\//.test(rawUrl);
    }
  }

  if (originalFetch) {
    window.fetch = function (input, init) {
      init = init || {};
      var url = requestUrl(input);
      var method = String((init.method || (input && input.method) || 'GET')).toUpperCase();
      var isApi = isLocalApiUrl(url);

      if (!isApi) return originalFetch(input, init);

      var attempts = method === 'GET' ? 2 : 1;

      function oneAttempt() {
        if (typeof AbortController !== 'undefined') {
          var controller = new AbortController();
          var timeout = setTimeout(function () { controller.abort(); }, 20000);
          var callerSignal = init.signal;
          var signal = controller.signal;
          var onCallerAbort = null;
          if (callerSignal) {
            if (callerSignal.aborted) {
              clearTimeout(timeout);
              controller.abort(callerSignal.reason);
              return Promise.reject(callerSignal.reason || new DOMException('Aborted', 'AbortError'));
            }
            if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
              signal = AbortSignal.any([callerSignal, controller.signal]);
            } else if (typeof callerSignal.addEventListener === 'function') {
              onCallerAbort = function () { controller.abort(callerSignal.reason); };
              callerSignal.addEventListener('abort', onCallerAbort, { once: true });
            }
          }
          var merged = Object.assign({}, init, { signal: signal });
          return originalFetch(input, merged).finally(function () {
            clearTimeout(timeout);
            if (callerSignal && onCallerAbort && typeof callerSignal.removeEventListener === 'function') {
              callerSignal.removeEventListener('abort', onCallerAbort);
            }
          });
        }
        return originalFetch(input, init);
      }

      function retryAttempt(attempt) {
        return oneAttempt().catch(function (error) {
          if (init.signal && init.signal.aborted) return Promise.reject(error);
          if (attempt < attempts && navigator.onLine !== false) {
            return new Promise(function (resolve) { setTimeout(resolve, 350 * attempt); })
              .then(function () { return retryAttempt(attempt + 1); });
          }
          return Promise.reject(error);
        });
      }

      return retryAttempt(1).catch(function (error) {
        updateNetworkState();
        // A caller-initiated cancel must reject with its abort reason, never
        // resolve with a synthetic timeout body that callers treat as data.
        if (init.signal && init.signal.aborted) return Promise.reject(error);
        var unavailable = error && (error.name === 'AbortError' || error.name === 'TypeError');
        if (unavailable) {
          return new Response(JSON.stringify({
            error: navigator.onLine === false
              ? 'لا يوجد اتصال بالإنترنت. اعرض البيانات المحفوظة ثم أعد المحاولة.'
              : 'استغرق الطلب وقتاً أطول من المتوقع. أعد المحاولة أو تحقق من مزود الاتصال.',
            code: navigator.onLine === false ? 'OFFLINE' : 'REQUEST_TIMEOUT'
          }), {
            status: navigator.onLine === false ? 503 : 504,
            headers: { 'content-type': 'application/json; charset=utf-8' }
          });
        }
        return Promise.reject(error);
      });
    };
  }

  window.MDM1OfficeResilience = { updateNetworkState: updateNetworkState };
})();
