/* المفسّر — safe local file access.
   Two backends with one ScopedFS API:
     1) HandleFS  — browser File System Access API (showDirectoryPicker), permission-aware.
     2) BridgeFS  — secure local Node bridge (127.0.0.1) with real symlink + traversal checks.
   Nothing outside a granted root is readable or writable. Destructive ops require confirmation.
   Every important operation is recorded in an operation log. */
(function (root, factory) {
  'use strict';
  var safepath = root.MufassirSafePath || (typeof require === 'function' ? require('./safepath.js') : null);
  var api = factory(safepath);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirFS = api;
}(typeof self !== 'undefined' ? self : this, function (safepath) {
  'use strict';

  var SKIP_DIRS = { '.git': 1, 'node_modules': 1, '.mufassir': 1, '.DS_Store': 1, '$RECYCLE.BIN': 1, 'System Volume Information': 1 };
  /* Read cap for the File System Access backend, mirroring the bridge server
     MAX_READ and the KB indexing cap: refuse to load a huge file whole. */
  var MAX_READ_BYTES = 64 * 1024 * 1024;
  var LOG_NAME = '.mufassir/operations.log';

  function op(log, kind, detail) {
    var entry = { t: new Date().toISOString(), kind: kind, detail: sanitizeLog(detail) };
    log.push(entry);
    if (log.length > 1000) log.shift();
    return entry;
  }
  /* Never log file contents or secrets. */
  function sanitizeLog(detail) {
    if (!detail) return {};
    var out = {};
    Object.keys(detail).forEach(function (k) { if (k === 'content' || k === 'text' || k === 'data' || k === 'token') return; out[k] = detail[k]; });
    return out;
  }

  /* ---------------- ScopedFS base ---------------- */
  function ScopedFS() { this.log = []; this.readonly = false; }
  ScopedFS.prototype.operations = function () { return this.log.slice(); };
  ScopedFS.prototype._safe = function (rel) { return safepath.cleanRelativePath(rel || ''); };

  /* ---------------- HandleFS (browser File System Access API) ---------------- */
  function HandleFS(dirHandle, options) {
    ScopedFS.call(this);
    this.handle = dirHandle;                 // FileSystemDirectoryHandle (granted root)
    this.name = dirHandle && dirHandle.name ? dirHandle.name : 'root';
    this.readonly = !!(options && options.readonly);
  }
  HandleFS.prototype = Object.create(ScopedFS.prototype);

  HandleFS.supported = function () { return typeof window !== 'undefined' && 'showDirectoryPicker' in window; };

  HandleFS.pick = function (options) {
    options = options || {};
    if (!HandleFS.supported()) return Promise.reject(Object.assign(new Error('File System Access API غير متاح في هذا المتصفح. استخدم الجسر المحلي أو رفع الملفات.'), { code: 'FS_UNSUPPORTED' }));
    return window.showDirectoryPicker({ mode: options.mode || 'readwrite', id: 'mufassir', startIn: options.startIn || 'documents' }).then(function (h) { return new HandleFS(h, options); });
  };

  HandleFS.prototype.ensurePermission = function (mode) {
    var h = this.handle; var want = mode || (this.readonly ? 'read' : 'readwrite');
    if (!h || typeof h.queryPermission !== 'function') return Promise.resolve(true);
    return h.queryPermission({ mode: want }).then(function (state) {
      if (state === 'granted') return true;
      if (typeof h.requestPermission !== 'function') return false;
      return h.requestPermission({ mode: want }).then(function (s) { return s === 'granted'; });
    }).catch(function () { return false; });
  };

  HandleFS.prototype._dir = function (rel, create) {
    var parts = this._safe(rel).split('/').filter(Boolean);
    var node = this.handle;
    var chain = Promise.resolve(node);
    parts.forEach(function (p) { chain = chain.then(function (d) { return d.getDirectoryHandle(p, { create: !!create }); }); });
    return chain;
  };

  HandleFS.prototype.list = function (rel) {
    var self = this;
    return this.ensurePermission('read').then(function (ok) { if (!ok) throw denied(); return self._dir(rel, false); }).then(function (dir) {
      var out = [];
      var iter = dir.values ? dir.values() : asyncEntries(dir);
      return (async function () {
        for await (var e of iter) { if (SKIP_DIRS[e.name]) continue; out.push({ name: e.name, kind: e.kind, path: joinRel(rel, e.name) }); }
        op(self.log, 'list', { path: rel || '' });
        return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
      })();
    });
  };

  HandleFS.prototype.readText = function (rel) { return this.readBytes(rel).then(function (buf) { return new TextDecoder('utf-8').decode(buf); }); };
  HandleFS.prototype.readBytes = function (rel) {
    var self = this; var safe = this._safe(rel);
    return this.ensurePermission('read').then(function (ok) { if (!ok) throw denied(); return self._dir(dirname(safe), false); }).then(function (dir) {
      return dir.getFileHandle(basename(safe), { create: false }).then(function (fh) { return fh.getFile(); }).then(function (f) { if (f.size > MAX_READ_BYTES) throw Object.assign(new Error('الملف كبير جداً للقراءة (' + Math.ceil(f.size / 1048576) + 'MB)؛ الحد الأقصى 64MB: ' + safe), { code: 'TOO_LARGE' }); op(self.log, 'read', { path: safe, bytes: f.size }); return f.arrayBuffer(); });
    });
  };

  HandleFS.prototype.writeText = function (rel, text, options) { return this.writeBytes(rel, new TextEncoder().encode(text), options); };
  HandleFS.prototype.writeBytes = function (rel, bytes, options) {
    options = options || {}; var self = this; var safe = this._safe(rel);
    if (this.readonly) return Promise.reject(readonly());
    return this.ensurePermission('readwrite').then(function (ok) { if (!ok) throw denied(); return self._dir(dirname(safe), true); }).then(function (dir) {
      // check existing -> require confirm for overwrite; default create-new
      return dir.getFileHandle(basename(safe), { create: false }).then(function () {
        if (!options.overwrite) throw Object.assign(new Error('الملف موجود؛ الاستبدال يتطلب تأكيداً صريحاً'), { code: 'NEEDS_CONFIRM' });
        return null;
      }).catch(function (e) { if (e.code === 'NEEDS_CONFIRM') throw e; return null; }).then(function () {
        return dir.getFileHandle(basename(safe), { create: true });
      });
    }).then(function (fh) {
      return fh.createWritable().then(function (w) { return w.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).then(function () { return w.close(); }); }).then(function () { op(self.log, 'write', { path: safe, bytes: bytes.length, overwrite: !!options.overwrite }); return { ok: true, path: safe }; });
    });
  };

  HandleFS.prototype.mkdir = function (rel) {
    var self = this; var safe = this._safe(rel);
    if (this.readonly) return Promise.reject(readonly());
    return this.ensurePermission('readwrite').then(function (ok) { if (!ok) throw denied(); return self._dir(safe, true); }).then(function () { op(self.log, 'mkdir', { path: safe }); return { ok: true, path: safe }; });
  };

  HandleFS.prototype.remove = function (rel, options) {
    options = options || {}; var self = this; var safe = this._safe(rel);
    if (!options.confirm) return Promise.reject(Object.assign(new Error('الحذف يتطلب تأكيداً صريحاً'), { code: 'CONFIRM_REQUIRED' }));
    if (this.readonly) return Promise.reject(readonly());
    if (safe === '') return Promise.reject(Object.assign(new Error('لا يمكن حذف جذر المجلد المصرّح'), { code: 'PATH_ROOT' }));
    return this.ensurePermission('readwrite').then(function (ok) { if (!ok) throw denied(); return self._dir(dirname(safe), false); }).then(function (dir) {
      return dir.removeEntry(basename(safe), { recursive: !!options.recursive });
    }).then(function () { op(self.log, 'delete', { path: safe }); return { ok: true, path: safe }; });
  };

  /* ---------------- BridgeFS (secure local Node bridge) ---------------- */
  function BridgeFS(baseUrl, token, rootId, options) {
    ScopedFS.call(this);
    this.baseUrl = String(baseUrl || 'http://127.0.0.1:8787').replace(/\/+$/, '');
    this.token = token || '';
    this.rootId = rootId || null;
    this.name = rootId || 'bridge';
    this.readonly = !!(options && options.readonly);
  }
  BridgeFS.prototype = Object.create(ScopedFS.prototype);

  BridgeFS.prototype._req = function (path, init) {
    init = init || {}; var self = this;
    // The bridge token must never be sent to a non-local origin.
    if (!isLocalUrl(this.baseUrl)) return Promise.reject(Object.assign(new Error('الجسر المحلي يجب أن يكون على localhost/127.0.0.1 فقط'), { code: 'BRIDGE_NOT_LOCAL' }));
    var headers = Object.assign({ 'X-Mufassir-Token': this.token }, init.headers || {});
    if (init.body != null && !headers['Content-Type']) headers['Content-Type'] = 'application/json; charset=utf-8';
    return fetch(this.baseUrl + path, Object.assign({}, init, { headers: headers })).then(function (res) {
      return res.text().then(function (txt) {
        var data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = { raw: txt }; }
        if (!res.ok) { var err = new Error((data && data.error) || ('bridge HTTP ' + res.status)); err.code = data && data.code; err.status = res.status; throw err; }
        return data;
      });
    }).then(function (d) { op(self.log, init.method || 'GET', { path: path }); return d; });
  };

  BridgeFS.connect = function (baseUrl, token) { return new BridgeFS(baseUrl, token)._req('/mufassir-api/roots').then(function (d) { return { fs: new BridgeFS(baseUrl, token), roots: d.roots || [] }; }); };
  BridgeFS.prototype.forRoot = function (rootId) { return new BridgeFS(this.baseUrl, this.token, rootId, { readonly: this.readonly }); };
  BridgeFS.prototype.roots = function () { return this._req('/mufassir-api/roots'); };
  BridgeFS.prototype.ensurePermission = function (mode) {
    var want = mode || (this.readonly ? 'read' : 'readwrite');
    if (want === 'read') return Promise.resolve(true);
    return Promise.resolve(!this.readonly);
  };
  BridgeFS.prototype._q = function (params) { return '?root=' + encodeURIComponent(this.rootId || '') + '&path=' + encodeURIComponent(params || ''); };

  BridgeFS.prototype.list = function (rel) { var safe = safepath.cleanRelativePath(rel || ''); return this._req('/mufassir-api/list' + this._q(safe)).then(function (d) { return d.entries || []; }); };
  BridgeFS.prototype.readText = function (rel) { return this.readBytes(rel).then(function (buf) { return new TextDecoder('utf-8').decode(new Uint8Array(buf)); }); };
  BridgeFS.prototype.readBytes = function (rel) { var safe = safepath.cleanRelativePath(rel || ''); return this._req('/mufassir-api/read' + this._q(safe) + '&encoding=base64').then(function (d) { return base64ToBytes(d.base64 || ''); }); };
  BridgeFS.prototype.writeText = function (rel, text, options) { return this.writeBytes(rel, new TextEncoder().encode(text), options); };
  BridgeFS.prototype.writeBytes = function (rel, bytes, options) {
    options = options || {}; if (this.readonly) return Promise.reject(readonly());
    var safe = safepath.cleanRelativePath(rel || '');
    var body = { root: this.rootId, path: safe, base64: bytesToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), overwrite: !!options.overwrite, confirm: !!options.confirm };
    return this._req('/mufassir-api/write', { method: 'POST', body: JSON.stringify(body) });
  };
  BridgeFS.prototype.mkdir = function (rel) { if (this.readonly) return Promise.reject(readonly()); var safe = safepath.cleanRelativePath(rel || ''); return this._req('/mufassir-api/mkdir', { method: 'POST', body: JSON.stringify({ root: this.rootId, path: safe }) }); };
  /* poll file-change notifications from the bridge. Returns {changes:[{seq,event,name,t}], seq}. */
  BridgeFS.prototype.changes = function (since) { return this._req('/mufassir-api/changes?root=' + encodeURIComponent(this.rootId || '') + '&since=' + encodeURIComponent(since || 0)); };

  BridgeFS.prototype.remove = function (rel, options) { options = options || {}; if (this.readonly) return Promise.reject(readonly()); if (!options.confirm) return Promise.reject(Object.assign(new Error('الحذف يتطلب تأكيداً صريحاً'), { code: 'CONFIRM_REQUIRED' })); var safe = safepath.cleanRelativePath(rel || ''); if (safe === '') return Promise.reject(Object.assign(new Error('لا يمكن حذف جذر المجلد المصرّح'), { code: 'PATH_ROOT' })); return this._req('/mufassir-api/delete', { method: 'POST', body: JSON.stringify({ root: this.rootId, path: safe, confirm: true, recursive: !!options.recursive }) }); };

  /* helpers */
  function denied() { return Object.assign(new Error('لا توجد صلاحية للوصول إلى المجلد المختار'), { code: 'PERMISSION_DENIED' }); }
  function readonly() { return Object.assign(new Error('المجلد للقراءة فقط'), { code: 'READONLY' }); }
  function dirname(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function basename(p) { var i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
  function joinRel(a, b) { return (a ? a.replace(/\/+$/, '') + '/' : '') + b; }
  /* Async iterator over a directory handle, falling back to entries(). Never returns a bare Promise. */
  async function* asyncEntries(dir) {
    if (dir.entries) { for await (var e of dir.entries()) yield { name: e[0], kind: e[1] && e[1].kind }; }
  }
  /* Only loopback hosts may receive the bridge token. */
  function isLocalUrl(u) {
    try {
      var url = new URL(String(u));
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
      var h = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
      if (h === 'localhost' || h === '::1') return true;
      // A hostname that merely starts with "127." is not loopback
      // (127.0.0.1.evil.example). Only a literal IPv4 loopback address is.
      var m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
      return !!m && m.slice(1).every(function (part) { return Number(part) <= 255; });
    } catch (e) { return false; }
  }
  function base64ToBytes(b64) { var bin = atob(b64); var out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function bytesToBase64(bytes) { var bin = ''; for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }

  return { HandleFS: HandleFS, BridgeFS: BridgeFS, ScopedFS: ScopedFS, SKIP_DIRS: SKIP_DIRS, LOG_NAME: LOG_NAME, MAX_READ_BYTES: MAX_READ_BYTES };
}));
