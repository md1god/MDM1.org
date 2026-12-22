/* MDM1 — floating site-menu handler.
   Loaded as an external script so pages with a strict Content-Security-Policy
   (script-src 'self', no 'unsafe-inline') can still open the menu.

   The curated links live in the page itself. On first open this script also
   lazily loads /data/site-menu.json (built by scripts/build-site-menu.js) so
   the menu can search every app, tool and page on the site. */
(function () {
  'use strict';
  if (window.__mdm1MenuInit) return;
  window.__mdm1MenuInit = true;

  var INDEX_URL = '/data/site-menu.json';
  var GROUP_LABEL = { apps: 'تطبيقات', tools: 'أدوات', pages: 'صفحات' };
  var GROUP_ICON = { apps: '🧩', tools: '🛠️', pages: '📄' };
  var PER_GROUP = 30;

  function normalize(value) {
    return String(value || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .toLowerCase();
  }

  function init() {
    var btn = document.getElementById('mdm1m-btn');
    var panel = document.getElementById('mdm1m-panel');
    if (!btn || !panel) return;

    var input = document.getElementById('mdm1m-q');
    var results = document.getElementById('mdm1m-results');
    var curated = document.getElementById('mdm1m-curated');
    var counts = document.getElementById('mdm1m-counts');

    // Keep the menu button anchored to its CSS position.
    // A small touch-screen pointer movement must never drag it off the visible page.
    try { localStorage.removeItem('mdm1m-pos'); } catch (e) { /* storage unavailable */ }
    btn.style.left = '';
    btn.style.top = '';
    btn.style.right = '1.5rem';
    btn.style.bottom = '1.5rem';
    btn.style.touchAction = 'manipulation';

    function setOpen(open) {
      if (open) { placePanel(); panel.classList.add('is-open'); }
      else panel.classList.remove('is-open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      panel.setAttribute('aria-hidden', open ? 'false' : 'true');
      if ('inert' in panel) panel.inert = !open;
      if (open && input) {
        try { input.focus({ preventScroll: true }); } catch (e) { try { input.focus(); } catch (ignored) {} }
      }
    }

    if (!btn.hasAttribute('aria-expanded')) setOpen(false);
    else setOpen(panel.classList.contains('is-open'));

    function normalizePath(pathname) {
      var p = String(pathname || '');
      try { p = decodeURIComponent(p); } catch (e) { /* keep the raw path */ }
      if (p.endsWith('/index.html')) p = p.slice(0, -10) || '/';
      if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
      return p;
    }
    var currentPath = normalizePath(window.location.pathname);
    panel.querySelectorAll('a[href]').forEach(function (link) {
      var url;
      try { url = new URL(link.getAttribute('href'), window.location.href); } catch (e) { return; }
      if (url.origin === window.location.origin && normalizePath(url.pathname) === currentPath) {
        link.classList.add('is-current');
        link.setAttribute('aria-current', 'page');
      }
    });

    // One click handler owns the open/close state.
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(!panel.classList.contains('is-open'));
      loadIndex();
    });

    document.addEventListener('click', function (event) {
      if (event.target === btn || btn.contains(event.target)) beforeClick = panel.classList.contains('is-open');
    }, true);

    btn.addEventListener('click', function () {
      var now = panel.classList.contains('is-open');
      if (beforeClick !== null && now !== beforeClick) { beforeClick = null; return; }
      beforeClick = null;
      setOpen(!now);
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

    if (!input || !results) return;

    var index = null;      // { apps:[], tools:[], pages:[] }
    var loading = false;
    var failed = false;

    function loadIndex() {
      if (index || loading || failed) return;
      loading = true;
      fetch(INDEX_URL, { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          loading = false;
          if (!data || !data.groups) { failed = true; return; }
          index = data.groups;
          if (counts) {
            var c = data.counts || {};
            counts.textContent = '🔎 ' + (c.apps || 0) + ' تطبيق · ' + (c.tools || 0) + ' أداة · ' + (c.pages || 0) + ' صفحة';
            counts.removeAttribute('hidden');
          }
          if (input.value.trim()) render(input.value);
        })
        .catch(function () { loading = false; failed = true; });
    }

    function matches(item, q) {
      var hay = item.__n;
      if (hay == null) { hay = item.__n = normalize(item.t + ' ' + item.s); }
      return hay.indexOf(q) >= 0;
    }

    function render(raw) {
      var q = normalize(raw.trim());
      if (q.length < 2) {
        results.hidden = true;
        results.innerHTML = '';
        if (curated) curated.hidden = false;
        return;
      }
      if (!index) { loadIndex(); return; }
      if (curated) curated.hidden = true;
      results.hidden = false;

      var html = '';
      var total = 0;
      ['apps', 'tools', 'pages'].forEach(function (group) {
        var list = index[group] || [];
        var hits = [];
        for (var i = 0; i < list.length && hits.length < PER_GROUP; i++) {
          if (matches(list[i], q)) hits.push(list[i]);
        }
        if (!hits.length) return;
        total += hits.length;
        html += '<div class="mdm1m-group">' + GROUP_ICON[group] + ' ' + GROUP_LABEL[group] + ' <span>' + hits.length + '</span></div>';
        for (var j = 0; j < hits.length; j++) {
          var href = safeSiteHref(hits[j].u);
          if (!href) continue;
          html += '<a href="' + href + '">' + escapeHtml(hits[j].t) + '</a>';
        }
      });
      results.innerHTML = html || '<div class="mdm1m-empty">لا نتائج — جرّب كلمة أخرى</div>';
      if (counts) counts.textContent = total ? (total + ' نتيجة') : 'لا نتائج';
    }

    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    }

    // Menu destinations come from a generated JSON index. Accept only same-origin
    // root-relative paths; reject protocol-relative, executable and malformed URLs.
    // Return an HTML-escaped attribute value because the menu is rendered as markup.
    function safeSiteHref(value) {
      var raw = String(value == null ? '' : value).trim();
      if (!raw || raw.charAt(0) !== '/' || raw.slice(0, 2) === '//' ||
          /[\u0000-\u0020\u007f"'<>\\]/.test(raw)) return '';
      try {
        var url = new URL(raw, window.location.origin);
        if (url.origin !== window.location.origin ||
            (url.protocol !== 'https:' && url.protocol !== 'http:')) return '';
        return escapeHtml(url.pathname + url.search + url.hash);
      } catch (_) {
        return '';
      }
    }

    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { render(input.value); }, 90);
    });
    input.addEventListener('focus', function () { loadIndex(); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && input.value) {
        input.value = '';
        render('');
        event.stopPropagation();
      }
    });

    btn.addEventListener('click', loadIndex);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
