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
      badge = document.createElement('div');
      badge.id = badgeId;
      badge.className = 'provider-badge';
      var badges = document.querySelector('.status-badges');
      if (badges) badges.insertBefore(badge, badges.firstChild);
      else document.body.insertBefore(badge, document.body.firstChild);
    }
    return badge;
  }

  function updateNetworkState() {
    var badge = ensureBadge();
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

  if (originalFetch) {
    window.fetch = function (input, init) {
      init = init || {};
      var url = requestUrl(input);
      var method = String((init.method || (input && input.method) || 'GET')).toUpperCase();
      var isApi = /(^|\/)(api\/)/.test(url);

      if (!isApi) return originalFetch(input, init);

      var attempts = method === 'GET' ? 2 : 1;
      var controller = null;
      var timeout = null;

      function oneAttempt() {
        if (typeof AbortController !== 'undefined') {
          controller = new AbortController();
          timeout = setTimeout(function () { controller.abort(); }, 20000);
          var merged = Object.assign({}, init, { signal: controller.signal });
          return originalFetch(input, merged).finally(function () { clearTimeout(timeout); });
        }
        return originalFetch(input, init);
      }

      function retryAttempt(attempt) {
        return oneAttempt().catch(function (error) {
          if (attempt < attempts && navigator.onLine !== false) {
            return new Promise(function (resolve) { setTimeout(resolve, 350 * attempt); })
              .then(function () { return retryAttempt(attempt + 1); });
          }
          return Promise.reject(error);
        });
      }

      return retryAttempt(1).catch(function (error) {
        updateNetworkState();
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
