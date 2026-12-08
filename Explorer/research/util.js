/* المفسّر — shared utilities (UMD, browser + Node). */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirUtil = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    (typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : { getRandomValues: function (a) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); return a; } }).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = [].slice.call(b).map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function now() { return new Date().toISOString(); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Arabic + general text normalization for SEARCH ONLY (original preserved). */
  function normalizeForSearch(text) {
    var s = String(text == null ? '' : text);
    s = s.normalize ? s.normalize('NFC') : s;
    // strip Quranic marks, harakat, tatweel, superscript alef for matching copy
    s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\uFEFF]/g, '');
    s = s.replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, '\u0627'); // alef variants -> alef
    s = s.replace(/[\u0649\u06CC]/g, '\u064A'); // alef maqsura / farsi yeh -> yeh
    s = s.replace(/[\u06A9]/g, '\u0643'); // farsi kaf -> arabic kaf
    s = s.replace(/[\u0624]/g, '\u0648'); // waw hamza -> waw
    s = s.replace(/[\u0626]/g, '\u064A'); // yeh hamza -> yeh
    s = s.replace(/[\u0629]/g, '\u0647'); // teh marbuta -> heh
    s = s.toLowerCase();
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  function tokenize(text) {
    var n = normalizeForSearch(text);
    if (!n) return [];
    return n.split(/[^\p{L}\p{N}]+/u).filter(function (t) { return t.length > 0; });
  }

  /* Cheap async yield to keep UI responsive on large inputs. */
  function yieldToUI() { return new Promise(function (r) { setTimeout(r, 0); }); }

  function chunked(items, size) {
    if (!Array.isArray(items) || !items.length) return [];
    size = Math.max(1, Math.floor(size) || 1);                 // never loop forever on 0/NaN
    var out = []; for (var i = 0; i < items.length; i += size) out.push(items.slice(i, i + size)); return out;
  }

  /* String.fromCharCode.apply over a huge array overflows the stack; build in chunks. */
  function bytesToBinaryString(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray ? bytes.subarray(i, i + 0x8000) : Array.prototype.slice.call(bytes, i, i + 0x8000));
    return out;
  }

  async function sha256Hex(text) {
    var data = typeof text === 'string' ? new TextEncoder().encode(text) : text;
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      var buf = await crypto.subtle.digest('SHA-256', data);
      return [].slice.call(new Uint8Array(buf)).map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
    }
    // FNV-1a fallback (non-crypto): hash bytes incrementally without a giant Latin-1 string.
    return fnv1aBytes(data);
  }

  function fnv1aBytes(value) {
    var bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    var h = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }


  /* Secret guard: masks API keys / passwords so they are never stored in the knowledge base or sent to an external provider. */
  var SECRET_PATTERNS = [
    /sk-or-v1-[A-Za-z0-9]{16,}/g, /oc_sk_[A-Za-z0-9_\-]{12,}/g, /gsk_[A-Za-z0-9]{16,}/g, /sk-ant-[A-Za-z0-9_\-]{16,}/g,
    /sk-[A-Za-z0-9_\-]{24,}/g, /AIza[0-9A-Za-z_\-]{30,}/g, /gh[pousr]_[A-Za-z0-9]{30,}/g, /github_pat_[A-Za-z0-9_]{30,}/g,
    /tvly-[A-Za-z0-9\-]{12,}/g, /eyJ[A-Za-z0-9_\-]{10,120}\.[A-Za-z0-9_\-]{10,2000}\.[A-Za-z0-9_\-]{10,700}/g, /* bounded: unbounded runs made repeated 'eyJ' quadratic */
    /(Bearer\s+)[A-Za-z0-9._\-]{20,}/gi,
    /((?:password|passwd|pwd|secret|api[_\s-]?key|token|كلمة\s*(?:ال)?سر|كلمة\s*المرور)[\w؀-ۿ]{0,20}\s*[:=\-]+\s*)\S{4,}/gi,
    /\b(?=[A-Za-z0-9_\-]*[A-Za-z])(?=[A-Za-z0-9_\-]*\d)[A-Za-z0-9_\-]{36,}\b/g
  ];
  function redactSecrets(text) {
    var out = String(text == null ? '' : text), count = 0;
    SECRET_PATTERNS.forEach(function (re) { out = out.replace(re, function (m, prefix) { count++; return (typeof prefix === 'string' && prefix.length < m.length ? prefix : '') + '[سرّ محجوب]'; }); });
    return { text: out, count: count };
  }

  return { redactSecrets: redactSecrets, uuid: uuid, now: now, esc: esc, normalizeForSearch: normalizeForSearch, tokenize: tokenize, yieldToUI: yieldToUI, chunked: chunked, sha256Hex: sha256Hex, fnv1aBytes: fnv1aBytes };
}));
