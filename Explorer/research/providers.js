/* المفسّر — flexible multi-provider AI. Not locked to one model.
   Per-project + per-agent model. Local model support. External providers when configured.
   testConnection BEFORE use; reason on failure; fallback chain; no unnecessary calls; secrets in vault. */
(function (root, factory) {
  'use strict';
  var Secrets = root.MufassirSecrets || (typeof require === 'function' ? require('./secrets.js') : null);
  var api = factory(Secrets, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirProviders = api;
}(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this)), function (Secrets, root) {
  'use strict';

  var PROVIDER_TYPES = ['opencode', 'openrouter', 'groq', 'openai-compatible', 'anthropic', 'google', 'local-openai', 'local-webllm', 'custom'];
  /* Ready-to-use provider entries. Model availability and free quotas are controlled by each provider. */
  var PROVIDER_PRESETS = [
    { id: 'openai', label: 'OpenAI API', type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', models: [] },
    { id: 'anthropic', label: 'Anthropic Claude', type: 'anthropic', baseUrl: 'https://api.anthropic.com', models: [] },
    { id: 'google', label: 'Google Gemini', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', models: [] },
    { id: 'openrouter', label: 'OpenRouter', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', models: [] },
    { id: 'groq', label: 'Groq', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', models: [] },
    { id: 'opencode', label: 'OpenCode Zen', type: 'opencode', baseUrl: 'https://opencode.ai/zen/v1', models: [] },
    { id: 'ollama', label: 'Ollama محلي', type: 'local-openai', baseUrl: 'http://localhost:11434/v1', models: [] },
    { id: 'lmstudio', label: 'LM Studio محلي', type: 'local-openai', baseUrl: 'http://localhost:1234/v1', models: [] },
    { id: 'browser-local', label: 'نموذج محلي داخل المتصفح (WebGPU)', type: 'local-webllm', baseUrl: 'browser://webllm', models: [] }
  ];
  var LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)$/i;

  var RETIRED_MODELS = {
    groq: { 'llama-3.3-70b-versatile': 'openai/gpt-oss-120b', 'llama-3.1-8b-instant': 'openai/gpt-oss-20b' },
    openrouter: { 'deepseek/deepseek-r1:free': 'openrouter/free', 'meta-llama/llama-3.3-8b-instruct:free': 'openrouter/free', 'qwen/qwen3-4b:free': 'openrouter/free' }
  };

  function keyName(providerId) { return 'providerKey:' + providerId; }
  function getPreset(id) { var p = PROVIDER_PRESETS.filter(function (x) { return x.id === id; })[0]; return p ? Object.assign({}, p, { models: p.models.slice() }) : null; }
  function providerId(presetId, projectId) { return 'provider:' + (presetId || 'custom') + ':' + (projectId || 'global'); }
  function cleanKey(value) { return String(value || '').replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '').trim().replace(/^["']+|["']+$/g, '').trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, ''); }
  function normalize(provider) { provider = Object.assign({}, provider || {}); provider.baseUrl = String(provider.baseUrl || '').trim().replace(/\/+$/, ''); provider.model = String(provider.model || '').trim(); var retired = RETIRED_MODELS[provider.type]; if (retired && Object.prototype.hasOwnProperty.call(retired, provider.model)) provider.model = retired[provider.model]; if (provider.apiKey) provider.apiKey = cleanKey(provider.apiKey); return provider; }

  function isLocal(provider) {
    // The research provider adapter has no bridge to the standalone WebLLM runtime; local-openai is local only when
    // its actual endpoint resolves to a loopback host, never by type label alone.
    if (provider.type === 'local-webllm') return true;
    try { var u = new URL(provider.baseUrl); return LOCAL_HOSTS.test(u.hostname); } catch (e) { return false; }
  }

  function relayProviderName(provider) {
    var base = trimSlash(provider && provider.baseUrl), type = String(provider && provider.type || '');
    if (type === 'opencode' && base === 'https://opencode.ai/zen/v1') return 'opencode';
    if (type === 'openrouter' && base === 'https://openrouter.ai/api/v1') return 'openrouter';
    if (type === 'groq' && base === 'https://api.groq.com/openai/v1') return 'groq';
    if (type === 'anthropic' && base === 'https://api.anthropic.com') return 'anthropic';
    if (type === 'google' && base === 'https://generativelanguage.googleapis.com') return 'google';
    if (type === 'openai-compatible' && base === 'https://api.openai.com/v1') return 'openai';
    return null;
  }
  function usesRelay(provider) {
    return !!(!isLocal(provider) && relayProviderName(provider) && root && root.ExplorerRelay &&
      typeof root.ExplorerRelay.enabled === 'function' && root.ExplorerRelay.enabled());
  }

  /* What exactly would be sent if used? Surfaced to the user before external calls. */
  function disclosure(provider) {
    var local = isLocal(provider), viaRelay = usesRelay(provider);
    return {
      local: local,
      destination: local ? ('local ' + provider.baseUrl) : (viaRelay ? 'Explorer server relay → ' + provider.baseUrl : provider.baseUrl),
      sendsSnippets: true,
      note: local
        ? 'نموذج محلي: لا يُرسل شيء خارج جهازك.'
        : viaRelay
          ? 'مزوّد خارجي عبر وسيط Explorer الخادمي: يُرسل نص السؤال ومقتطفات المصادر إلى Edge Function ثم إلى المزود المحدد. مفاتيح API تبقى في Supabase Edge Function Secrets ولا تصل المتصفح. يلزم تسجيل الدخول وموافقة الإرسال.'
          : 'مزوّد خارجي: سيُرسل إليه نص السؤال ومقتطفات من المصادر المفهرسة ومفتاح API في ترويسة المصادقة. لا يُرفع المشروع كاملاً. يُطلب تأكيدك قبل الإرسال. المعالجة والفهرسة تبقى محلية.'
    };
  }

  async function setKey(providerId, value, opts) { return Secrets.setSecret(keyName(providerId), cleanKey(value), opts || {}); }
  async function hasKey(providerId) { return Secrets.hasSecret(keyName(providerId)); }
  async function clearKey(providerId) { return Secrets.removeSecret(keyName(providerId)); }
  var officeBridgePromise = null;
  async function officeVaultBridge() {
    if (root.MDM1Office && typeof root.MDM1Office.getProviderKey === 'function') return root.MDM1Office;
    if (root.MDM1OfficeReady && typeof root.MDM1OfficeReady.then === 'function') {
      try { await root.MDM1OfficeReady; } catch (e) { return null; }
      return root.MDM1Office || null;
    }
    if (!root.document || !root.document.createElement) return null;
    if (!officeBridgePromise) officeBridgePromise = new Promise(function (resolve) {
      root.__MDM1OfficeHeadless = true;
      var script = root.document.createElement('script');
      script.src = './standalone.js?v=20261206pwa176&bridge=office-vault';
      script.async = true;
      script.onload = function () {
        var ready = root.MDM1OfficeReady;
        if (ready && typeof ready.then === 'function') ready.then(function () { resolve(root.MDM1Office || null); }, function () { resolve(null); });
        else resolve(root.MDM1Office || null);
      };
      script.onerror = function () { resolve(null); };
      root.document.head.appendChild(script);
    });
    return officeBridgePromise;
  }
  async function authHeader(provider) {
    if (provider.apiKey) return cleanKey(provider.apiKey);
    // The research vault has priority. If empty, reuse only the three provider
    // credentials explicitly exposed by the unlocked Office vault; never export
    // the vault or send a browser-held key through the server relay.
    var stored = null;
    try { stored = await Secrets.getSecret(keyName(provider.id)); }
    catch (e) { if (!/IndexedDB غير متاح|IndexedDB unavailable/i.test(e && e.message || '')) throw e; }
    if (stored) return cleanKey(stored);
    var office = await officeVaultBridge();
    if (office && typeof office.getProviderKey === 'function') {
      var officeKey = await office.getProviderKey(provider.type);
      if (officeKey) return cleanKey(officeKey);
      if (typeof office.vaultStatus === 'function') {
        var vault = office.vaultStatus();
        if (vault && vault.locked && vault.hasKeys) {
          var locked = new Error('خزنة المكتب مقفلة. افتحها من واجهة المكتب ثم أعد المحاولة، أو أدخل مفتاحاً خاصاً بالمختبر.');
          locked.code = 'OFFICE_VAULT_LOCKED';
          throw locked;
        }
      }
    }
    return null;
  }

  function providerHeaders(provider, key) {
    var headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    if (provider.type === 'openrouter') {
      headers['HTTP-Referer'] = (typeof location !== 'undefined' && location.origin) || 'https://mdm1.org';
      headers['X-OpenRouter-Title'] = 'MDM1 Explorer';
      headers['X-Title'] = 'MDM1 Explorer';
    }
    return headers;
  }

  async function listModels(provider) {
    provider = normalize(provider);
    if (!provider.baseUrl) throw new Error('baseUrl غير مضبوط');
    if (provider.type === 'local-webllm') {
      if (!root || !root.MufassirLocalModel) throw new Error('محرك WebLLM المحلي غير محمّل؛ أعد تحميل الصفحة بعد تحديث التطبيق.');
      return await root.MufassirLocalModel.listModels();
    }
    if (!isLocal(provider) && !provider.consentSendData) { var catalogConsent = new Error('تأكيد إرسال البيانات إلى المزوّد الخارجي مطلوب قبل طلب قائمة النماذج.'); catalogConsent.code = 'CONSENT_REQUIRED'; throw catalogConsent; }
    /* User-owned browser-vault credentials take priority; never silently send them to Relay. */
    var key = await authHeader(provider);
    var remoteProvider = relayProviderName(provider);
    if (!isLocal(provider) && !key && remoteProvider && root && root.ExplorerRelay && root.ExplorerRelay.enabled()) {
      var remoteModels = await root.ExplorerRelay.call('list_models', { provider: remoteProvider });
      return Array.isArray(remoteModels.models) ? remoteModels.models : [];
    }
    var base = trimSlash(provider.baseUrl), url, headers;
    if (provider.type === 'anthropic') {
      url = base + '/v1/models?limit=1000';
      headers = { 'x-api-key': key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    } else if (provider.type === 'google') {
      url = base + '/v1beta/models?pageSize=1000';
      headers = key ? { 'x-goog-api-key': key } : {};
    } else {
      url = base + '/models';
      headers = providerHeaders(provider, key);
    }
    var res = await fetchWithTimeout(url, { method: 'GET', headers: headers }, provider.timeoutMs || 15000);
    if (!res.ok) { var modelError = new Error('HTTP ' + res.status + ' ' + (await safeText(res))); modelError.status = res.status; throw modelError; }
    var data = await res.json();
    if (provider.type === 'google') {
      return (data && Array.isArray(data.models) ? data.models : [])
        .filter(function (m) { return !Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.indexOf('generateContent') >= 0; })
        .map(function (m) { return String(m && m.name || '').replace(/^models\//, ''); }).filter(Boolean);
    }
    return (data && Array.isArray(data.data) ? data.data : []).map(function (m) { return m && m.id; }).filter(Boolean);
  }

  /* test connection BEFORE adopting; returns {ok, error, latencyMs, model, type}. */
  async function testConnection(provider) {
    var start = Date.now(); provider = normalize(provider);
    if (!provider.baseUrl) return { ok: false, error: 'baseUrl غير مضبوط', latencyMs: 0 };
    if (!isLocal(provider) && !provider.consentSendData) return { ok: false, error: 'تأكيد الإرسال إلى المزوّد الخارجي مطلوب قبل اختبار الاتصال.', code: 'CONSENT_REQUIRED', latencyMs: 0 };
    try {
      if (!provider.model || provider.type === 'local-webllm') {
        var catalog = await listModels(provider);
        return { ok: catalog.length > 0, catalogOnly: true, models: catalog, modelCount: catalog.length,
          error: catalog.length ? null : 'تم الوصول إلى الموصل لكن لم يُرجع نماذج قابلة للاستخدام.',
          latencyMs: Date.now() - start, type: provider.type || 'custom', transport: provider.type === 'local-webllm' ? 'browser-webgpu' : 'provider-model-catalog' };
      }
      var key = await authHeader(provider);
      var remoteProvider = relayProviderName(provider);
      if (!isLocal(provider) && !key && remoteProvider && root && root.ExplorerRelay && root.ExplorerRelay.enabled()) {
        var remoteTest = await root.ExplorerRelay.call('test_model_provider', { provider: remoteProvider, model: provider.model });
        return { ok: remoteTest.ok === true, latencyMs: Number(remoteTest.latencyMs) || Date.now() - start, model: provider.model, type: provider.type || 'custom', transport: 'supabase-edge-relay' };
      }
      if (!isLocal(provider) && provider.requiresKey !== false && !key) return { ok: false, error: 'مفتاح API مفقود (يُحفظ في الخزنة المشفّرة، لا في المستودع)', latencyMs: Date.now() - start };
      var res = await ping(provider, key);
      return { ok: true, latencyMs: Date.now() - start, model: provider.model, type: provider.type || 'custom', sample: res };
    } catch (e) { var http = /^HTTP (\d{3})/.exec(e.message || ''); return { ok: false, status: Number(e.status) || (http ? Number(http[1]) : null), error: e.message || String(e), latencyMs: Date.now() - start, hint: hintFor(e, provider) }; }
  }

  async function fetchWithTimeout(url, init, ms) { var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null; var to = null; if (ctl) { to = setTimeout(function () { ctl.abort(); }, ms || 15000); init = Object.assign({}, init, { signal: ctl.signal }); } try { return await fetch(url, init); } finally { if (to) clearTimeout(to); } }
  async function ping(provider, key) {
    var type = provider.type || 'openai-compatible'; var base = trimSlash(provider.baseUrl);
    if (type === 'local-webllm') throw new Error('مزوّد WebLLM الخاص بوكلاء البحث غير موصول بمحرك المساعد المحلي المستقل.');
    var timeoutMs = provider.timeoutMs || 15000;
    if (type === 'google') {
      var gurl = base + '/v1beta/models/' + encodeURIComponent(provider.model || 'gemini-1.5-flash') + ':generateContent';
      var g = await fetchWithTimeout(gurl, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1 } }) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g))); return { ok: true };
    }
    if (type === 'anthropic') {
      var a = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: provider.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }) }, timeoutMs);
      if (!a.ok) throw new Error('HTTP ' + a.status + ' ' + (await safeText(a))); return { ok: true };
    }
    // openai-compatible / local-openai / custom: ALWAYS a real minimal request + verify a real response
    var pingBody = { model: provider.model, messages: [{ role: 'user', content: 'ping' }] }; pingBody[provider.type === 'groq' ? 'max_completion_tokens' : 'max_tokens'] = 1;
    var c = await fetchWithTimeout(base + '/chat/completions', { method: 'POST', headers: providerHeaders(provider, key), body: JSON.stringify(pingBody) }, timeoutMs);
    if (!c.ok) throw new Error('HTTP ' + c.status + ' ' + (await safeText(c)));
    var cj = await c.json(); var okReply = !!(cj && cj.choices && cj.choices.length); if (!okReply) throw new Error('استجابة غير متوقعة من المزوّد (لا choices)');
    return { ok: true, model: provider.model, receivedReply: true };
  }

  /* generate text; NEVER called without user config + (for external) consent. */
  async function generate(provider, req) {
    if (!isLocal(provider) && !provider.consentSendData && !(req && req.allowExternal)) { var ce = new Error('إرسال بيانات المشروع إلى مزوّد خارجي يتطلب موافقة صريحة'); ce.code = 'CONSENT_REQUIRED'; throw ce; }
    req = req || {}; provider = normalize(provider); var type = provider.type || 'openai-compatible';
    if (!provider.model) throw new Error('اختر نموذجاً من القائمة التي جلبها الموصل أولاً.');
    if (type === 'local-webllm') {
      if (!root || !root.MufassirLocalModel) throw new Error('محرك WebLLM المحلي غير محمّل.');
      return await root.MufassirLocalModel.generate({ model: provider.model, system: req.system || '', prompt: req.prompt || '', maxTokens: req.maxTokens || 1500, temperature: req.temperature, onProgress: req.onProgress });
    }
    var key = await authHeader(provider);
    var remoteProvider = relayProviderName(provider);
    if (!isLocal(provider) && !key && remoteProvider && root && root.ExplorerRelay && root.ExplorerRelay.enabled()) return await root.ExplorerRelay.call('generate_model', { provider: remoteProvider, model: provider.model, system: req.system || '', prompt: req.prompt || '', maxTokens: req.maxTokens || 1500, temperature: req.temperature, consentSendData: provider.consentSendData === true });
    var base = trimSlash(provider.baseUrl);
    var messages = [{ role: 'system', content: req.system || '' }, { role: 'user', content: req.prompt || '' }].filter(function (m) { return m.content; });
    var timeoutMs = req.timeoutMs || provider.timeoutMs || 60000;
    if (type === 'anthropic') {
      var res = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: provider.model, max_tokens: req.maxTokens || 1500, system: req.system || '', messages: [{ role: 'user', content: req.prompt || '' }] }) }, timeoutMs);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await safeText(res))); var j = await res.json(); return { text: (j.content && j.content[0] && j.content[0].text) || '', provider: 'anthropic', model: provider.model, usage: j.usage || null };
    }
    if (type === 'google') {
      var g = await fetchWithTimeout(base + '/v1beta/models/' + encodeURIComponent(provider.model) + ':generateContent', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify({ contents: [{ parts: [{ text: (req.system ? req.system + '\n\n' : '') + (req.prompt || '') }] }], generationConfig: { maxOutputTokens: req.maxTokens || 1500 } }) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g))); var gj = await g.json(); var txt = gj.candidates && gj.candidates[0] && gj.candidates[0].content && gj.candidates[0].content.parts && gj.candidates[0].content.parts[0] && gj.candidates[0].content.parts[0].text; return { text: txt || '', provider: 'google', model: provider.model };
    }
    var chatBody = { model: provider.model, messages: messages, temperature: req.temperature != null ? req.temperature : 0.2 }; chatBody[provider.type === 'groq' ? 'max_completion_tokens' : 'max_tokens'] = req.maxTokens || 1500;
    var r = await fetchWithTimeout(base + '/chat/completions', { method: 'POST', headers: providerHeaders(provider, key), body: JSON.stringify(chatBody) }, timeoutMs);
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await safeText(r))); var rj = await r.json(); return { text: (rj.choices && rj.choices[0] && rj.choices[0].message && rj.choices[0].message.content) || '', provider: provider.type, model: provider.model, usage: rj.usage || null };
  }

  /* fallback chain: try providers in order; collect errors; require consent per provider. */
  async function generateWithFallback(providers, req) {
    var errors = [];
    for (var i = 0; i < providers.length; i++) {
      var p = providers[i]; if (p.enabled === false) continue;
      try { var out = await generate(p, req); return Object.assign(out, { usedProvider: p.id || p.name, attempts: i + 1 }); } catch (e) { errors.push({ provider: p.id || p.name, error: e.message }); }
    }
    throw Object.assign(new Error('كل المزوّدات فشلت'), { errors: errors, code: 'ALL_PROVIDERS_FAILED' });
  }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }
  async function safeText(res) { try { return (await res.text()).slice(0, 300); } catch (e) { return ''; } }
  function hintFor(e, provider) {
    var m = e.message || '';
    if (/EXPLORER_ALLOWED_EMAILS|قائمة السماح/.test(m)) return 'أضف بريد حساب Google الذي ظهر في فحص بوابة الخادم إلى سر EXPLORER_ALLOWED_EMAILS.';
    if (/401|403/.test(m)) return 'مفتاح API غير صحيح أو صلاحيات ناقصة.';
    if (/429/.test(m)) return 'تم تجاوز الحصة (rate limit).';
    if (/fetch|network|ECONN|ENOTFOUND|Failed/i.test(m)) return isLocal(provider) ? 'تأكد أن المزوّد المحلي يعمل على العنوان المحدد.' : (usesRelay(provider) ? 'تعذّر الوصول إلى بوابة Explorer الخادمية؛ تحقق من جلسة Google وCSP ورابط Edge Function.' : 'تعذّر الوصول للمزوّد مباشرةً (شبكة/CSP/CORS).');
    if (/404/.test(m)) return 'النموذج غير متاح أو مسار API غير صحيح. حدّث قائمة النماذج من المزوّد وتأكد من كتابة معرّف النموذج كما يعرضه.';
    if (/model.*(decommission|deprecated|not found|does not exist)/i.test(m)) return 'معرّف النموذج قديم أو غير متاح في حسابك؛ اختر نموذجاً نشطاً من قائمة المزوّد.';
    return null;
  }

  return { PROVIDER_TYPES: PROVIDER_TYPES, PROVIDER_PRESETS: PROVIDER_PRESETS, getPreset: getPreset, providerId: providerId, normalize: normalize, isLocal: isLocal, usesRelay: usesRelay, disclosure: disclosure, testConnection: testConnection, listModels: listModels, generate: generate, generateWithFallback: generateWithFallback, setKey: setKey, hasKey: hasKey, clearKey: clearKey, keyName: keyName };
}));
