/* Explorer NOVA runtime client.
 * The bearer token is supplied by the user at call time and is never persisted here.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExplorerNovaRuntime = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function validateConfig(options) {
    options = options || {};
    var endpoint = String(options.endpoint || '').replace(/\/+$/, '');
    var token = String(options.token || '');
    if (!endpoint || token.length < 32) throw new Error('عنوان NOVA المحلي ورمز سري لا يقل عن 32 حرفاً مطلوبان');
    var url;
    try { url = new URL(endpoint); } catch (_) { throw new Error('عنوان خدمة NOVA غير صالح'); }
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error('لأسباب أمنية، يجب أن تعمل خدمة NOVA على localhost (127.0.0.1) فقط');
    }
    if (url.username || url.password || url.search || url.hash) throw new Error('عنوان الخدمة يجب ألا يحتوي بيانات دخول أو معاملات');
    return { endpoint: endpoint, token: token };
  }

  function request(options, path, body) {
    return Promise.resolve().then(function () {
      var config = validateConfig(options);
      var init = {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + config.token, Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error'
      };
      if (body) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return fetch(config.endpoint + path, init).then(function (response) {
        return response.text().then(function (raw) {
          var data;
          try { data = raw ? JSON.parse(raw) : {}; } catch (_) { throw new Error('استجابة خدمة NOVA ليست JSON صالحاً'); }
          if (!response.ok) throw new Error((data && data.detail) || (data && data.error) || ('HTTP ' + response.status));
          return data;
        });
      });
    });
  }

  function health(options) {
    return request(options, '/health').then(function (data) {
      if (!data || data.ok !== true) throw new Error('خدمة NOVA لم تؤكد جاهزيتها');
      return data;
    });
  }

  function run(options) {
    options = options || {};
    if (!options.module || typeof options.module !== 'object' || Array.isArray(options.module)) {
      return Promise.reject(new Error('وحدة NOVA بصيغة JSON مطلوبة'));
    }
    return request(options, '/v1/run', { module: options.module, graph: options.graph || undefined });
  }

  function runAndSave(options) {
    options = options || {};
    if (!options.bridge || typeof options.bridge.save !== 'function') {
      return Promise.reject(new Error('جسر حفظ تجارب Explorer غير متاح'));
    }
    return run(options).then(function (response) {
      return options.bridge.save({
        kind: 'nova-run',
        title: options.title || 'تنفيذ NOVA',
        source: 'nova-local-runtime',
        status: 'executed',
        metadata: { runtime: 'nova-reference-interpreter/0.1', graph: options.graph || null },
        payload: { module: options.module, graph: options.graph || null, result: response.result }
      }).then(function (record) {
        return { result: response.result, record: record };
      });
    });
  }

  return { health: health, run: run, runAndSave: runAndSave };
}));
