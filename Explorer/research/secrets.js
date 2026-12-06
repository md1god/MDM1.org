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
  var session = Object.create(null);                        // session-only (not persisted); null-proto avoids __proto__ keys

  /* A secret name must be a non-empty string; undefined/null must fail before touching IDB. */
  function checkName(name) {
    if (typeof name !== 'string' || name === '') {
      var e = new Error('اسم السر يجب أن يكون نصاً غير فارغ'); e.name = 'DataError'; throw e;
    }
    return name;
  }

  var dbPromise = null;
  function idb() {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB غير متاح'));
    if (dbPromise) return dbPromise;                        // reuse one connection
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA); };
      req.onsuccess = function () {
        var db = req.result;
        // Drop the cache if the connection is closed or a newer version takes over.
        db.onclose = db.onversionchange = function () { dbPromise = null; try { db.close(); } catch (e) {} };
        resolve(db);
      };
      req.onerror = function () { dbPromise = null; reject(req.error); };
      req.onblocked = function () { dbPromise = null; reject(new Error('قاعدة الأسرار محجوبة من تبويب آخر')); };
    });
    return dbPromise;
  }
  function wrap(req) { return new Promise(function (res, rej) { req.onsuccess = function () { res(req.result); }; req.onerror = function () { rej(req.error); }; }); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function tx(db, store, mode) { return db.transaction(store, mode).objectStore(store); }

  async function getKey() {
    if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('WebCrypto غير متاح');
    var db = await idb();
    var existing = await wrap(tx(db, STORE, 'readonly').get(KEY_ID));
    if (existing) return existing;                            // non-extractable CryptoKey
    var key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await wrap(tx(db, STORE, 'readwrite').put(key, KEY_ID));  // extractable=false
    return key;
  }

  async function encryptString(plain) { var key = await getKey(); var iv = crypto.getRandomValues(new Uint8Array(12)); var data = new TextEncoder().encode(plain); var buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, data); return { iv: b64(iv), ct: b64(new Uint8Array(buf)) }; }
  async function decryptString(rec) { var key = await getKey(); var buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.ct)); return new TextDecoder().decode(buf); }
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(s) { var bin = atob(s); var out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  var api = {
    /* persist=false -> session only; persist=true -> encrypted at rest. Never returns value in lists. */
    async setSecret(name, value, opts) {
      opts = opts || {}; checkName(name);
      if (opts.persist === false || opts.sessionOnly) { session[name] = String(value); return { ok: true, sessionOnly: true }; }
      var enc = await encryptString(String(value)); var db = await idb(); await wrap(tx(db, DATA, 'readwrite').put(enc, name)); return { ok: true, sessionOnly: false };
    },
    async getSecret(name) { checkName(name); if (hasOwn(session, name)) return session[name]; try { var db = await idb(); var rec = await wrap(tx(db, DATA, 'readonly').get(name)); if (!rec) return null; return await decryptString(rec); } catch (e) { return null; } },
    async hasSecret(name) { checkName(name); if (hasOwn(session, name)) return true; try { var db = await idb(); return !!(await wrap(tx(db, DATA, 'readonly').get(name))); } catch (e) { return false; } },
    async removeSecret(name) { checkName(name); delete session[name]; try { var db = await idb(); await wrap(tx(db, DATA, 'readwrite').delete(name)); } catch (e) {} return { ok: true }; },
    async listNames() { var names = Object.keys(session); try { var db = await idb(); var keys = await wrap(tx(db, DATA, 'readonly').getAllKeys()); keys.forEach(function (k) { if (names.indexOf(k) === -1) names.push(k); }); } catch (e) {} return names.sort(); },
    /* session-only secret (never persisted) */
    setSession(name, value) { checkName(name); session[name] = String(value); return { ok: true }; },
    clearSession() { session = Object.create(null); return { ok: true }; }
  };
  return api;
}));
