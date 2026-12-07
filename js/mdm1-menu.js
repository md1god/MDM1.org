/* MDM1 — floating site-menu handler.
   Loaded as an external script so pages with a strict Content-Security-Policy
   (script-src 'self', no 'unsafe-inline') can still open the menu. */
(function () {
  'use strict';

  function init() {
    var btn = document.getElementById('mdm1m-btn');
    var panel = document.getElementById('mdm1m-panel');
    if (!btn || !panel) return;

    function setOpen(open) {
      if (open) panel.classList.add('is-open');
      else panel.classList.remove('is-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    if (!btn.hasAttribute('aria-expanded')) setOpen(false);

    btn.addEventListener('click', function () {
      setOpen(!panel.classList.contains('is-open'));
    });

    document.addEventListener('click', function (event) {
      if (!panel.contains(event.target) && event.target !== btn && !btn.contains(event.target)) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && panel.classList.contains('is-open')) {
        setOpen(false);
        if (typeof btn.focus === 'function') btn.focus();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
