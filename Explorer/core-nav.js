/* Core CEO — back-button + close (✕) handling.
   Phone Back closes the top open layer first, then returns to Home, and only
   exits after a second press. Security gates (passphrase / vault) are never closed. */
(function () {
  'use strict';
  var armed = false, armTimer = null;
  var LAYERS = '#mobileMoreSheet:not(.hidden), .modal:not(.hidden), .office-modal, .pwa-install-modal';
  function isGate(el) {
    return !!(el.querySelector && el.querySelector('.auth-card')) ||
      /vault|gate|lock/i.test(el.id + ' ' + el.className);
  }
  function openLayers() {
    return Array.prototype.filter.call(document.querySelectorAll(LAYERS), function (el) {
      return el.offsetParent !== null || getComputedStyle(el).position === 'fixed' ? !isGate(el) : false;
    });
  }
  function closeLayer(el) {
    if (el.id === 'mobileMoreSheet' || el.classList.contains('modal')) { el.classList.add('hidden'); if (el.id === 'coreSettingsModal') el.remove(); }
    else el.remove();
  }
  function toast(msg) {
    var t = document.createElement('div');
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.textContent = msg;
    t.setAttribute('style', 'position:fixed;bottom:84px;left:50%;transform:translateX(-50%);background:#222;color:#fff;padding:9px 16px;border-radius:999px;font-size:13px;z-index:2147483000;box-shadow:0 4px 16px rgba(0,0,0,.4)');
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 1800);
  }
  function push() { try { history.pushState({ core: 1 }, '', location.href); } catch (e) {} }
  function activeTab() { var p = document.querySelector('.tab-panel.active'); return p ? p.id.replace(/^tab-/, '') : 'today'; }

  window.addEventListener('popstate', function () {
    var layers = openLayers();
    if (layers.length) { closeLayer(layers[layers.length - 1]); push(); return; }
    if (activeTab() !== 'today' && typeof window.switchTab === 'function') { window.switchTab('today'); push(); return; }
    if (!armed) {
      armed = true; push(); toast('اضغط رجوع مرة أخرى للخروج');
      clearTimeout(armTimer); armTimer = setTimeout(function () { armed = false; }, 2000);
    }
    /* second press inside the window: no re-push, the browser leaves */
  });

  /* ✕ on every closable layer */
  function hasExistingClose(el, card) {
    if (el.id === 'mobileMoreSheet' && el.querySelector('#mobileMoreClose')) return true;
    return !!card.querySelector('.core-x, .modal-close, .close-btn, .office-modal-close, [data-close], [aria-label="إغلاق"], [aria-label="Close"], .modal-header button, .modal-head button, .office-modal-header button');
  }
  function addClose(el) {
    if (el.__coreX || isGate(el)) return;
    var card = el.querySelector('.modal-card, .office-modal-card, .mobile-more-card') || el;
    el.__coreX = true;
    el.addEventListener('click', function (e) { if (e.target === el) closeLayer(el); });
    if (hasExistingClose(el, card)) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'core-x'; b.setAttribute('aria-label', 'إغلاق'); b.textContent = '✕';
    b.addEventListener('click', function (e) { e.stopPropagation(); closeLayer(el); });
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    card.insertBefore(b, card.firstChild);
  }
  function scan() { Array.prototype.forEach.call(document.querySelectorAll('.modal, .office-modal, .pwa-install-modal'), addClose); }
  var scanScheduled = false;
  function scheduleScan(mutations) {
    if (scanScheduled) return;
    var hasEl = !mutations || mutations.some(function (m) {
      return Array.prototype.some.call(m.addedNodes, function (n) { return n.nodeType === 1; });
    });
    if (!hasEl) return;
    scanScheduled = true;
    var run = function () { scanScheduled = false; scan(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 50);
  }
  function init() {
    scan();
    push();
    var target = document.body || document.documentElement;
    if (typeof MutationObserver !== 'undefined' && target) {
      new MutationObserver(scheduleScan).observe(target, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
