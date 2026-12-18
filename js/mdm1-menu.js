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

    // ── Floating button: drag it anywhere; the position is remembered and the panel opens next to it.
    var POS_KEY = 'mdm1m-pos';
    var justDragged = false;
    btn.style.touchAction = 'none';
    function clampPos(x, y) {
      var w = btn.offsetWidth || 48, h = btn.offsetHeight || 48;
      return { x: Math.max(6, Math.min(window.innerWidth - w - 6, x)), y: Math.max(6, Math.min(window.innerHeight - h - 6, y)) };
    }
    function placePanel() {
      if (!btn.style.left) return;               // never moved: keep the stylesheet position
      var r = btn.getBoundingClientRect();
      var pw = Math.min(panel.offsetWidth || 260, window.innerWidth - 12);
      var left = Math.max(6, Math.min(window.innerWidth - pw - 6, r.left + r.width / 2 - pw / 2));
      panel.style.left = left + 'px';
      panel.style.right = 'auto';
      if (r.top < window.innerHeight / 2) {      // button in the upper half: open downward
        panel.style.top = (r.bottom + 8) + 'px';
        panel.style.bottom = 'auto';
        panel.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 16) + 'px';
      } else {                                    // lower half: open upward
        panel.style.bottom = (window.innerHeight - r.top + 8) + 'px';
        panel.style.top = 'auto';
        panel.style.maxHeight = Math.max(160, r.top - 16) + 'px';
      }
    }
    function applyPos(x, y) {
      var c = clampPos(x, y);
      btn.style.left = c.x + 'px'; btn.style.top = c.y + 'px';
      btn.style.right = 'auto'; btn.style.bottom = 'auto';
      placePanel();
    }
    try {
      var saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') applyPos(saved.x, saved.y);
    } catch (e) { /* storage unavailable */ }
    window.addEventListener('resize', function () {
      if (btn.style.left) applyPos(parseFloat(btn.style.left), parseFloat(btn.style.top));
    });
    (function () {
      var sx = 0, sy = 0, ox = 0, oy = 0, down = false, moved = false;
      btn.addEventListener('pointerdown', function (e) {
        if (e.button != null && e.button > 0) return;
        down = true; moved = false;
        sx = e.clientX; sy = e.clientY;
        var r = btn.getBoundingClientRect(); ox = r.left; oy = r.top;
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      btn.addEventListener('pointermove', function (e) {
        if (!down) return;
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        moved = true;
        applyPos(ox + dx, oy + dy);
      });
      function end() {
        if (!down) return;
        down = false;
        if (moved) {
          justDragged = true;
          setTimeout(function () { justDragged = false; }, 350);
          try { localStorage.setItem(POS_KEY, JSON.stringify({ x: parseFloat(btn.style.left), y: parseFloat(btn.style.top) })); } catch (err) { /* ignore */ }
        }
      }
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      // A drag must not also count as a click (registered first, in the capture phase, so it wins).
      document.addEventListener('click', function (e) {
        if (justDragged && (e.target === btn || btn.contains(e.target))) {
          e.stopImmediatePropagation(); e.preventDefault();
        }
      }, true);
    })();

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

    // Older pages bind their own toggle in an inline handler. If that handler
    // already flipped the panel during this click, don't flip it again (two
    // toggles would cancel out). Record the state in the capture phase, before
    // any target listener runs.
    var beforeClick = null;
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
