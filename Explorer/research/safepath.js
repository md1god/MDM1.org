/* المفسّر — Safe path handling (shared, no DOM, no fs).
   Blocks path traversal, absolute paths, drive letters, UNC, NUL,
   encoded traversal, Windows reserved names. Pure UMD (browser + Node). */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirSafePath = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  var CONTROL = /[\u0000-\u001f\u007f]/;

  function fail(msg, code) { var e = new Error(msg); e.code = code || 'PATH_INVALID'; throw e; }

  function safeDecode(s) {
    var cur = String(s);
    for (var i = 0; i < 3; i++) {
      var dec;
      try { dec = decodeURIComponent(cur); } catch (e) { return cur; }
      if (dec === cur) return cur;
      cur = dec;
    }
    return cur;
  }

  /* Normalize a relative path inside a granted root. Returns 'a/b/c' form.
     Throws on any attempt to escape or on absolute/UNC/drive input. */
  function cleanRelativePath(input) {
    if (typeof input !== 'string') fail('المسار غير صالح', 'PATH_INVALID');
    if (input.length === 0) return '';
    if (input.length > 4096) fail('المسار طويل جداً', 'PATH_TOO_LONG');
    if (input.indexOf('\u0000') !== -1) fail('NUL في المسار ممنوع', 'PATH_NUL');     // NUL first
    if (CONTROL.test(input.replace(/\u0000/g, ''))) fail('محارف تحكم في المسار ممنوعة', 'PATH_CONTROL');

    var raw = input.replace(/\\/g, '/');           // normalize separators
    raw = safeDecode(raw).replace(/\\/g, '/');      // reveal encoded .. + separators
    if (raw.indexOf('\u0000') !== -1) fail('NUL في المسار ممنوع', 'PATH_NUL');
    // Re-check after decoding: %0a / %7f / %00 must not slip through the first pass.
    if (CONTROL.test(raw.replace(/\u0000/g, ''))) fail('محارف تحكم في المسار ممنوعة', 'PATH_CONTROL');
    if (raw.indexOf('//') === 0) fail('UNC ممنوع', 'PATH_UNC');
    if (/^[a-zA-Z]:(\/|$)/.test(raw)) fail('أحرف الأقراص ممنوعة', 'PATH_DRIVE');

    // reject UNC + absolute + drive (before stripping anything); UNC before leading slash
    if (raw.indexOf('//') === 0 || input.replace(/\\/g, '/').indexOf('//') === 0) fail('UNC ممنوع', 'PATH_UNC');
    if (raw.charAt(0) === '/') fail('المسارات المطلقة ممنوعة', 'PATH_ABSOLUTE');
    if (/^[a-zA-Z]:(\/|$)/.test(raw)) fail('أحرف الأقراص ممنوعة', 'PATH_DRIVE');
    if (/^[a-zA-Z]:[^/]/.test(raw)) fail('أحرف الأقراص ممنوعة', 'PATH_DRIVE');

    var segments = raw.split('/');
    var out = [];
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (seg === '' || seg === '.') continue;
      if (seg === '..') fail('تجاوز المسار (..) ممنوع', 'PATH_TRAVERSAL');
      // Windows trailing dot/space + reserved names + alternate data streams
      if (/[. ]$/.test(seg)) fail('اسم مقطع غير آمن', 'PATH_WIN_UNSAFE');
      if (seg.indexOf(':') !== -1) fail('تدفقات NTFS البديلة (:) ممنوعة', 'PATH_WIN_UNSAFE');
      if (WIN_RESERVED.test(seg)) fail('اسم محجوز في Windows', 'PATH_WIN_RESERVED');
      if (seg.indexOf('\u0000') !== -1) fail('NUL في المسار ممنوع', 'PATH_NUL');
      out.push(seg);
    }
    return out.join('/');
  }

  /* Build a safe target absolute path inside rootAbs (no fs access here).
     rootAbs must already be an absolute, real path. */
  function joinInside(rootAbs, relInput, opts) {
    opts = opts || {};
    var sep = opts.sep || '/';
    var rootNorm = normalizeAbs(rootAbs, sep);
    var rel = cleanRelativePath(relInput);
    if (!rel) {
      if (!isInside(rootNorm, rootNorm, sep)) fail('المسار خارج المجلد المصرّح', 'PATH_ESCAPE');
      return rootNorm;
    }
    // Avoid producing '//a' when the root is the filesystem root '/'.
    var base = rootNorm.length && rootNorm.charAt(rootNorm.length - 1) === sep ? rootNorm : rootNorm + sep;
    var target = base + rel.split('/').join(sep);
    if (!isInside(rootNorm, target, sep)) fail('المسار خارج المجلد المصرّح', 'PATH_ESCAPE');
    return target;
  }

  function normalizeAbs(p, sep) {
    sep = sep || '/';
    var s = String(p).replace(/[\\/]+/g, sep);
    var driveRoot = /^[A-Za-z]:\\$/.test(s) && sep === '\\';
    while (!driveRoot && s.length > sep.length && s.charAt(s.length - 1) === sep) s = s.slice(0, -sep.length);
    return s;
  }

  /* Is `target` equal to root or inside it? Both must be normalized absolute. */
  function isInside(rootNorm, targetNorm, sep, caseInsensitive) {
    sep = sep || '/';
    var r = rootNorm, t = targetNorm;
    if (caseInsensitive) { r = r.toLowerCase(); t = t.toLowerCase(); }
    if (t === r) return true;
    var prefix = r.length && r.charAt(r.length - 1) === sep ? r : r + sep;
    return t.indexOf(prefix) === 0;
  }

  return { cleanRelativePath: cleanRelativePath, joinInside: joinInside, isInside: isInside, normalizeAbs: normalizeAbs, safeDecode: safeDecode };
}));
