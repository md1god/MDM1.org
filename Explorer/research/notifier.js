/* Explorer — notifications. Opt-in (the browser asks the user), local only: no push server, nothing is sent anywhere.
 * Used for: a new app version, a finished discovery run, a finished sound reading. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirNotify = api;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';
  var KEY = 'mufassir.notify';
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function supported() { return !!(root.Notification && typeof root.Notification.requestPermission === 'function'); }
  function permission() { return supported() ? root.Notification.permission : 'unsupported'; }
  function wanted() { var s = store(); try { return !s || s.getItem(KEY) !== 'off'; } catch (e) { return true; } }
  function setWanted(on) { var s = store(); try { if (s) s.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* storage unavailable */ } }
  function active() { return supported() && permission() === 'granted' && wanted(); }
  function status() {
    var p = permission();
    if (p === 'unsupported') return 'unsupported';
    if (p === 'denied') return 'denied';
    if (p === 'granted') return wanted() ? 'on' : 'off';
    return 'ask';
  }
  async function enable() {
    if (!supported()) return 'unsupported';
    var p = root.Notification.permission;
    if (p === 'default') { try { p = await root.Notification.requestPermission(); } catch (e) { p = root.Notification.permission; } }
    if (p === 'granted') setWanted(true);
    return status();
  }
  function disable() { setWanted(false); return status(); }
  /* options: tag (replaces an older one), hiddenOnly (skip while the app is in front), force (ignore the opt-out switch is NOT allowed) */
  async function notify(title, body, options) {
    options = options || {};
    if (!active()) return false;
    if (options.hiddenOnly && root.document && root.document.visibilityState === 'visible') return false;
    var opt = { body: String(body || ''), tag: options.tag || 'mufassir', icon: 'icons/explorer-192.png', badge: 'icons/explorer-192.png', lang: 'ar', dir: 'rtl', renotify: !!options.tag, data: { url: options.url || './' } };
    try {
      var nav = root.navigator;
      if (nav && nav.serviceWorker && nav.serviceWorker.getRegistration) {
        var reg = await nav.serviceWorker.getRegistration();
        if (reg && reg.showNotification) { await reg.showNotification(String(title), opt); return true; }
      }
      var n = new root.Notification(String(title), opt);
      n.onclick = function () { try { root.focus(); n.close(); } catch (e) { /* ignore */ } };
      return true;
    } catch (e) { return false; }
  }
  return { supported: supported, permission: permission, status: status, enable: enable, disable: disable, active: active, notify: notify };
}));
