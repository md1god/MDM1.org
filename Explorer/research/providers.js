/* المفسّر — flexible multi-provider AI. Not locked to one model.
   Per-project + per-agent model. Local model support. External providers when configured.
   testConnection BEFORE use; reason on failure; fallback chain; no unnecessary calls; secrets in vault. */
(function (root, factory) {
  'use strict';
  var Secrets = root.MufassirSecrets || (typeof require === 'function' ? require('./secrets.js') : null);
  var api = factory(Secrets, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirProviders = api;
}(typeof self !== 'undefined' ? self : this, function (Secrets, root) {
  'use strict';

  var PROVIDER_TYPES = ['opencode', 'openrouter', 'groq', 'openai-compatible', 'anthropic', 'google', 'local-openai', 'local-webllm', 'custom'];
  var UNAVAILABLE_PROVIDER_TYPES = [];
  /* Ready-to-use provider entries. Model availability and free quotas are controlled by each provider. */
  var PROVIDER_PRESETS = [
    { id: 'opencode', label: 'OpenCode Zen', type: 'opencode', baseUrl: 'https://opencode.ai/zen/v1', models: [], popular: true, keyUrl: 'https://opencode.ai/auth', desc: 'بوابة OpenCode Zen: نماذج مختارة لوكلاء البرمجة، وبعضها مجاني.' },
    { id: 'opencode-bridge', label: 'OpenCode المجاني — عبر الجسر المحلي (يعمل على جهازك)', type: 'local-openai', baseUrl: 'http://127.0.0.1:8787/mufassir-api/opencode/v1', models: [], timeoutMs: 150000, requiresKey: true, keyUrl: '', desc: 'يمرّ عبر الجسر المحلي على جهازك.' },
    { id: 'openrouter', label: 'OpenRouter — النماذج المجانية', type: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['openrouter/free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'], popular: true, keyUrl: 'https://openrouter.ai/keys', desc: 'مفتاح واحد لمئات النماذج من مزوّدين مختلفين، مع نماذج مجانية.' },
    { id: 'groq', label: 'Groq — الحصة المجانية', type: 'groq', baseUrl: 'https://api.groq.com/openai/v1', models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'], popular: true, keyUrl: 'https://console.groq.com/keys', desc: 'استدلال سريع جداً مع حصة مجانية.' },
    { id: 'openai', label: 'OpenAI', type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', models: [], popular: true, keyUrl: 'https://platform.openai.com/api-keys', desc: 'نماذج GPT. مدفوع؛ اضغط «تحديث النماذج المتاحة» بعد إدخال المفتاح.' },
    { id: 'anthropic', label: 'Anthropic (Claude)', type: 'anthropic', baseUrl: 'https://api.anthropic.com', models: [], popular: true, keyUrl: 'https://console.anthropic.com/settings/keys', desc: 'نماذج Claude. مدفوع؛ اضغط «تحديث النماذج المتاحة» بعد إدخال المفتاح.' },
    { id: 'google', label: 'Google Gemini', type: 'google', baseUrl: 'https://generativelanguage.googleapis.com', models: [], popular: true, keyUrl: 'https://aistudio.google.com/apikey', desc: 'نماذج Gemini عبر Google AI Studio، مع حصة مجانية.' },
    { id: 'local-webllm', label: 'WebLLM — نموذج محلي عبر WebGPU', type: 'local-webllm', models: [], popular: true, keyUrl: '', desc: 'نموذج يعمل داخل متصفحك بلا مفتاح ولا إرسال بيانات.' }
  ];
  /* External research services (not model providers). Keys are stored in the encrypted vault under researchSource:<id>. */
  var EXTERNAL_SERVICES = [
    { id: 'tavily', label: 'Tavily — بحث الويب', keyUrl: 'https://app.tavily.com', docsUrl: 'https://docs.tavily.com/guides/quickstart', desc: 'باحث الويب: يجلب مصادر خارجية تُعامل كفرضيات لا كأدلة.' },
    { id: 'dorar', label: 'الدرر السنية — الحديث', keyUrl: 'https://dorar.net', docsUrl: 'https://dorar.net', desc: 'باحث الحديث والتخريج. أدخل الرمز إن كان خدمتك تتطلبه.' },
    { id: 'sunnah', label: 'Sunnah.com — الحديث', keyUrl: 'https://sunnah.stoplight.io/docs/api/', docsUrl: 'https://sunnah.stoplight.io/docs/api/', desc: 'واجهة Sunnah.com البرمجية؛ اتبع صفحة التوثيق للحصول على مفتاح.' }
  ];
  var LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)$/i;

  /* Model ids the provider no longer serves: a saved choice is moved to a current one. */
  var RETIRED_MODELS = {
    groq: { 'llama-3.3-70b-versatile': 'openai/gpt-oss-120b', 'llama-3.1-8b-instant': 'openai/gpt-oss-20b' },
    openrouter: { 'deepseek/deepseek-r1:free': 'openrouter/free', 'meta-llama/llama-3.3-8b-instruct:free': 'openrouter/free', 'qwen/qwen3-4b:free': 'openrouter/free' }
  };

  function keyName(providerId) { return 'providerKey:' + providerId; }
  /* Where a person creates an API key for a provider (opened in a new tab next to the key field). */
  var KEY_PAGES = { opencode: 'https://opencode.ai/zen', openrouter: 'https://openrouter.ai/settings/keys', groq: 'https://console.groq.com/keys', anthropic: 'https://console.anthropic.com/settings/keys', google: 'https://aistudio.google.com/apikey' };
  var KEY_PAGES_BY_HOST = { 'api.openai.com': 'https://platform.openai.com/api-keys', 'api.deepseek.com': 'https://platform.deepseek.com/api_keys', 'api.mistral.ai': 'https://console.mistral.ai/api-keys', 'api.together.xyz': 'https://api.together.ai/settings/api-keys', 'api.fireworks.ai': 'https://fireworks.ai/account/api-keys', 'api.x.ai': 'https://console.x.ai', 'api.cerebras.ai': 'https://cloud.cerebras.ai' };
  function keyUrlFor(type, baseUrl, presetId) {
    if (presetId === 'opencode-bridge' || type === 'local-webllm' || type === 'local-openai') return null;   // the bridge token is printed by the bridge itself
    if (KEY_PAGES[type]) return KEY_PAGES[type];
    try { var host = new URL(String(baseUrl || '')).hostname; if (KEY_PAGES_BY_HOST[host]) return KEY_PAGES_BY_HOST[host]; } catch (e) {}
    return null;
  }
  function getPreset(id) { var p = PROVIDER_PRESETS.filter(function (x) { return x.id === id; })[0]; return p ? Object.assign({}, p, { models: p.models.slice() }) : null; }
  function providerId(presetId, projectId) { return 'provider:' + (presetId || 'custom') + ':' + (projectId || 'global'); }
  function cleanKey(value) { return String(value || '').replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '').trim().replace(/^["'`]+|["'`]+$/g, '').trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, ''); }
  function normalize(provider) { provider = Object.assign({}, provider || {}); provider.baseUrl = String(provider.baseUrl || '').trim().replace(/\/+$/, ''); provider.model = String(provider.model || '').trim(); var retired = RETIRED_MODELS[provider.type]; if (retired && Object.prototype.hasOwnProperty.call(retired, provider.model)) provider.model = retired[provider.model]; if (provider.apiKey) provider.apiKey = cleanKey(provider.apiKey); return provider; }

  function isLocal(provider) {
    // WebLLM runs inside the browser; local-openai is local only when its endpoint resolves to loopback.
    if (provider.type === 'local-webllm') return true;
    try { var u = new URL(provider.baseUrl); return LOCAL_HOSTS.test(u.hostname); } catch (e) { return false; }
  }

  /* What exactly would be sent if used? Surfaced to the user before external calls. */
  function disclosure(provider) {
    var local = isLocal(provider);
    return {
      local: local,
      destination: provider.type === 'local-webllm' ? 'local WebGPU' : (local ? ('local ' + provider.baseUrl) : provider.baseUrl),
      sendsSnippets: !local,
      note: provider.type === 'local-webllm'
        ? 'التوليد محلي عبر WebGPU؛ لا يُرسل السؤال أو مقتطفات المصادر إلى خادم. يلزم تنزيل أوزان النموذج وملفات WebGPU أول مرة، وقد يتطلب ذلك مساحة وذاكرة GPU.'
        : (local ? 'نموذج محلي: لا يُرسل شيء خارج جهازك.'
        : 'مزوّد خارجي: سيُرسل إليه نص السؤال ومقتطفات من المصادر المفهرسة (ومفتاح API في ترويسة المصادقة الخاصة بالمزوّد). لا يُرفع المشروع كاملاً. يُطلب تأكيدك قبل الإرسال. المعالجة والفهرسة تبقى محلية.')
    };
  }

  async function setKey(providerId, value, opts) { return Secrets.setSecret(keyName(providerId), cleanKey(value), opts || {}); }
  async function hasKey(providerId) { return Secrets.hasSecret(keyName(providerId)); }
  async function clearKey(providerId) { return Secrets.removeSecret(keyName(providerId)); }
  async function authHeader(provider) {
    if (provider.apiKey) return provider.apiKey;
    // Local providers and test environments may legitimately have no vault.
    // A missing IndexedDB must mean "no stored key", not "provider crashed";
    // external providers are still rejected below when a key is required.
    try { var stored = await Secrets.getSecret(keyName(provider.id)); return stored ? cleanKey(stored) : stored; }
    catch (e) { if (/IndexedDB غير متاح|IndexedDB unavailable/i.test(e && e.message || '')) return null; throw e; }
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
    if (provider.type === 'local-webllm') {
      if (provider.engine) return [provider.model || 'test-model'];
      var webModule = await getWebLLMModule(provider);
      return webLLMModelList(webModule).map(function (record) { return record.model_id; }).filter(Boolean);
    }
    if (!isLocal(provider) && !provider.consentSendData) { var catalogConsent = new Error('تأكيد إرسال البيانات إلى المزوّد الخارجي مطلوب قبل طلب قائمة النماذج.'); catalogConsent.code = 'CONSENT_REQUIRED'; throw catalogConsent; }
    var key = await authHeader(provider);
    if (!provider.baseUrl) throw new Error('baseUrl غير مضبوط');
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
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await safeText(res)));
    var data = await res.json();
    if (provider.type === 'google') {
      return (data && Array.isArray(data.models) ? data.models : [])
        .filter(function (m) { return !Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.indexOf('generateContent') >= 0; })
        .map(function (m) { return String(m && m.name || '').replace(/^models\//, ''); }).filter(Boolean);
    }
    var ids = (data && Array.isArray(data.data) ? data.data : []).map(function (m) { return m && m.id; }).filter(Boolean);
    return usefulModels(provider, ids);
  }

  /* Hide what cannot be used for chat here: OpenRouter paid models and aliases, Groq speech/guard models. */
  function usefulModels(provider, ids) {
    var kept = ids;
    if (provider.type === 'openrouter') kept = ids.filter(function (id) { return id.charAt(0) !== '~' && (/:free$/.test(id) || id === 'openrouter/free'); });
    else if (provider.type === 'opencode') { kept = ids.filter(function (id) { return !/^big-pickle$/i.test(id); }); kept.sort(function (a, b) { return (/free/i.test(b) ? 1 : 0) - (/free/i.test(a) ? 1 : 0); }); }
    else if (provider.type === 'groq') kept = ids.filter(function (id) { return !/whisper|tts|playai|orpheus|guard|safeguard|embed/i.test(id); });
    return kept.length ? kept : ids;
  }

  /* test connection BEFORE adopting; returns {ok, error, latencyMs, model, type}. */
  async function testConnection(provider) {
    var start = Date.now(); provider = normalize(provider);
    if (provider.type === 'local-webllm') {
      try { var localResult = await ping(provider, null); return { ok: true, latencyMs: Date.now() - start, model: localResult.model, type: 'local-webllm', sample: localResult }; }
      catch (localError) { return { ok: false, error: localError.message || String(localError), latencyMs: Date.now() - start, hint: hintFor(localError, provider) }; }
    }
    if (!isLocal(provider) && !provider.consentSendData) return { ok: false, error: 'تأكيد الإرسال إلى المزوّد الخارجي مطلوب قبل اختبار الاتصال.', code: 'CONSENT_REQUIRED', latencyMs: 0 };
    if (!provider.baseUrl) return { ok: false, error: 'baseUrl غير مضبوط', latencyMs: 0 };
    try {
      var key = await authHeader(provider);
      if (!isLocal(provider) && provider.requiresKey !== false && !key) return { ok: false, error: 'مفتاح API مفقود (يُحفظ في الخزنة المشفّرة، لا في المستودع)', latencyMs: Date.now() - start };
      var res = await ping(provider, key);
      return { ok: true, latencyMs: Date.now() - start, model: res.model || provider.model || null, type: provider.type || 'custom', sample: res };
    } catch (e) { var http = /^HTTP (\d{3})/.exec(e.message || ''); return { ok: false, status: http ? Number(http[1]) : null, error: e.message || String(e), latencyMs: Date.now() - start, hint: hintFor(e, provider) }; }
  }

  async function fetchWithTimeout(url, init, ms) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = null, settled = false;
    function clearTimer() { if (!settled) { settled = true; if (timer) clearTimeout(timer); } }
    if (ctl) { timer = setTimeout(function () { ctl.abort(); }, ms || 15000); init = Object.assign({}, init, { signal: ctl.signal }); }
    try {
      var response = await fetch(url, init);
      if (!ctl) return response;
      ['json', 'text', 'arrayBuffer', 'blob'].forEach(function (method) {
        if (typeof response[method] !== 'function') return;
        var original = response[method].bind(response);
        response[method] = function () { return original().then(function (value) { clearTimer(); return value; }, function (error) { clearTimer(); throw error; }); };
      });
      return response;
    } catch (error) { clearTimer(); throw error; }
  }
  async function ping(provider, key) {
    var type = provider.type || 'openai-compatible'; var base = trimSlash(provider.baseUrl);
    if (type === 'local-webllm') {
      var local = await getWebLLMEngine(provider, provider.onProgress);
      var localPing = await local.engine.chat.completions.create({
        model: local.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false
      });
      if (!localPing || !localPing.choices || !localPing.choices.length) throw new Error('لم يُرجع نموذج WebLLM استجابة اختبار.');
      return { ok: true, model: local.model, receivedReply: true };
    }
    var timeoutMs = provider.timeoutMs || 15000;
    if (type === 'google') {
      var gurl = base + '/v1beta/models/' + encodeURIComponent(provider.model || 'gemini-1.5-flash') + ':generateContent';
      var g = await fetchWithTimeout(gurl, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1, temperature: 0 } }) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g)));
      await safeText(g); return { ok: true };
    }
    if (type === 'anthropic') {
      var a = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: provider.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }) }, timeoutMs);
      if (!a.ok) throw new Error('HTTP ' + a.status + ' ' + (await safeText(a))); await safeText(a); return { ok: true };
    }
    if (type === 'opencode') {
      // Same check the Office app uses: authenticated GET /models (validates the key without
      // spending quota or depending on one specific model such as the retired big-pickle).
      var oc = await fetchWithTimeout(base + '/models', { method: 'GET', headers: providerHeaders(provider, key) }, timeoutMs);
      if (!oc.ok) throw new Error('HTTP ' + oc.status + ' ' + (await safeText(oc)));
      var ocj = await oc.json(); var ocIds = usefulModels(provider, (ocj && Array.isArray(ocj.data) ? ocj.data : []).map(function (m) { return m && m.id; }).filter(Boolean));
      if (!ocIds.length) throw new Error('استجابة غير متوقعة من OpenCode (قائمة النماذج فارغة)');
      return { ok: true, model: provider.model && ocIds.indexOf(provider.model) >= 0 ? provider.model : ocIds[0], receivedReply: false, models: ocIds.length };
    }
    // openai-compatible / local-openai / custom: ALWAYS a real minimal request + verify a real response
    var pingBody = { model: provider.model, messages: [{ role: 'user', content: 'ping' }] }; pingBody[provider.type === 'groq' ? 'max_completion_tokens' : 'max_tokens'] = 16;
    var c = await fetchWithTimeout(base + '/chat/completions', { method: 'POST', headers: providerHeaders(provider, key), body: JSON.stringify(pingBody) }, timeoutMs);
    if (!c.ok) throw new Error('HTTP ' + c.status + ' ' + (await safeText(c)));
    var cj = await c.json(); var okReply = !!(cj && cj.choices && cj.choices.length); if (!okReply) throw new Error('استجابة غير متوقعة من المزوّد (لا choices)');
    return { ok: true, model: provider.model, receivedReply: true };
  }

  /* generate text; NEVER called without user config + (for external) consent. */
  async function generate(provider, req) {
    if (!isLocal(provider) && !provider.consentSendData) { var ce = new Error('إرسال بيانات المشروع إلى مزوّد خارجي يتطلب موافقة صريحة'); ce.code = 'CONSENT_REQUIRED'; throw ce; }
    req = req || {}; provider = normalize(provider); var type = provider.type || 'openai-compatible';
    var messages = [{ role: 'system', content: req.system || '' }, { role: 'user', content: req.prompt || '' }].filter(function (m) { return m.content; });
    var systemText = req.system || '', promptText = req.prompt || '';
    if (!isLocal(provider)) { var UT = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null); if (UT && UT.redactSecrets) { messages = messages.map(function (m) { return { role: m.role, content: UT.redactSecrets(m.content).text }; }); systemText = UT.redactSecrets(systemText).text; promptText = UT.redactSecrets(promptText).text; } }
    if (type === 'local-webllm') {
      var local = await getWebLLMEngine(provider, req.onProgress || provider.onProgress);
      var localResponse = await local.engine.chat.completions.create({
        model: local.model, messages: messages, temperature: req.temperature != null ? req.temperature : 0.2,
        max_tokens: req.maxTokens || 1500, stream: false
      });
      var localText = localResponse && localResponse.choices && localResponse.choices[0] && localResponse.choices[0].message && localResponse.choices[0].message.content;
      if (typeof localText !== 'string' || !localText.trim()) throw new Error('لم يُرجع نموذج WebLLM نصاً.');
      return { text: localText, provider: 'local-webllm', model: local.model, usage: localResponse.usage || null };
    }
    var key = await authHeader(provider); var base = trimSlash(provider.baseUrl);
    var timeoutMs = req.timeoutMs || provider.timeoutMs || 60000;
    if (type === 'local-webllm') {
      var engine = webllmEngine(provider); if (!engine) throw webllmError();
      var wo = await engine.chat.completions.create({ model: provider.model || undefined, messages: messages, temperature: req.temperature != null ? req.temperature : 0.2, max_tokens: req.maxTokens || 1500 });
      var wtxt = wo && wo.choices && wo.choices[0] && wo.choices[0].message && wo.choices[0].message.content;
      return { text: wtxt || '', provider: 'local-webllm', model: (wo && wo.model) || provider.model, usage: (wo && wo.usage) || null };
    }
    if (type === 'anthropic') {
      var res = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: provider.model, max_tokens: req.maxTokens || 1500, system: systemText, messages: [{ role: 'user', content: promptText }] }) }, timeoutMs);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await safeText(res))); var j = await res.json(); return { text: (j.content && j.content[0] && j.content[0].text) || '', provider: 'anthropic', model: provider.model, usage: j.usage || null };
    }
    if (type === 'google') {
      var gModel = provider.model || 'gemini-1.5-flash';
      var googleBody = { contents: [{ parts: [{ text: promptText }] }], generationConfig: { maxOutputTokens: req.maxTokens || 1500, temperature: req.temperature != null ? req.temperature : 0.2 } };
      if (systemText) googleBody.systemInstruction = { parts: [{ text: systemText }] };
      var g = await fetchWithTimeout(base + '/v1beta/models/' + encodeURIComponent(gModel) + ':generateContent', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify(googleBody) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g))); var gj = await g.json(); var txt = gj.candidates && gj.candidates[0] && gj.candidates[0].content && gj.candidates[0].content.parts && gj.candidates[0].content.parts[0] && gj.candidates[0].content.parts[0].text; return { text: txt || '', provider: 'google', model: gModel };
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

  /* A provider that cannot be reached will not be reached with another model either: skip the rest of its models. */
  function isProviderLevelFailure(message) { return /failed to fetch|networkerror|load failed|timeout|timed out|abort|HTTP (401|403|404)|api key|consent|unauthor|forbidden/i.test(String(message || '')); }
  function friendlyError(message) {
    var m = String(message || '');
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'تعذّر الاتصال بالمزوّد (الشبكة أو الحجب)';
    if (/timeout|timed out|abort/i.test(m)) return 'انتهت مهلة الانتظار';
    if (/HTTP 429/.test(m)) return 'تجاوز حد الاستخدام';
    if (/HTTP (401|403)/.test(m)) return 'المفتاح مرفوض أو غير مسموح';
    if (/HTTP 404/.test(m)) return 'النموذج غير متاح';
    if (/HTTP 5\d\d/.test(m)) return 'عطل مؤقت عند المزوّد';
    return m.slice(0, 80);
  }
  /* Round 1 tries every provider's own model; later rounds try that provider's other models. Never stops the app. */
  async function generateResilient(providers, req, opts) {
    opts = opts || {}; var call = opts.call || generate, perProvider = opts.modelsPerProvider || 3, maxAttempts = opts.maxAttempts || 8;
    var queue = [], dead = {}, errors = [], tried = 0;
    var usable = (providers || []).filter(function (p) { return p && p.enabled !== false; });
    var plans = usable.map(function (p) {
      var id = p.id || p.name || p.presetId || p.baseUrl, others = [];
      if (p.type !== 'local-webllm' && Array.isArray(p.models)) others = usefulModels(p, p.models.slice()).filter(function (m) { return m && m !== p.model; }).slice(0, perProvider - 1);
      return { p: p, id: id, models: [p.model].concat(others) };
    });
    for (var round = 0; round < perProvider; round++) plans.forEach(function (pl) { if (pl.models[round] !== undefined || (round === 0)) queue.push({ pl: pl, model: pl.models[round] }); });
    for (var i = 0; i < queue.length && tried < maxAttempts; i++) {
      var q = queue[i]; if (dead[q.pl.id]) continue; tried++;
      var cfg = q.model ? Object.assign({}, q.pl.p, { model: q.model }) : q.pl.p;
      try { var out = await call(cfg, Object.assign({ timeoutMs: opts.timeoutMs || 25000 }, req)); return Object.assign(out, { usedProvider: q.pl.id, usedModel: q.model || out.model, attempts: tried, errors: errors }); }
      catch (e) { var msg = (e && e.message) || String(e); errors.push({ provider: q.pl.id, model: q.model || '', error: msg, friendly: friendlyError(msg) }); if (isProviderLevelFailure(msg)) dead[q.pl.id] = true; }
    }
    throw Object.assign(new Error(errors.length ? 'فشلت كل المحاولات (' + errors.length + ')' : 'لا يوجد مزوّد متاح'), { errors: errors, code: 'ALL_PROVIDERS_FAILED' });
  }

  var webLLMModulePromise = null, webLLMEngine = null, webLLMModel = null, webLLMLoading = null;
  async function getWebLLMModule(provider) {
    // The executable module URL is deployment configuration, never project/import data.
    // A saved provider must not be able to turn model selection into arbitrary script import.
    var url = root.OFFICE_CONFIG && root.OFFICE_CONFIG.webllm && root.OFFICE_CONFIG.webllm.moduleUrl;
    if (!url) throw new Error('رابط مكتبة WebLLM غير مضبوط في OFFICE_CONFIG.webllm.moduleUrl.');
    if (!webLLMModulePromise) {
      webLLMModulePromise = import(url).catch(function (error) { webLLMModulePromise = null; throw new Error('تعذر تحميل مكتبة WebLLM: ' + (error.message || error)); });
    }
    return webLLMModulePromise;
  }
  function webLLMModelList(module) {
    return module && module.prebuiltAppConfig && Array.isArray(module.prebuiltAppConfig.model_list) ? module.prebuiltAppConfig.model_list : [];
  }
  function defaultWebLLMModel(models) {
    var list = (models || []).filter(function (record) { return !!record.model_id; });
    var qwen = list.filter(function (record) { return /qwen/i.test(record.model_id); });
    var pool = qwen.length ? qwen : list.filter(function (record) { return record.low_resource_required; });
    if (!pool.length) pool = list;
    pool.sort(function (a, b) { return Number(a.vram_required_MB || Infinity) - Number(b.vram_required_MB || Infinity); });
    return pool.length ? pool[0].model_id : null;
  }
  async function getWebLLMEngine(provider, onProgress) {
    if (provider.engine && provider.engine.chat && provider.engine.chat.completions) return { engine: provider.engine, model: provider.model || 'test-model' };
    if (typeof navigator === 'undefined' || !navigator.gpu) throw new Error('WebLLM يحتاج متصفحاً يدعم WebGPU وسياق HTTPS. استخدم Chrome أو Edge حديثاً أو اختر local-openai.');
    var module = await getWebLLMModule(provider);
    var model = provider.model || defaultWebLLMModel(webLLMModelList(module));
    if (!model) throw new Error('لم تُرجع مكتبة WebLLM أي نموذج جاهز متوافق.');
    if (webLLMEngine) {
      if (webLLMModel !== model) {
        if (typeof webLLMEngine.unload !== 'function') throw new Error('لا يمكن تحرير نموذج WebLLM الحالي تلقائياً؛ أعد تحميل الصفحة لاختيار نموذج آخر.');
        await webLLMEngine.unload(); webLLMEngine = null; webLLMModel = null;
      } else return { engine: webLLMEngine, model: webLLMModel };
    }
    if (webLLMLoading) {
      var pending = await webLLMLoading;
      if (pending.model === model) return pending;
      if (typeof pending.engine.unload === 'function') await pending.engine.unload();
      webLLMEngine = null; webLLMModel = null;
    }
    webLLMLoading = (async function () {
      if (typeof module.CreateMLCEngine !== 'function') throw new Error('مكتبة WebLLM لا توفر CreateMLCEngine.');
      var engine = await module.CreateMLCEngine(model, {
        initProgressCallback: function (progress) { if (typeof onProgress === 'function') onProgress(progress); }
      });
      webLLMEngine = engine; webLLMModel = model;
      return { engine: engine, model: model };
    }());
    try { return await webLLMLoading; }
    finally { webLLMLoading = null; }
  }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }
  async function safeText(res) { try { return (await res.text()).slice(0, 300); } catch (e) { return ''; } }
  function hintFor(e, provider) {
    var m = e.message || '';
    if (provider.type === 'local-webllm') return 'تأكد من دعم WebGPU في المتصفح، وفتح التطبيق عبر HTTPS، وتوفر ذاكرة GPU كافية. تنزيل النموذج الأول قد يستغرق وقتاً ومساحة كبيرة.';
    var opencode = provider.type === 'opencode';
    if (opencode && /FreeUsageLimit|FreeTier/i.test(m)) return 'OpenCode يقصر النماذج المجانية على تطبيقه أو حدّد استخدامها. استخدم OpenRouter أو Groq.';
    if (opencode && /^HTTP (401|403)/.test(m)) return 'OpenCode رفض المفتاح: استخدم مفتاح Zen من opencode.ai/auth (وليس رمز دخول التطبيق) وتأكد من رصيد/تفعيل الحساب.';
    if (opencode && /^HTTP 404/.test(m)) return 'النموذج غير متاح في Zen. اضغط «تحديث النماذج المتاحة» واختر نموذجاً من القائمة.';
    if (/^HTTP (401|403)/.test(m)) return 'المزوّد رفض الطلب: المفتاح غير صحيح أو صلاحياته ناقصة.';
    if (/^HTTP 402|insufficient[_ ]quota|insufficient[_ ]credit|billing|payment required|credit balance/i.test(m)) return 'الرصيد أو الحصة في حساب المزوّد انتهت: اشحن الرصيد أو فعّل الفوترة أو اختر مزوّداً/نموذجاً مجانياً.';
    if (/^HTTP 429/.test(m)) return 'تم تجاوز الحصة (rate limit). حاول لاحقاً.';
    if (/^HTTP 400/.test(m)) return 'المزوّد رفض صيغة الطلب: غالباً معرّف النموذج خاطئ أو الطلب أطول من المسموح. جرّب نموذجاً آخر من القائمة.';
    if (/^HTTP (408|504)|abort|timed? ?out|timeout/i.test(m)) return 'انتهت مهلة الاتصال بالمزوّد. جرّب نموذجاً أخف أو أعد المحاولة؛ وتأكد من الشبكة إن تكرر ذلك.';
    if (/^HTTP 5\d\d/.test(m)) return 'عطل مؤقت لدى المزوّد (خطأ خادم). أعد المحاولة بعد قليل أو استخدم مزوّداً آخر.';
    if (/fetch|network|ECONN|ENOTFOUND|Failed/i.test(m)) return isLocal(provider) ? 'تأكد أن المزوّد المحلي يعمل على العنوان المحدد.' : 'تعذّر الوصول للمزوّد (شبكة/CSP).';
    if (/^HTTP 404/.test(m)) return 'النموذج غير متاح أو مسار API غير صحيح. حدّث قائمة النماذج من المزوّد وتأكد من كتابة معرّف النموذج كما يعرضه.';
    if (/model.*(decommission|deprecated|not found|does not exist)/i.test(m)) return 'معرّف النموذج قديم أو غير متاح في حسابك؛ اختر نموذجاً نشطاً من قائمة المزوّد.';
    return null;
  }

  return { PROVIDER_TYPES: PROVIDER_TYPES, UNAVAILABLE_PROVIDER_TYPES: UNAVAILABLE_PROVIDER_TYPES, PROVIDER_PRESETS: PROVIDER_PRESETS, EXTERNAL_SERVICES: EXTERNAL_SERVICES, getPreset: getPreset, hintFor: hintFor, keyUrlFor: keyUrlFor, providerId: providerId, normalize: normalize, isLocal: isLocal, disclosure: disclosure, testConnection: testConnection, listModels: listModels, generate: generate, generateWithFallback: generateWithFallback, generateResilient: generateResilient, friendlyError: friendlyError, usefulModels: usefulModels, setKey: setKey, hasKey: hasKey, clearKey: clearKey, keyName: keyName };
}));
