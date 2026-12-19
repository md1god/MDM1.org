/* المفسّر — automatic per-user cloud sync authenticated by the Google-linked account.
   New snapshots are encrypted at rest by the server with a key held in Supabase Vault.
   Legacy browser-encrypted snapshots are decrypted only on a device that already holds
   its old non-extractable key, then migrated automatically to server-managed encryption. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirCloudSync = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DATA_STORES = ['projects', 'docs', 'chunks', 'tasks', 'reports', 'team', 'conversations', 'logs'];
  var META_STORE = 'sync_meta';
  var AUTH_CONFIG = (typeof window !== 'undefined' && window.OFFICE_CONFIG && window.OFFICE_CONFIG.auth) || {};
  var DB_URL = AUTH_CONFIG.supabaseUrl || '';
  var PUBLIC_KEY = AUTH_CONFIG.publishableKey || '';
  var LEGACY_FORMAT = 'mufassir-e2e-sync-v1';
  var FORMAT = 'mufassir-sync-v1';
  var encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  var decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length))); return btoa(s); }
  function unb64(text) { var s = atob(text), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function bytes(value) { return value instanceof Uint8Array ? value : new Uint8Array(value); }
  function uuid() { return crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16))).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  function cleanProject(row) {
    var x = JSON.parse(JSON.stringify(row));
    if (x.workspace) x.workspace = { type: 'inapp', localPath: null, bridgeRoot: null, linkedFolders: [] };
    return x;
  }
  function maxStamp(a, b) { return Math.max(Number(a && a.updatedAt) || 0, Number(b && b.updatedAt) || 0); }
  function keyFor(store, id) { return store + ':' + String(id); }

  /* Provider preferences may sync, but credentials and transient health never do. */
  function cleanProvider(provider) {
    if (!provider || typeof provider !== 'object' || Array.isArray(provider)) return null;
    var out = {};
    ['id', 'presetId', 'type', 'model', 'consentSendData', 'enabled', 'timeoutMs'].forEach(function (key) {
      if (provider[key] !== undefined && provider[key] !== null) out[key] = provider[key];
    });
    if (provider.baseUrl) {
      var raw = String(provider.baseUrl).trim();
      if (raw.length > 2048) return null;
      try {
        var url = new URL(raw);
        if (url.username || url.password || url.search || url.hash) return null;
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname))) return null;
        out.baseUrl = url.href.replace(/\/+$/, '');
      } catch (e) { return null; }
    }
    if (!out.id || !out.type || (!out.baseUrl && out.type !== 'local-webllm')) return null;
    return out;
  }
  function cleanProviderSettings(providers, primary, updatedAt) {
    var list = (Array.isArray(providers) ? providers : []).map(cleanProvider).filter(Boolean);
    var main = cleanProvider(primary);
    if (main && !list.some(function (item) { return item.id === main.id; })) list.unshift(main);
    return { updatedAt: Number(updatedAt) || 0, providers: list, primaryId: main ? main.id : null };
  }

  async function deriveKey(passphrase, salt) {
    var material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 310000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function maybeCompress(data) {
    if (typeof CompressionStream === 'undefined') return { data: data, compressed: false };
    try { var stream = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip')); return { data: new Uint8Array(await new Response(stream).arrayBuffer()), compressed: true }; }
    catch (e) { return { data: data, compressed: false }; }
  }
  async function maybeDecompress(data, compressed) {
    if (!compressed) return data;
    if (typeof DecompressionStream === 'undefined') throw new Error('هذا المتصفح لا يدعم فك ضغط المزامنة؛ حدّث المتصفح ثم حاول مجدداً.');
    var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function create(store, auth, options) {
    options = options || {};
    var version = null, key = null, keySubject = null, timer = null, active = false, busy = false, silent = false, resync = false;
    var aesKey = null, keySalt = null;
    var status = { enabled: false, signedIn: false, email: '', lastSyncAt: null, error: null };
    var put0 = store.put.bind(store), del0 = store.del.bind(store), get0 = store.get.bind(store), all0 = store.all.bind(store), clear0 = store.clear.bind(store);
    var purge0 = typeof store.purgeProject === 'function' ? store.purgeProject.bind(store) : null;
    var commit0 = typeof store.commitDocumentIndex === 'function' ? store.commitDocumentIndex.bind(store) : null;
    var import0 = typeof store.commitProjectImport === 'function' ? store.commitProjectImport.bind(store) : null;
    var applySnapshot0 = typeof store.applySyncSnapshot === 'function' ? store.applySyncSnapshot.bind(store) : null;
    var onStatus = options.onStatus || function () {};
    function report(patch) { status = Object.assign({}, status, patch); try { onStatus(Object.assign({}, status)); } catch (e) {} }
    function notify() { if (active && !silent && !legacyBlocked) { clearTimeout(timer); timer = setTimeout(function () { syncNow().catch(function (e) { report({ error: e.message }); }); }, 1800); } }
    // On-demand pull for UI events that are not visibility/online changes
    // (e.g. opening the Projects section). Throttled: each pull downloads the
    // whole encrypted snapshot, so at most one per minute.
    var lastAutoPull = 0;
    function pull() {
      if (!active) return false;
      var now = Date.now();
      if (now - lastAutoPull < 60000) return false;
      lastAutoPull = now;
      notify();
      return true;
    }
    var fallbackClockTail = Promise.resolve(), fallbackClockLast = 0;
    function nextSyncTimestamp() {
      if (typeof store.nextSyncTimestamp === 'function') return store.nextSyncTimestamp();
      function issue() {
        return all0(META_STORE).then(function (ops) {
          var observed = (ops || []).reduce(function (max, op) { return Math.max(max, Number(op && op.updatedAt) || 0); }, 0);
          // Same strict-advance rule as Store.nextSyncTimestamp (see store.js).
          fallbackClockLast = Math.max(Date.now() + 1, observed + 1, fallbackClockLast + 1);
          return fallbackClockLast;
        });
      }
      var next = fallbackClockTail.then(issue, issue);
      fallbackClockTail = next.then(function () {}, function () {});
      return next;
    }

    // Persist operation timestamps and tombstones locally; these enable safe merge/deletion across devices.
    store.put = function (name, obj) {
      return put0(name, obj).then(async function (out) {
        if (name !== META_STORE && DATA_STORES.indexOf(name) >= 0) await put0(META_STORE, { id: keyFor(name, obj.id), store: name, recordId: String(obj.id), updatedAt: await nextSyncTimestamp(), deleted: false });
        notify(); return out;
      });
    };
    store.del = function (name, id) {
      return get0(name, id).then(async function (prev) {
        await del0(name, id);
        if (prev && name !== META_STORE && DATA_STORES.indexOf(name) >= 0) await put0(META_STORE, { id: keyFor(name, id), store: name, recordId: String(id), updatedAt: await nextSyncTimestamp(), deleted: true });
        notify();
      });
    };
    store.clear = function (name) {
      return all0(name).then(async function (rows) {
        await clear0(name);
        if (name !== META_STORE && DATA_STORES.indexOf(name) >= 0) for (var i = 0; i < rows.length; i++) await put0(META_STORE, { id: keyFor(name, rows[i].id), store: name, recordId: String(rows[i].id), updatedAt: await nextSyncTimestamp(), deleted: true });
        notify();
      });
    };

    // Project deletion goes through purgeProject, which writes its sync_meta
    // tombstones straight to the backend and bypasses the put/del/clear
    // wrappers above. Without this hook the delete never triggers a sync:
    // the tombstone stays local, other devices keep the project, and a later
    // merge resurrects it from the remote copy.
    if (purge0) store.purgeProject = function (projectId) {
      return purge0(projectId).then(function (out) { notify(); return out; });
    };

    // Same bypass class: commitDocumentIndex replaces a document's chunks
    // atomically at the backend (with its own sync_meta ops), so hook it too
    // or reindexing alone would never trigger a sync.
    if (commit0) store.commitDocumentIndex = function (doc, chunks) {
      return commit0(doc, chunks).then(function (out) { notify(); return out; });
    };

    // Atomic project imports write their sync ledger inside the same backend
    // transaction. Trigger the sync scheduler only after that transaction commits.
    if (import0) store.commitProjectImport = function (project, records) {
      return import0(project, records).then(function (out) { notify(); return out; });
    };

    function token() {
      if (!auth || !auth.getToken) return Promise.reject(new Error('خدمة تسجيل الدخول غير متاحة.'));
      return auth.getToken();
    }
    function endpoint(path) { return DB_URL.replace(/\/+$/, '') + path; }
    async function request(path, opts, expectedSubject) {
      var jwt = await token();
      if (expectedSubject && subjectOf(auth.status()) !== String(expectedSubject)) throw new Error('تغير حساب Google أثناء المزامنة؛ أعد المحاولة للحساب الحالي.');
      var headers = { apikey: PUBLIC_KEY, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
      var res = await fetch(endpoint(path), Object.assign({ headers: headers, cache: 'no-store' }, opts || {}));
      var text = await res.text(), data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
      if (!res.ok) { var err = new Error((data && (data.message || data.msg || data.error)) || String(text || ('HTTP ' + res.status))); err.status = res.status; throw err; }
      return data;
    }
    async function pairingHash(tokenValue) {
      var digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(tokenValue)));
      return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    }
    async function pairingRequest(name, tokenHash) {
      try {
        return await request('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify({ p_token_hash: tokenHash }) });
      } catch (e) {
        var message = String(e && e.message || e);
        if (/PGRST202|Could not find the function|schema cache/i.test(message)) {
          var missing = new Error('ميزة QR غير مفعّلة في قاعدة Supabase المرتبطة. يلزم تطبيق الترحيل 023_mufassir_device_pairing.sql أولاً.');
          missing.code = 'PAIRING_MIGRATION_REQUIRED';
          throw missing;
        }
        throw e;
      }
    }
    async function createPairing() {
      var random = crypto.getRandomValues(new Uint8Array(32));
      var tokenValue = b64(random).split('+').join('-').split('/').join('_').replace(/=+$/g, '');
      var hash = await pairingHash(tokenValue);
      var expiry = await pairingRequest('mufassir_pairing_create', hash);
      return { token: tokenValue, expiresAt: expiry };
    }
    async function consumePairing(tokenValue) {
      if (!tokenValue || !/^[A-Za-z0-9_-]{40,50}$/.test(tokenValue)) throw new Error('رمز الربط غير صالح.');
      return pairingRequest('mufassir_pairing_consume', await pairingHash(tokenValue));
    }
    async function pairingStatus(tokenValue) {
      if (!tokenValue || !/^[A-Za-z0-9_-]{40,50}$/.test(tokenValue)) throw new Error('رمز الربط غير صالح.');
      return pairingRequest('mufassir_pairing_status', await pairingHash(tokenValue));
    }
    async function cancelPairing(tokenValue) {
      if (!tokenValue || !/^[A-Za-z0-9_-]{40,50}$/.test(tokenValue)) throw new Error('رمز الربط غير صالح.');
      var cancelled = await pairingRequest('mufassir_pairing_cancel', await pairingHash(tokenValue));
      if (cancelled !== true) throw new Error('تعذر إلغاء الرمز؛ قد تكون الجلسة منتهية أو الحساب مختلفاً.');
      return true;
    }

    function subjectOf(authState) { return String(authState && (authState.sub || authState.userId) || ''); }
    function remoteMetaId(subject) { return REMOTE_META_ID + ':' + encodeURIComponent(String(subject || '')); }
    var REMOTE_META_ID = 'mufassir.cloudRemoteMeta';
    async function fetchRemote(subject) {
      var account = subject || subjectOf(auth.status());
      var row = await request('/rest/v1/rpc/mufassir_sync_read_v2', { method: 'POST', body: '{}' }, account);
      return row && row.mode ? row : null;
    }
    async function fetchRemoteMeta(subject) {
      var account = subject || subjectOf(auth.status());
      var meta = await request('/rest/v1/rpc/mufassir_sync_meta_v2', { method: 'POST', body: '{}' }, account);
      if (!meta || meta.mode === 'none') return null;
      return { mode: String(meta.mode), version: Number(meta.version), updatedAt: String(meta.updatedAt || '') };
    }
    async function cachedRemoteMeta(subject) {
      try { var row = await get0('kv', remoteMetaId(subject)); return row ? { mode: String(row.mode || ''), version: Number(row.version), updatedAt: String(row.updatedAt || '') } : null; } catch (e) { return null; }
    }
    async function rememberRemoteMeta(meta, subject) {
      if (!meta) return;
      try { await put0('kv', { id: remoteMetaId(subject), mode: String(meta.mode || ''), version: Number(meta.version), updatedAt: String(meta.updatedAt || '') }); } catch (e) {}
    }
    function sameRemoteMeta(a, b) {
      return !!(a && b) && String(a.mode || '') === String(b.mode || '') &&
        Number(a.version) === Number(b.version) && String(a.updatedAt || '') === String(b.updatedAt || '');
    }
    async function localSnapshot() {
      var stores = {}, ops = await all0(META_STORE).catch(function () { return []; });
      for (var i = 0; i < DATA_STORES.length; i++) {
        var name = DATA_STORES[i], rows = await all0(name);
        stores[name] = rows.map(function (row) {
          // Never upload a granted local path, bridge endpoint, root id or native file handle.
          var safe = name === 'projects' ? cleanProject(row) : row;
          var op = ops.find(function (o) { return o.id === keyFor(name, row.id); });
          var fallback = Date.parse(row.updated || row.created || 0) || 0;
          return { id: String(row.id), updatedAt: Number(op && op.updatedAt) || fallback, value: safe };
        });
      }
      var selected = await get0('kv', 'mufassir.currentProjectId');
      var savedProviders = await get0('kv', 'mufassir.providers');
      var savedPrimary = await get0('kv', 'mufassir.provider');
      var preferences = cleanProviderSettings(savedProviders && savedProviders.value, savedPrimary && savedPrimary.value, Math.max(Number(savedProviders && savedProviders.updatedAt) || 0, Number(savedPrimary && savedPrimary.updatedAt) || 0));
      return { format: FORMAT, version: 1, stores: stores, ops: ops.filter(function (o) { return DATA_STORES.indexOf(o.store) >= 0; }), currentProjectId: selected ? selected.value : null, preferences: preferences };
    }
    // Stable serialization provides a deterministic final tie-break when
    // two devices have equal wall-clock timestamps. It does not claim which
    // edit is semantically newer; it only makes merge order-independent.
    function stableStringify(value) {
      if (value === null || typeof value !== 'object') return JSON.stringify(value);
      if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
      return '{' + Object.keys(value).sort().map(function (key) {
        return JSON.stringify(key) + ':' + stableStringify(value[key]);
      }).join(',') + '}';
    }
    function merge(local, remote) {
      local = local || { stores: {}, ops: [] }; remote = remote || { stores: {}, ops: [] };
      var operations = new Map();
      (local.ops || []).concat(remote.ops || []).forEach(function (op) {
        if (!op || !op.store || !op.recordId || DATA_STORES.indexOf(op.store) < 0) return;
        var k = keyFor(op.store, op.recordId), old = operations.get(k);
        var nextStamp = Number(op.updatedAt) || 0, oldStamp = Number(old && old.updatedAt) || 0;
        // Millisecond timestamps can collide when multiple local writes happen
        // in one tick. Resolve equal-time delete/upsert conflicts consistently:
        // deletion wins the tie, preventing a stale replica from resurrecting
        // a record merely because its upsert happened to be merged last.
        if (!old || nextStamp > oldStamp ||
          (nextStamp === oldStamp && op.deleted === true && old.deleted !== true) ||
          (nextStamp === oldStamp && op.deleted === old.deleted &&
            stableStringify(op) > stableStringify(old))) operations.set(k, op);
      });
      DATA_STORES.forEach(function (name) {
        var items = new Map();
        ((local.stores && local.stores[name]) || []).concat((remote.stores && remote.stores[name]) || []).forEach(function (rec) {
          if (!rec || rec.id == null) return;
          var k = keyFor(name, rec.id), op = operations.get(k);
          var old = items.get(String(rec.id));
          var stamp = Number(rec.updatedAt) || 0, priorStamp = Number(old && old.updatedAt) || 0;
          if (!old || stamp > priorStamp ||
            (stamp === priorStamp && stableStringify(rec) > stableStringify(old))) items.set(String(rec.id), rec);
        });
        var deleted = [];
        items.forEach(function (rec, id) { var op = operations.get(keyFor(name, id)); if (op && op.deleted && Number(op.updatedAt) >= Number(rec.updatedAt || 0)) deleted.push(id); });
        deleted.forEach(function (id) { items.delete(id); });
        if (!local.stores) local.stores = {};
        local.stores[name] = Array.from(items.values());
      });
      local.ops = Array.from(operations.values());
      var localPrefs = local.preferences || null, remotePrefs = remote.preferences || null;
      if (!localPrefs) local.preferences = remotePrefs;
      else if (remotePrefs) {
        var localPrefsStamp = Number(localPrefs.updatedAt) || 0, remotePrefsStamp = Number(remotePrefs.updatedAt) || 0;
        if (remotePrefsStamp > localPrefsStamp || (remotePrefsStamp === localPrefsStamp && stableStringify(remotePrefs) > stableStringify(localPrefs))) local.preferences = remotePrefs;
      }
      // A device may still point at a project deleted on another device.
      // Keep the local selection only if that project survived the merge;
      // otherwise fall back to the remote selection if it also survived.
      var availableProjects = new Set((local.stores.projects || []).map(function (record) { return String(record.id); }));
      var selectedCandidates = [local.currentProjectId, remote.currentProjectId];
      local.currentProjectId = null;
      for (var p = 0; p < selectedCandidates.length; p++) {
        var candidate = selectedCandidates[p];
        if (candidate != null && availableProjects.has(String(candidate))) {
          local.currentProjectId = candidate;
          break;
        }
      }
      return local;
    }
    async function seal(snapshot, aes, saltBytes) {
      var payload = JSON.parse(JSON.stringify(snapshot));
      (payload.stores && payload.stores.projects || []).forEach(function (record) { if (record && record.value) record.value = cleanProject(record.value); });
      var text = encoder.encode(JSON.stringify(payload));
      var packed = await maybeCompress(text), iv = crypto.getRandomValues(new Uint8Array(12));
      var cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: encoder.encode(FORMAT) }, aes, packed.data);
      return { ciphertext: b64(new Uint8Array(cipher)), iv: b64(iv), salt: b64(saltBytes), compressed: packed.compressed };
    }
    async function openRemote(row, aes) {
      var clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: encoder.encode(LEGACY_FORMAT) }, aes, unb64(row.ciphertext));
      // Compression is encoded in the decrypted envelope header, so unwrap first by trying plain JSON.
      var raw = bytes(clear), obj;
      try { obj = JSON.parse(decoder.decode(raw)); }
      catch (e) { raw = await maybeDecompress(raw, true); obj = JSON.parse(decoder.decode(raw)); }
      if (!obj || (obj.format !== LEGACY_FORMAT && obj.format !== FORMAT) || obj.version !== 1) throw new Error('صيغة النسخة السحابية غير معروفة.');
      return obj;
    }
    async function saveRemote(snapshot, existing, subject) {
      var result = await request('/rest/v1/rpc/mufassir_sync_write_v2', {
        method: 'POST',
        body: JSON.stringify({ p_payload: snapshot, p_expected_version: existing ? Number(existing.version) : null })
      }, subject);
      return Number(result);
    }
    async function applyMerged(snapshot) {
      silent = true;
      try {
        if (applySnapshot0) {
          await applySnapshot0(snapshot);
        } else {
        // Compatibility path for lightweight adapters without the atomic API.
        for (var i = 0; i < DATA_STORES.length; i++) {
          var name = DATA_STORES[i], records = (snapshot.stores && snapshot.stores[name]) || [];
          var remoteIds = new Set(records.map(function (r) { return String(r.id); }));
          var old = await all0(name);
          for (var j = 0; j < old.length; j++) if (!remoteIds.has(String(old[j].id))) await del0(name, old[j].id);
          for (var k = 0; k < records.length; k++) {
            var incoming = records[k].value, prior = old.filter(function (o) { return String(o.id) === String(records[k].id); })[0];
            if (name === 'projects' && prior && prior.workspace) incoming = Object.assign({}, incoming, { workspace: prior.workspace });
            await put0(name, incoming);
          }
        }
        await clear0(META_STORE);
        for (var m = 0; m < (snapshot.ops || []).length; m++) await put0(META_STORE, snapshot.ops[m]);
        if (snapshot.currentProjectId != null) {
          await put0('kv', { id: 'mufassir.currentProjectId', value: snapshot.currentProjectId });
        } else {
          await del0('kv', 'mufassir.currentProjectId');
        }
        }
        if (snapshot.preferences) {
          var safePrefs = cleanProviderSettings(snapshot.preferences.providers, (snapshot.preferences.providers || []).filter(function (p) { return p.id === snapshot.preferences.primaryId; })[0], snapshot.preferences.updatedAt);
          await put0('kv', { id: 'mufassir.providers', value: safePrefs.providers, updatedAt: safePrefs.updatedAt });
          var primary = safePrefs.providers.filter(function (p) { return p.id === safePrefs.primaryId; })[0] || null;
          await put0('kv', { id: 'mufassir.provider', value: primary, updatedAt: safePrefs.updatedAt });
        }
      } finally { silent = false; }
    }
    /* Device-remembered derived key: after the user enters the sync
       passphrase once and a sync succeeds, the derived (non-extractable)
       AES key + its salt are kept in this device's kv store so later sessions
       sync automatically on any edit without re-entering the passphrase.
       The passphrase itself is never stored. Sign-out deletes the key. */
    var STORED_KEY_ID = 'mufassir.cloudKey';
    async function loadStoredKey() {
      try {
        var row = await get0('kv', STORED_KEY_ID);
        if (!row || !row.key || !row.salt) return null;
        var k = row.key;
        if (k.type !== 'secret' || !k.algorithm || !k.usages) return null;
        var currentSub = (auth && auth.status ? (auth.status().sub || auth.status().userId || '') : '');
        if (row.sub && currentSub && row.sub !== String(currentSub)) { try { await del0('kv', STORED_KEY_ID); } catch (e) {} return null; }
        return { aesKey: k, saltBytes: unb64(row.salt) };
      } catch (e) { return null; }
    }
    async function persistKey(aesToStore, saltBytes, sub) {
      await put0('kv', { id: STORED_KEY_ID, key: aesToStore, salt: b64(saltBytes), sub: String(sub || '') });
    }
    async function clearStoredKey() { try { await del0('kv', STORED_KEY_ID); } catch (e) {} }

    var pollTimer = null, legacyBlocked = false, activeSubject = null;
    var ACCOUNT_BINDING_ID = 'mufassir.cloudAccount';
    async function ensureAccountBinding(subject) {
      var row = await get0('kv', ACCOUNT_BINDING_ID);
      var legacyKey = await get0('kv', STORED_KEY_ID);
      var keySubject = legacyKey && legacyKey.sub ? String(legacyKey.sub) : '';
      var kvRows = await all0('kv');
      var remotePrefix = REMOTE_META_ID + ':';
      var cachedOwners = kvRows.filter(function (item) {
        return item && typeof item.id === 'string' && item.id.indexOf(remotePrefix) === 0;
      }).map(function (item) {
        try { return decodeURIComponent(item.id.slice(remotePrefix.length)); } catch (e) { return ''; }
      }).filter(Boolean);
      var otherCachedOwner = cachedOwners.some(function (owner) { return owner !== String(subject); });
      if ((row && row.value && String(row.value) !== String(subject)) ||
          (keySubject && keySubject !== String(subject)) || otherCachedOwner) {
        var mismatch = new Error('هذا التخزين المحلي مرتبط بحساب Google آخر. استخدم ملف متصفح منفصلا للحساب الآخر حتى لا تختلط بيانات الحسابين.');
        mismatch.code = 'SYNC_ACCOUNT_MISMATCH';
        throw mismatch;
      }
      if (!row) await put0('kv', { id: ACCOUNT_BINDING_ID, value: String(subject), createdAt: Date.now() });
    }
    function startPolling() {
      if (pollTimer || typeof window === 'undefined') return;
      pollTimer = window.setInterval(async function () {
        if (!active || busy || !auth || !auth.status || !auth.status().googleReady) return;
        try {
          var subject = subjectOf(auth.status());
          var remote = await fetchRemoteMeta(subject);
          var cached = await cachedRemoteMeta(subject);
          if (legacyBlocked && remote && remote.mode === 'client-v1') return;
          if (remote && remote.mode === 'server-v1') legacyBlocked = false;
          if ((remote && !sameRemoteMeta(remote, cached)) || (!remote && cached)) notify();
        } catch (e) { report({ error: e.message || String(e) }); }
      }, 15000);
    }
    function stopPolling() {
      if (pollTimer && typeof window !== 'undefined') window.clearInterval(pollTimer);
      pollTimer = null;
    }
    async function syncNow() {
      if (busy) { resync = true; return { ok: false, busy: true }; }
      var s = auth && auth.status ? auth.status() : {};
      if (!s.googleReady) throw new Error('سجّل الدخول بحساب Google نفسه على الجهازين.');
      var subject = subjectOf(s);
      if (!subject) throw new Error('تعذر تحديد حساب Google الحالي.');
      if (keySubject && keySubject !== subject) {
        aesKey = null; keySalt = null; keySubject = null;
        await clearStoredKey();
      }
      busy = true;
      report({ signedIn: true, email: s.email || '', error: null });
      try {
        await ensureAccountBinding(subject);
        activeSubject = subject;
        var remoteMeta = await fetchRemoteMeta(subject);
        var cachedMeta = await cachedRemoteMeta(subject);
        var skipDownload = !!(remoteMeta && remoteMeta.mode === 'server-v1' && sameRemoteMeta(remoteMeta, cachedMeta));
        var remoteRow = remoteMeta && !skipDownload ? await fetchRemote(subject) : null;
        var remoteData = null;
        var useKey = aesKey, useSalt = keySalt;

        if (remoteRow && remoteRow.mode === 'server-v1') {
          remoteData = remoteRow.payload;
        } else if (remoteRow && remoteRow.mode === 'client-v1') {
          if (!useKey) {
            var stored = await loadStoredKey();
            if (stored) { useKey = stored.aesKey; useSalt = stored.saltBytes; }
          }
          if (!useKey) {
            var legacyError = new Error('توجد نسخة قديمة مشفرة. افتح الجهاز الذي سبق مزامنته؛ سيحولها تلقائيا إلى النظام الجديد دون طلب عبارة المزامنة.');
            legacyError.code = 'LEGACY_SYNC_KEY_REQUIRED';
            throw legacyError;
          }
          if (b64(useSalt) !== remoteRow.salt) throw new Error('مفتاح النسخة القديمة لا يطابق بياناتها؛ لم يتم تغيير أي بيانات.');
          try { remoteData = await openRemote(remoteRow, useKey); }
          catch (e) { if (e.name === 'OperationError') throw new Error('تعذر فك النسخة القديمة المحفوظة؛ لم يتم تغيير أي بيانات.'); throw e; }
        }

        var local = await localSnapshot();
        var merged = merge(local, remoteData);
        var saved = false;
        for (var attempt = 0; attempt < 3; attempt++) {
          try {
            version = await saveRemote(merged, remoteRow || (skipDownload ? remoteMeta : null), subject);
            saved = true;
            break;
          } catch (e) {
            if (!/SYNC_CONFLICT|40001/.test(String(e && e.message || e)) || attempt === 2) throw e;
            remoteRow = await fetchRemote(subject);
            if (!remoteRow) throw e;
            if (remoteRow.mode === 'server-v1') remoteData = remoteRow.payload;
            else {
              if (!useKey) {
                var conflictError = new Error('النسخة القديمة تغيرت أثناء المزامنة؛ افتح الجهاز السابق ليحولها تلقائيا.');
                conflictError.code = 'LEGACY_SYNC_KEY_REQUIRED';
                throw conflictError;
              }
              if (b64(useSalt) !== remoteRow.salt) throw new Error('مفتاح النسخة القديمة لا يطابق بياناتها؛ لم يتم تغيير أي بيانات.');
              remoteData = await openRemote(remoteRow, useKey);
            }
            merged = merge(await localSnapshot(), remoteData);
          }
        }
        if (!saved) throw new Error('تعذر إتمام المزامنة بعد عدة تعارضات متزامنة.');
        if (subjectOf(auth.status()) !== subject) throw new Error('تغير حساب Google أثناء المزامنة؛ أعد المحاولة للحساب الحالي.');
        await applyMerged(merge(await localSnapshot(), merged));
        try { await rememberRemoteMeta(await fetchRemoteMeta(subject), subject); } catch (e) {}
        aesKey = null; keySalt = null; keySubject = null; key = null;
        // Keep a previously stored legacy key on this device until all older tabs have upgraded.
        active = true;
        legacyBlocked = false;
        startPolling();
        report({ enabled: true, signedIn: true, email: s.email || '', lastSyncAt: new Date().toISOString(), error: null });
        if (typeof window !== 'undefined' && typeof window.MufassirRefreshAfterSync === 'function') await window.MufassirRefreshAfterSync();
        return { ok: true, version: version, records: DATA_STORES.reduce(function (n, name) { return n + (merged.stores[name] || []).length; }, 0) };
      } catch (e) {
        if (e && e.code === 'LEGACY_SYNC_KEY_REQUIRED') legacyBlocked = true;
        if (e && e.code === 'SYNC_ACCOUNT_MISMATCH') { active = false; activeSubject = null; clearTimeout(timer); stopPolling(); }
        report({ error: e.message || String(e) });
        throw e;
      } finally {
        busy = false;
        if (resync) { resync = false; notify(); }
      }
    }
    async function restoreStored() {
      var s = auth && auth.status ? auth.status() : {};
      if (!s.googleReady) return { ok: false, restored: false };
      try { await ensureAccountBinding(subjectOf(s)); }
      catch (e) { active = false; activeSubject = null; stopPolling(); report({ error: e.message || String(e) }); throw e; }
      if (!aesKey) {
        var stored = await loadStoredKey();
        if (stored) { aesKey = stored.aesKey; keySalt = stored.saltBytes; }
      }
      active = true;
      activeSubject = subjectOf(s);
      startPolling();
      return syncNow();
    }
    function signIn() { if (!auth || !auth.signInWithGoogle) return Promise.reject(new Error('تسجيل الدخول غير متاح.')); return auth.signInWithGoogle(); }
    function signOut() {
      active = false; activeSubject = null; key = null; aesKey = null; keySalt = null; keySubject = null; clearTimeout(timer); stopPolling();
      // Keep a legacy device key locally so a later sign-in to the same account can migrate an old snapshot.
      return auth && auth.signOut ? auth.signOut() : Promise.resolve();
    }
    function getStatus() { var s = auth && auth.status ? auth.status() : {}; return Object.assign({}, status, { signedIn: !!s.googleReady, email: s.email || '', version: version, autoKey: !!aesKey }); }
    if (auth && auth.onChange) auth.onChange(function (s) {
      var subject = subjectOf(s);
      report({ signedIn: !!s.googleReady, email: s.email || '', error: s.error || null });
      if (!s.googleReady || (activeSubject && subject && activeSubject !== subject)) {
        active = false; activeSubject = null; key = null; aesKey = null; keySalt = null; keySubject = null; legacyBlocked = false;
        clearTimeout(timer); stopPolling();
        if (s.googleReady) restoreStored().catch(function (e) { report({ error: e.message || String(e) }); });
      } else if (s.googleReady && !active) {
        restoreStored().catch(function (e) { report({ error: e.message || String(e) }); });
      }
    });
    if (typeof window !== 'undefined') window.addEventListener('online', function () { if (active) notify(); });
    // Returning to the app is the other natural pull trigger: changes made
    // on another device (e.g. a project deleted on mobile) merge in without
    // the user having to press start-sync again.
    if (typeof window !== 'undefined') window.addEventListener('visibilitychange', function () { if (active && typeof document !== 'undefined' && !document.hidden) notify(); });
    return { syncNow: syncNow, pull: pull, signIn: signIn, signOut: signOut, status: getStatus, merge: merge, createPairing: createPairing, consumePairing: consumePairing, pairingStatus: pairingStatus, cancelPairing: cancelPairing, restoreStored: restoreStored, enableAuto: function () { return restoreStored(); }, disableAuto: function () { active = false; activeSubject = null; key = null; aesKey = null; keySalt = null; clearTimeout(timer); stopPolling(); } };
  }
  return { create: create, deriveKey: deriveKey, DATA_STORES: DATA_STORES, cleanProviderSettings: cleanProviderSettings };
}));
