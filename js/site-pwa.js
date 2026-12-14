/* Registers the homepage service worker (app shell + visited pages).
   Office, world and Explorer keep their own runtimes; sw.js bypasses them. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {
      /* PWA is an enhancement; the site keeps working without it. */
    });
  });
})();
