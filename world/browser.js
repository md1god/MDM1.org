/* Core Code World — in-app browser (PWA). No server needed.
   Every app button / address-bar entry opens inside the app in a full-screen browser view
   (address bar, back, forward, reload, close, Android back button).
   Limit that no web page can bypass: sites that send X-Frame-Options / frame-ancestors refuse to be shown inside
   another page. For the sites known to do that we show a clear card with a one-tap "open directly" button. */
(function () {
  'use strict';
  if (window.MDM1AndroidShell && window.MDM1AndroidShell.openNative) return; /* a real native shell exists: let it handle links */

  /* Sites that refuse to be embedded (X-Frame-Options / CSP frame-ancestors). Matches the domain and its subdomains. */
  var BLOCKED = ['google.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'linkedin.com', 'github.com',
    'netflix.com', 'youtube.com', 'paypal.com', 'amazon.com', 'reddit.com', 'discord.com', 'tiktok.com', 'chatgpt.com',
    'openai.com', 'claude.ai', 'spotify.com', 'twitch.tv', 'zoom.us', 'microsoft.com', 'live.com', 'office.com',
    'whatsapp.com', 'telegram.org', 'binance.com', 'coinbase.com', 'stripe.com', 'apple.com', 'pinterest.com'];

  var css = '.mv{position:fixed;inset:0;z-index:100000;display:none;flex-direction:column;background:#0b0b09;color:#f5f0e5;font-family:inherit}' +
    '.mv.on{display:flex}' +
    '.mv-bar{display:flex;gap:6px;align-items:center;direction:ltr;padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) 8px max(8px,env(safe-area-inset-left));background:#17150f;border-bottom:1px solid rgba(232,197,108,.2)}' +
    '.mv-bar button{flex:0 0 auto;min-width:40px;height:40px;border:1px solid rgba(232,197,108,.25);border-radius:10px;background:transparent;color:#f0d58d;font:inherit;font-size:1.05rem;cursor:pointer;padding:0 8px}' +
    '.mv-bar button:disabled{opacity:.35;cursor:default}' +
    '.mv-addr{flex:1;min-width:0;height:40px;box-sizing:border-box;background:#090a08;color:#fff;border:1px solid rgba(232,197,108,.4);border-radius:10px;padding:0 12px;font:inherit;font-size:16px;direction:ltr;text-align:left}' +
    '.mv-prog{height:3px;width:0;background:linear-gradient(90deg,#f0d58d,#b78b35);transition:width .3s,opacity .3s}' +
    '.mv-note{display:flex;align-items:center;gap:8px;padding:6px 12px;background:#241d0d;color:#e8d5a3;font-size:.78rem;line-height:1.6;direction:rtl}' +
    '.mv-note span{flex:1}.mv-note button{border:1px solid rgba(232,197,108,.3);border-radius:8px;background:transparent;color:#f0d58d;font:inherit;font-size:.78rem;padding:4px 10px;cursor:pointer;white-space:nowrap}' +
    '.mv-body{flex:1 1 auto;position:relative;min-height:0;background:#fff}' +
    '.mv-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff}' +
    '.mv-card{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:#0b0b09;direction:rtl}' +
    '.mv-card.on{display:flex}.mv-card h3{margin:0;color:#e8c56c;font-size:1.15rem}.mv-card p{margin:0;max-width:420px;color:#d0c9b9;line-height:1.9;font-size:.92rem}' +
    '.mv-card .mv-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var root, frame, addr, prog, note, card, cardTitle, cardText, btnBack, btnFwd;
  var hist = [], idx = -1, isOpen = false, current = '', progTimer = null;

  function priv(h) {
    h = String(h || '').toLowerCase();
    if (!h || h === 'localhost' || h.indexOf(':') !== -1 || /^[\d.]+$/.test(h)) return true;
    return /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|onion)$/.test(h);
  }
  function parse(v) {
    v = String(v || '').trim();
    if (!v) return null;
    var raw = v;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      if (/^[^\s\/]+\.[a-z]{2,}(\/\S*)?$/i.test(raw)) raw = 'https://' + raw;
      else raw = 'https://duckduckgo.com/?q=' + encodeURIComponent(v);
    }
    var u;
    try { u = new URL(raw); } catch (e) { return null; }
    if (u.protocol === 'http:') u.protocol = 'https:';
    if (u.protocol !== 'https:' || u.username || u.password || priv(u.hostname)) return null;
    return u;
  }
  function isBlocked(u) {
    var h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (h === 'youtube.com' || h === 'm.youtube.com') { if (/^\/embed\//.test(u.pathname)) return false; }
    if (h === 'youtube-nocookie.com') return false;
    return BLOCKED.some(function (d) { return h === d || h.slice(-(d.length + 1)) === '.' + d; });
  }
  function ytEmbed(u) {
    var h = u.hostname.toLowerCase().replace(/^www\.|^m\./, ''), id = '';
    if (h === 'youtu.be') id = u.pathname.slice(1);
    else if (h === 'youtube.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
      else if (/^\/(shorts|live)\//.test(u.pathname)) id = u.pathname.split('/')[2] || '';
    }
    return /^[\w-]{6,20}$/.test(id) ? 'https://www.youtube-nocookie.com/embed/' + id : '';
  }
  function ownSite(u) {
    var h = u.hostname.toLowerCase();
    return h === location.hostname || h === 'mdm1.org' || h.slice(-9) === '.mdm1.org';
  }

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.className = 'mv'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'المتصفح');
    root.innerHTML = '<div class="mv-bar"><button type="button" id="mvBack" aria-label="رجوع">←</button><button type="button" id="mvFwd" aria-label="للأمام">→</button>' +
      '<input class="mv-addr" id="mvAddr" type="text" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="شريط العنوان">' +
      '<button type="button" id="mvReload" aria-label="تحديث">⟳</button><button type="button" id="mvClose" aria-label="إغلاق">✕</button></div>' +
      '<div class="mv-prog" id="mvProg"></div>' +
      '<div class="mv-note" id="mvNote"><span>إن ظهرت صفحة فارغة فالموقع يمنع العرض داخل أي تطبيق ويب.</span><button type="button" id="mvDirect">افتح مباشرة ↗</button><button type="button" id="mvNoteX" aria-label="إخفاء">✕</button></div>' +
      '<div class="mv-body"><iframe class="mv-frame" id="mvFrame" title="المتصفح" referrerpolicy="strict-origin-when-cross-origin" ' +
      'sandbox="allow-scripts allow-forms allow-same-origin allow-downloads allow-modals allow-presentation" ' +
      'allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write"></iframe>' +
      '<div class="mv-card" id="mvCard"><h3 id="mvCardTitle"></h3><p id="mvCardText"></p><div class="mv-row"><button type="button" class="world-btn" id="mvCardDirect">افتح مباشرة ↗</button><button type="button" class="world-btn" id="mvCardTry" style="background:transparent;color:#f0d58d;border:1px solid rgba(232,197,108,.4)">جرّب داخل التطبيق</button></div></div></div>';
    document.body.appendChild(root);
    frame = root.querySelector('#mvFrame'); addr = root.querySelector('#mvAddr'); prog = root.querySelector('#mvProg');
    note = root.querySelector('#mvNote'); card = root.querySelector('#mvCard');
    cardTitle = root.querySelector('#mvCardTitle'); cardText = root.querySelector('#mvCardText');
    btnBack = root.querySelector('#mvBack'); btnFwd = root.querySelector('#mvFwd');

    btnBack.onclick = function () { goBack(); };
    btnFwd.onclick = function () { if (idx < hist.length - 1) { idx++; load(hist[idx], false); } };
    root.querySelector('#mvReload').onclick = function () { if (current) load(current, true); };
    root.querySelector('#mvClose').onclick = function () { closeViewer(); };
    root.querySelector('#mvDirect').onclick = openDirect;
    root.querySelector('#mvCardDirect').onclick = openDirect;
    root.querySelector('#mvCardTry').onclick = function () { if (current) load(current, true, true); };
    root.querySelector('#mvNoteX').onclick = function () { note.style.display = 'none'; };
    addr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(addr.value); addr.blur(); } });
    addr.addEventListener('focus', function () { try { addr.select(); } catch (e) {} });
    frame.addEventListener('load', function () {
      if (!current || frame.getAttribute('src') === 'about:blank') return;
      prog.style.width = '100%';
      clearTimeout(progTimer); progTimer = setTimeout(function () { prog.style.opacity = '0'; }, 400);
    });
    document.addEventListener('keydown', function (e) { if (isOpen && e.key === 'Escape') closeViewer(); });
    window.addEventListener('popstate', function () {
      if (!isOpen) return;
      if (idx > 0) { idx--; load(hist[idx], false); try { history.pushState({ mdm1v: 1 }, ''); } catch (e) {} }
      else hide();
    });
  }

  function updateNav() { btnBack.disabled = false; btnFwd.disabled = idx >= hist.length - 1; }
  function showCard(title, text, canTry) {
    cardTitle.textContent = title; cardText.textContent = text;
    root.querySelector('#mvCardTry').style.display = canTry ? '' : 'none';
    root.querySelector('#mvCardDirect').style.display = canTry ? '' : 'none';
    card.classList.add('on'); frame.setAttribute('src', 'about:blank'); prog.style.opacity = '0';
  }
  function load(href, force, tryAnyway) {
    var u = parse(href);
    if (!u) { current = ''; addr.value = String(href || ''); showCard('رابط غير مسموح', 'يُسمح فقط بروابط HTTPS الخارجية العامة.', false); updateNav(); return; }
    /* First-party pages also stay in the in-app browser; only the explicit
       "open directly" action may leave the PWA experience. */
    current = u.href; addr.value = u.href; updateNav();
    var embed = ytEmbed(u);
    if (!embed && !tryAnyway && isBlocked(u)) {
      showCard(u.hostname.replace(/^www\./, ''), 'هذا الموقع يمنع عرضه داخل أي تطبيق ويب (سياسة من الموقع نفسه، وليست عطلاً هنا). افتحه مباشرة، أو جرّب العرض داخل التطبيق على أي حال.', true);
      return;
    }
    card.classList.remove('on');
    clearTimeout(progTimer); prog.style.opacity = '1'; prog.style.width = '30%';
    var target = embed || u.href;
    if (force && frame.getAttribute('src') === target) { frame.setAttribute('src', 'about:blank'); setTimeout(function () { frame.setAttribute('src', target); }, 30); }
    else frame.setAttribute('src', target);
  }
  function go(v) {
    var u = parse(v);
    var href = u ? u.href : String(v || '').trim();
    if (!href) return;
    hist = hist.slice(0, idx + 1); hist.push(href); idx = hist.length - 1;
    load(href, false);
  }
  function goBack() { if (idx > 0) { idx--; load(hist[idx], false); } else closeViewer(); }
  function openDirect() {
    if (!current) return;
    var w = null; try { w = window.open(current, '_blank', 'noopener,noreferrer'); } catch (e) {}
    if (!w) location.assign(current);
  }
  function hide() {
    if (!root) return;
    isOpen = false; root.classList.remove('on'); frame.setAttribute('src', 'about:blank'); current = '';
    document.documentElement.style.overflow = '';
  }
  function closeViewer() {
    var had = isOpen; hide();
    if (had) { try { if (history.state && history.state.mdm1v) history.back(); } catch (e) {} }
  }
  function openViewer(url) {
    build();
    hist = []; idx = -1; note.style.display = '';
    isOpen = true; root.classList.add('on'); document.documentElement.style.overflow = 'hidden';
    try { history.pushState({ mdm1v: 1 }, ''); } catch (e) {}
    go(url);
  }

  window.MDM1AndroidShell = { openNative: openViewer, webBrowser: true };
})();
