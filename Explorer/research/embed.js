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
    var t = String(tok == null ? '' : tok);
    if (t.length <= 3) return t;
    var original = t;
    t = t.replace(/^(ال|وال|بال|كال|فال|لل)/, '');
    t = t.replace(/^(و|ف|ب|ك|ل)/, '');
    t = t.replace(/(ون|ين|ات|ان|ة|ه|ها|هم|كم|نا|ي)$/, '');
    return t.length >= 2 ? t : original;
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

  /* Provider registry. Methods use closure state (not `this`) so they keep
     working when passed around detached (e.g. embedBatch calls). */
  function createEmbedder(provider) {
    provider = provider || { type: 'builtin' };
    var type = provider.type || 'builtin';
    var api = {
      type: type,
      dim: provider.dim || DIM,
      /* HONEST label: builtin = deterministic LEXICAL feature-hashing, NOT neural. Provider-backed != proven neural. */
      neural: false,                                   // never claim neural unless verified; builtin is lexical
      kind: type === 'builtin' ? 'lexical-feature-hashing' : (type === 'local-endpoint' ? 'local-endpoint-provider' : 'remote-provider'),
      name: provider.name || (type === 'builtin' ? 'mufassir-builtin-lexical' : (provider.model || type)),
      version: provider.version || '1',
      async embed(text) {
        if (type === 'builtin') return builtinEmbed(text, provider.dim || DIM);
        if (type === 'remote' && !provider.consent) throw new Error('إرسال مقتطفات لمزوّد خارجي يتطلب موافقة صريحة');
        if (type === 'remote' || type === 'local-endpoint') {
          var vec = await remoteEmbed(provider, text);
          if (vec && vec.length) { api.dim = vec.length; }
          return vec;
        }
        return builtinEmbed(text, provider.dim || DIM);
      },
      async embedBatch(texts) {
        texts = texts || [];
        if (type === 'builtin') return texts.map(function (t) { return builtinEmbed(t, provider.dim || DIM); });
        if (type === 'remote' && !provider.consent) throw new Error('إرسال مقتطفات لمزوّد خارجي يتطلب موافقة صريحة');
        // Ollama's /api/embeddings accepts one prompt; other OpenAI-compatible APIs accept an array.
        if (provider.flavor !== 'ollama' && texts.length > 1) {
          var batch = await remoteEmbedBatch(provider, texts);
          if (batch && batch.length === texts.length) { if (batch[0] && batch[0].length) api.dim = batch[0].length; return batch; }
        }
        var out = []; for (var i = 0; i < texts.length; i++) out.push(await api.embed(texts[i])); return out;
      }
    };
    return api;
  }

  async function remoteEmbed(provider, input) {
    var url = provider.url; if (!url) throw new Error('رابط المزوّد غير مضبوط');
    var headers = { 'Content-Type': 'application/json' }; if (provider.apiKey) headers['Authorization'] = 'Bearer ' + provider.apiKey;
    var body = provider.flavor === 'ollama' ? { model: provider.model || 'nomic-embed-text', prompt: input } : { model: provider.model, input: input };
    var res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('provider HTTP ' + res.status);
    var j = await res.json();
    var vec = j.embedding || (j.data && j.data[0] && j.data[0].embedding) || null;
    if (!vec) throw new Error('استجابة embedding غير متوقعة');
    return vec;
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
