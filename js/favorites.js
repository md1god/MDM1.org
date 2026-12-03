/* Favorites are kept only in this browser: no account, no server. */
(() => {
  'use strict';
  const KEY = 'mdm1_favorites_v1';
  let favorites = [];
  try {
    const old = JSON.parse(localStorage.getItem('mdm1_account_v1') || '{}').favorites;   // carry over, then drop the old profile
    favorites = JSON.parse(localStorage.getItem(KEY) || 'null') || old || [];
    localStorage.setItem(KEY, JSON.stringify(favorites));
    localStorage.removeItem('mdm1_account_v1');
  } catch (_) {}
  const render = () => {
    document.querySelectorAll('[data-favorite-count]').forEach(el => { el.textContent = favorites.length; });
    document.querySelectorAll('[data-favorite-id]').forEach(el => {
      const active = favorites.includes(el.dataset.favoriteId);
      el.classList.toggle('is-favorite', active);
      el.setAttribute('aria-pressed', String(active));
      el.title = active ? 'إزالة من المفضلة' : 'حفظ في المفضلة';
    });
  };
  const toggleFavorite = id => {
    if (!id) return;
    favorites = favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id];
    try { localStorage.setItem(KEY, JSON.stringify(favorites)); } catch (_) {}
    render();
  };
  document.addEventListener('click', event => {
    const fav = event.target.closest('[data-favorite-id]');
    if (fav) { event.preventDefault(); toggleFavorite(fav.dataset.favoriteId); }
  });
  window.MDM1Account = { state: { get favorites() { return favorites; } }, toggleFavorite, render };
  render();
})();
