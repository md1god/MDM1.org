  var providerCache = { cloud: null, cloudAt: 0, local: null, localAt: 0, zen: null, zenAt: 0, groq: null, groqAt: 0, openrouter: null, openrouterAt: 0, openai: null, openaiAt: 0, gemini: null, geminiAt: 0 };
  /* A provider can list models successfully yet be unable to execute a chat
     call from this origin (Zen/CORS). Track real chat health separately so the
     badge and auto fallback never advertise a provider that cannot generate. */
  /* Persist last real provider health across reloads; this stores no credentials.
     A fresh page can now distinguish a known-good provider from a never-tested one. */
  var providerChatHealth = {};
  var savedProviderHealth = settings && settings.providerHealth && typeof settings.providerHealth === 'object' ? settings.providerHealth : {};
  Object.keys(savedProviderHealth).forEach(function (id) {
    var h = savedProviderHealth[id];
    if (h && typeof h.at === 'number' && Date.now() - h.at < 6 * 60 * 60 * 1000) {
      providerChatHealth[id] = { ok: h.ok === true, error: h.error ? String(h.error).slice(0, 200) : null,
        at: h.at, blocked: h.blocked === true };
    }
  });
  var providerHealthDirty = false;
  /* Provider error bodies can echo (part of) the key; never persist it. */
  function redactHealthError(error) {
    return String(error)
      .replace(/\b(Bearer\s+)[^\s"',]+/gi, '$1[redacted]')
      .replace(/\b(sk|gsk|sk-or|sk-or-v1)[-_][A-Za-z0-9*_\-]{6,}/g, '[redacted]')
      .slice(0, 200);
  }
  /* 401 rejects the key itself. 403 is provider-wide unless the body says the
     refusal is about one model (org/project model block, moderation). */
  function isProviderWideAuthFailure(status, message) {
    if (status === 401) return true;
    if (status !== 403) return false;
    return !/model_permission_blocked|model[^.]{0,80}(is blocked|not allowed|not permitted)|(access to|use) (the |this )?model|moderation|flagged/i.test(String(message || ''));
  }
  /* Forget a provider in memory AND on disk (key replaced or disconnected). */
  function clearChatHealth(provider) {
    var ids = provider ? [provider] : Object.keys(providerChatHealth).concat(Object.keys(settings.providerHealth || {}));
    ids.forEach(function (id) {
      delete providerChatHealth[id];
      if (settings.providerHealth) delete settings.providerHealth[id];
    });
    if (typeof saveSettings === 'function') saveSettings();
  }
  function markChatHealth(provider, ok, error, blocked) {
    if (!provider) return;
    var next = { ok: Boolean(ok), error: error ? redactHealthError(error) : null,
      at: Date.now(), blocked: blocked === true };
    /* Always refresh `at`: a continuing success must stay "proven", and a
       continuing provider-wide failure must stay blocked for the full window. */
    providerChatHealth[provider] = next;
    settings.providerHealth = settings.providerHealth && typeof settings.providerHealth === 'object' ? settings.providerHealth : {};
    settings.providerHealth[provider] = next;
    providerHealthDirty = true;
    if (typeof saveSettings === 'function') saveSettings();
  }
  function chatUsable(provider) {
    var h = providerChatHealth[provider];
    /* Only provider-wide auth/network failures suppress routing. Model quota errors
       must not disconnect every model belonging to this provider. */
    return !(h && h.blocked === true && Date.now() - h.at < 15 * 60 * 1000);
  }
  /* Real proof a provider can chat: a recorded successful completion (probe
     or generation) inside the same 6h freshness window the persisted health
     already uses. A saved key or a model catalogue alone is not proof. */
  function providerLiveProven(provider) {
    var h = providerChatHealth[provider];
    return Boolean(h && h.ok === true && Date.now() - h.at < 6 * 3600 * 1000 && chatUsable(provider));
  }
  /* A browser-level failure ("Failed to fetch") on a chat POST means the provider
     refused or could not be reached from this page (typically a CORS-less error reply
     such as Zen's free-limit 429). Every other model of that provider will fail the
     same way, so the chain stops instead of burning through dozens of models. */
  function isNetworkError(e) {
    return Boolean(e) && (e.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(String(e.message || e)));
  }
  function networkFailureText(provider) {
    return provider === 'zen'
      ? 'Zen رفض الطلب من المتصفح (Failed to fetch). نماذج Zen المجانية تعمل داخل تطبيق OpenCode نفسه فقط؛ استخدم Groq.'
      : 'تعذّر إتمام الطلب من المتصفح (Failed to fetch) — المزود رفضه أو الشبكة تمنعه.';
  }
  /* Providers that proved they can chat go first; unknown next; recently failed are skipped. */
  function autoProviderOrder() {
    var base = ['zen', 'groq', 'openrouter', 'openai', 'gemini'];
    var proven = base.filter(function (m) { var h = providerChatHealth[m]; return h && h.ok === true && Date.now() - h.at < 6 * 3600 * 1000; });
    var rest = base.filter(function (m) { return proven.indexOf(m) === -1; });
    return proven.concat(rest);
  }
  /* ── browser-local WebGPU model (same engine as /assistant/) ─────────────
     The old local HTTP bridge and its service password are gone. On capable
     desktops the WebLLM engine runs a small Qwen model inside this tab; on
     phones or without WebGPU we use a clearly labeled quick mode. No key and
     no server are involved, and no model is invented by us — the IDs below
     are the approved profiles from the owner's own assistant site. */
  var WEBLLM_MODULE_URL = (CFG.webllm && CFG.webllm.moduleUrl) || 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm/+esm';
  /* The q4f32 alternates are real IDs verified against prebuiltAppConfig on
     2026-11-29 (173 models). They are used only when shader-f16 is absent. */
  var BROWSER_PROFILES = {
    auto: { label: 'تلقائي حسب الجهاز واللغة', model: null, alt: null },
    quick: { label: 'الوضع السريع الآمن', model: null, alt: null },
    multilingual: { label: 'Qwen متعدد اللغات · خفيف', model: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', alt: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC' },
    balanced: { label: 'Qwen3 متعدد اللغات · متوازن', model: 'Qwen3-1.7B-q4f16_1-MLC', alt: 'Qwen3-1.7B-q4f32_1-MLC' },
    coding: { label: 'Qwen Coder · برمجة', model: 'Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC', alt: 'Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC' }
  };
  var WEBLLM = { module: null, engine: null, modelId: null, loading: null };
  var LOCAL_CHAR_BUDGET = 5600; /* ~1500 tokens including the transcript */
  var WEBGPU = { checked: false, checking: null, adapter: null, available: false, hasF16: false, error: null };
  var CONSTRAINED_DEVICE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
    || (navigator.deviceMemory && navigator.deviceMemory <= 4)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);

  /* Hard block (no WebGPU at all) is different from a weak-device warning.
     Only the latter can be overridden by the user's «جرّب على أي حال». */
  function localBlockReason() {
    try {
      if (location.protocol === 'file:') return 'أنت تفتح التطبيق من file:// — WebGPU والتخزين الدائم قد لا يعملان. افتح https://mdm1.org/office/ بدلاً من ذلك.';
      if (window.isSecureContext === false) return 'السياق غير آمن — افتح https://mdm1.org/office/ ليصبح WebGPU وWebCrypto متاحين.';
      if (!navigator.gpu) return 'هذا المتصفح لا يدعم WebGPU — استخدم متصفحاً حديثاً على سطح مكتب، أو ابقَ في الوضع السريع الآمن.';
      if (/\bwv\b|WebView/i.test(navigator.userAgent)) return 'أنت داخل WebView — افتح https://mdm1.org/office/ في متصفح كامل.';
      if (window.self !== window.top) return 'الصفحة داخل iframe — افتح https://mdm1.org/office/ في تبويب مستقل.';
    } catch (e) { return 'تعذّر فحص بيئة WebGPU — افتح https://mdm1.org/office/ في متصفح حديث.'; }
    return null;
  }
  function requestAdapterCached() {
    if (WEBGPU.checked) return Promise.resolve(WEBGPU.adapter);
    if (WEBGPU.checking) return WEBGPU.checking;
    WEBGPU.checking = Promise.resolve().then(function () {
      return navigator.gpu && navigator.gpu.requestAdapter();
    }).then(function (adapter) {
      WEBGPU.adapter = adapter || null;
      WEBGPU.available = Boolean(adapter);
      var features = adapter && adapter.features ? Array.from(adapter.features) : [];
      WEBGPU.hasF16 = features.indexOf('shader-f16') !== -1;
      WEBGPU.checked = true; WEBGPU.checking = null;
      return WEBGPU.adapter;
    }).catch(function (e) {
      WEBGPU.error = e && e.message || String(e);
      WEBGPU.checked = true; WEBGPU.checking = null;
      return null;
    });
    return WEBGPU.checking;
  }
  function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        return Promise.resolve(navigator.storage.persist()).catch(function () { return false; });
      }
    } catch (e) {}
    return Promise.resolve(false);
  }
  function stripKnowledgeBlock(text) {
    var s = String(text || '');
    s = s.replace(/=== قاعدة معرفة الشركة[\s\S]*?(?=\n=== (?:الدور|المهارات|الصلاحيات) ===|$)/g, '');
    s = s.replace(/=== ذاكرة محادثات ذات صلة ===[\s\S]*?(?=\n=== (?:الدور|المهارات|الصلاحيات) ===|$)/g, '');
    s = s.replace(/=== سياق إضافي[^\n]*===[\s\S]*?(?=\n=== |$)/g, '');
    return s.replace(/\n{3,}/g, '\n\n');
  }
  function compactLocalPrompt(systemPrompt, messages, budget) {
    var limit = budget || LOCAL_CHAR_BUDGET;
    var sys = stripKnowledgeBlock(systemPrompt).slice(0, 1400);
    var kept = [];
    var arr = messages || [];
    for (var i = arr.length - 1; i >= 0; i--) {
      var m = arr[i] || {};
      kept.unshift((m.role === 'assistant' ? 'المساعد' : 'المدير') + ': ' + String(m.text || '').slice(0, 900));
      if (sys.length + kept.join('\n').length > limit && kept.length > 1) { kept.shift(); break; }
    }
    return sys + '\n\n' + kept.join('\n') + '\nالمساعد:';
  }
  function isContextSizeError(e) {
    var s = String((e && e.name) || '') + ' ' + String((e && e.message) || e || '');
    return /context.?window|context.?length|ContextWindowSizeExceeded|too long|exceed/i.test(s);
  }
  function resolveLocalModel(profile, list, hasF16) {
    var ids = (list || []).map(function (x) { return x && x.model_id; }).filter(Boolean);
    var primary = profile && profile.model;
    var alt = profile && profile.alt;
    if (!hasF16 && alt && ids.indexOf(alt) !== -1) return alt;
    if (primary && ids.indexOf(primary) !== -1) return primary;
    if (alt && ids.indexOf(alt) !== -1) return alt;
    return primary || null;
  }
  if (typeof window !== 'undefined') {
    window.MDM1LocalModelUtils = {
      stripKnowledgeBlock: stripKnowledgeBlock, compactLocalPrompt: compactLocalPrompt,
      isContextSizeError: isContextSizeError, resolveLocalModel: resolveLocalModel,
      localBlockReason: localBlockReason
    };
  }
  function detectLanguage(text) {
    var v = String(text || '');
    if (/\p{Script=Arabic}/u.test(v)) return 'ar';
    if (/\p{Script=Devanagari}/u.test(v)) return 'hi';
    if (/\p{Script=Cyrillic}/u.test(v)) return 'ru';
    if (/\p{Script=Han}/u.test(v)) return 'zh';
    if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(v)) return 'ja';
    if (/\p{Script=Hangul}/u.test(v)) return 'ko';
    return 'en';
  }
  function profileFor(lang) {
    if (localBlockReason()) return 'quick';
    if (CONSTRAINED_DEVICE && !settings.browserForceLocal) return 'quick';
    if (settings.browserProfile && settings.browserProfile !== 'auto') return settings.browserProfile;
    return (navigator.deviceMemory >= 8 && navigator.hardwareConcurrency >= 8) ? 'balanced' : 'multilingual';
  }
  function loadWebLLMModule() {
    if (WEBLLM.module) return Promise.resolve(WEBLLM.module);
    return import(WEBLLM_MODULE_URL).then(function (mod) { WEBLLM.module = mod; return mod; });
  }
  function browserProfileModel(lang) {
    var p = profileFor(lang || 'ar');
    return BROWSER_PROFILES[p] ? BROWSER_PROFILES[p].model : null;
  }
  /* WebGPU decides the engine: WebLLM with an adapter, ONNX Runtime/WASM without. */
  function useCpuEngine() {
    if (typeof cpuEnsureEngine !== 'function' || settings.browserProfile === 'quick') return Promise.resolve(false);
    if (!navigator.gpu) return Promise.resolve(true);
    return requestAdapterCached().then(function (adapter) { return !adapter; });
  }
  function cpuListing() {
    var picked = cpuPickModel();
    var spec = CPU_MODELS[picked.key];
    var error = cpuEngineSupported() || picked.error;
    var ready = !error && (CPU.key === picked.key || settings.cpuReadyModel === picked.key);
    var models = ready ? [{ id: spec.name, name: spec.name }] : [];
    return { connected: !error, models: models, free: models.map(function (x) { return x.id; }), quick: !ready,
      webgpu: false, engine: 'cpu-wasm', base: 'ONNX Runtime Web (WASM)', error: error,
      warning: ready ? null : 'لم يُنزَّل نموذج CPU بعد — اضغط «تحميل النموذج المحلي».' };
  }
  function listLocalModels(force) {
    return useCpuEngine().then(function (cpu) { return cpu ? cpuListing() : listWebllmModels(force); });
  }
  function listWebllmModels(force) {
    if (!force && providerCache.local && Date.now() - providerCache.localAt < 30000) return Promise.resolve(providerCache.local);
    var out = { connected: false, models: [], free: [], quick: true, webgpu: Boolean(navigator.gpu), base: WEBLLM_MODULE_URL, error: null, warning: null };
    var blocked = localBlockReason();
    if (blocked) {
      out.error = blocked;
      providerCache.local = out; providerCache.localAt = Date.now();
      return Promise.resolve(out);
    }
    if (CONSTRAINED_DEVICE && !settings.browserForceLocal) {
      out.warning = 'الجهاز مصنّف ضعيفاً (ذاكرة أو أنوية أو UA جوال). يمكنك المتابعة بزر «جرّب على أي حال».';
    }
    return requestAdapterCached().then(function (adapter) {
      if (!adapter) throw new Error('لا يوجد محوّل WebGPU متاح على هذا الجهاز — استخدم جهازاً بمعالج رسومي يدعم WebGPU أو ابقَ في الوضع السريع.');
      return loadWebLLMModule().then(function (mod) {
        var list = (mod.prebuiltAppConfig && mod.prebuiltAppConfig.model_list) || [];
        var ids = [];
        Object.keys(BROWSER_PROFILES).forEach(function (k) {
          var p = BROWSER_PROFILES[k];
          [p.model, p.alt].forEach(function (id) { if (id && ids.indexOf(id) === -1) ids.push(id); });
        });
        var models = ids.filter(function (id) {
          return list.some(function (x) { return x && x.model_id === id; });
        }).map(function (id) { return { id: id, name: id }; });
        out.connected = true;
        out.models = models;
        out.free = models.map(function (m) { return m.id; });
        out.quick = profileFor('ar') === 'quick';
        out.shaderF16 = WEBGPU.hasF16;
        providerCache.local = out; providerCache.localAt = Date.now();
        return out;
      });
    }).catch(function (e) {
      out.error = e.message || 'تعذر تحميل محرك النموذج المحلي.';
      providerCache.local = out; providerCache.localAt = Date.now();
      return out;
    });
  }
  function ensureBrowserEngine(progressCb, lang) {
    return useCpuEngine().then(function (cpu) {
      return cpu ? cpuEnsureEngine(progressCb) : ensureWebllmEngine(progressCb, lang);
    });
  }
  function ensureWebllmEngine(progressCb, lang) {
    var blocked = localBlockReason();
    if (blocked) return Promise.resolve({ ok: false, quick: true, error: blocked });
    if (CONSTRAINED_DEVICE && !settings.browserForceLocal) {
      return Promise.resolve({ ok: false, quick: true, error: 'الجهاز مصنّف ضعيفاً — اضغط «جرّب على أي حال» في 🔌 الاتصال للمتابعة.' });
    }
    var profile = BROWSER_PROFILES[profileFor(lang || 'ar')] || BROWSER_PROFILES.multilingual;
    if (!profile || !profile.model) return Promise.resolve({ ok: false, quick: true, error: 'الوضع السريع الآمن — لا يوجد نموذج محلي على هذا الجهاز.' });
    if (WEBLLM.engine && WEBLLM.modelId === profile.model) return Promise.resolve({ ok: true, modelId: WEBLLM.modelId, engine: WEBLLM.engine });
    if (WEBLLM.loading) return WEBLLM.loading;
    WEBLLM.loading = requestAdapterCached().then(function (adapter) {
      if (!adapter) throw new Error('لا يوجد محوّل WebGPU متاح على هذا الجهاز — استخدم جهازاً بمعالج رسومي يدعم WebGPU أو ابقَ في الوضع السريع.');
      return loadWebLLMModule().then(function (mod) {
        var list = (mod.prebuiltAppConfig && mod.prebuiltAppConfig.model_list) || [];
        var modelId = resolveLocalModel(profile, list, WEBGPU.hasF16);
        if (!modelId || !list.some(function (x) { return x && x.model_id === modelId; })) throw new Error('النموذج غير متاح في قائمة WebLLM.');
        var cb = typeof progressCb === 'function' ? function (info) {
          progressCb({ progress: Number(info && info.progress) || 0, text: (info && info.text) || 'تحميل النموذج…' });
        } : undefined;
        requestPersistentStorage();
        if (WEBLLM.engine && typeof WEBLLM.engine.reload === 'function') return WEBLLM.engine.reload(modelId).then(function () { return { engine: WEBLLM.engine, modelId: modelId }; });
        return mod.CreateMLCEngine(modelId, cb ? { initProgressCallback: cb } : undefined).then(function (engine) { return { engine: engine, modelId: modelId }; });
      });
    }).then(function (r) {
      WEBLLM.engine = r.engine; WEBLLM.modelId = r.modelId; WEBLLM.loading = null;
      return { ok: true, modelId: r.modelId, engine: r.engine };
    }).catch(function (e) {
      WEBLLM.loading = null; WEBLLM.engine = null; WEBLLM.modelId = null;
      return { ok: false, quick: true, error: e && e.message || String(e) };
    });
    return WEBLLM.loading;
  }
  function quickLocalReply(agent, warning) {
    return {
      text: '⚡ **الوضع السريع الآمن** — يعمل محلياً داخل متصفحك دون خادم أو مفتاح. ' +
        (warning ? String(warning) + '\n\n' : '') +
        'لتفعيل النموذج اللغوي المحلي، افتح 🔌 الاتصال واضغط «تحميل النموذج المحلي» (WebGPU إن وُجد، وإلا محرك CPU).',
      mode: 'fallback', provider: 'browser-quick', model: 'quick', warning: warning || 'quick_mode',
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
    };
  }
  function streamCompletion(req) {
    return new Promise(function (resolve, reject) {
      var text = '', got = false, timer = null;
      function clear() { if (timer) { clearTimeout(timer); timer = null; } }
      timer = setTimeout(function () {
        clear();
        try { if (req && req.cancel) req.cancel(); } catch (_) {}
        reject(new Error('لم يصل أول توكن من النموذج المحلي خلال 20 ثانية — أعد المحاولة أو استخدم الوضع السريع.'));
      }, 20000);
      Promise.resolve(req).then(function (stream) {
        if (!stream || typeof stream[Symbol.asyncIterator] !== 'function') { clear(); resolve(stream); return; }
        var it = stream[Symbol.asyncIterator]();
        function next() {
          it.next().then(function (r) {
            if (r.done) { clear(); resolve(text); return; }
            var ch = r.value && r.value.choices && r.value.choices[0];
            var piece = ch && ch.delta && ch.delta.content;
            if (piece) { if (!got) { got = true; clear(); } text += String(piece); }
            next();
          }).catch(function (e) { clear(); reject(e); });
        }
        next();
      }).catch(function (e) { clear(); reject(e); });
    });
  }
  function extractCompletionText(res) {
    if (typeof res === 'string') return res;
    var ch = res && res.choices && res.choices[0];
    return (ch && ch.message && ch.message.content) || '';
  }
  function generateCpu(opts, systemPrompt, messages) {
    var agent = getAgent(opts.agentId) || { name: opts.agentId };
    var picked = cpuPickModel();
    if (picked.error) return Promise.resolve(quickLocalReply(agent, picked.error));
    /* Never start a hundreds-of-MB download from a chat message. */
    if (CPU.key !== picked.key && !CPU.loading && settings.cpuReadyModel !== picked.key) {
      return Promise.resolve(quickLocalReply(agent, 'لا يوجد WebGPU. افتح 🔌 الاتصال واضغط «تحميل النموذج المحلي» لتنزيل ' +
        CPU_MODELS[picked.key].name + ' (~' + Math.round(CPU_MODELS[picked.key].bytes / 1e6) + 'MB) وتشغيله على المعالج.'));
    }
    return cpuGenerate(agent, messages || []).then(function (r) {
      if (!r.ok || !r.text) {
        markChatHealth('local', false, r.error || 'empty reply');
        return quickLocalReply(agent, r.error || 'رد فارغ من النموذج المحلي.');
      }
      var out = { text: r.text, mode: 'live', provider: 'browser-cpu', model: r.modelId,
        usage: { inputTokens: r.inputTokens, outputTokens: r.outputTokens, totalTokens: r.inputTokens + r.outputTokens, costUsd: 0 } };
      markChatHealth('local', true, null);
      markUsage('browser-cpu', r.modelId, out.usage);
      return out;
    });
  }
  function generateLocal(opts, systemPrompt, messages, listing) {
    return useCpuEngine().then(function (cpu) {
      return cpu ? generateCpu(opts, systemPrompt, messages) : generateWebllm(opts, systemPrompt, messages, listing);
    });
  }
  function generateWebllm(opts, systemPrompt, messages, listing) {
    var blocked = localBlockReason();
    if (blocked) return Promise.resolve(quickLocalReply(getAgent(opts.agentId), blocked));
    if (CONSTRAINED_DEVICE && !settings.browserForceLocal) {
      return Promise.resolve(quickLocalReply(getAgent(opts.agentId), 'جهاز مصنّف ضعيفاً — افتح 🔌 الاتصال واضغط «جرّب على أي حال» لتحميل النموذج المحلي.'));
    }
    var lang = detectLanguage((messages.length ? messages[messages.length - 1].text : '') || '');
    return ensureBrowserEngine(null, lang).then(function (r) {
      if (!r.ok || !r.engine) return quickLocalReply(getAgent(opts.agentId), r.error || (listing && listing.error));
      var history = (messages || []).slice(0, -1);
      var lastUser = messages.length ? String(messages[messages.length - 1].text || '') : '';
      function attempt(budget) {
        var compact = compactLocalPrompt(systemPrompt, history, budget);
        var req = r.engine.chat.completions.create({
          messages: [{ role: 'system', content: compact }, { role: 'user', content: lastUser.slice(0, 600) }],
          temperature: 0.2,
          max_tokens: 300,
          stream: true
        });
        return streamCompletion(req).then(extractCompletionText);
      }
      return attempt(LOCAL_CHAR_BUDGET).catch(function (e) {
        try { r.engine.interruptGenerate && r.engine.interruptGenerate(); } catch (_) {}
        if (!isContextSizeError(e)) throw e;
        return attempt(Math.round(LOCAL_CHAR_BUDGET / 2));
      }).then(function (text) {
        if (!text) return quickLocalReply(getAgent(opts.agentId), 'رد فارغ من النموذج المحلي.');
        var out = { text: String(text), mode: 'live', provider: 'browser-webllm', model: r.modelId,
          usage: estimateUsage(systemPrompt, messages, String(text), modelById(listing, r.modelId)) };
        out.usage.costUsd = 0;
        markChatHealth('local', true, null);
        markUsage('browser-webllm', r.modelId, out.usage);
        return out;
      }).catch(function (e) {
        try { r.engine.interruptGenerate && r.engine.interruptGenerate(); } catch (_) {}
        markChatHealth('local', false, e.message);
        return quickLocalReply(getAgent(opts.agentId), e.message);
      });
    });
  }

  /* One tiny real generation probe tries several candidate models. A single exhausted model (429/402) must not
     mark the whole provider offline; only auth or browser-level failures are provider-wide. */
  function liveProbe(provider, listing) {
    if (provider === 'gemini') {
      var gKey = secret('geminiKey');
      if (!gKey) return Promise.resolve({ provider: provider, skipped: true });
      if (!listing || !listing.connected) {
        var gCatalogError = 'تعذر تحميل النماذج' + (listing && listing.error ? ' (' + listing.error + ')' : '');
        markChatHealth(provider, false, gCatalogError, false);
        return Promise.resolve({ provider: provider, ok: false, text: 'Gemini: ' + gCatalogError });
      }
      var gPool = (listing.free && listing.free.length ? listing.free : (listing.models || []).map(function (m) { return m.id; }))
        .filter(function (id, index, all) { return Boolean(id) && all.indexOf(id) === index; });
      var gCandidates = [];
      function addGeminiCandidate(id) { if (id && gPool.indexOf(id) !== -1 && gCandidates.indexOf(id) === -1) gCandidates.push(id); }
      addGeminiCandidate(settings.geminiModel);
      addGeminiCandidate('gemini-flash-latest');
      addGeminiCandidate('gemini-2.0-flash');
      addGeminiCandidate('gemini-2.5-flash');
      gPool.slice(0, 5).forEach(addGeminiCandidate);
      if (!gCandidates.length) {
        var gNoModels = 'Gemini: لا توجد نماذج للاختبار.';
        markChatHealth(provider, false, gNoModels, false);
        return Promise.resolve({ provider: provider, ok: false, text: '✗ ' + gNoModels });
      }
      var gBase = String(settings.geminiBase || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
      var gErrors = [];
      function attemptGemini(index) {
        if (index >= gCandidates.length) {
          var gSummary = gErrors.slice(-3).join(' | ') || 'لم يصل رد صالح';
          markChatHealth(provider, false, gSummary, false);
          return Promise.resolve({ provider: provider, ok: false, text: '✗ Gemini: لم تنجح المحاولة. ' + gSummary });
        }
        var gModel = gCandidates[index];
        return nativeFetch(gBase + '/models/' + encodeURIComponent(gModel) + ':generateContent', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': gKey },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'رد: تم' }] }], generationConfig: { maxOutputTokens: 16, temperature: 0 } })
        }).then(function (r) {
          return r.text().then(function (raw) {
            var j = safeJson(raw, {});
            var parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
            var text = parts.map(function (p) { return p && p.text ? String(p.text) : ''; }).join('').trim();
            if (r.ok && text) {
              markChatHealth(provider, true, null, false);
              if (typeof currentMode === 'function' && currentMode() === provider) {
                settings.lastProviderMode = provider;
                settings.lastModel = gModel;
                saveSettings();
              }
              return { provider: provider, ok: true, text: '✓ Gemini يعمل (' + gModel + ')' };
            }
            var msg = (j.error && j.error.message) || raw.slice(0, 160) || ('HTTP ' + r.status);
            if (isProviderWideAuthFailure(r.status, raw) || (r.status === 400 && /api key not valid|api_key_invalid|invalid api key/i.test(String(msg)))) {
              markChatHealth(provider, false, 'HTTP ' + r.status + ' ' + msg, true);
              return { provider: provider, ok: false, text: '✗ Gemini: المفتاح مرفوض - ' + String(msg).slice(0, 140) };
            }
            gErrors.push(gModel + ': ' + (r.ok ? 'رد فارغ من النموذج' : 'HTTP ' + r.status + ' ' + msg));
            return attemptGemini(index + 1);
          });
        }).catch(function (e) {
          if (isNetworkError(e)) {
            markChatHealth(provider, false, e.message, true);
            return { provider: provider, ok: false, text: '? Gemini: ' + networkFailureText(provider) };
          }
          gErrors.push(gModel + ': ' + (e.message || String(e)));
          return attemptGemini(index + 1);
        });
      }
      return attemptGemini(0);
    }
    var cfg = {
      zen: { url: settings.zenBase, key: secret('zenKey'), label: 'Zen' },
      groq: { url: settings.groqBase, key: secret('groqKey'), label: 'Groq' },
      openrouter: { url: settings.openrouterBase, key: secret('openrouterKey'), label: 'OpenRouter' },
      openai: { url: settings.openaiBase, key: secret('openaiKey'), label: 'OpenAI' }
    }[provider];
    if (!cfg || !cfg.key) return Promise.resolve({ provider: provider, skipped: true });
    if (!listing || !listing.connected) {
      var catalogError = 'تعذّر تحميل الكتالوج' + (listing && listing.error ? ' (' + listing.error + ')' : '');
      markChatHealth(provider, false, catalogError, false);
      return Promise.resolve({ provider: provider, ok: false, text: cfg.label + ': ' + catalogError });
    }
    var pool = (listing.free && listing.free.length ? listing.free : (listing.models || []).map(function (m) { return m.id; }))
      .filter(function (id, index, all) { return Boolean(id) && all.indexOf(id) === index; });
    var candidates = [];
    function addCandidate(id) { if (id && pool.indexOf(id) !== -1 && candidates.indexOf(id) === -1) candidates.push(id); }
    if (provider === 'groq') { addCandidate(settings.groqModel); addCandidate('openai/gpt-oss-20b'); }
    pool.slice(0, 5).forEach(addCandidate);
    if (!candidates.length) {
      var noModels = cfg.label + ': لا توجد نماذج متاحة للاختبار.';
      markChatHealth(provider, false, noModels, false);
      return Promise.resolve({ provider: provider, ok: false, text: '❌ ' + noModels });
    }
    var headers = { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key };
    if (provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'MDM1 AI Office'; }
    var errors = [];
    function attempt(index) {
      if (index >= candidates.length) {
        var summary = errors.slice(-3).join(' | ') || 'لم ينتج أي نموذج ردًا صالحًا';
        markChatHealth(provider, false, summary, false);
        return Promise.resolve({ provider: provider, ok: false,
          text: '❌ ' + cfg.label + ': فشلت نماذج الاختبار المحدودة؛ لم يتم فصل المزود كله. ' + summary });
      }
      var model = candidates[index];
      return nativeFetch(String(cfg.url).replace(/\/$/, '') + '/chat/completions', {
        method: 'POST', headers: headers,
        body: JSON.stringify({ model: model, max_tokens: 64, messages: [{ role: 'user', content: 'قل: جاهز' }] })
      }).then(function (r) {
        return r.text().then(function (raw) {
          var j = safeJson(raw, {});
          var choice = Array.isArray(j.choices) && j.choices.length ? j.choices[0] : null;
          var message = choice && choice.message;
          var hasReply = Boolean(message && (String(message.content || '').trim() ||
            String(message.reasoning || '').trim() || (Array.isArray(message.tool_calls) && message.tool_calls.length)));
          if (r.ok && choice && hasReply) {
            markChatHealth(provider, true, null, false);
            /* A real reply is the same proof a chat gives: without this the office
               showed every employee offline right after a successful test. */
            if (typeof currentMode === 'function' && currentMode() === provider) {
              settings.lastProviderMode = provider;
              settings.lastModel = model;
              saveSettings();
            }
            return { provider: provider, ok: true, text: '✅ ' + cfg.label + ' رد فعلياً (' + model + ')' };
          }
          var msg = (j.error && j.error.message) || j.message || raw.slice(0, 160) || ('HTTP ' + r.status);
          if (isProviderWideAuthFailure(r.status, raw)) {
            markChatHealth(provider, false, 'HTTP ' + r.status + ' ' + msg, true);
            return { provider: provider, ok: false, text: '❌ ' + cfg.label + ': المفتاح مرفوض — ' + String(msg).slice(0, 140) };
          }
          errors.push(model + ': ' + (r.ok ? 'رد فارغ أو غير صالح' : 'HTTP ' + r.status + ' ' + msg));
          return attempt(index + 1);
        });
      }).catch(function (e) {
        if (isNetworkError(e)) {
          markChatHealth(provider, false, e.message, true);
          return { provider: provider, ok: false, text: '❌ ' + cfg.label + ': ' + networkFailureText(provider) };
        }
        errors.push(model + ': ' + (e.message || String(e)));
        return attempt(index + 1);
      });
    }
    return attempt(0);
  }

  function listZenModels(force) {
    if (!secret('zenKey')) return Promise.resolve({ connected: false, models: [], free: [], error: 'أدخل مفتاح OpenCode Zen.' });
    if (!force && providerCache.zen && Date.now() - providerCache.zenAt < 30000) return Promise.resolve(providerCache.zen);
    return nativeFetch(settings.zenBase.replace(/\/$/, '') + '/models', {
      headers: { authorization: 'Bearer ' + secret('zenKey'), accept: 'application/json' },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var models = (j.data || []).filter(function (m) { return (!m.type || m.type === 'chat') && !/^big-pickle$/i.test(String(m.id || '')); });
      var free = models.filter(isFreeModel).map(function (m) { return m.id; });
      var out = { connected: true, models: models, free: free, error: null };
      providerCache.zen = out; providerCache.zenAt = Date.now();
      return out;
    }).catch(function (e) {
      var out = { connected: false, models: [], free: [], error: e.message };
      providerCache.zen = out; providerCache.zenAt = Date.now();
      return out;
    });
  }

  function listGroqModels(force) {
    if (!secret('groqKey')) return Promise.resolve({ connected: false, models: [], free: [], error: 'أدخل مفتاح Groq (يُحفظ في متصفحك فقط).' });
    if (!force && providerCache.groq && Date.now() - providerCache.groqAt < 30000) return Promise.resolve(providerCache.groq);
    return nativeFetch(settings.groqBase.replace(/\/$/, '') + '/models', {
      headers: { authorization: 'Bearer ' + secret('groqKey'), accept: 'application/json' },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var all = (j.data || []).filter(function (m) { return !m.type || m.type === 'chat'; });
      /* Groq publishes no pricing in /models, so isFreeModel() could never match and
         the free-only mode left Groq with zero usable models. Groq has a no-card free
         plan (over-limit requests get 429, they are not billed); only chat models are
         offered — speech, TTS and guard models are excluded. */
      var chat = all.filter(function (m) { return !/whisper|tts|playai|orpheus|guard|safeguard|embed/i.test(String(m.id)); });
      var free = chat.map(function (m) { return m.id; });
      var models = all.map(function (m) { return Object.assign({}, m, { freeTier: free.indexOf(m.id) !== -1 }); });
      var out = { connected: true, models: models, free: free, base: settings.groqBase, error: null,
        note: 'Groq لا يعلن الأسعار: الباقة المجانية بلا بطاقة، وتُحاسَب فقط إن رقّيت حسابك لخطة مدفوعة.' };
      providerCache.groq = out; providerCache.groqAt = Date.now();
      return out;
    }).catch(function (e) {
      var out = { connected: false, models: [], free: [], base: settings.groqBase, error: e.message };
      providerCache.groq = out; providerCache.groqAt = Date.now();
      return out;
    });
  }

  function listOpenRouterModels(force) {
    if (!force && providerCache.openrouter && Date.now() - providerCache.openrouterAt < 30000) return Promise.resolve(providerCache.openrouter);
    var headers = { accept: 'application/json', 'HTTP-Referer': location.origin, 'X-Title': 'MDM1 AI Office' };
    if (secret('openrouterKey')) headers.authorization = 'Bearer ' + secret('openrouterKey');
    return nativeFetch(settings.openrouterBase.replace(/\/$/, '') + '/models', { headers: headers, cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var all = (j.data || []).filter(function (m) { return !/:batch/i.test(String(m.id || '')); });
        var free = all.filter(isFreeModel).map(function (m) { return m.id; });
        var out = { connected: true, models: all, free: free, base: settings.openrouterBase, error: null };
        providerCache.openrouter = out; providerCache.openrouterAt = Date.now();
        return out;
      }).catch(function (e) {
        var out = { connected: false, models: [], free: [], base: settings.openrouterBase, error: e.message };
        providerCache.openrouter = out; providerCache.openrouterAt = Date.now();
        return out;
      });
    }


  function listGeminiModels(force) {
    if (!secret('geminiKey')) return Promise.resolve({ connected: false, models: [], free: [], base: settings.geminiBase, error: 'أدخل مفتاح Google Gemini (مجاني من AI Studio).' });
    if (!force && providerCache.gemini && Date.now() - providerCache.geminiAt < 30000) return Promise.resolve(providerCache.gemini);
    var base = String(settings.geminiBase || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    return nativeFetch(base + '/models?pageSize=200', {
      headers: { 'x-goog-api-key': secret('geminiKey'), accept: 'application/json' },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('Gemini HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var items = Array.isArray(j && j.models) ? j.models : [];
      var models = items.filter(function (m) {
        var methods = Array.isArray(m && m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        if (methods.indexOf('generateContent') === -1) return false;
        var name = String(m.name || '').toLowerCase();
        if (/image|tts|audio|video|embed|robotics|computer-use/.test(name)) return false;
        return true;
      }).map(function (m) {
        var id = String(m.name || '').replace(/^models\//, '');
        var label = String(m.displayName || id);
        var lower = id.toLowerCase();
        var free = /flash/.test(lower) && !/pro|ultra/.test(lower); // heuristic only
        return { id: id, name: label, free: free, freeHeuristic: free };
      });
      var free = models.filter(function (m) { return m.free; }).map(function (m) { return m.id; });
      var out = { connected: true, models: models, free: free, base: settings.geminiBase, error: null,
        note: 'Gemini: "المجاني" تقدير بالاسم (Flash). مفتاح من مشروع Google مفعّل عليه الفوترة قد يُحاسَب حتى على هذه النماذج.' };
      providerCache.gemini = out; providerCache.geminiAt = Date.now();
      return out;
    }).catch(function (e) {
      var out = { connected: false, models: [], free: [], base: settings.geminiBase, error: e.message, corsHint: /failed to fetch|networkerror|load failed/i.test(String(e.message || '')) };
      providerCache.gemini = out; providerCache.geminiAt = Date.now();
      return out;
    });
  }
  /* OpenAI is a first-class paid provider. Its /models catalog carries no
     pricing, so no model is guessed "free": freeOnly mode never sends a
     request here unless the owner turns it off. */
  function listOpenAiModels(force) {
    if (!secret('openaiKey')) return Promise.resolve({ connected: false, models: [], free: [], base: settings.openaiBase, error: 'أدخل مفتاح OpenAI (يُحفظ في متصفحك فقط).' });
    if (!force && providerCache.openai && Date.now() - providerCache.openaiAt < 30000) return Promise.resolve(providerCache.openai);
    return nativeFetch(settings.openaiBase.replace(/\/$/, '') + '/models', {
      headers: { authorization: 'Bearer ' + secret('openaiKey'), accept: 'application/json' },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var all = (j.data || []).filter(function (m) {
        var id = String((m && m.id) || '');
        return !/embedding|embed|tts|whisper|transcribe|audio|image|dall-e|moderation|realtime|sora|codex-mini/i.test(id);
      });
      var chat = all.filter(function (m) { return /^(gpt|o[1-9]|chatgpt|omni)/i.test(String((m && m.id) || '')); });
      var models = (chat.length ? chat : all).map(function (m) { return Object.assign({}, m, { freeTier: false }); });
      var out = { connected: true, models: models, free: [], base: settings.openaiBase, error: null, paidOnly: true,
        note: 'OpenAI مزود مدفوع بالاستخدام. أوقف «المجاني فقط» واضبط سقف الميزانية الشهرية قبل الاستخدام.' };
      providerCache.openai = out; providerCache.openaiAt = Date.now();
      return out;
    }).catch(function (e) {
      var out = { connected: false, models: [], free: [], base: settings.openaiBase, error: e.message };
      providerCache.openai = out; providerCache.openaiAt = Date.now();
      return out;
    });
  }

  function verifyOpenRouterKey(keyOverride) {
    var apiKey = typeof keyOverride === 'string' ? keyOverride : secret('openrouterKey');
    if (!apiKey) return Promise.resolve({ status: 'missing', httpStatus: null });
    var base = String(settings.openrouterBase || '').replace(/\/+$/, '');
    if (!/^https:\/\//i.test(base)) return Promise.resolve({ status: 'insecure_endpoint', httpStatus: null });
    if (!nativeFetch) return Promise.resolve({ status: 'unavailable', httpStatus: null });
    return Promise.resolve().then(function () {
      return nativeFetch(base + '/key', {
        method: 'GET',
        headers: { authorization: 'Bearer ' + apiKey, accept: 'application/json' },
        cache: 'no-store'
      });
    }).then(function (response) {
      if (response.status === 401 || response.status === 403) return { status: 'rejected', httpStatus: response.status };
      if (response.ok) return { status: 'accepted', httpStatus: response.status };
      return { status: 'unavailable', httpStatus: response.status };
    }).catch(function () {
      return { status: 'unavailable', httpStatus: null };
    });
  }

  function relayApi(action, payload) {
    if (!settings.relayUrl) return Promise.reject(new Error('أدخل Supabase Relay URL في لوحة الاتصال.'));
    var headers = { 'content-type': 'application/json' };
    /* No owner/shared secret is ever sent. Model listing uses the public
       Supabase publishable key; protected actions use the signed-in user's JWT. */
    var publicKey = (CFG.auth && CFG.auth.publishableKey) || (CFG.messaging && CFG.messaging.anonKey) || '';
    if (publicKey) headers.apikey = publicKey;
    return nativeFetch(settings.relayUrl, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(Object.assign({ action: action }, payload || {})),
      cache: 'no-store'
    }).then(function (r) {
      return r.text().then(function (raw) {
        var j = safeJson(raw, {});
        if (!r.ok) throw new Error(j.error || j.message || ('HTTP ' + r.status));
        return j;
      });
    });
  }
  function cloudConfigured() { return false; }
  function listCloudModels(force) {
    return Promise.resolve({ connected: false, models: [], free: [], providers: {}, modelProviders: {}, defaultProvider: '',
      userKeysRequired: true,
      error: 'المكتب يستخدم مفاتيحك أنت فقط. أدخل مفتاحك في 🔌 الاتصال: OpenCode المحلي أو Zen أو Groq أو OpenRouter.' });
    if (!force && providerCache.cloud && Date.now() - providerCache.cloudAt < 30000) return Promise.resolve(providerCache.cloud);
    return relayApi('models', { refresh: Boolean(force) }).then(function (j) {
      var free = (j.free || []).map(String);
      var models = (j.models || []).map(function (id) {
        id = String(id);
        return { id: id, name: id, free: free.indexOf(id) !== -1 };
      });
      var out = {
        connected: Boolean(j.connected), models: models, free: free,
        providers: j.providers || {}, modelProviders: j.modelProviders || {},
        defaultProvider: j.defaultProvider || '', base: settings.relayUrl, error: null, raw: j
      };
      providerCache.cloud = out; providerCache.cloudAt = Date.now();
      return out;
    }).catch(function (e) {
      var out = { connected: false, models: [], free: [], providers: {}, modelProviders: {}, defaultProvider: '', base: settings.relayUrl, error: e.message };
      providerCache.cloud = out; providerCache.cloudAt = Date.now();
      return out;
    });
  }
  function providerConfigured(mode) {
    if (mode === 'cloud' || mode === 'supabase') return false;
    if (mode === 'local') return true; // WebGPU full mode or labeled quick mode
    if (typeof vaultLocked === 'function' && vaultLocked()) return false;
    if (mode === 'zen') return Boolean(secret('zenKey'));
    if (mode === 'groq') return Boolean(secret('groqKey'));
    if (mode === 'openrouter') return Boolean(secret('openrouterKey'));
    if (mode === 'openai') return Boolean(secret('openaiKey'));
    if (mode === 'gemini') return Boolean(secret('geminiKey'));
    return false;
  }
  function currentMode() {
    var mode = settings.mode === 'supabase' || settings.mode === 'cloud' ? 'demo' : settings.mode;
    if (mode !== 'auto') return mode;
    /* Automatic routing follows the requested provider priority. Local WebGPU
       remains selectable explicitly, but never jumps ahead of Zen/Groq/Router. */
    var order = autoProviderOrder();
    var i, mode;
    for (i = 0; i < order.length; i++) {
      mode = order[i];
      if (providerConfigured(mode) && chatUsable(mode) && providerCache[mode] && providerCache[mode].connected) return mode;
    }
    for (i = 0; i < order.length; i++) {
      if (providerConfigured(order[i]) && chatUsable(order[i])) return order[i];
    }
    /* A key exists but chat recently failed: keep that provider (degraded) rather than pretending no key. */
    for (i = 0; i < order.length; i++) {
      if (providerConfigured(order[i])) return order[i];
    }
    /* No keys at all: use the CPU model the owner already downloaded. */
    if (!navigator.gpu && settings.cpuReadyModel) return 'local';
    return 'demo';
  }

  function transcript(systemPrompt, messages) {
    var lines = ['[تعليمات النظام]\n' + systemPrompt];
    (messages || []).forEach(function (m) { lines.push((m.role === 'assistant' ? 'المساعد' : 'المدير') + ': ' + m.text); });
    lines.push('المساعد:');
    return lines.join('\n\n');
  }

  function modelPrice(meta) {
    var p = (meta && (meta.pricing || meta.cost)) || {};
    return {
      input: num(p.prompt != null ? p.prompt : (p.input != null ? p.input : (p.inputCostPerToken != null ? p.inputCostPerToken : p.inputCost)), 0),
      output: num(p.completion != null ? p.completion : (p.output != null ? p.output : (p.outputCostPerToken != null ? p.outputCostPerToken : p.outputCost)), 0)
    };
  }
  function modelById(listing, id) {
    var models = (listing && listing.models) || [];
    for (var i = 0; i < models.length; i++) if (models[i] && models[i].id === id) return models[i];
    return null;
  }
  function estimateUsage(systemPrompt, messages, text, meta) {
    var inputChars = (systemPrompt || '').length + (messages || []).reduce(function (a, m) { return a + String(m.text || '').length; }, 0);
    var inputTokens = Math.max(1, Math.ceil(inputChars / 4));
    var outputTokens = Math.max(1, Math.ceil(String(text || '').length / 4));
    var price = modelPrice(meta);
    var costUsd = Math.round(((inputTokens / 1000) * price.input + (outputTokens / 1000) * price.output) * 1000000) / 1000000;
    return { inputTokens: inputTokens, outputTokens: outputTokens, totalTokens: inputTokens + outputTokens, costUsd: costUsd };
  }
  function poolFor(listing, forcedModel) {
    var all = (listing.models || []).map(function (m) { return m.id; }).filter(Boolean);
    var free = (listing.free || []).map(String);
    if (settings.freeOnly) {
      /* Explicit model-lab selection must obey the same free-only gate as
         automatic routing; an empty free list means no model is eligible. */
      if (forcedModel) return free.indexOf(forcedModel) !== -1 ? [forcedModel] : [];
      return free;
    }
    if (forcedModel) return all.indexOf(forcedModel) !== -1 ? [forcedModel] : [];
    return all;
  }

  function demoReply(agent, userMessage, warning) {
    return '⚠️ لا يوجد نموذج ذكاء اصطناعي متصل حالياً، لذلك لا أستطيع الرد بذكاء ولا تحليل طلبك. ' + (warning ? '(' + warning + ') ' : '') +
      'اضغط **🔑 إضافة API** وأضف مفتاحك (Groq أو OpenRouter أو OpenCode Zen — فيه خيارات مجانية) وسأرد فوراً.';
  }


  /* Provider-level generation. Kept separate from the retry wrapper below so a
     quota-limited provider can hand over to the next configured provider. */
  function aiGenerateRaw(opts) {
    if (opts.forceProvider || opts.forceModel) return aiGenerateProvider(opts);
    var mode0 = currentMode();
    return aiGenerateProvider(opts).then(function (out) {
      if (!out || out.mode === 'live') return out;
      /* Auto mode already walked every configured provider inside the provider
         call; only an explicit single provider needs the hand-over here. */
      if (settings.mode === 'auto') return out;
      if (['zen', 'groq', 'openrouter', 'openai', 'gemini'].indexOf(mode0) === -1) return out;
      var tried = out.provider || mode0;
      var order = autoProviderOrder().filter(function (p) {
        return p !== tried && ['zen', 'groq', 'openrouter', 'openai', 'gemini'].indexOf(p) !== -1 && providerConfigured(p) && chatUsable(p);
      });
      if (!order.length) return out;
      function next(i) {
        if (i >= order.length) return out;
        var nextOpts = {};
        Object.keys(opts).forEach(function (k) { nextOpts[k] = opts[k]; });
        nextOpts.forceProvider = order[i];
        return aiGenerateProvider(nextOpts).then(function (r2) {
          if (r2 && r2.mode === 'live') {
            logModelFallback(tried, out.model || '', order[i], r2.model || '', 'تعذّر ' + tried + ': ' + String(out.warning || 'لا رد').slice(0, 140));
            r2.fallbackFrom = tried;
            return r2;
          }
          return next(i + 1);
        }, function () { return next(i + 1); });
      }
      return next(0);
    });
  }
  function aiGenerateProvider(opts) {
    var agent = getAgent(opts.agentId) || { id: opts.agentId, name: opts.agentId, englishName: opts.agentId, roleMd: '', skillsMd: '', allowedTools: [], requiresApprovalFor: [], department: '' };
    var messages = opts.messages || [];
    var lastUserForContext = messages.length ? String(messages[messages.length - 1].text || '') : '';
    var systemPrompt = opts.systemPrompt || buildSystemPrompt(agent, opts.extraContext || '', opts.memories || [], lastUserForContext);
    var mode = opts.forceProvider || currentMode();
    var forcedModel = opts.forceModel || ''; // used by the model lab for exact-model tests
    var lastUser = messages.length ? messages[messages.length - 1].text : '';

    function fallback(warning) {
      return { text: demoReply(agent, lastUser, warning), mode: 'fallback', provider: mode, model: 'demo', warning: warning || null, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 } };
    }

    if (mode === 'demo') return Promise.resolve(fallback(null));

    /* Auto mode must survive a provider that lists models successfully but
       cannot execute a chat call from this origin (e.g. Zen/CORS). Try every
       configured live provider in order before showing a labeled fallback. */
    if (!opts.forceProvider && settings.mode === 'auto') {
      var order = autoProviderOrder();
      /* Always include every configured provider in priority order. A cached
         successful /models response is not a prerequisite for attempting chat:
         an uncached provider must get its own model-list request during fallback. */
      var autoChain = order.filter(function (m) { return providerConfigured(m) && chatUsable(m); });
      if (autoChain.length > 1) {
        function tryAuto(i, errors) {
          if (i >= autoChain.length) return Promise.resolve(fallback(errors.join('\n')));
          var nextOpts = {};
          Object.keys(opts).forEach(function (k) { nextOpts[k] = opts[k]; });
          nextOpts.forceProvider = autoChain[i];
          return aiGenerateRaw(nextOpts).then(function (out) {
            if (out && out.mode === 'live') return out;
            var w = out && out.warning ? String(out.warning) : '';
            if (w) errors.push(autoChain[i] + ': ' + w.slice(0, 200));
            return tryAuto(i + 1, errors);
          }).catch(function (e) {
            errors.push(autoChain[i] + ': ' + (e.message || String(e)).slice(0, 200));
            return tryAuto(i + 1, errors);
          });
        }
        return tryAuto(0, []);
      }
    }

    /* Shared OpenAI-compatible executor for Zen / Groq / OpenRouter.
       Free-only pool, per-role distribution, 429-aware fallback chain. */
    function runOpenAiChain(provider, listing, url, headers, pool) {
      var first = forcedModel || pickModel(agent.id, pool, settings.modelOverrides[agent.id], provider);
      var chain = forcedModel ? [forcedModel] : availableChain(agent.id, pool, first, provider);
      var errors = [];
      if (!chain.length) {
        var cooling = modelCooldowns(provider);
        logModelFallback(provider, first, null, null, 'كل النماذج المتاحة في تبريد الحصة');
        return fallback('كل نماذج ' + provider + ' في تبريد الحصة' + (cooling.length ? ' (' + cooling.join(', ') + ')' : '') + ' — لم أكرر المحاولة، وسأنتقل لمزوّد آخر.');
      }
      function attempt(i) {
        if (i >= chain.length) return fallback(errors.join('\n'));
        var id = chain[i];
        return nativeFetch(url, {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({
            model: id,
            messages: [{ role: 'system', content: systemPrompt }].concat(messages.map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text }; })),
            temperature: 0.7
          })
        }).then(function (r) {
          return r.text().then(function (raw) {
            var j = safeJson(raw, {});
            if (!r.ok) {
              var msg = (j.error && j.error.message) || j.message || raw.slice(0, 200) || ('HTTP ' + r.status);
              errors.push(id + ': ' + msg);
              if (isProviderWideAuthFailure(r.status, raw)) {
                /* A rejected key fails every model: stop and let auto mode move to the next provider. */
                markChatHealth(provider, false, 'HTTP ' + r.status + ' ' + msg, true);
                return fallback('المفتاح مرفوض (HTTP ' + r.status + '): ' + msg);
              }
              if (r.status === 429 || /rate limit|free usage limit/i.test(msg)) {
                markRateLimit(provider, id, retryMsFrom(r, j), msg);
              } else if (r.status === 402 || /insufficient balance|insufficient_quota/i.test(msg)) {
                markModelError(provider, id, msg);
              } else {
                markModelError(provider, id, msg);
              }
              /* A limited/paid-out model must not abort the whole chain. */
              return attempt(i + 1);
            }
            var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
            if (!text) { errors.push(id + ': رد فارغ'); markModelError(provider, id, 'رد فارغ'); return attempt(i + 1); }
            var out = { text: text, mode: 'live', provider: provider, model: id, usage: estimateUsage(systemPrompt, messages, text, modelById(listing, id)) };
            markChatHealth(provider, true, null);
            markUsage(provider, id, out.usage);
            return out;
          });
        }).catch(function (e) {
          errors.push(id + ': ' + e.message);
          markModelError(provider, id, e.message);
          markChatHealth(provider, false, e.message, isNetworkError(e));
          if (isNetworkError(e)) return fallback(networkFailureText(provider));
          return attempt(i + 1);
        });
      }
      return attempt(0).catch(function (e) {
        return fallback(errors.join('\n') || e.message);
      });
    }

    if (mode === 'cloud') {
      return Promise.resolve(fallback('المكتب يستخدم مفاتيحك أنت فقط — استخدم مفتاحك الخاص من 🔌 الاتصال.'));
      /* legacy shared-key relay path intentionally disabled */
      return listCloudModels().then(function (listing) {
        if (!listing.connected) return fallback(listing.error || 'Supabase Relay غير متصل.');
        /* Cloud is free-tier only and must fail over across providers: Zen's
           free models often hit their quota while Groq/OpenRouter still work. */
        var pool = (listing.free && listing.free.length) ? listing.free : listing.models.map(function (m) { return m.id; });
        if (!pool.length) return fallback('لا توجد نماذج مجانية عبر Supabase Relay حالياً.');
        var first = pickModel(agent.id, pool, settings.modelOverrides[agent.id], 'cloud');
        var mp = listing.modelProviders || {};
        var groqPool = pool.filter(function (id) { return mp[id] === 'groq'; });
        var orPool = pool.filter(function (id) { return mp[id] === 'openrouter'; });
        var zenPool = pool.filter(function (id) { return mp[id] === 'zen'; });
        var ordered = groqPool.concat(orPool).concat(zenPool);
        ordered.forEach(function (id) { if (pool.indexOf(id) === -1) ordered.push(id); });
        if (first && ordered.indexOf(first) !== -1 && mp[first] === 'groq') {
          ordered = [first].concat(ordered.filter(function (id) { return id !== first; }));
        }
        var chain = forcedModel ? [forcedModel] : ordered.filter(function (id) { return !isModelLimited('cloud', id); }).slice(0, 10);
        if (!chain.length) chain = ordered.slice(0, 10);
        var errors = [];
        function attempt(i) {
          if (i >= chain.length) return fallback(errors.join('\n'));
          var id = chain[i];
          return relayApi('chat', {
            model: id,
            provider: 'auto',
            temperature: 0.7,
            messages: [{ role: 'system', content: systemPrompt }].concat(messages.map(function (m) {
              return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text };
            }))
          }).then(function (j) {
            var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
            if (!text) { errors.push(id + ': رد فارغ'); markModelError('cloud', id, 'رد فارغ'); return attempt(i + 1); }
            var out = {
              text: text, mode: 'live', provider: 'cloud', model: id,
              upstreamProvider: j.provider || '',
              usage: estimateUsage(systemPrompt, messages, text, modelById(listing, id))
            };
            markUsage('cloud', id, out.usage);
            return out;
          }).catch(function (e) {
            var msg = e.message || String(e);
            errors.push(id + ': ' + msg);
            if (/429|rate limit|free usage limit/i.test(msg)) {
              /* One model/provider being out of free quota must not abort the
                 whole cloud chain: another free provider (e.g. Groq) may work. */
              markRateLimit('cloud', id, retryMsFrom(null, {}), msg);
              return attempt(i + 1);
            }
            if (/402|insufficient balance|insufficient_quota/i.test(msg)) return attempt(i + 1);
            markModelError('cloud', id, msg);
            return attempt(i + 1);
          });
        }
        return attempt(0).catch(function (e) {
          return fallback(errors.join('\n') || (e.message === 'NO_BALANCE' ? 'الرصيد غير كافٍ — استخدم النماذج المجانية فقط.' : e.message));
        });
      });
    }

    if (mode === 'local') {
      return listLocalModels().then(function (listing) {
        return generateLocal(opts, systemPrompt, messages, listing);
      });
    }

    if (mode === 'zen') {
      return listZenModels().then(function (listing) {
        if (!listing.connected) return fallback(listing.error);
        var pool = poolFor(listing, forcedModel);
        if (!pool.length) return fallback('وضع المجاني فقط مفعّل ولا توجد نماذج مجانية متاحة — لم أستخدم نموذجاً مدفوعاً.');
        var first = forcedModel || pickModel(agent.id, pool, settings.modelOverrides[agent.id], 'zen');
        var chain = forcedModel ? [forcedModel] : availableChain(agent.id, pool, first, 'opencode-zen');
        var errors = [];
        if (!chain.length) {
          var cooling = modelCooldowns('opencode-zen');
          logModelFallback('zen', first, null, null, 'كل نماذج Zen في تبريد الحصة');
          return fallback('كل نماذج Zen في تبريد الحصة' + (cooling.length ? ' (' + cooling.join(', ') + ')' : '') + ' — لم أكرر المحاولة، وسأنتقل لمزوّد آخر.');
        }
        function attempt(i) {
          if (i >= chain.length) return fallback(errors.join('\n'));
          var id = chain[i];
          return nativeFetch(settings.zenBase.replace(/\/$/, '') + '/chat/completions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + secret('zenKey') },
            body: JSON.stringify({
              model: id,
              messages: [{ role: 'system', content: systemPrompt }].concat(messages.map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text }; })),
              temperature: 0.7
            })
          }).then(function (r) {
            return r.text().then(function (raw) {
              var j = safeJson(raw, {});
              if (!r.ok) {
                var msg = (j.error && j.error.message) || j.message || raw.slice(0, 200) || ('HTTP ' + r.status);
                errors.push(id + ': ' + msg);
                if (r.status === 429 || /free usage limit|rate limit/i.test(msg)) markRateLimit('opencode-zen', id, retryMsFrom(r, j), msg);
                else markModelError('opencode-zen', id, msg);
                if (isProviderWideAuthFailure(r.status, raw)) {
                  markChatHealth('zen', false, 'HTTP ' + r.status + ' ' + msg, true);
                  return fallback('مفتاح Zen مرفوض (HTTP ' + r.status + '): ' + msg);
                }
                if (/free usage limit/i.test(msg)) {
                  markChatHealth('zen', false, msg);
                  return fallback('Zen: ' + msg);
                }
                return attempt(i + 1);
              }
              var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
              if (!text) { errors.push(id + ': رد فارغ'); markModelError('opencode-zen', id, 'رد فارغ'); return attempt(i + 1); }
              var out = { text: text, mode: 'live', provider: 'opencode-zen', model: id, usage: estimateUsage(systemPrompt, messages, text, modelById(listing, id)) };
              markChatHealth('zen', true, null);
              markUsage('opencode-zen', id, out.usage);
              return out;
            });
          }).catch(function (e) {
            errors.push(id + ': ' + e.message);
            markModelError('opencode-zen', id, e.message);
            markChatHealth('zen', false, e.message, isNetworkError(e));
            if (isNetworkError(e)) return fallback(networkFailureText('zen'));
            return attempt(i + 1);
          });
        }
        return attempt(0).catch(function (e) { return fallback(errors.join('\n') || e.message); });
      });
    }

    if (mode === 'groq') {
      if (!secret('groqKey')) return Promise.resolve(fallback('أدخل مفتاح Groq.'));
      var reservedGroq = false;
      return quotaReserve('groq', 1).then(function (q) {
        if (!q.allowed) return fallback('انتهت الحصة اليومية لمزود Groq على حسابك — جرّب مزوداً آخر أو غداً.');
        reservedGroq = q.skipped !== true;
        return listGroqModels().then(function (listing) {
        if (!listing.connected) return fallback(listing.error);
        if (!listing.free.length) return fallback('لا توجد نماذج Groq مجانية متاحة لحسابك حالياً.');
        var pool = poolFor(listing, forcedModel);
        if (!pool.length) return fallback('وضع المجاني فقط مفعّل ولا توجد نماذج مجانية متاحة — لم أستخدم نموذجاً مدفوعاً.');
        return runOpenAiChain('groq', listing, settings.groqBase.replace(/\/$/, '') + '/chat/completions',
          { 'content-type': 'application/json', authorization: 'Bearer ' + secret('groqKey') }, pool);
        });
      }).then(function (out) {
        if (reservedGroq && out.mode !== 'live') quotaRelease('groq', 1);
        return out;
      }, function (e) {
        if (reservedGroq) quotaRelease('groq', 1);
        throw e;
      });
    }

    if (mode === 'openrouter') {
      if (!secret('openrouterKey')) return Promise.resolve(fallback('أدخل مفتاح OpenRouter.'));
      var reservedOr = false;
      return quotaReserve('openrouter', 1).then(function (q) {
        if (!q.allowed) return fallback('انتهت الحصة اليومية لمزود OpenRouter على حسابك — جرّب مزوداً آخر أو غداً.');
        reservedOr = q.skipped !== true;
        return listOpenRouterModels().then(function (listing) {
        if (!listing.connected) return fallback(listing.error);
        var pool = poolFor(listing, forcedModel);
        if (!pool.length) return fallback(settings.freeOnly ? 'وضع المجاني فقط مفعّل ولا توجد نماذج مجانية متاحة — لم أستخدم نموذجاً مدفوعاً.' : 'لا توجد نماذج متاحة على OpenRouter حالياً.');
        return runOpenAiChain('openrouter', listing, settings.openrouterBase.replace(/\/$/, '') + '/chat/completions',
          { 'content-type': 'application/json', authorization: 'Bearer ' + secret('openrouterKey'), 'HTTP-Referer': location.origin, 'X-Title': 'MDM1 AI Office' }, pool);
        });
      }).then(function (out) {
        if (reservedOr && out.mode !== 'live') quotaRelease('openrouter', 1);
        return out;
      }, function (e) {
        if (reservedOr) quotaRelease('openrouter', 1);
        throw e;
      });
    }

    if (mode === 'gemini') {
      if (!secret('geminiKey')) return Promise.resolve(fallback('أدخل مفتاح Google Gemini.'));
      var reservedGemini = false;
      return quotaReserve('gemini', 1).then(function (q) {
        if (!q.allowed) return fallback('تم إيقاف Gemini لهذا الشهر بسبب الميزانية.');
        reservedGemini = q.skipped !== true;
        return listGeminiModels().then(function (listing) {
          if (!listing.connected) return fallback(listing.error + (listing.corsHint ? ' (يبدو أن المتصفح يمنع الاتصال المباشر بـ Gemini/CORS.)' : ''));
          var pool = poolFor(listing, forcedModel);
          if (!pool.length) return fallback(settings.freeOnly ? 'لا توجد نماذج Gemini Flash مجانية متاحة الآن. غيّر النموذج يدويًا أو أوقف وضع المجاني فقط. ملاحظة: "المجاني" تقديري بالاسم وقد يُحاسَب عليه مشروع Google المفعّل بالفوترة.' : 'لا توجد نماذج Gemini متاحة.');
          var chain = forcedModel ? [forcedModel] : availableChain(agent.id, pool, pool.indexOf(settings.geminiModel) !== -1 ? settings.geminiModel : pickModel(agent.id, pool, settings.modelOverrides[agent.id], 'gemini'), 'gemini');
          if (!chain.length) {
            var gCooling = modelCooldowns('gemini');
            logModelFallback('gemini', '', null, null, 'كل نماذج Gemini في تبريد الحصة');
            return fallback('كل نماذج Gemini في تبريد الحصة' + (gCooling.length ? ' (' + gCooling.join(', ') + ')' : '') + ' — لم أكرر المحاولة، وسأنتقل لمزوّد آخر.');
          }
          var gemBase = String(settings.geminiBase || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
          function attempt(i) {
            if (i >= chain.length) return fallback('تعذر Gemini بعد عدة نماذج. جرّب لاحقًا أو بدّل المزوّد.');
            var id = chain[i];
            var url = gemBase + '/models/' + encodeURIComponent(id) + ':generateContent';
            var contents = messages.map(function (m) {
              return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.text || '') }] };
            });
            if (!contents.length) contents = [{ role: 'user', parts: [{ text: lastUser || 'Hello' }] }];
            return nativeFetch(url, {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': secret('geminiKey') },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: contents,
                generationConfig: { temperature: 0.4, maxOutputTokens: 900 }
              })
            }).then(function (r) {
              return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; });
            }).then(function (res) {
              var r = res.r, j = res.j;
              if (!r.ok) {
                var msg = (j.error && j.error.message) || ('HTTP ' + r.status);
                if (r.status === 429 || /quota|rate|resource exhausted/i.test(msg)) markRateLimit('gemini', id, 60000, msg);
                else markModelError('gemini', id, msg);
                return attempt(i + 1);
              }
              var parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
              var text = parts.map(function (p) { return p && p.text ? String(p.text) : ''; }).join('').trim();
              if (!text) { markModelError('gemini', id, 'رد فارغ'); return attempt(i + 1); }
              var out = { text: text, mode: 'live', provider: 'gemini', model: id, usage: estimateUsage(systemPrompt, messages, text, modelById(listing, id)) };
              markUsage('gemini', id, out.usage);
              return out;
            }).catch(function (e) {
              markModelError('gemini', id, e.message);
              return attempt(i + 1);
            });
          }
          return attempt(0);
        });
      }).then(function (out) {
        if (reservedGemini && out.mode !== 'live') quotaRelease('gemini', 1);
        return out;
      }, function (e) {
        if (reservedGemini) quotaRelease('gemini', 1);
        throw e;
      });
    }

    if (mode === 'openai') {
      if (!secret('openaiKey')) return Promise.resolve(fallback('أدخل مفتاح OpenAI.'));
      if (settings.freeOnly && !forcedModel) return Promise.resolve(fallback('OpenAI مزود مدفوع بالاستخدام. أوقف «المجاني فقط» واضبط سقف الميزانية الشهرية قبل إرسال أي طلب.'));
      return listOpenAiModels().then(function (listing) {
        if (!listing.connected) return fallback(listing.error);
        var pool = (listing.models || []).map(function (m) { return m.id; }).filter(Boolean);
        if (!pool.length) return fallback('لا توجد نماذج محادثة متاحة لهذا المفتاح.');
        return runOpenAiChain('openai', listing, settings.openaiBase.replace(/\/$/, '') + '/chat/completions',
          { 'content-type': 'application/json', authorization: 'Bearer ' + secret('openaiKey') }, pool);
      });
    }

    return Promise.resolve(fallback('مزود غير معروف: ' + mode));
  }

  /* Single instrumented entry point for every runtime call. */
  function aiGenerate(opts) {
    if (typeof state !== 'undefined' && state.emergencyMode && !(opts && opts.allowDuringEmergency)) {
      return Promise.resolve({
        text: '🚨 وضع الطوارئ نشط — تم إيقاف التوليد والتنفيذ مؤقتاً. استعد التشغيل من لوحة إدارة الأزمات.',
        mode: 'fallback', provider: currentMode(), model: 'emergency-hold',
        warning: 'emergency_mode_active', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
      });
    }
    /* Hard pre-flight gates. They run before any network call, before URL
       context fetching, and before the emergency flag can be bypassed. */
    var gate = budgetStatus();
    if (gate.exhausted) {
      return Promise.resolve({
        text: '🛑 توقف الطلب: بلغ الإنفاق الشهري على النماذج سقف ' + gate.budgetUsd.toFixed(2) + '$. ارفع السقف من «النماذج والمزودون» أو أوقف الطلبات المدفوعة.',
        mode: 'fallback', provider: currentMode(), model: 'budget-hold',
        warning: 'monthly_budget_exhausted',
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
      });
    }
    var gateChars = requestChars(opts && opts.systemPrompt, opts && opts.messages);
    if (gateChars > gate.maxRequestChars) {
      return Promise.resolve({
        text: '🛑 الطلب أطول من الحد المسموح (' + gateChars + ' حرفاً مقابل ' + gate.maxRequestChars + '). اختصر النص أو ارفع «حد طول الطلب» في الإعدادات. لم يُرسل أي شيء إلى المزود.',
        mode: 'fallback', provider: currentMode(), model: 'length-hold',
        warning: 'request_too_long',
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
      });
    }
    if (opts && opts.budgetUsd && num(opts.budgetUsd, 0) > 0 && num(opts.taskSpentUsd != null ? opts.taskSpentUsd : (state.usageStats && state.usageStats.totalCostUsd), 0) >= num(opts.budgetUsd, 0)) {
      return Promise.resolve({
        text: '🛑 توقف الطلب: تجاوزت ميزانية هذه المهمة (' + num(opts.budgetUsd, 0).toFixed(2) + '$).',
        mode: 'fallback', provider: currentMode(), model: 'budget-hold',
        warning: 'task_budget_exhausted',
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
      });
    }
    if (opts && !opts._urlDone) {
      var _msgs = opts.messages || [];
      var _last = _msgs.length ? String(_msgs[_msgs.length - 1].text || '') : '';
      if (extractUrls(_last).length) {
        return urlsContextFor(_last).then(function (ctx) {
          var o2 = Object.assign({}, opts, { _urlDone: true });
          if (ctx) o2.extraContext = (opts.extraContext ? opts.extraContext + '\n\n' : '') + ctx;
          return aiGenerate(o2);
        });
      }
    }
    function flushProviderHealth() {
      if (!providerHealthDirty) return;
      providerHealthDirty = false;
      try { window.dispatchEvent(new Event('mdm1-provider-change')); } catch (e) {}
    }
    return Promise.resolve().then(function () { return aiGenerateRaw(opts); }).then(function (r) {
      settings.lastProvider = r.provider || settings.lastProvider;
      saveSettings();
      if (r.mode !== 'live' && r.warning && /429|limit|حصة|RATE_LIMIT/i.test(r.warning)) {
        showToast('⚠️ تعذّر التوليد حياً: ' + String(r.warning).slice(0, 180), 'err');
      }
      updateQuotaBadge();
      flushProviderHealth();
      return r;
    }).catch(function (e) {
      var agent = getAgent(opts && opts.agentId) || { name: opts && opts.agentId || 'المساعد', id: opts && opts.agentId || 'unknown' };
      flushProviderHealth();
      return {
        text: demoReply(agent, '', e.message),
        mode: 'fallback', provider: currentMode(), model: 'demo',
        warning: e.message, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
      };
    });
  }

  /* ── model lab ────────────────────────────────────────────────────────── */
