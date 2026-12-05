/* المفسّر — automatic safe folder synchronization (Phase 2).
   Debounce + no overlapping syncs + safe reconnect + per-project + no deletion on incomplete events.
   Bridge: uses /mufassir-api/changes. Browser File System API (no events): periodic light safe rescan.
   Honest state; NOT shown as auto-sync when not working. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirAutoSync = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(fsx, kb, projectId, opts) {
    opts = opts || {};
    var rel = opts.rel || '';
    var debounceMs = opts.debounceMs != null ? opts.debounceMs : 500;
    var pollMs = opts.pollMs != null ? opts.pollMs : 3000;
    var canWatch = typeof fsx.changes === 'function' || opts.forceWatch === true;
    var mode = opts.mode || (canWatch ? 'watch+poll' : 'periodic-rescan+manual');
    var active = false, syncing = false, pending = false, seq = 0, timer = null, interval = null, current = null;
    var state = { active: false, mode: mode, status: 'stopped', lastError: null, lastSyncAt: null, since: 0, projectId: projectId, rel: rel, syncing: false };

    function set(s, e) { state.status = s; state.syncing = syncing; if (e !== undefined) state.lastError = e; if (opts.onState) try { opts.onState(getState()); } catch (x) {} }

    function schedule(ms) { if (!active) return; clearTimeout(timer); timer = setTimeout(function () { scanNow('event'); }, ms == null ? debounceMs : ms); }

    async function scanNow(reason) {
      if (!active) return null;
      if (syncing && current) { try { await current; } catch (e) {} }                     // wait for in-flight; NO overlap
      if (!active) return null;
      syncing = true; set('syncing'); current = null;
      var result = null;
      try {
        current = kb.scanFolder(fsx, projectId, rel);
        result = await current;
        state.lastSyncAt = new Date().toISOString();
        syncing = false;
        set(result && result.ok ? 'ok' : 'partial', result && result.ok ? null : (result && (result.failed[0] || result.errors[0]) ? (result.failed[0] || result.errors[0]).message : null));
      } catch (e) {
        syncing = false;
        set('error', e.message || String(e));
      }
      if (pending) { pending = false; schedule(0); }
      if (opts.onSync) try { opts.onSync(result, reason); } catch (e) {}
      return result;
    }

    async function pollChanges() {
      if (!active || syncing) return;
      if (typeof fsx.changes !== 'function') { schedule(0); return; }  // fallback periodic rescan
      try {
        var wasDisconnected = state.status === 'disconnected';
        var d = await fsx.changes(state.since);
        state.since = (d && d.seq != null) ? d.seq : state.since;
        if (wasDisconnected) {
          set('ok', null);
          schedule(0);
        } else if (d && d.changes && d.changes.length) {
          schedule(debounceMs);
        } else if (state.status !== 'syncing') {
          set(state.status, null);
        }
      } catch (e) { set('disconnected', e.message || String(e)); /* keep data; safe scan won't wipe; will retry */ }
    }

    function start() {
      if (active) return api; active = true; state.active = true; pending = false;
      set('ok', null);
      schedule(0);                                                   // initial safe scan
      interval = setInterval(pollChanges, pollMs);
      return api;
    }
    function stop() { active = false; state.active = false; clearTimeout(timer); clearInterval(interval); timer = null; interval = null; syncing = false; pending = false; set('stopped', null); return api; }
    async function syncNow() { if (syncing && current) { try { await current; } catch (e) {} } return scanNow('manual'); }
    function getState() { return JSON.parse(JSON.stringify(state)); }

    var api = { start: start, stop: stop, syncNow: syncNow, getState: getState, mode: mode, projectId: projectId, rel: rel };
    return api;
  }

  return { create: create };
}));
