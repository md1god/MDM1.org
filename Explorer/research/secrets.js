/* المفسّر — encrypted secret storage. No secrets in repo; nothing logged.
   AES-256-GCM; key is NON-EXTRACTABLE CryptoKey in IndexedDB. Optional session-only. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirSecrets = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DB_NAME = 'mufassir-secrets'; var KEY_ID = 'mufassir.aes.v1'; var STORE = 'keys'; var DATA = 'secrets';
  var session = Object.create(null);                       // session-only (not persisted)
  var sessionOnly = Object.create(null);                   // distinguishes memory-only values from persisted secrets

  var dbPromise = null;   // one shared connection instead of a new one per operation
  function idb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB غير متاح')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA); };
      req.onsuccess = function () { var db = req.result; db.onversionchange = function () { try { db.close(); } catch (e) {} dbPromise = null; }; db.onclose = function () { dbPromise = null; }; resolve(db); };
      req.onerror = function () { reject(req.error); };
    });
    dbPromise.catch(function () { dbPromise = null; });
    return dbPromise;
  }
  function needName(name) { if (typeof name !== 'string' || !name) throw new Error('اسم السر مطلوب'); return name; }
  function wrap(req) { return new Promise(function (res, rej) { req.onsuccess = function () { res(req.result); }; req.onerror = function () { rej(req.error); }; }); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function tx(db, store, mode) { return db.transaction(store, mode).objectStore(store); }
  async function deletePersistedSecret(name) {
    var db = await idb();
    await new Promise(function (resolve, reject) {
      var transaction;
      try { transaction = db.transaction(DATA, 'readwrite'); }
      catch (e) { reject(e); return; }
      transaction.objectStore(DATA).delete(name);
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () { reject(transaction.error || new Error('تعذر حذف السر المحفوظ')); };
      transaction.onabort = function () { reject(transaction.error || new Error('أُلغيت معاملة حذف السر المحفوظ')); };
    });
  }
  async function storeSessionSecret(name, value) {
    if (!name) throw new Error('اسم السر مطلوب');
    try { await deletePersistedSecret(name); }
    catch (e) { if (!/IndexedDB غير متاح|IndexedDB unavailable/i.test(e && e.message || '')) throw e; }
    session[name] = String(value); sessionOnly[name] = true;
    return { ok: true, sessionOnly: true };
  }

  async function getKey() {
    if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('WebCrypto غير متاح');
    var db = await idb();
    var existing = await wrap(tx(db, STORE, 'readonly').get(KEY_ID));
    if (existing) return existing;                            // non-extractable CryptoKey
    // Generate outside the transaction (WebCrypto is async), then re-check inside
    // a serialized readwrite transaction so two tabs cannot overwrite each other's key.
    var candidate = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return new Promise(function (resolve, reject) {
      var transaction;
      try { transaction = db.transaction(STORE, 'readwrite'); }
      catch (e) { reject(e); return; }
      var selected = null;
      var request = transaction.objectStore(STORE).get(KEY_ID);
      request.onsuccess = function () {
        if (request.result) selected = request.result;
        else { selected = candidate; transaction.objectStore(STORE).put(candidate, KEY_ID); }
      };
      request.onerror = function () { reject(request.error || new Error('تعذر قراءة مفتاح التشفير')); };
      transaction.oncomplete = function () { resolve(selected); };
      transaction.onerror = function () { reject(transaction.error || new Error('تعذر حفظ مفتاح التشفير')); };
      transaction.onabort = function () { reject(transaction.error || new Error('أُلغيت معاملة مفتاح التشفير')); };
    });
  }

  async function encryptString(plain) { var key = await getKey(); var iv = crypto.getRandomValues(new Uint8Array(12)); var data = new TextEncoder().encode(plain); var buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, data); return { iv: b64(iv), ct: b64(new Uint8Array(buf)) }; }
  async function decryptString(rec) { var key = await getKey(); var buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.ct)); return new TextDecoder().decode(buf); }
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(s) { var bin = atob(s); var out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  var api = {
    /* persist=false -> session only; persist=true -> encrypted at rest. Never returns value in lists. */
    async setSecret(name, value, opts) {
      opts = opts || {}; needName(name);
      if (opts.persist === false || opts.sessionOnly) return storeSessionSecret(name, value);
      var enc = await encryptString(String(value)); var db = await idb(); await wrap(tx(db, DATA, 'readwrite').put(enc, name)); delete session[name]; delete sessionOnly[name]; return { ok: true, sessionOnly: false };
    },
    async getSecret(name) { needName(name); if (Object.prototype.hasOwnProperty.call(session, name)) return session[name]; var db = await idb(); var rec = await wrap(tx(db, DATA, 'readonly').get(name)); if (!rec) return null; return await decryptString(rec); },
    async hasSecret(name) { needName(name); if (Object.prototype.hasOwnProperty.call(session, name)) return true; var db = await idb(); return !!(await wrap(tx(db, DATA, 'readonly').get(name))); },
    async removeSecret(name) {
      needName(name);
      // Session-only values are not in IndexedDB; remove them without opening it.
      if (Object.prototype.hasOwnProperty.call(sessionOnly, name)) { delete session[name]; delete sessionOnly[name]; return { ok: true, sessionOnly: true }; }
      // For persisted values, wait for the delete transaction before reporting success.
      // On failure, propagate the error and leave any session copy untouched.
      var db = await idb();
      await new Promise(function (resolve, reject) {
        var transaction;
        try { transaction = db.transaction(DATA, 'readwrite'); }
        catch (e) { reject(e); return; }
        var request = transaction.objectStore(DATA).delete(name);
        var requestError = null;
        request.onerror = function () { requestError = request.error || new Error('فشل حذف السر'); };
        transaction.oncomplete = function () {
          if (requestError) reject(requestError);
          else { delete session[name]; resolve(); }
        };
        transaction.onerror = function () {
          requestError = requestError || transaction.error || new Error('فشلت معاملة حذف السر');
        };
        transaction.onabort = function () {
          reject(requestError || transaction.error || new Error('تم إلغاء معاملة حذف السر'));
        };
      });
      return { ok: true };
    },
    async listNames() { var names = Object.keys(session); try { var db = await idb(); var keys = await wrap(tx(db, DATA, 'readonly').getAllKeys()); keys.forEach(function (k) { if (names.indexOf(k) === -1) names.push(k); }); } catch (e) {} return names.sort(); },
    /* session-only secret (never persisted) */
    async setSession(name, value) { return storeSessionSecret(name, value); },
    clearSession() { session = Object.create(null); sessionOnly = Object.create(null); return { ok: true }; }
  };
  return api;
}));
