(function () {
  'use strict';
  var frame = document.getElementById('world-frame');
  var viewer = document.getElementById('world-viewer');
  if (!frame || !viewer) return;

  var tabs = [];
  var activeId = '';
  var serial = 0;
  var switching = false;
  var homeUrl = location.origin + '/world/';
  var address = document.getElementById('mdm1-address');
  var strip = document.getElementById('mdm1-tabstrip');
  var backButton = document.getElementById('mdm1-browser-back');
  var forwardButton = document.getElementById('mdm1-browser-forward');

  function currentTab() {
    return tabs.find(function (tab) { return tab.id === activeId; }) || null;
  }
  function safeAddress(raw) {
    var value = String(raw || '').trim();
    if (!value || value.length > 2048 || /[\u0000-\u0020]/.test(value)) return '';
    var candidate = value;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      candidate = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(candidate)
        ? 'https://' + candidate
        : (/^[^\s.]+\.[^\s]+$/.test(candidate) ? 'https://' + candidate : 'https://duckduckgo.com/?q=' + encodeURIComponent(candidate));
    }
    if (typeof window.MDM1BrowserSafeUrl === 'function') return window.MDM1BrowserSafeUrl(candidate);
    try {
      var url = new URL(candidate);
      if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return '';
      var host = url.hostname.toLowerCase();
      if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') ||
          /^(127\.|10\.|192\.168\.|169\.254\.)/.test(host) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '::1') return '';
      return url.href;
    } catch (_) { return ''; }
  }
  function labelFor(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return 'علامة تبويب جديدة'; }
  }
  function renderTabs() {
    if (!strip) return;
    strip.innerHTML = tabs.map(function (tab) {
      return '<button type="button" class="mdm1-tab" role="tab" data-tab-id="' +
        tab.id + '" aria-selected="' + (tab.id === activeId ? 'true' : 'false') + '">' +
        '<span>' + escapeHtml(tab.title || labelFor(tab.url)) + '</span>' +
        '<span class="mdm1-tab-close" role="button" tabindex="-1" data-close-tab="' + tab.id + '" aria-label="إغلاق">×</span></button>';
    }).join('');
    var tab = currentTab();
    if (address && tab) address.value = tab.url || '';
    backButton.disabled = !tab || tab.index <= 0;
    forwardButton.disabled = !tab || tab.index >= tab.history.length - 1;
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch];
    });
  }
  function setActive(tab, load) {
    if (!tab) return;
    activeId = tab.id;
    if (load && tab.url) {
      switching = true;
      frame.src = tab.url;
    }
    renderTabs();
  }
  function addTab(url, title) {
    var tab = { id: 't' + (++serial), url: url || '', title: title || '', history: [], index: -1 };
    if (url) { tab.history.push(url); tab.index = 0; }
    tabs.push(tab);
    setActive(tab, !!url);
    viewer.classList.add('active');
    document.documentElement.classList.add('world-viewing');
    if (url) frame.src = url;
    else {
      frame.src = 'about:blank';
      if (address) { address.value = ''; address.focus(); }
    }
  }
  function navigate(raw, replace) {
    var url = safeAddress(raw);
    if (!url) {
      if (address) { address.setCustomValidity('أدخل عنوان HTTPS صالحاً أو عبارة بحث.'); address.reportValidity(); }
      return;
    }
    if (address) address.setCustomValidity('');
    var tab = currentTab();
    if (!tab) { addTab(url, labelFor(url)); return; }
    tab.history = tab.history.slice(0, tab.index + 1);
    if (replace && tab.index >= 0) tab.history[tab.index] = url;
    else { tab.history.push(url); tab.index = tab.history.length - 1; }
    tab.url = url;
    tab.title = labelFor(url);
    switching = true;
    frame.src = url;
    renderTabs();
  }

  tabs.push({ id: 't1', url: '', title: 'الرئيسية', history: [], index: -1 });
  activeId = 't1';
  renderTabs();

  document.getElementById('mdm1-address-form').addEventListener('submit', function (event) {
    event.preventDefault();
    navigate(address.value, false);
  });
  document.getElementById('mdm1-browser-home').addEventListener('click', function () {
    var closeButton = document.getElementById('world-close');
    if (closeButton) closeButton.click();
  });
  document.getElementById('mdm1-browser-reload').addEventListener('click', function () {
    if (frame.src && frame.src !== 'about:blank') frame.src = frame.src;
  });
  backButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab || tab.index <= 0) return;
    tab.index -= 1; tab.url = tab.history[tab.index]; switching = true; frame.src = tab.url; renderTabs();
  });
  forwardButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab || tab.index >= tab.history.length - 1) return;
    tab.index += 1; tab.url = tab.history[tab.index]; switching = true; frame.src = tab.url; renderTabs();
  });
  document.getElementById('mdm1-browser-new-tab').addEventListener('click', function () { addTab('', 'علامة تبويب جديدة'); });
  strip.addEventListener('click', function (event) {
    var close = event.target.closest('[data-close-tab]');
    if (close) {
      event.stopPropagation();
      var id = close.getAttribute('data-close-tab');
      var index = tabs.findIndex(function (tab) { return tab.id === id; });
      if (index < 0) return;
      tabs.splice(index, 1);
      if (!tabs.length) { addTab('', 'علامة تبويب جديدة'); return; }
      if (activeId === id) setActive(tabs[Math.max(0, index - 1)], true);
      else renderTabs();
      return;
    }
    var button = event.target.closest('[data-tab-id]');
    if (!button) return;
    var tab = tabs.find(function (item) { return item.id === button.getAttribute('data-tab-id'); });
    if (tab) setActive(tab, true);
  });
  frame.addEventListener('load', function () {
    var tab = currentTab();
    if (!tab || switching) { switching = false; renderTabs(); return; }
    var url = frame.src;
    if (!url || url === 'about:blank') return;
    if (tab.url !== url) {
      tab.history = tab.history.slice(0, tab.index + 1);
      tab.history.push(url);
      tab.index = tab.history.length - 1;
      tab.url = url;
      tab.title = labelFor(url);
    }
    renderTabs();
  });
  document.addEventListener('keydown', function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault(); viewer.classList.add('active'); if (address) { address.focus(); address.select(); }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 't') {
      event.preventDefault(); addTab('', 'علامة تبويب جديدة');
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'w' && tabs.length > 1) {
      event.preventDefault(); var tab = currentTab(); if (tab) {
        tabs = tabs.filter(function (item) { return item.id !== tab.id; });
        setActive(tabs[tabs.length - 1], true);
      }
    }
  });
  window.MDM1Browser = {
    open: function (url, title) { var safe = safeAddress(url); if (safe) addTab(safe, title || labelFor(safe)); },
    getTabCount: function () { return tabs.length; }
  };
})();
