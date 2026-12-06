  /* ── browser-local CPU model (ONNX Runtime Web / WASM) ───────────────────
     Fallback for devices without WebGPU. The weights are downloaded only after
     the owner presses «تحميل النموذج المحلي» once; later sessions load them
     from the browser cache. Inference runs in a Web Worker. */
  var CPU_WORKER_URL = './cpu-engine-worker.js?v=20261204pwa152';
  var CPU_MODELS = {
    qwen: { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5-0.5B-Instruct', dtype: 'q8', bytes: 520e6, minMemory: 4, label: 'Qwen2.5 0.5B · عربي (~520MB)' },
    smol: { id: 'HuggingFaceTB/SmolLM2-135M-Instruct', name: 'SmolLM2-135M-Instruct', dtype: 'q8', bytes: 142e6, minMemory: 2, label: 'SmolLM2 135M · إنجليزي فقط (~140MB)' }
  };
  var CPU = { worker: null, key: null, loading: null, loadingKey: null, jobs: {}, seq: 0, status: 'idle', progress: 0, text: '', listeners: [] };

  function cpuEngineSupported() {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return 'هذا المتصفح لا يدعم Web Worker أو WebAssembly.';
    if (typeof location !== 'undefined' && location.protocol === 'file:') return 'افتح https://mdm1.org/office/ — المحرك لا يعمل من file://.';
    return null;
  }
  function cpuIsIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  }
  /* Pick a model that fits the device. deviceMemory exists only in Chromium and
     is capped at 8; when unknown, phones get the small model. */
  function cpuPickModel() {
    var memory = Number(navigator.deviceMemory) || 0;
    var phone = cpuIsIOS() || /Android|Mobile/i.test(navigator.userAgent);
    var choice = settings.cpuModel && CPU_MODELS[settings.cpuModel] ? settings.cpuModel : '';
    var key = choice || ((memory ? memory >= 4 : !phone) && !cpuIsIOS() ? 'qwen' : 'smol');
    var spec = CPU_MODELS[key];
    if (memory && memory < spec.minMemory) {
      return { key: key, error: 'ذاكرة الجهاز (' + memory + 'GB) أقل من المطلوب لـ ' + spec.name + ' (' + spec.minMemory + 'GB). لم أبدأ التحميل.' };
    }
    if (key === 'qwen' && cpuIsIOS() && !settings.browserForceLocal) {
      return { key: key, error: 'Safari على iPhone/iPad قد يُغلق الصفحة مع نموذج بهذا الحجم. اختر SmolLM2 أو فعّل «جرّب على أي حال».' };
    }
    return { key: key, error: null };
  }
  function cpuCheckStorage(spec) {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then(function (e) {
      var free = (e.quota || 0) - (e.usage || 0);
      return e.quota && free < spec.bytes * 1.2
        ? 'مساحة التخزين المتاحة للمتصفح (' + Math.round(free / 1e6) + 'MB) لا تكفي لتنزيل ' + Math.round(spec.bytes / 1e6) + 'MB.' : null;
    }).catch(function () { return null; });
  }
  function cpuErrorText(message) {
    var m = String(message || '');
    if (/out of memory|memory|allocation|bad_alloc|RangeError|Aborted\(/i.test(m)) return 'الذاكرة غير كافية لتشغيل النموذج. أغلق تبويبات أخرى أو اختر النموذج الأصغر. (' + m.slice(0, 120) + ')';
    if (/fetch|network|HTTP|load failed|import/i.test(m)) return 'فشل تنزيل المحرك أو النموذج. تحقق من الإنترنت ثم أعد المحاولة. (' + m.slice(0, 120) + ')';
    if (/quota/i.test(m)) return 'امتلأت مساحة تخزين المتصفح. (' + m.slice(0, 120) + ')';
    return 'خطأ في محرك CPU: ' + m.slice(0, 200);
  }
  function cpuSetStatus(status, text, progress) {
    CPU.status = status; CPU.text = text || '';
    if (progress != null) CPU.progress = progress;
    cpuRenderChip();
    CPU.listeners.forEach(function (fn) { try { fn({ status: status, text: CPU.text, progress: CPU.progress }); } catch (e) {} });
  }
  /* Floating chip so download / generation progress is visible from the chat. */
  function cpuRenderChip() {
    if (typeof document === 'undefined' || !document.body) return;
    var chip = document.getElementById('mdm1CpuStatus');
    var busy = CPU.status === 'loading' || CPU.status === 'generating' || CPU.status === 'error';
    if (!chip) {
      if (!busy) return;
      chip = document.createElement('div');
      chip.id = 'mdm1CpuStatus';
      chip.setAttribute('role', 'status');
      chip.dir = 'rtl';
      chip.style.cssText = 'position:fixed;z-index:99999;bottom:84px;inset-inline-start:12px;max-width:min(360px,calc(100vw - 24px));padding:10px 12px;border:1px solid #c9a84c;border-radius:12px;background:#17130b;color:#fff;font:13px/1.7 sans-serif';
      var line = document.createElement('div');
      var stop = document.createElement('button');
      stop.type = 'button';
      stop.style.cssText = 'margin-top:6px;padding:5px 12px;border:0;border-radius:8px;background:#c9a84c;color:#17130b;font-weight:700';
      stop.onclick = function () {
        if (CPU.status === 'generating' && CPU.worker) CPU.worker.postMessage({ type: 'stop' });
        else if (CPU.status === 'loading') cpuUnload('أُلغي التحميل.');
        else chip.remove();
      };
      chip.appendChild(line); chip.appendChild(stop);
      document.body.appendChild(chip);
    }
    if (!busy) { chip.remove(); return; }
    chip.firstChild.textContent = '🖥️ محرك CPU (WASM) — ' + CPU.text;
    chip.lastChild.textContent = CPU.status === 'generating' ? 'إيقاف التوليد' : CPU.status === 'loading' ? 'إلغاء' : 'إغلاق';
  }
  function cpuUnload(reason) {
    if (CPU.worker) CPU.worker.terminate(); /* releases the whole WASM heap */
    var jobs = CPU.jobs;
    CPU.worker = null; CPU.key = null; CPU.loading = null; CPU.loadingKey = null; CPU.jobs = {};
    Object.keys(jobs).forEach(function (id) { jobs[id].reject(new Error(reason || 'تم تفريغ النموذج من الذاكرة.')); });
    cpuSetStatus('idle', '', 0);
  }
  function cpuDeleteCache() {
    cpuUnload();
    settings.cpuReadyModel = ''; saveSettings();
    if (typeof caches === 'undefined') return Promise.resolve(0);
    return caches.open('transformers-cache').then(function (cache) {
      return cache.keys().then(function (keys) {
        var ours = keys.filter(function (req) {
          return Object.keys(CPU_MODELS).some(function (k) { return req.url.indexOf(CPU_MODELS[k].id) !== -1; });
        });
        return Promise.all(ours.map(function (req) { return cache.delete(req); })).then(function () { return ours.length; });
      });
    });
  }
  /* One request to the worker. The watchdog is idle-based: any message resets it. */
  function cpuCall(message, onEvent, idleMs) {
    return new Promise(function (resolve, reject) {
      if (!CPU.worker) {
        var workerUrl = (typeof window !== 'undefined' && window.__MDM1_CPU_TEST_LOCAL_MODELS) ? './cpu-engine-worker.js?localModels=1' : CPU_WORKER_URL;
        CPU.worker = new Worker(workerUrl, { type: 'module' });
        CPU.worker.onmessage = function (event) {
          var job = CPU.jobs[event.data && event.data.id];
          if (job) job.handle(event.data);
        };
        CPU.worker.onerror = function (e) { cpuUnload('load failed: ' + ((e && e.message) || 'worker crashed')); };
      }
      var id = ++CPU.seq, timer = null;
      function done() { clearTimeout(timer); delete CPU.jobs[id]; }
      function arm() { clearTimeout(timer); timer = setTimeout(function () { cpuUnload('توقف المحرك عن الاستجابة (انتهت المهلة).'); }, idleMs); }
      CPU.jobs[id] = {
        reject: function (e) { done(); reject(e); },
        handle: function (data) {
          arm();
          if (data.type === 'done') { done(); resolve(data.result); }
          else if (data.type === 'error') { done(); reject(new Error(data.error)); }
          else if (onEvent) onEvent(data);
        }
      };
      arm();
      CPU.worker.postMessage(Object.assign({ id: id }, message));
    });
  }
  function cpuEnsureEngine(progressCb) {
    var unsupported = cpuEngineSupported();
    if (unsupported) return Promise.resolve({ ok: false, quick: true, error: unsupported });
    var picked = cpuPickModel();
    if (picked.error) return Promise.resolve({ ok: false, quick: true, error: picked.error });
    var key = picked.key, spec = CPU_MODELS[key];
    if (CPU.key === key && !CPU.loading) return Promise.resolve({ ok: true, modelId: spec.name, engine: 'cpu-wasm' });
    if (CPU.loading && CPU.loadingKey === key) return CPU.loading;
    if (CPU.worker) cpuUnload();
    CPU.loadingKey = key;
    function report(text, fraction) {
      cpuSetStatus('loading', text, fraction);
      if (typeof progressCb === 'function') progressCb({ progress: fraction, text: text });
    }
    report('تجهيز ' + spec.name + '…', 0);
    var cached = settings.cpuReadyModel === key;
    var loading = (cached ? Promise.resolve(null) : cpuCheckStorage(spec)).then(function (storageError) {
      if (storageError) throw new Error(storageError);
      if (typeof requestPersistentStorage === 'function') requestPersistentStorage();
      return cpuCall({ type: 'load', model: spec.id, dtype: spec.dtype, bytes: spec.bytes }, function (data) {
        if (data.type !== 'progress') return;
        var fraction = Math.min(1, data.loaded / data.total);
        report((cached ? 'تحميل من ذاكرة المتصفح ' : 'تنزيل ' + spec.name + ' ') + Math.round(fraction * 100) + '% (' + Math.round(data.loaded / 1e6) + ' / ' + Math.round(data.total / 1e6) + 'MB)', fraction);
      }, 300000);
    }).then(function () {
      CPU.key = key; CPU.loading = null;
      settings.cpuReadyModel = key; saveSettings();
      cpuSetStatus('ready', 'جاهز: ' + spec.name, 1);
      try { window.dispatchEvent(new Event('mdm1-provider-change')); } catch (e) {}
      return { ok: true, modelId: spec.name, engine: 'cpu-wasm' };
    }).catch(function (e) {
      if (CPU.loadingKey !== key) return { ok: false, quick: true, error: e.message };
      var text = cpuErrorText(e.message);
      cpuUnload();
      cpuSetStatus('error', text, 0);
      return { ok: false, quick: true, error: text };
    });
    CPU.loading = loading;
    return loading;
  }
  /* Small models drown in the office's long system prompt: send a short role
     line plus the last few turns using the model's own chat template. */
  function cpuMessages(agent, messages) {
    var last = messages.length ? String(messages[messages.length - 1].text || '') : '';
    var arabic = /[؀-ۿ]/.test(last);
    var system = arabic
      ? 'أنت ' + String(agent.name || 'مساعد') + '، مساعد في مكتب شركة. أجب بالعربية بإجابة قصيرة ومباشرة. إن لم تعرف فقل لا أعرف.'
      : 'You are ' + String(agent.englishName || 'an assistant') + ', an office assistant. Answer briefly and directly. Say you do not know when unsure.';
    var turns = messages.slice(-5).map(function (m) {
      return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.text || '').slice(0, 700) };
    });
    while (turns.length && turns[0].role !== 'user') turns.shift();
    return [{ role: 'system', content: system }].concat(turns);
  }
  var cpuQueue = Promise.resolve();
  function cpuGenerate(agent, messages) {
    var run = cpuQueue.then(function () {
      return cpuEnsureEngine(null).then(function (r) {
        if (!r.ok) return r;
        cpuSetStatus('generating', 'يكتب الرد على المعالج، قد يستغرق دقيقة…', 1);
        return cpuCall({ type: 'generate', messages: cpuMessages(agent, messages), maxTokens: 128 }, function (data) {
          if (data.type === 'token') cpuSetStatus('generating', '(' + data.tokens + ') ' + String(data.text).slice(-160), 1);
        }, 240000).then(function (out) {
          cpuSetStatus('ready', 'جاهز', 1);
          return { ok: true, modelId: r.modelId, text: out.text, inputTokens: out.inputTokens, outputTokens: out.outputTokens };
        }).catch(function (e) {
          var text = cpuErrorText(e.message);
          cpuUnload();
          cpuSetStatus('error', text, 0);
          return { ok: false, quick: true, error: text };
        });
      });
    });
    cpuQueue = run.catch(function () {});
    return run;
  }
  if (typeof window !== 'undefined') {
    window.MDM1CpuEngine = {
      models: CPU_MODELS, pickModel: cpuPickModel, ensure: cpuEnsureEngine, generate: cpuGenerate,
      unload: cpuUnload, deleteCache: cpuDeleteCache,
      state: function () { return { status: CPU.status, model: CPU.key, progress: CPU.progress, text: CPU.text }; }
    };
  }
