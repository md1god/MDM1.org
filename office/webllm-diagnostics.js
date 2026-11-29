/* MDM1 AI Office — local-model diagnostics panel (Phase 0).
   Injected into the 🔌 الاتصال modal, like engine-ui.js injects its tab.
   Read-only by default: nothing is downloaded and no engine is created until
   the user explicitly presses the engine test button. No secret is ever read,
   stored, logged or copied. No CSP change is needed: this file is `self`, and
   the CDN module is already allowed by script-src in index.html. */
(function () {
  'use strict';

  var MAX_EVENTS = 20;
  var MAX_TEXT = 500;
  var cspEvents = [];
  var lastReport = '';

  /* Remove anything that could identify a person or carry a credential. */
  function scrub(value) {
    var s = String(value == null ? '' : value);
    /* Model IDs are public evidence, not secrets: protect them before the
       opaque-token rule so -MLC names survive in the copied report. */
    var models = [];
    s = s.replace(/[A-Za-z0-9][A-Za-z0-9._-]*-MLC(?:-1k)?/g, function (m) {
      models.push(m); return '\u0000M' + (models.length - 1) + '\u0000';
    });
    s = s.replace(/[?&#][^\s]*/g, ' ')
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/\b(?:Bearer|api[_-]?key|token|secret|password|passphrase)\s*[:=]?\s+([A-Za-z0-9_\-./+=]{12,})/gi, '[redacted]')
      .replace(/\b[0-9a-f]{16,}\b/gi, '[hex]')
      .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[opaque]')
      .replace(/\u0000M(\d+)\u0000/g, function (_, i) { return models[Number(i)] || '[opaque]'; });
    return s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  }

  function errInfo(e) {
    return { name: scrub(e && e.name || 'Error'), message: scrub(e && e.message || e) };
  }

  function defaults() {
    return {
      window: typeof window !== 'undefined' ? window : {},
      document: typeof document !== 'undefined' ? document : {},
      navigator: typeof navigator !== 'undefined' ? navigator : {},
      location: typeof location !== 'undefined' ? location : {}
    };
  }

  function evaluateConstraints(env) {
    var nav = env.navigator || {};
    var ua = String(nav.userAgent || '');
    var mobileUA = /Android|iPhone|iPad|Mobile/i.test(ua);
    var lowMemory = Boolean(nav.deviceMemory && nav.deviceMemory <= 4);
    var lowCores = Boolean(nav.hardwareConcurrency && nav.hardwareConcurrency <= 4);
    return {
      mobileUA: mobileUA,
      lowMemory: lowMemory,
      lowCores: lowCores,
      active: mobileUA || lowMemory || lowCores,
      deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
      hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      webviewUA: /\bwv\b|WebView/i.test(ua)
    };
  }

  function displayMode(env) {
    var w = env.window || {};
    var nav = env.navigator || {};
    function on(query) {
      try { return Boolean(w.matchMedia && w.matchMedia(query).matches); } catch (e) { return false; }
    }
    if (on('(display-mode: fullscreen)')) return 'fullscreen';
    if (on('(display-mode: standalone)') || nav.standalone === true) return 'standalone';
    if (on('(display-mode: minimal-ui)')) return 'minimal-ui';
    return 'browser';
  }

  function inIframe(env) {
    try { return Boolean(env.window && env.window.self !== env.window.top); } catch (e) { return true; }
  }

  function runtimeSnapshot() {
    try {
      var bridge = typeof window !== 'undefined' && window.MDM1WebllmDiagBridge;
      if (!bridge || typeof bridge.snapshot !== 'function') return null;
      var s = bridge.snapshot();
      return s && typeof s === 'object' ? s : null;
    } catch (e) { return null; }
  }

  function collectSync(env) {
    env = env || defaults();
    var w = env.window || {};
    var loc = env.location || {};
    var nav = env.navigator || {};
    var constraints = evaluateConstraints(env);
    var secure = Boolean(w.isSecureContext) || loc.protocol === 'https:' ||
      loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
    return {
      at: new Date().toISOString(),
      isSecureContext: secure,
      origin: String(loc.origin || ''),
      protocol: String(loc.protocol || ''),
      displayMode: displayMode(env),
      inIframe: inIframe(env),
      webgpu: Boolean(nav.gpu),
      constraints: constraints,
      runtime: runtimeSnapshot()
    };
  }

  function adapterInfo(nav) {
    if (!nav || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      return Promise.resolve({ ok: false, skipped: true, error: { name: 'NoWebGPU', message: 'navigator.gpu غير متاح.' } });
    }
    var t0 = Date.now();
    return Promise.resolve().then(function () { return nav.gpu.requestAdapter(); }).then(function (adapter) {
      if (!adapter) return { ok: false, ms: Date.now() - t0, error: { name: 'NoAdapter', message: 'requestAdapter أعاد null.' } };
      var features = [];
      try { features = adapter.features ? Array.from(adapter.features) : []; } catch (e) { features = []; }
      var picked = {};
      var limits = adapter.limits || {};
      ['maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX',
        'maxComputeWorkgroupSizeY', 'maxComputeWorkgroupSizeZ', 'maxBufferSize',
        'maxStorageBufferBindingSize', 'maxUniformBufferBindingSize'].forEach(function (k) {
        if (typeof limits[k] === 'number') picked[k] = limits[k];
      });
      var vendor = null, architecture = null;
      try {
        var info = adapter.info || {};
        vendor = info.vendor == null ? null : String(info.vendor);
        architecture = info.architecture == null ? null : String(info.architecture);
      } catch (e) { /* adapter.info is optional */ }
      return {
        ok: true,
        ms: Date.now() - t0,
        features: features.map(String).slice(0, 40),
        shaderF16: features.indexOf('shader-f16') !== -1,
        limits: picked,
        vendor: vendor ? scrub(vendor) : null,
        architecture: architecture ? scrub(architecture) : null
      };
    }).catch(function (e) {
      return { ok: false, ms: Date.now() - t0, error: errInfo(e) };
    });
  }

  function importInfo(url) {
    if (!url) return Promise.resolve({ ok: false, skipped: true, error: { name: 'NoModuleUrl', message: 'لا يوجد عنوان وحدة WebLLM.' } });
    var t0 = Date.now();
    /* Real dynamic import from a real classic script — this is exactly the
       path we must compare with import() inside the eval'd runtime part. */
    return import(url).then(function (mod) {
      var list = (mod && mod.prebuiltAppConfig && mod.prebuiltAppConfig.model_list) || [];
      var ids = [];
      list.forEach(function (x) { if (x && x.model_id) ids.push(String(x.model_id)); });
      return { ok: true, ms: Date.now() - t0, moduleLoaded: Boolean(mod), modelIds: ids.slice(0, 200), _mod: mod };
    }).catch(function (e) {
      return { ok: false, ms: Date.now() - t0, error: errInfo(e), _mod: null };
    });
  }

  function storageInfo(nav) {
    if (!nav || !nav.storage) return Promise.resolve({ ok: false, skipped: true });
    return Promise.all([
      Promise.resolve().then(function () { return nav.storage.estimate ? nav.storage.estimate() : null; }).catch(function () { return null; }),
      Promise.resolve().then(function () { return nav.storage.persisted ? nav.storage.persisted() : null; }).catch(function () { return null; })
    ]).then(function (r) {
      var est = r[0] || {};
      function mb(v) { return typeof v === 'number' && isFinite(v) ? Math.round(v / 1048576) : null; }
      return { ok: true, usageMB: mb(est.usage), quotaMB: mb(est.quota), persisted: r[1] === true };
    });
  }

  function profileChecks(runtime, imported) {
    var profiles = (runtime && runtime.profiles) || [];
    var ids = (imported && imported.modelIds) || [];
    return profiles.map(function (p) {
      return { key: String(p.key || ''), model: p.model ? String(p.model) : null,
        present: Boolean(p.model) && ids.indexOf(String(p.model)) !== -1 };
    });
  }

  function advice(sync, adapter, imported) {
    var out = [];
    if (sync.protocol === 'file:') out.push('أنت تفتح التطبيق من file:// — WebGPU و service worker قد لا يعملان. افتح https://mdm1.org/office/ بدلاً من ذلك.');
    if (sync.inIframe) out.push('الصفحة داخل iframe — بعض قدرات WebGPU/التخزين محجوبة. افتح https://mdm1.org/office/ في تبويب مستقل.');
    if (!sync.isSecureContext) out.push('السياق غير آمن (isSecureContext=false) — WebCrypto وWebGPU يتطلبان https://mdm1.org/office/ أو localhost.');
    if (sync.constraints && sync.constraints.webviewUA) out.push('يبدو أنك داخل WebView — استخدم متصفحاً كاملاً على https://mdm1.org/office/.');
    if (sync.constraints && sync.constraints.active && !sync.webgpu) out.push('بوابة الجهاز الضعيف فعلت الوضع السريع قياساً على UA/الذاكرة/الأنوية؛ راجع الأسباب منفردةً أدناه قبل تعديلها.');
    if (adapter && adapter.ok && !adapter.shaderF16) out.push('غياب shader-f16: نماذج q4f16 قد تفشل. لا تستخدم معرّف q4f32 إلا إن وجدته فعلاً في prebuiltAppConfig.');
    if (adapter && !adapter.ok && !adapter.skipped && adapter.error && /NoAdapter/i.test(String(adapter.error.name))) {
      out.push('navigator.gpu موجود لكن requestAdapter أعاد null: لا يوجد محوّل WebGPU متاح على هذا الجهاز (قد يكون عرضاً برمجياً أو بيئة افتراضية). استخدم جهازاً بمعالج رسومي يدعم WebGPU، أو ابقَ في الوضع السريع.');
    }
    if (sync.constraints && sync.constraints.lowCores) out.push('hardwareConcurrency <= 4 يفعّل بوابة الجهاز الضعيف في الكود الحالي؛ راجعها بعد التأكد من توفر WebGPU.');
    if (imported && !imported.ok && imported.error) out.push('فشل استيراد وحدة WebLLM: ' + imported.error.name + ' — ' + imported.error.message);
    return out;
  }

  function collectAsync(env) {
    env = env || defaults();
    var sync = collectSync(env);
    var nav = env.navigator || {};
    var runtime = sync.runtime || {};
    return Promise.all([
      adapterInfo(nav),
      importInfo(runtime.moduleUrl),
      storageInfo(nav)
    ]).then(function (r) {
      var out = {
        sync: sync,
        adapter: r[0],
        import: { ok: r[1].ok, ms: r[1].ms, error: r[1].error || null, moduleLoaded: Boolean(r[1].moduleLoaded), modelIds: r[1].modelIds || [] },
        storage: r[2],
        csp: cspEvents.slice(),
        profiles: profileChecks(runtime, r[1]),
        advice: []
      };
      out.advice = advice(sync, out.adapter, out.import);
      return { data: out, module: r[1]._mod || null };
    });
  }

  function buildReport(data) {
    if (!data || !data.sync) return '';
    var s = data.sync, a = data.adapter || {}, im = data.import || {}, st = data.storage || {};
    var c = s.constraints || {};
    var runtime = s.runtime || {};
    var lines = [];
    lines.push('تقرير تشخيص النموذج المحلي — MDM1 AI Office');
    lines.push('الوقت: ' + scrub(s.at));
    lines.push('isSecureContext: ' + (s.isSecureContext ? 'نعم' : 'لا'));
    lines.push('location.origin: ' + scrub(s.origin));
    lines.push('protocol: ' + scrub(s.protocol));
    lines.push('display-mode: ' + scrub(s.displayMode));
    lines.push('داخل iframe: ' + (s.inIframe ? 'نعم' : 'لا'));
    lines.push('navigator.gpu: ' + (s.webgpu ? 'نعم' : 'لا'));
    lines.push(' CONSTRAINED_DEVICE: ' + (c.active ? 'فعّال' : 'غير فعّال') +
      ' | جوال=' + (c.mobileUA ? 'نعم' : 'لا') +
      ' | ذاكرة<=4GB=' + (c.lowMemory ? 'نعم' : 'لا') +
      ' | أنوية<=4=' + (c.lowCores ? 'نعم' : 'لا'));
    lines.push('deviceMemory: ' + (c.deviceMemory == null ? 'غير متاح' : c.deviceMemory));
    lines.push('hardwareConcurrency: ' + (c.hardwareConcurrency == null ? 'غير متاح' : c.hardwareConcurrency));
    lines.push('requestAdapter: ' + (a.ok ? 'نجح' : (a.skipped ? 'لم يُطلب' : 'فشل')) + (a.ms != null ? ' (' + a.ms + 'ms)' : ''));
    if (a.error) lines.push('  خطأ: ' + scrub(a.error.name) + ' — ' + scrub(a.error.message));
    lines.push('  features: ' + (a.features || []).map(scrub).join(', ') || '—');
    lines.push('  shader-f16: ' + (a.shaderF16 ? 'نعم' : 'لا'));
    lines.push('  limits: ' + Object.keys(a.limits || {}).map(function (k) { return k + '=' + a.limits[k]; }).join(', ') || '—');
    if (a.vendor) lines.push('  vendor: ' + scrub(a.vendor));
    if (a.architecture) lines.push('  architecture: ' + scrub(a.architecture));
    lines.push('moduleUrl: ' + scrub(runtime.moduleUrl));
    lines.push('import(): ' + (im.ok ? 'نجح' : 'فشل') + (im.ms != null ? ' (' + im.ms + 'ms)' : '') + (im.error ? ' — ' + scrub(im.error.name) + ': ' + scrub(im.error.message) : ''));
    lines.push('prebuiltAppConfig.model_list: ' + ((im.modelIds || []).length ? (im.modelIds || []).map(scrub).join(', ') : 'غير متاح'));
    (data.profiles || []).forEach(function (p) {
      lines.push('  ملف ' + scrub(p.key) + ': ' + scrub(p.model || 'بلا نموذج') + ' — ' + (p.present ? 'موجود' : 'غير موجود'));
    });
    lines.push('المحرك في الذاكرة: ' + ((runtime.engine && runtime.engine.loaded) ? ('نعم، ' + scrub(runtime.engine.modelId)) : 'لا'));
    lines.push('storage.estimate: usage=' + (st.usageMB == null ? '—' : st.usageMB + 'MB') + ' quota=' + (st.quotaMB == null ? '—' : st.quotaMB + 'MB'));
    lines.push('storage.persisted: ' + (st.persisted == null ? '—' : (st.persisted ? 'نعم' : 'لا')));
    lines.push('securitypolicyviolation: ' + ((data.csp || []).length ? (data.csp || []).map(function (e) { return scrub(e.directive) + ':' + scrub(e.source); }).join(' | ') : 'لا أحداث'));
    (data.advice || []).forEach(function (x, i) { lines.push((i + 1) + '. ' + scrub(x)); });
    return lines.join('\n');
  }

  function runEngineTest(mod, modelId) {
    if (!mod || typeof mod.CreateMLCEngine !== 'function') {
      return Promise.resolve({ ok: false, error: { name: 'NoModule', message: 'الوحدة غير محمّلة — شغّل التشخيص أولاً.' } });
    }
    var id = String(modelId || '');
    if (!id) return Promise.resolve({ ok: false, error: { name: 'NoModelId', message: 'لا يوجد معرّف نموذج حقيقي في prebuiltAppConfig.' } });
    var t0 = Date.now();
    return Promise.resolve().then(function () {
      return mod.CreateMLCEngine(id, { initProgressCallback: function () { /* no PII, no logging */ } });
    }).then(function (engine) {
      var out = { ok: true, ms: Date.now() - t0, modelId: scrub(id) };
      if (engine && typeof engine.unload === 'function') { try { Promise.resolve(engine.unload()).catch(function () {}); } catch (e) {} }
      return out;
    }).catch(function (e) {
      return { ok: false, ms: Date.now() - t0, modelId: scrub(id), error: errInfo(e) };
    });
  }

  var api = {
    scrub: scrub,
    evaluateConstraints: evaluateConstraints,
    displayMode: displayMode,
    inIframe: inIframe,
    collectSync: collectSync,
    collectAsync: collectAsync,
    buildReport: buildReport,
    runEngineTest: runEngineTest
  };
  if (typeof window !== 'undefined') window.MDM1WebllmDiagnostics = api;

  /* Node tests load this file without a DOM: stop after exporting pure helpers. */
  if (typeof document === 'undefined') return;

  function recordCsp(e) {
    try {
      var source = String(e && (e.blockedURI || e.sourceFile) || '');
      try { source = new URL(source).origin; } catch (_) { source = scrub(source); }
      cspEvents.push({ directive: String(e && e.violatedDirective || e && e.effectiveDirective || ''), source: scrub(source) });
      if (cspEvents.length > MAX_EVENTS) cspEvents.shift();
    } catch (_) { /* never break the page because of a CSP event */ }
  }
  try { window.addEventListener('securitypolicyviolation', recordCsp, true); } catch (e) {}
  try { document.addEventListener('securitypolicyviolation', recordCsp, true); } catch (e) {}

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text != null) node.textContent = text;
    return node;
  }

  function buildPanel() {
    if (document.getElementById('ocWebllmDiag')) return;
    var card = document.querySelector('#officeConnModal .office-modal-card');
    if (!card) return;
    var box = el('details', { id: 'ocWebllmDiag', class: 'office-browser-box', dir: 'rtl' });
    box.appendChild(el('summary', {}, '🩺 تشخيص النموذج المحلي (أدلة، بلا بيانات شخصية)'));
    var desc = el('p', { style: 'font-size:12px;color:var(--muted);margin:6px 0' },
      'يجمع أدلة من متصفحك فقط لتحديد سبب عدم تحميل النموذج. لا يرسل شيئاً ولا يقرأ مفاتيحك.');
    box.appendChild(desc);
    var actions = el('div', { class: 'office-actions' });
    var runBtn = el('button', { type: 'button', class: 'office-btn' }, '🔬 تشغيل التشخيص');
    var copyBtn = el('button', { type: 'button', class: 'office-btn' }, '📋 نسخ التقرير');
    var testBtn = el('button', { type: 'button', class: 'office-btn' }, '🧪 اختبار CreateMLCEngine (قد ينزّل نموذجاً)');
    actions.appendChild(runBtn); actions.appendChild(copyBtn); actions.appendChild(testBtn);
    box.appendChild(actions);
    var status = el('div', { id: 'ocWebllmDiagStatus', class: 'office-status' }, 'لم يُشغَّل التشخيص بعد.');
    var out = el('pre', { id: 'ocWebllmDiagOut', dir: 'rtl', style: 'white-space:pre-wrap;word-break:break-word;font-size:11px;max-height:320px;overflow:auto' }, '');
    box.appendChild(status); box.appendChild(out);
    var anchor = document.getElementById('ocBrowserBox');
    if (anchor && anchor.parentNode === card) card.insertBefore(box, anchor.nextSibling);
    else card.appendChild(box);

    var ctx = { data: null, module: null };
    runBtn.addEventListener('click', function () {
      status.textContent = 'جارٍ جمع الأدلة…';
      out.textContent = '';
      collectAsync().then(function (r) {
        ctx.data = r.data; ctx.module = r.module;
        lastReport = buildReport(r.data);
        out.textContent = lastReport;
        status.textContent = 'اكتمل التشخيص — التقرير خالٍ من الأسرار والبيانات الشخصية.';
      }).catch(function (e) {
        status.textContent = 'تعذّر التشخيص: ' + scrub(e && e.message || e);
      });
    });
    copyBtn.addEventListener('click', function () {
      if (!lastReport) { status.textContent = 'شغّل التشخيص أولاً.'; return; }
      var text = lastReport;
      function done() { status.textContent = 'تم نسخ التقرير.'; }
      function fallback() {
        try {
          var ta = el('textarea', { readonly: 'readonly' });
          ta.value = text; document.body.appendChild(ta); ta.select();
          var ok = document.execCommand && document.execCommand('copy'); ta.remove();
          status.textContent = ok ? 'تم نسخ التقرير.' : 'تعذّر النسخ — حدّد النص واعمل نسخاً يدوياً.';
        } catch (e) { status.textContent = 'تعذّر النسخ — حدّد النص واعمل نسخاً يدوياً.'; }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(fallback);
      else fallback();
    });
    testBtn.addEventListener('click', function () {
      var ids = ((ctx.data && ctx.data.import && ctx.data.import.modelIds) || []);
      var profiles = (ctx.data && ctx.data.profiles) || [];
      var chosen = profiles.filter(function (p) { return p.present && p.model; }).map(function (p) { return p.model; })[0] || ids[0];
      status.textContent = 'جارٍ اختبار المحرك… قد ينزّل النموذج أول مرة.';
      runEngineTest(ctx.module, chosen).then(function (r) {
        status.textContent = r.ok ? 'نجح CreateMLCEngine (' + r.ms + 'ms).'
          : ('فشل CreateMLCEngine: ' + scrub(r.error && r.error.name) + ' — ' + scrub(r.error && r.error.message));
      });
    });
  }

  function tryInject() { try { buildPanel(); } catch (e) { /* diagnostics must never break the modal */ } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryInject);
  else tryInject();
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(tryInject).observe(document.documentElement || document, { childList: true, subtree: true });
  }
})();
