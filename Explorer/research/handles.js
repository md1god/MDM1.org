/* المفسّر — persist & restore File System Access API handles + bridge links (Phase 3).
   FileSystemDirectoryHandle is structured-cloneable -> stored in IndexedDB (NOT JSON, NOT localStorage).
   On restore: re-check permission; request clearly; path text alone != permission; per-project isolation;
   NOT shown as connected unless permission actually available; data kept on link loss. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirHandles = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function keyFor(projectId) { return 'mufassir.fs.' + projectId; }
  function bridgeKeyFor(projectId) { return 'mufassir.bridge.' + projectId; }

  /* save a directory handle (browser IDB stores structured clone; never serialized to repo/logs) */
  function saveHandle(store, projectId, handle) { return store.put('kv', { id: keyFor(projectId), projectId: projectId, value: handle }); }
  async function getHandle(store, projectId) { try { var r = await store.get('kv', keyFor(projectId)); return r ? r.value : null; } catch (e) { return null; } }
  function clearHandle(store, projectId) { return store.del('kv', keyFor(projectId)); }

  /* permission state WITHOUT requesting (queryPermission) */
  async function queryPermission(handle, mode) { if (!handle || typeof handle.queryPermission !== 'function') return 'unknown'; try { return await handle.queryPermission({ mode: mode || 'readwrite' }); } catch (e) { return 'unknown'; } }
  /* explicitly request permission (must be called from a user gesture) */
  async function requestPermission(handle, mode) { if (!handle || typeof handle.requestPermission !== 'function') return 'unknown'; try { return await handle.requestPermission({ mode: mode || 'readwrite' }); } catch (e) { return 'denied'; } }
  function isGranted(state) { return state === 'granted'; }

  /* Restore a previously picked directory for a project. Returns {handle, permission, connected, restored}. */
  async function restoreHandle(store, projectId, mode) {
    var handle = await getHandle(store, projectId);
    if (!handle) return { handle: null, permission: 'unknown', connected: false, restored: false, reason: 'no-saved-handle' };
    var permission = await queryPermission(handle, mode || 'readwrite');
    // Verify the handle is still usable WITHOUT granting broader access and
    // WITHOUT getDirectoryHandle('.') (rejected by the File System Access API).
    var connected = false;
    if (isGranted(permission)) {
      try {
        if (typeof handle.values === 'function') { await handle.values().next(); connected = true; }
        else if (typeof handle.keys === 'function') { await handle.keys().next(); connected = true; }
        else connected = true;                                  // cannot probe further; trust granted permission
      } catch (e) { connected = false; }
    }
    return { handle: handle, permission: permission, connected: connected, restored: true };
  }

  /* Ensure usable permission; optionally request from a user action. */
  async function ensureRestored(store, projectId, mode, requestIfNeeded) {
    var r = await restoreHandle(store, projectId, mode);
    if (!r.handle) return r;
    if (!isGranted(r.permission) && requestIfNeeded) { r.permission = await requestPermission(r.handle, mode); r.connected = isGranted(r.permission); }
    return r;
  }

  /* ---- secure local bridge persistence (token kept in encrypted secrets by caller; NOT here) ---- */
  function saveBridgeLink(store, projectId, link) { return store.put('kv', { id: bridgeKeyFor(projectId), projectId: projectId, value: { baseUrl: link.baseUrl, rootId: link.rootId, readonly: !!link.readonly } }); }
  async function getBridgeLink(store, projectId) { try { var r = await store.get('kv', bridgeKeyFor(projectId)); return r ? r.value : null; } catch (e) { return null; } }
  function clearBridgeLink(store, projectId) { return store.del('kv', bridgeKeyFor(projectId)); }

  return { keyFor: keyFor, saveHandle: saveHandle, getHandle: getHandle, clearHandle: clearHandle, queryPermission: queryPermission, requestPermission: requestPermission, isGranted: isGranted, restoreHandle: restoreHandle, ensureRestored: ensureRestored, saveBridgeLink: saveBridgeLink, getBridgeLink: getBridgeLink, clearBridgeLink: clearBridgeLink };
}));
