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
    Object.keys(value).forEach(function (k) {
      // JSON/import/cloud data must not smuggle prototype-mutating keys into live records.
      if (k === '__proto__' || k === 'prototype' || k === 'constructor') return;
      out[k] = clone(value[k]);
    });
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
  /* Atomically create an imported project and all of its scoped records. */
  MemoryBackend.prototype.commitProjectImport = function (project, records, baseTimestamp) {
    var allowed = ['docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
    var staged = [];
    (records || []).forEach(function (entry) {
      if (!entry || allowed.indexOf(entry.store) < 0 || !entry.row || entry.row.id == null) throw new Error('سجل استيراد غير صالح');
      staged.push({ store: entry.store, row: clone(entry.row) });
    });
    // Validate all keys before mutating any store.
    var seen = {};
    staged.forEach(function (entry) {
      var key = entry.store + ':' + String(entry.row.id);
      if (seen[key] || this.data[entry.store].has(entry.row.id)) throw new Error('تعارض معرّف أثناء استيراد المشروع: ' + key);
      seen[key] = true;
    }, this);
    if (!project || project.id == null || this.data.projects.has(project.id)) throw new Error('تعارض معرّف المشروع المستورد');
    var now = Math.max(Date.now(), Number(baseTimestamp) || 0), seq = 0;
    staged.forEach(function (entry) {
      this.data[entry.store].set(entry.row.id, entry.row);
      this.data.sync_meta.set(entry.store + ':' + String(entry.row.id), {
        id: entry.store + ':' + String(entry.row.id), store: entry.store,
        recordId: String(entry.row.id), updatedAt: now + (seq++), deleted: false
      });
    }, this);
    this.data.projects.set(project.id, clone(project));
    this.data.sync_meta.set('projects:' + String(project.id), {
      id: 'projects:' + String(project.id), store: 'projects',
      recordId: String(project.id), updatedAt: now + (seq++), deleted: false
    });
    this.data.kv.set('mufassir.currentProjectId', { id: 'mufassir.currentProjectId', value: project.id });
    return Promise.resolve(project);
  };

  /* Atomically apply a merged cloud snapshot to every synchronized store. */
  MemoryBackend.prototype.applySyncSnapshot = function (snapshot) {
    var names = ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
    var staged = {};
    var ops = Array.isArray(snapshot && snapshot.ops) ? snapshot.ops : [];
    names.forEach(function (name) {
      staged[name] = new Map();
      var rows = snapshot && snapshot.stores && Array.isArray(snapshot.stores[name]) ? snapshot.stores[name] : [];
      rows.forEach(function (record) {
        if (!record || record.id == null || !record.value || record.value.id == null ||
            String(record.id) !== String(record.value.id) || staged[name].has(record.value.id)) {
          throw new Error('لقطة مزامنة غير صالحة في مخزن ' + name);
        }
        var value = clone(record.value);
        if (name === 'projects') {
          var prior = this.data.projects.get(value.id);
          if (prior && prior.workspace) value.workspace = prior.workspace;
        }
        staged[name].set(value.id, value);
      }, this);
    }, this);
    ops.forEach(function (op) {
      if (!op || names.indexOf(op.store) < 0 || op.recordId == null || op.id !== op.store + ':' + String(op.recordId)) {
        throw new Error('سجل مزامنة غير صالح');
      }
    });
    var selected = snapshot && snapshot.currentProjectId != null ? snapshot.currentProjectId : null;
    if (selected != null && !staged.projects.has(selected)) selected = null;
    // No mutation occurs until every store and operation has passed validation.
    names.forEach(function (name) { this.data[name] = staged[name]; }, this);
    this.data.sync_meta = new Map();
    ops.forEach(function (op) { this.data.sync_meta.set(op.id, clone(op)); }, this);
    if (selected == null) this.data.kv.delete('mufassir.currentProjectId');
    else this.data.kv.set('mufassir.currentProjectId', { id: 'mufassir.currentProjectId', value: selected });
    return Promise.resolve({ ok: true });
  };

  MemoryBackend.prototype.purgeProject = function (projectId) {
    STORES.forEach(function (s) {
      var rows = Array.from(this.data[s].values());
      rows.forEach(function (row) {
        if ((s === 'projects' && row.id === projectId) || row.projectId === projectId ||
            (s === 'kv' && row.id === 'mufassir.currentProjectId' && row.value === projectId)) {
          this.data[s].delete(row.id);
        }
      }, this);
    }, this);
    return Promise.resolve();
  };

  MemoryBackend.prototype.commitDocumentIndex = function (doc, chunks) {
    var chunkStore = this.data.chunks;
    Array.from(chunkStore.values()).forEach(function (row) {
      if (row && row.docId === doc.id && (doc.projectId == null || String(row.projectId) === String(doc.projectId))) chunkStore.delete(row.id);
    });
    (Array.isArray(chunks) ? chunks : []).forEach(function (chunk) {
      chunkStore.set(chunk.id, clone(chunk));
    });
    this.data.docs.set(doc.id, clone(doc));
    return Promise.resolve(doc);
  };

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
  IDBBackend.prototype.put = function (store, obj) { var safe = clone(obj); return this._tx(store, 'readwrite').then(function (os) { return wrap(os.put(safe)).then(function () { return safe; }); }); };
  IDBBackend.prototype.get = function (store, id) { return this._tx(store, 'readonly').then(function (os) { return wrap(os.get(id)).then(clone); }); };
  IDBBackend.prototype.del = function (store, id) { return this._tx(store, 'readwrite').then(function (os) { return wrap(os.delete(id)); }); };
  IDBBackend.prototype.all = function (store) { return this._tx(store, 'readonly').then(function (os) { return wrap(os.getAll()).then(function (rows) { return (rows || []).map(clone); }); }); };
  IDBBackend.prototype.clear = function (store) { return this._tx(store, 'readwrite').then(function (os) { return wrap(os.clear()); }); };
  /* Atomically replace a document and all its chunks after extraction + embedding succeed. */
  IDBBackend.prototype.commitDocumentIndex = function (doc, chunks) {
    var self = this;
    chunks = Array.isArray(chunks) ? chunks : [];
    return self.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(['docs', 'chunks'], 'readwrite'); }
        catch (error) { reject(error); return; }
        var failed = false;
        function fail(error) {
          if (failed) return;
          failed = true;
          try { tx.abort(); } catch (_) {}
          reject(error || new Error('فشل استبدال فهرس المستند'));
        }
        tx.oncomplete = function () { if (!failed) resolve(doc); };
        tx.onerror = function () { fail(tx.error); };
        tx.onabort = function () { if (!failed) { failed = true; reject(tx.error || new Error('تم إلغاء استبدال فهرس المستند')); } };
        var chunkStore = tx.objectStore('chunks');
        var request = chunkStore.getAll();
        request.onerror = function () { fail(request.error); };
        request.onsuccess = function () {
          if (failed) return;
          try {
            (request.result || []).forEach(function (row) {
              if (row && row.docId === doc.id && (doc.projectId == null || String(row.projectId) === String(doc.projectId))) chunkStore.delete(row.id);
            });
            chunks.forEach(function (chunk) { chunkStore.put(clone(chunk)); });
            tx.objectStore('docs').put(clone(doc));
          } catch (error) { fail(error); }
        };
      });
    });
  };

  /* Import is one IndexedDB transaction: project, records, and selection commit together. */
  IDBBackend.prototype.commitProjectImport = function (project, records, baseTimestamp) {
    var self = this;
    var allowed = ['docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
    records = Array.isArray(records) ? records : [];
    return self.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var names = ['projects', 'kv', 'sync_meta'].concat(allowed);
        var tx;
        try { tx = db.transaction(names, 'readwrite'); }
        catch (error) { reject(error); return; }
        var failed = false;
        function fail(error) {
          if (failed) return;
          failed = true;
          try { tx.abort(); } catch (_) {}
          reject(error || new Error('فشل الاستيراد الذرّي للمشروع'));
        }
        tx.oncomplete = function () { if (!failed) resolve(project); };
        tx.onerror = function () { fail(tx.error); };
        tx.onabort = function () { if (!failed) { failed = true; reject(tx.error || new Error('تم إلغاء الاستيراد الذرّي للمشروع')); } };
        try {
          tx.objectStore('projects').add(clone(project));
          var now = Math.max(Date.now(), Number(baseTimestamp) || 0), seq = 0;
          records.forEach(function (entry) {
            if (!entry || allowed.indexOf(entry.store) < 0 || !entry.row || entry.row.id == null) throw new Error('سجل استيراد غير صالح');
            tx.objectStore(entry.store).add(clone(entry.row));
            var metaId = entry.store + ':' + String(entry.row.id);
            tx.objectStore('sync_meta').put({ id: metaId, store: entry.store, recordId: String(entry.row.id), updatedAt: now + (seq++), deleted: false });
          });
          var projectMetaId = 'projects:' + String(project.id);
          tx.objectStore('sync_meta').put({ id: projectMetaId, store: 'projects', recordId: String(project.id), updatedAt: now + (seq++), deleted: false });
          tx.objectStore('kv').put({ id: 'mufassir.currentProjectId', value: project.id });
        } catch (error) { fail(error); }
      });
    });
  };

  /* Apply a complete merged snapshot in one IndexedDB transaction. */
  IDBBackend.prototype.applySyncSnapshot = function (snapshot) {
    var self = this, names = ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
    var ops = Array.isArray(snapshot && snapshot.ops) ? snapshot.ops : [];
    var staged = {};
    try {
      names.forEach(function (name) {
        staged[name] = [];
        var rows = snapshot && snapshot.stores && Array.isArray(snapshot.stores[name]) ? snapshot.stores[name] : [];
        var seen = new Set();
        rows.forEach(function (record) {
          if (!record || record.id == null || !record.value || record.value.id == null ||
              String(record.id) !== String(record.value.id) || seen.has(String(record.id))) {
            throw new Error('لقطة مزامنة غير صالحة في مخزن ' + name);
          }
          seen.add(String(record.id));
          staged[name].push(clone(record.value));
        });
      });
      ops.forEach(function (op) {
        if (!op || names.indexOf(op.store) < 0 || op.recordId == null || op.id !== op.store + ':' + String(op.recordId)) {
          throw new Error('سجل مزامنة غير صالح');
        }
      });
    } catch (error) { return Promise.reject(error); }
    return self.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(names.concat(['sync_meta', 'kv']), 'readwrite'); }
        catch (error) { reject(error); return; }
        var failed = false;
        function fail(error) {
          if (failed) return;
          failed = true;
          try { tx.abort(); } catch (_) {}
          reject(error || new Error('فشل تطبيق نسخة المزامنة'));
        }
        tx.oncomplete = function () { if (!failed) resolve({ ok: true }); };
        tx.onerror = function () { fail(tx.error); };
        tx.onabort = function () { if (!failed) { failed = true; reject(tx.error || new Error('تم إلغاء تطبيق نسخة المزامنة')); } };
        var projectRequest = tx.objectStore('projects').getAll();
        projectRequest.onerror = function () { fail(projectRequest.error); };
        projectRequest.onsuccess = function () {
          if (failed) return;
          try {
            var priorProjects = new Map((projectRequest.result || []).map(function (row) { return [String(row.id), row]; }));
            var selected = snapshot && snapshot.currentProjectId != null ? snapshot.currentProjectId : null;
            if (selected != null && !staged.projects.some(function (p) { return String(p.id) === String(selected); })) selected = null;
            names.forEach(function (name) {
              var os = tx.objectStore(name);
              os.clear();
              staged[name].forEach(function (row) {
                var value = clone(row);
                if (name === 'projects') {
                  var prior = priorProjects.get(String(row.id));
                  if (prior && prior.workspace) value = Object.assign({}, row, { workspace: prior.workspace });
                }
                os.put(value);
              });
            });
            var meta = tx.objectStore('sync_meta');
            meta.clear();
            ops.forEach(function (op) { meta.put(clone(op)); });
            var kv = tx.objectStore('kv');
            if (selected == null) kv.delete('mufassir.currentProjectId');
            else kv.put({ id: 'mufassir.currentProjectId', value: selected });
          } catch (error) { fail(error); }
        };
      });
    });
  };

  IDBBackend.prototype.purgeProject = function (projectId) {
    var self = this;
    return self.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var names = STORES.slice();
        var transaction;
        try { transaction = db.transaction(names, 'readwrite'); }
        catch (e) { reject(e); return; }
        var failed = false;
        transaction.oncomplete = function () { if (!failed) resolve(); };
        transaction.onerror = function () { failed = true; reject(transaction.error || new Error('فشل حذف بيانات المشروع')); };
        transaction.onabort = function () { failed = true; reject(transaction.error || new Error('تم إلغاء حذف بيانات المشروع')); };
        names.forEach(function (name) {
          var os = transaction.objectStore(name);
          var request = os.getAll();
          request.onsuccess = function () {
            if (failed) return;
            try {
              (request.result || []).forEach(function (row) {
                var match = (name === 'projects' && row.id === projectId) ||
                  row.projectId === projectId ||
                  (name === 'kv' && row.id === 'mufassir.currentProjectId' && row.value === projectId);
                if (match) os.delete(row.id);
              });
            } catch (e) {
              failed = true;
              try { transaction.abort(); } catch (_) {}
              reject(e);
              return;
            }
          };
          request.onerror = function () {
            if (failed) return;
            failed = true;
            try { transaction.abort(); } catch (_) {}
            reject(request.error || new Error('فشل قراءة بيانات المشروع للحذف'));
          };
        });
      });
    });
  };

  function wrap(req) { return new Promise(function (resolve, reject) { req.onsuccess = function () { resolve(req.result); }; req.onerror = function () { reject(req.error); }; }); }

  function Store(backend) {
    this.backend = backend || new MemoryBackend();
    this._syncClockTail = Promise.resolve();
    this._syncClockLast = 0;
  }
  Store.prototype.put = function (store, obj) { return this.backend.put(store, obj); };
  Store.prototype.get = function (store, id) { return this.backend.get(store, id); };
  Store.prototype.del = function (store, id) { return this.backend.del(store, id); };
  Store.prototype.all = function (store) { return this.backend.all(store); };
  Store.prototype.clear = function (store) { return this.backend.clear(store); };
  Store.prototype.applySyncSnapshot = function (snapshot) {
    if (!this.backend || typeof this.backend.applySyncSnapshot !== 'function') {
      return Promise.reject(new Error('التخزين لا يدعم تطبيق نسخة المزامنة الذرّية'));
    }
    try { return Promise.resolve(this.backend.applySyncSnapshot(snapshot)); }
    catch (error) { return Promise.reject(error); }
  };
  /* Logical wall-clock: never issue a local sync operation older than an
     operation already observed from another device. This mitigates clock skew;
     it is not a distributed consensus clock. */
  Store.prototype.nextSyncTimestamp = function () {
    var self = this;
    function issue() {
      return self.all('sync_meta').then(function (ops) {
        var observed = (ops || []).reduce(function (max, op) {
          return Math.max(max, Number(op && op.updatedAt) || 0);
        }, 0);
        // Strictly advance past the wall clock too: another writer may have
        // stamped an operation with plain Date.now() in this same millisecond.
        self._syncClockLast = Math.max(Date.now() + 1, observed + 1, self._syncClockLast + 1);
        return self._syncClockLast;
      });
    }
    // Serialize issuance so concurrent local writes cannot receive the same tick.
    var next = self._syncClockTail.then(issue, issue);
    self._syncClockTail = next.then(function () {}, function () {});
    return next;
  };
  Store.prototype.commitProjectImport = function (project, records) {
    if (!this.backend || typeof this.backend.commitProjectImport !== 'function') {
      return Promise.reject(new Error('التخزين لا يدعم الاستيراد الذرّي للمشروع'));
    }
    var self = this;
    return self.nextSyncTimestamp().then(function (timestamp) {
      try { return self.backend.commitProjectImport(project, records, timestamp); }
      catch (error) { return Promise.reject(error); }
    });
  };

  /* All records for one project in a store (per-project isolation). */
  Store.prototype.byProject = function (store, projectId) {
    return this.all(store).then(function (rows) { return rows.filter(function (r) { return r.projectId === projectId; }); });
  };
  /* Atomically replace a document's chunk index. Sync ops are written
     alongside (same reason as purgeProject below): chunk ids that the new
     index no longer contains must be tombstoned or a cloud merge resurrects
     them from other devices, and the doc/new chunks need fresh op timestamps
     so their records win merges on every device. */
  Store.prototype.commitDocumentIndex = function (doc, chunks) {
    if (!this.backend || typeof this.backend.commitDocumentIndex !== 'function') {
      return Promise.reject(new Error('التخزين لا يدعم الاستبدال الذرّي لفهرس المستند'));
    }
    var self = this, seq = 0;
    var list = Array.isArray(chunks) ? chunks : [];
    var newIds = {};
    list.forEach(function (c) { if (c && c.id != null) newIds[String(c.id)] = true; });
    return self.all('chunks').then(function (rows) {
      // Match the backend's deletion scope: a colliding document id in another
      // project is preserved there, so it must not be tombstoned here either.
      var removed = doc ? (rows || []).filter(function (r) { return r && r.docId === doc.id && r.id != null && !newIds[String(r.id)] && (doc.projectId == null || String(r.projectId) === String(doc.projectId)); }).map(function (r) { return r.id; }) : [];
      return self.nextSyncTimestamp().then(function (now) { return self.backend.commitDocumentIndex(doc, list).then(function (out) {
        var chain = Promise.resolve();
        removed.forEach(function (id) {
          chain = chain.then(function () { return self.backend.put('sync_meta', { id: 'chunks:' + String(id), store: 'chunks', recordId: String(id), updatedAt: now + (seq++), deleted: true }); });
        });
        if (doc && doc.id != null) chain = chain.then(function () { return self.backend.put('sync_meta', { id: 'docs:' + String(doc.id), store: 'docs', recordId: String(doc.id), updatedAt: now + (seq++), deleted: false }); });
        list.forEach(function (c) {
          if (!c || c.id == null) return;
          chain = chain.then(function () { return self.backend.put('sync_meta', { id: 'chunks:' + String(c.id), store: 'chunks', recordId: String(c.id), updatedAt: now + (seq++), deleted: false }); });
        });
        return chain.then(function () { return out; });
      }); });
    });
  };
  /* Delete every record of a project across stores (project deletion).
     Tombstones are written so a later cloud merge cannot resurrect the project. */
  Store.prototype.purgeProject = function (projectId) {
    if (!projectId) return Promise.reject(new Error('معرّف المشروع مطلوب'));
    if (!this.backend || typeof this.backend.purgeProject !== 'function') {
      return Promise.reject(new Error('التخزين لا يدعم الحذف الذرّي للمشروع'));
    }
    var self = this, seq = 0, now = 0;
    var dataStores = STORES.filter(function (s) { return s !== 'projects' && s !== 'kv' && s !== 'sync_meta'; });
    var tombstones = [];
    return Promise.all(dataStores.map(function (s) { return self.all(s); })).then(function (lists) {
      lists.forEach(function (rows, i) {
        (rows || []).forEach(function (row) { if (row && row.projectId === projectId && row.id != null) tombstones.push({ store: dataStores[i], id: row.id }); });
      });
      return self.all('projects');
    }).then(function (projects) {
      (projects || []).forEach(function (row) { if (row && String(row.id) === String(projectId)) tombstones.push({ store: 'projects', id: projectId }); });
      return self.all('kv');
    }).then(function (kvRows) {
      var fsPrefix = 'mufassir.fs.' + projectId, bridgePrefix = 'mufassir.bridge.' + projectId;
      var locals = (kvRows || []).filter(function (row) {
        return row && typeof row.id === 'string' && (row.id === fsPrefix || row.id === bridgePrefix || row.id.indexOf(fsPrefix + '.') === 0 || row.id.indexOf(bridgePrefix + '.') === 0);
      });
      return Promise.all(locals.map(function (row) { return self.backend.del('kv', row.id); }));
    }).then(function () {
      return self.nextSyncTimestamp();
    }).then(function (timestamp) {
      now = timestamp;
      return self.backend.purgeProject(projectId);
    }).then(function () {
      return self.all('sync_meta');
    }).then(function (existingOps) {
      var observed = (existingOps || []).reduce(function (max, op) { return Math.max(max, Number(op && op.updatedAt) || 0); }, 0);
      now = Math.max(now, observed + 1);
      var chain = Promise.resolve();
      tombstones.forEach(function (t) {
        chain = chain.then(function () {
          return self.backend.put('sync_meta', { id: t.store + ':' + String(t.id), store: t.store, recordId: String(t.id), updatedAt: now + (seq++), deleted: true });
        });
      });
      return chain;
    });
  };

  function open() {
    if (typeof indexedDB !== 'undefined') { var b = new IDBBackend(DB_NAME); return b.open().then(function () { return new Store(b); }); }
    return Promise.resolve(new Store(new MemoryBackend()));
  }

  return { open: open, Store: Store, MemoryBackend: MemoryBackend, IDBBackend: IDBBackend, STORES: STORES, DB_NAME: DB_NAME };
}));
