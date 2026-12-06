/* المفسّر — flexible multi-provider AI. Not locked to one model.
   Per-project + per-agent model. Local model support. External providers when configured.
   testConnection BEFORE use; reason on failure; fallback chain; no unnecessary calls; secrets in vault. */
(function (root, factory) {
  'use strict';
  var Secrets = root.MufassirSecrets || (typeof require === 'function' ? require('./secrets.js') : null);
  var api = factory(Secrets);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirProviders = api;
}(typeof self !== 'undefined' ? self : this, function (Secrets) {
  'use strict';

  var PROVIDER_TYPES = ['openai-compatible', 'anthropic', 'google', 'local-openai', 'local-webllm', 'custom'];
  var LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)$/i;

  function keyName(providerId) { return 'providerKey:' + providerId; }

  function isLocal(provider) {
    if (provider.type === 'local-openai' || provider.type === 'local-webllm') return true;
    try { var u = new URL(provider.baseUrl); return LOCAL_HOSTS.test(u.hostname); } catch (e) { return false; }
  }

  /* What exactly would be sent if used? Surfaced to the user before external calls. */
  function disclosure(provider) {
    var local = isLocal(provider);
    return {
      local: local,
      destination: local ? ('local ' + provider.baseUrl) : provider.baseUrl,
      sendsSnippets: true,
      note: local
        ? 'نموذج محلي: لا يُرسل شيء خارج جهازك.'
        : 'مزوّد خارجي: سيُرسل إليه نص السؤال ومقتطفات من المصادر المفهرسة (والمفتاح بترويسة Authorization). لا يُرفع المشروع كاملاً. يُطلب تأكيدك قبل الإرسال. المعالجة والفهرسة تبقى محلية.'
    };
  }

  async function setKey(providerId, value, opts) { return Secrets.setSecret(keyName(providerId), value, opts || {}); }
  async function hasKey(providerId) { return Secrets.hasSecret(keyName(providerId)); }
  async function clearKey(providerId) { return Secrets.removeSecret(keyName(providerId)); }
  async function authHeader(provider) { if (provider.apiKey) return provider.apiKey; return Secrets.getSecret(keyName(provider.id)); }

  /* test connection BEFORE adopting; returns {ok, error, latencyMs, model, type}. */
  async function testConnection(provider) {
    var start = Date.now(); provider = provider || {};
    if (!provider.baseUrl && provider.type !== 'local-webllm') return { ok: false, error: 'baseUrl غير مضبوط', latencyMs: 0 };
    try {
      var key = await authHeader(provider);
      if (!isLocal(provider) && provider.requiresKey !== false && !key) return { ok: false, error: 'مفتاح API مفقود (يُحفظ في الخزنة المشفّرة، لا في المستودع)', latencyMs: Date.now() - start };
      var res = await ping(provider, key);
      return { ok: true, latencyMs: Date.now() - start, model: provider.model || null, type: provider.type || 'custom', sample: res };
    } catch (e) { return { ok: false, error: e.message || String(e), latencyMs: Date.now() - start, hint: hintFor(e, provider) }; }
  }

  async function fetchWithTimeout(url, init, ms) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = ctl ? setTimeout(function () { ctl.abort(); }, ms || 15000) : null;
    function done() { if (to) { clearTimeout(to); to = null; } }
    if (ctl) init = Object.assign({}, init, { signal: ctl.signal });
    var res;
    try { res = await fetch(url, init); } catch (e) { done(); throw e; }
    // Keep the timeout alive until the body has been fully read (headers alone are not a response).
    if (res && typeof res.text === 'function') {
      var text0 = res.text.bind(res), json0 = typeof res.json === 'function' ? res.json.bind(res) : null;
      res.text = function () { return text0().then(function (t) { done(); return t; }, function (e) { done(); throw e; }); };
      if (json0) res.json = function () { return json0().then(function (j) { done(); return j; }, function (e) { done(); throw e; }); };
    } else { done(); }
    return res;
  }

  /* WebLLM runs fully in the browser; providers.js can only use it when an engine is injected/loaded. */
  function webllmEngine(provider) {
    if (provider && provider.engine && provider.engine.chat && provider.engine.chat.completions) return provider.engine;
    var g = (typeof globalThis !== 'undefined') ? globalThis : (typeof self !== 'undefined' ? self : null);
    var candidate = g && (g.MufassirWebLLM || g.webllm);
    return (candidate && candidate.chat && candidate.chat.completions) ? candidate : null;
  }
  function webllmError() { var e = new Error('محرك WebLLM غير محمّل في هذه الصفحة؛ حمّل وحدة @mlc-ai/web-llm أو استخدم مزوّداً محلياً عبر HTTP.'); e.code = 'WEBLLM_NOT_LOADED'; return e; }

  async function ping(provider, key) {
    var type = provider.type || 'openai-compatible'; var base = trimSlash(provider.baseUrl);
    if (type === 'local-webllm') { if (webllmEngine(provider)) return { note: 'WebLLM محلي في المتصفح؛ المحرك محمّل' }; throw webllmError(); }
    var timeoutMs = provider.timeoutMs || 15000;
    if (type === 'google') {
      var gurl = base + '/v1beta/models/' + encodeURIComponent(provider.model || 'gemini-1.5-flash') + ':generateContent';
      var g = await fetchWithTimeout(gurl, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1 } }) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g))); return { ok: true };
    }
    if (type === 'anthropic') {
      var a = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: provider.model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }) }, timeoutMs);
      if (!a.ok) throw new Error('HTTP ' + a.status + ' ' + (await safeText(a))); return { ok: true };
    }
    // openai-compatible / local-openai / custom: ALWAYS a real minimal request + verify a real response
    var c = await fetchWithTimeout(base + '/chat/completions', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'Authorization': 'Bearer ' + key } : {}), body: JSON.stringify({ model: provider.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }) }, timeoutMs);
    if (!c.ok) throw new Error('HTTP ' + c.status + ' ' + (await safeText(c)));
    var cj = await c.json(); var okReply = !!(cj && cj.choices && cj.choices.length); if (!okReply) throw new Error('استجابة غير متوقعة من المزوّد (لا choices)');
    return { ok: true, model: provider.model, receivedReply: true };
  }

  /* generate text; NEVER called without user config + (for external) consent. */
  async function generate(provider, req) {
    if (!isLocal(provider) && !provider.consentSendData && !(req && req.allowExternal)) { var ce = new Error('إرسال بيانات المشروع إلى مزوّد خارجي يتطلب موافقة صريحة'); ce.code = 'CONSENT_REQUIRED'; throw ce; }
    req = req || {}; var key = await authHeader(provider); var base = trimSlash(provider.baseUrl); var type = provider.type || 'openai-compatible';
    var messages = [{ role: 'system', content: req.system || '' }, { role: 'user', content: req.prompt || '' }].filter(function (m) { return m.content; });
    var timeoutMs = req.timeoutMs || provider.timeoutMs || 60000;
    if (type === 'local-webllm') {
      var engine = webllmEngine(provider); if (!engine) throw webllmError();
      var wo = await engine.chat.completions.create({ model: provider.model || undefined, messages: messages, temperature: req.temperature != null ? req.temperature : 0.2, max_tokens: req.maxTokens || 1500 });
      var wtxt = wo && wo.choices && wo.choices[0] && wo.choices[0].message && wo.choices[0].message.content;
      return { text: wtxt || '', provider: 'local-webllm', model: (wo && wo.model) || provider.model, usage: (wo && wo.usage) || null };
    }
    if (type === 'anthropic') {
      var res = await fetchWithTimeout(base + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key || '', 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: provider.model, max_tokens: req.maxTokens || 1500, system: req.system || '', messages: [{ role: 'user', content: req.prompt || '' }] }) }, timeoutMs);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await safeText(res))); var j = await res.json(); return { text: (j.content && j.content[0] && j.content[0].text) || '', provider: 'anthropic', model: provider.model, usage: j.usage || null };
    }
    if (type === 'google') {
      var gModel = provider.model || 'gemini-1.5-flash';
      var gBody = { contents: [{ parts: [{ text: req.prompt || '' }] }], generationConfig: { maxOutputTokens: req.maxTokens || 1500, temperature: req.temperature != null ? req.temperature : 0.2 } };
      if (req.system) gBody.systemInstruction = { parts: [{ text: req.system }] };
      var g = await fetchWithTimeout(base + '/v1beta/models/' + encodeURIComponent(gModel) + ':generateContent', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'x-goog-api-key': key } : {}), body: JSON.stringify(gBody) }, timeoutMs);
      if (!g.ok) throw new Error('HTTP ' + g.status + ' ' + (await safeText(g))); var gj = await g.json(); var txt = gj.candidates && gj.candidates[0] && gj.candidates[0].content && gj.candidates[0].content.parts && gj.candidates[0].content.parts[0] && gj.candidates[0].content.parts[0].text; return { text: txt || '', provider: 'google', model: gModel };
    }
    var r = await fetchWithTimeout(base + '/chat/completions', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'Authorization': 'Bearer ' + key } : {}), body: JSON.stringify({ model: provider.model, messages: messages, temperature: req.temperature != null ? req.temperature : 0.2, max_tokens: req.maxTokens || 1500 }) }, timeoutMs);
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
    if (e.code === 'WEBLLM_NOT_LOADED' || /WebLLM/.test(m)) return 'حمّل وحدة WebLLM (@mlc-ai/web-llm) أولاً، أو استخدم مزوّداً محلياً عبر HTTP.';
    if (/401|403/.test(m)) return 'مفتاح API غير صحيح أو صلاحيات ناقصة.';
    if (/429/.test(m)) return 'تم تجاوز الحصة (rate limit).';
    if (/fetch|network|ECONN|ENOTFOUND|Failed/i.test(m)) return isLocal(provider) ? 'تأكد أن المزوّد المحلي يعمل على العنوان المحدد.' : 'تعذّر الوصول للمزوّد (شبكة/CSP).';
    if (/404/.test(m)) return 'النموذج أو المسار غير موجود.';
    return null;
  }

  return { PROVIDER_TYPES: PROVIDER_TYPES, isLocal: isLocal, disclosure: disclosure, testConnection: testConnection, generate: generate, generateWithFallback: generateWithFallback, setKey: setKey, hasKey: hasKey, clearKey: clearKey, keyName: keyName };
}));
