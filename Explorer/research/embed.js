/* المفسّر — embeddings. LOCAL-FIRST.
   Builtin provider = deterministic, offline, NO model download, NOT a neural model:
   Arabic-aware normalized hashed bag-of-words + char n-grams + L2 norm (lexical-semantic).
   Honest label: semantic search quality depends on the configured embedder; builtin is lexical.
   Optional providers: local endpoint (Ollama/LM Studio on 127.0.0.1) or remote API (explicit consent; sends snippets). */
(function (root, factory) {
  'use strict';
  var util = root.MufassirUtil || (typeof require === 'function' ? require('./util.js') : null);
  var api = factory(util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirEmbed = api;
}(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';
  util = util || {};

  var DIM = 512;

  function fnv1a(str, seed) { var h = (seed == null ? 0x811c9dc5 : seed) >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return h >>> 0; }

  function ngrams(s, n) { var out = []; s = s.replace(/\s+/g, '_'); for (var i = 0; i + n <= s.length; i++) out.push(s.slice(i, i + n)); return out; }

  /* Arabic light-stemming for matching (copy only; original untouched).
     Never stem very short tokens: removing a prefix/suffix from 2-3 letters
     destroys the word instead of normalising it. */
  function lightStem(tok) {
    var t = String(tok || '');
    if (t === 'الله' || t === 'والله') return t === 'والله' ? 'الله' : t;
    if (t.length < 4) return t;
    var candidate = t.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
    if (candidate.length >= 3) t = candidate;
    candidate = t.replace(/^(و|ف|ب|ك|ل)/, '');
    if (candidate.length >= 3) t = candidate;
    candidate = t.replace(/(ون|ين|ات|ان|ة|ه|ها|هم|كم|نا|ي)$/, '');
    if (candidate.length >= 3) t = candidate;
    return t || tok;
  }

  function builtinEmbed(text, dim) {
    dim = dim || DIM; var vec = new Array(dim).fill(0);
    var norm = util.normalizeForSearch ? util.normalizeForSearch(text) : String(text || '').toLowerCase();
    if (!norm) return vec;
    var tokens = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    function add(feature, weight) { var h1 = fnv1a(feature); var h2 = fnv1a(feature, 0x9e3779b9); var idx = h1 % dim; var sign = (h2 & 1) ? 1 : -1; vec[idx] += sign * weight; }
    tokens.forEach(function (t) { add('w:' + t, 1); var st = lightStem(t); if (st !== t) add('w:' + st, 0.6); add('s:' + st, 0.5); });
    // char trigrams for robustness to morphology + short Arabic words
    tokens.forEach(function (t) { ngrams(t, 3).forEach(function (g) { add('c:' + g, 0.25); }); });
    // l2 normalize
    var sum = 0; for (var i = 0; i < dim; i++) sum += vec[i] * vec[i]; var n = Math.sqrt(sum) || 1; for (var j = 0; j < dim; j++) vec[j] /= n;
    return vec;
  }

  function cosine(a, b) { if (!a || !b || a.length !== b.length) return 0; var dot = 0, na = 0, nb = 0; for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1); }

  function isLoopbackEndpoint(value) {
    try {
      var url = new URL(String(value || ''));
      var host = String(url.hostname || '').toLowerCase();
      if (host.charAt(0) === '[' && host.charAt(host.length - 1) === ']') host = host.slice(1, -1);
      return (url.protocol === 'http:' || url.protocol === 'https:') &&
        (host === 'localhost' || host === '127.0.0.1' || host === '::1');
    } catch (error) { return false; }
  }

  function assertProviderAllowed(provider, type) {
    if (type === 'remote' && !provider.consent) {
      throw new Error('إرسال مقتطفات لمزوّد خارجي يتطلب موافقة صريحة');
    }
    if (type === 'local-endpoint' && !isLoopbackEndpoint(provider.url)) {
      throw new Error('عنوان local-endpoint يجب أن يكون على loopback (localhost أو 127.0.0.1 أو ::1)؛ استخدم remote مع موافقة صريحة للعناوين الخارجية.');
    }
  }

  /* Provider registry. */
  function createEmbedder(provider) {
    provider = provider || { type: 'builtin' };
    var type = provider.type || 'builtin';
    // Unknown remote dimensions stay unknown until the provider returns its first vector.
    var currentDim = Number(provider.dim) > 0 ? Number(provider.dim) : (type === 'builtin' ? DIM : null);
    return {
      type: type,
      get dim() { return currentDim; },
      /* HONEST label: builtin = deterministic LEXICAL feature-hashing, NOT neural. Provider-backed != proven neural. */
      neural: false,                                   // never claim neural unless verified; builtin is lexical
      kind: type === 'builtin' ? 'lexical-feature-hashing' : (type === 'local-endpoint' ? 'local-endpoint-provider' : 'remote-provider'),
      name: provider.name || (type === 'builtin' ? 'mufassir-builtin-lexical' : (provider.model || type)),
      version: provider.version || '1',
      async embed(text) {
        if (type === 'builtin') return builtinEmbed(text, currentDim);
        if (type === 'local-endpoint' || type === 'remote') { assertProviderAllowed(provider, type); var one = await remoteEmbed(provider, [String(text || '')]); currentDim = one[0].length; return one[0]; }
        return builtinEmbed(text, currentDim);
      },
      async embedBatch(texts) {
        texts = Array.isArray(texts) ? texts : [];
        if (type === 'builtin') return texts.map(function (t) { return builtinEmbed(t, currentDim); });
        if (type === 'local-endpoint' || type === 'remote') assertProviderAllowed(provider, type);
        var vectors = await remoteEmbed(provider, texts.map(function (t) { return String(t || ''); }));
        if (vectors.length) currentDim = vectors[0].length;
        return vectors;
      }
    };
    return api;
  }

  async function remoteEmbed(provider, texts) {
    var url = provider.url; if (!url) throw new Error('رابط المزوّد غير مضبوط');
    if (provider.flavor === 'ollama' && /\/api\/embeddings$/.test(url)) url = url.replace(/\/api\/embeddings$/, '/api/embed');
    texts = Array.isArray(texts) ? texts : [String(texts || '')];
    if (!texts.length) return [];
    var headers = { 'Content-Type': 'application/json' }; if (provider.apiKey) headers.Authorization = 'Bearer ' + provider.apiKey;
    var body = { model: provider.model || (provider.flavor === 'ollama' ? 'nomic-embed-text' : undefined), input: texts };
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null, timeoutMs = Number(provider.timeoutMs) > 0 ? Number(provider.timeoutMs) : 30000;
    if (controller) timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    var res, j;
    try {
      res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body), signal: controller ? controller.signal : undefined });
      if (!res.ok) throw new Error('provider HTTP ' + res.status);
      j = await res.json();
    } catch (error) {
      if (controller && controller.signal.aborted) throw new Error('انتهت مهلة طلب embedding بعد ' + timeoutMs + 'ms');
      throw error;
    } finally { if (timer) clearTimeout(timer); }
    var vectors = Array.isArray(j.embeddings) ? j.embeddings :
      (Array.isArray(j.data) ? j.data.map(function (x) { return x && x.embedding; }) :
        (Array.isArray(j.embedding) && Array.isArray(j.embedding[0]) ? j.embedding : (j.embedding ? [j.embedding] : [])));
    if (!vectors.length || vectors.some(function (v) { return !Array.isArray(v) || !v.length || v.some(function (n) { return !Number.isFinite(Number(n)); }); })) throw new Error('استجابة embedding غير متوقعة');
    if (vectors.length !== texts.length) throw new Error('عدد متجهات embedding لا يطابق عدد النصوص');
    var dim = vectors[0].length;
    if (vectors.some(function (v) { return v.length !== dim; })) throw new Error('أبعاد متجهات embedding غير متطابقة');
    return vectors;
  }

  async function remoteEmbedBatch(provider, texts) {
    var url = provider.url; if (!url) throw new Error('رابط المزوّد غير مضبوط');
    var headers = { 'Content-Type': 'application/json' }; if (provider.apiKey) headers['Authorization'] = 'Bearer ' + provider.apiKey;
    var res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify({ model: provider.model, input: texts }) });
    if (!res.ok) throw new Error('provider HTTP ' + res.status);
    var j = await res.json();
    var rows = (j.data || j.embeddings || []).map(function (x) { return x && (x.embedding || x); }).filter(function (x) { return Array.isArray(x); });
    if (rows.length !== texts.length) throw new Error('استجابة embedding جماعية غير متوقعة');
    return rows;
  }

  return { createEmbedder: createEmbedder, builtinEmbed: builtinEmbed, cosine: cosine, DIM: DIM, lightStem: lightStem };
}));
