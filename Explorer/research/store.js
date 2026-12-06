/* المفسّر — persistence. IndexedDB in browser, in-memory in Node/tests.
   Separate database `mufassir`; per-project namespacing via projectId.
   No secrets are stored here in plaintext (see secrets.js). */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirStore = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DB_NAME = 'mufassir';
  var DB_VERSION = 2;
  var STORES = ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'kv', 'conversations', 'logs', 'sync_meta'];

  /* Deep-clone plain data while preserving live objects (FileSystem handles,
     File/Blob, Date) that JSON cloning would destroy. */
  function clone(value) {
    if (value == null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(clone);
    var proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    var out = {};
    Object.keys(value).forEach(function (k) { out[k] = clone(value[k]); });
    return out;
  }

  function MemoryBackend() {
    this.data = {};
    STORES.forEach(function (s) { this.data[s] = new Map(); }, this);
  }
  MemoryBackend.prototype.put = function (store, obj) { this.data[store].set(obj.id, clone(obj)); return Promise.resolve(obj); };
  MemoryBackend.prototype.get = function (store, id) { var v = this.data[store].get(id); return Promise.resolve(v ? clone(v) : undefined); };
  MemoryBackend.prototype.del = function (store, id) { this.data[store].delete(id); return Promise.resolve(); };
  MemoryBackend.prototype.all = function (store) { return Promise.resolve(Array.from(this.data[store].values()).map(clone)); };
  MemoryBackend.prototype.clear = function (store) { this.data[store].clear(); return Promise.resolve(); };

  function IDBBackend(name) { this.name = name || DB_NAME; this._db = null; this._opening = null; }
  IDBBackend.prototype.open = function () {
    var self = this;
    if (self._db) return Promise.resolve(self._db);
    if (self._opening) return self._opening;             // one connection even under concurrent calls
    self._opening = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB غير متاح')); return; }
      var req = indexedDB.open(self.name, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        STORES.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); });
      };
      req.onsuccess = function () { self._db = req.result; self._opening = null; resolve(self._db); };
      req.onerror = function () { self._opening = null; reject(req.error || new Error('فشل فتح IndexedDB')); };
    });
    return self._opening;
  };
  IDBBackend.prototype._tx = function (store, mode) {
    var self = this;
    return self.open().then(function (db) { return db.transaction(store, mode).objectStore(store); });
  };
  IDBBackend.prototype.put = function (store, obj) { return this._tx(store, 'readwrite').then(function (os) { return wrap(os.put(obj)).then(function () { return obj; }); }); };
  IDBBackend.prototype.get = function (store, id) { return this._tx(store, 'readonly').then(function (os) { return wrap(os.get(id)); }); };
  IDBBackend.prototype.del = function (store, id) { return this._tx(store, 'readwrite').then(function (os) { return wrap(os.delete(id)); }); };
  IDBBackend.prototype.all = function (store) { return this._tx(store, 'readonly').then(function (os) { return wrap(os.getAll()); }); };
  IDBBackend.prototype.clear = function (store) { return this._tx(store, 'readwrite').then(function (os) { return wrap(os.clear()); }); };

  function wrap(req) { return new Promise(function (resolve, reject) { req.onsuccess = function () { resolve(req.result); }; req.onerror = function () { reject(req.error); }; }); }

  function Store(backend) { this.backend = backend || new MemoryBackend(); }
  Store.prototype.put = function (store, obj) { return this.backend.put(store, obj); };
  Store.prototype.get = function (store, id) { return this.backend.get(store, id); };
  Store.prototype.del = function (store, id) { return this.backend.del(store, id); };
  Store.prototype.all = function (store) { return this.backend.all(store); };
  Store.prototype.clear = function (store) { return this.backend.clear(store); };

  /* All records for one project in a store (per-project isolation). */
  Store.prototype.byProject = function (store, projectId) {
    return this.all(store).then(function (rows) { return rows.filter(function (r) { return r.projectId === projectId; }); });
  };
  /* Delete every record of a project across stores (project deletion), and
     leave tombstones so the next cloud merge cannot resurrect it. */
  Store.prototype.purgeProject = function (projectId) {
    var self = this; var chain = Promise.resolve(); var now = Date.now(); var seq = 0;
    function tombstone(store, id) {
      return self.backend.put('sync_meta', { id: store + ':' + String(id), store: store, recordId: String(id), updatedAt: now + (seq++), deleted: true });
    }
    STORES.forEach(function (s) {
      if (s === 'projects' || s === 'sync_meta') return;
      chain = chain.then(function () {
        return self.all(s).then(function (rows) {
          var victims = rows.filter(function (r) {
            if (!r || r.id == null) return false;
            if (s === 'kv') return typeof r.id === 'string' && (r.id.indexOf('mufassir.fs.') === 0 || r.id.indexOf('mufassir.bridge.') === 0);
            return r.projectId === projectId;
          });
          return Promise.all(victims.map(function (r) {
            return self.backend.del(s, r.id).then(function () { return s === 'kv' ? null : tombstone(s, r.id); });
          }));
        });
      });
    });
    chain = chain.then(function () { return tombstone('projects', projectId); });
    return chain;
  };

  function open() {
    if (typeof indexedDB !== 'undefined') { var b = new IDBBackend(DB_NAME); return b.open().then(function () { return new Store(b); }); }
    return Promise.resolve(new Store(new MemoryBackend()));
  }

  return { open: open, Store: Store, MemoryBackend: MemoryBackend, IDBBackend: IDBBackend, STORES: STORES, DB_NAME: DB_NAME };
}));
