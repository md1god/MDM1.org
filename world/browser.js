(function () {
  'use strict';

  var frame = document.getElementById('world-frame');
  var viewer = document.getElementById('world-viewer');
  var strip = document.getElementById('mdm1-tabstrip');
  var historyPanel = document.getElementById('mdm1-history-panel');
  var historyList = document.getElementById('mdm1-history-list');
  var historyButton = document.getElementById('mdm1-browser-history');
  var historyClearButton = document.getElementById('mdm1-history-clear');
  var historyClearAllButton = document.getElementById('mdm1-history-clear-all');
  var address = document.getElementById('mdm1-address');
  var backButton = document.getElementById('mdm1-browser-back');
  var forwardButton = document.getElementById('mdm1-browser-forward');
  if (!frame || !viewer || !strip || !address || !backButton || !forwardButton) return;

  var STORAGE_KEY = 'mdm1_world_browser_state_v2';
  var MAX_TABS = 12;
  var MAX_HISTORY = 50;
  var tabs = [];
  var activeId = '';
  var serial = 0;
  var programmaticLoad = false;
  var homeUrl = location.origin + '/world/';

  function safeAddress(raw) {
    var value = String(raw || '').trim();
    if (!value || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value)) return '';
    var candidate = value;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      var first = candidate.split(/[/?#]/)[0];
      var looksLikeHost = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(first) ||
        /^(?:\[[0-9a-f:]+\]|[^.\s]+\.[^\s]+)(?::\d+)?$/i.test(first);
      candidate = looksLikeHost ? 'https://' + candidate : 'https://duckduckgo.com/?q=' + encodeURIComponent(candidate);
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
    try { return new URL(url).hostname.replace(/^www\./, ''); }
    catch (_) { return 'علامة تبويب جديدة'; }
  }

  function isPersistableUrl(raw) {
    if (typeof window.MDM1WorldCanPersistUrl === 'function') return window.MDM1WorldCanPersistUrl(raw);
    var safe = safeAddress(raw);
    if (!safe) return false;
    try {
      var url = new URL(safe);
      var sensitive = /^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|auth|authorization|code[_-]?verifier|code|session(?:id)?|api[_-]?key|client[_-]?secret|private[_-]?key|key|secret|password|one[_-]?time[_-]?password|otp|csrf|credential|jwt|signature|sig|nonce|state)$/i;
      var keys = [];
      url.searchParams.forEach(function (_, key) { keys.push(key); });
      if (keys.some(function (key) { return sensitive.test(key); })) return false;
      var fragment = url.hash.replace(/^#/, '');
      if (fragment.indexOf('=') !== -1) {
        var fragmentParams = new URLSearchParams(fragment);
        var fragmentKeys = [];
        fragmentParams.forEach(function (_, key) { fragmentKeys.push(key); });
        if (fragmentKeys.some(function (key) { return sensitive.test(key); })) return false;
      }
      return true;
    } catch (_) { return false; }
  }

  function currentTab() {
    return tabs.find(function (tab) { return tab.id === activeId; }) || null;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch];
    });
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 2,
        activeId: activeId,
        serial: serial,
        tabs: tabs.slice(-MAX_TABS).map(function (tab) {
          var history = tab.history.filter(isPersistableUrl).slice(-MAX_HISTORY);
          var url = isPersistableUrl(tab.url) ? tab.url : (history[history.length - 1] || '');
          var index = url ? history.indexOf(url) : -1;
          if (url && index < 0) { history.push(url); history = history.slice(-MAX_HISTORY); index = history.length - 1; }
          return { id: tab.id, url: url, title: tab.title, history: history, index: index };
        })
      }));
      return true;
    } catch (_) { return false; }
  }

  function restore() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!saved || saved.version !== 2 || !Array.isArray(saved.tabs)) return false;
      tabs = saved.tabs.slice(-MAX_TABS).map(function (item) {
        if (!item || typeof item !== 'object') return null;
        var history = Array.isArray(item.history) ? item.history.map(safeAddress).filter(isPersistableUrl).slice(-MAX_HISTORY) : [];
        var restoredUrl = isPersistableUrl(item.url) ? safeAddress(item.url) : '';
        var url = restoredUrl || history[history.length - 1] || '';
        if (url && history.indexOf(url) < 0) { history.push(url); history = history.slice(-MAX_HISTORY); }
        var requestedIndex = Number(item.index);
        var index = history.length ? (Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < history.length && history[requestedIndex] === url ? requestedIndex : history.indexOf(url)) : -1;
        if (index < 0 && history.length) index = history.length - 1;
        if (index >= 0) url = history[index];
        var id = /^t\d+$/.test(String(item.id || '')) ? String(item.id) : 't' + (++serial);
        var match = id.match(/^t(\d+)$/); if (match) serial = Math.max(serial, Number(match[1]) || 0);
        return { id: id, url: url, title: String(item.title || labelFor(url)).slice(0, 100), history: history, index: index };
      }).filter(Boolean);
      if (!tabs.length) return false;
      activeId = tabs.some(function (tab) { return tab.id === saved.activeId; }) ? saved.activeId : tabs[0].id;
      serial = Math.max(serial, Number(saved.serial) || 0);
      return true;
    } catch (_) { return false; }
  }

  function renderTabs() {
    strip.innerHTML = tabs.map(function (tab) {
      return '<div class="mdm1-tab-item" role="presentation">' +
        '<button type="button" class="mdm1-tab" role="tab" tabindex="' +
        (tab.id === activeId ? '0' : '-1') + '" data-tab-id="' +
        escapeHtml(tab.id) + '" aria-selected="' + (tab.id === activeId ? 'true' : 'false') + '">' +
        '<span>' + escapeHtml(tab.title || labelFor(tab.url)) + '</span></button>' +
        '<button type="button" class="mdm1-tab-close" data-close-tab="' + escapeHtml(tab.id) +
        '" aria-label="إغلاق ' + escapeHtml(tab.title || labelFor(tab.url)) + '" title="إغلاق علامة التبويب">×</button></div>';
    }).join('');
    var tab = currentTab();
    if (tab) address.value = tab.url || '';
    backButton.disabled = !tab || tab.index <= 0;
    forwardButton.disabled = !tab || tab.index < 0 || tab.index >= tab.history.length - 1;
    var external = document.getElementById('mdm1-browser-external');
    var copy = document.getElementById('mdm1-browser-copy');
    var bookmark = document.getElementById('mdm1-browser-bookmark');
    if (external) external.disabled = !tab || !tab.url;
    if (copy) copy.disabled = !tab || !tab.url;
    if (bookmark) {
      var saved = !!(tab && tab.url && window.MDM1WorldFavorites && window.MDM1WorldFavorites.isFavorite(tab.url));
      bookmark.disabled = !tab || !tab.url || !window.MDM1WorldFavorites;
      bookmark.textContent = saved ? '★ محفوظ' : '☆ مفضلة';
      bookmark.setAttribute('aria-pressed', saved ? 'true' : 'false');
    }
    if (historyButton) historyButton.disabled = !tab || !tabs.some(function (item) { return item.history.length > 0; });
    renderHistory();
  }

  function renderHistory() {
    if (!historyList) return;
    while (historyList.firstChild) historyList.removeChild(historyList.firstChild);
    var tab = currentTab();
    if (!tab || !tab.history.length) {
      var empty = document.createElement('div');
      empty.className = 'mdm1-history-empty';
      empty.textContent = 'لا يوجد سجل تصفح في علامة التبويب الحالية.';
      historyList.appendChild(empty);
      return;
    }
    for (var i = tab.history.length - 1; i >= 0; i -= 1) {
      (function (index, url) {
        var item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('data-history-index', String(index));
        item.setAttribute('aria-current', index === tab.index ? 'page' : 'false');
        var title = document.createElement('strong');
        title.textContent = labelFor(url);
        var addressText = document.createElement('span');
        addressText.textContent = url;
        item.appendChild(title);
        item.appendChild(addressText);
        historyList.appendChild(item);
      })(i, tab.history[i]);
    }
  }

  function loadTab(tab) {
    if (!tab) return;
    activeId = tab.id;
    renderTabs();
    if (tab.url) {
      programmaticLoad = true;
      frame.src = tab.url;
    } else {
      programmaticLoad = true;
      frame.src = 'about:blank';
    }
    persist();
  }

  function addTab(url, title) {
    if (tabs.length >= MAX_TABS) {
      var removable = tabs.findIndex(function (tab) { return tab.id !== activeId; });
      if (removable >= 0) tabs.splice(removable, 1);
      else if (tabs.length) tabs.shift();
    }
    var tab = { id: 't' + (++serial), url: url || '', title: title || (url ? labelFor(url) : 'علامة تبويب جديدة'), history: [], index: -1 };
    if (url) { tab.history.push(url); tab.index = 0; }
    tabs.push(tab);
    viewer.classList.add('active');
    document.documentElement.classList.add('world-viewing');
    loadTab(tab);
    if (!url) { address.value = ''; address.focus(); }
  }

  function navigate(raw, replace) {
    var url = safeAddress(raw);
    if (!url) {
      address.setCustomValidity('أدخل عنوان HTTPS صالحاً أو عبارة بحث.');
      address.reportValidity();
      return;
    }
    address.setCustomValidity('');
    var tab = currentTab();
    if (!tab) { addTab(url, labelFor(url)); return; }
    tab.history = tab.history.slice(0, tab.index + 1);
    if (replace && tab.index >= 0) tab.history[tab.index] = url;
    else { tab.history.push(url); tab.index = tab.history.length - 1; }
    tab.history = tab.history.slice(-MAX_HISTORY);
    tab.index = tab.history.length - 1;
    tab.url = url;
    tab.title = labelFor(url);
    loadTab(tab);
  }

  function openExternal() {
    var tab = currentTab();
    if (!tab || !tab.url) return;
    var link = document.createElement('a');
    link.href = tab.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    link.setAttribute('data-world-external', '1');
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function copyAddress() {
    var tab = currentTab();
    if (!tab || !tab.url) return;
    var value = tab.url;
    function fallbackCopy() {
      var input = document.createElement('textarea');
      input.value = value;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      var copied = false;
      try { copied = document.execCommand('copy') === true; } catch (_) {}
      input.remove();
      return copied;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () { showCopyResult(true); }, function () {
        showCopyResult(fallbackCopy());
      });
    } else { showCopyResult(fallbackCopy()); }
  }

  function showCopyResult(copied) {
    var status = document.getElementById('world-frame-status');
    if (status) {
      status.hidden = false;
      status.textContent = copied
        ? 'تم نسخ الرابط الحالي. إذا كان الموقع يمنع التضمين، استخدم «فتح خارجياً».'
        : 'لم يتمكن المتصفح من نسخ الرابط تلقائياً. حدّد الرابط من شريط العنوان وانسخه يدوياً.';
    }
  }

  if (!restore()) {
    tabs = [{ id: 't1', url: '', title: 'الرئيسية', history: [], index: -1 }];
    activeId = 't1';
    serial = 1;
  }
  renderTabs();
  var initial = currentTab();
  if (initial && initial.url) {
    programmaticLoad = true;
    frame.src = initial.url;
    viewer.classList.add('active');
    document.documentElement.classList.add('world-viewing');
  }
  persist();

  document.getElementById('mdm1-address-form').addEventListener('submit', function (event) {
    event.preventDefault();
    navigate(address.value, false);
  });
  document.getElementById('mdm1-browser-home').addEventListener('click', function () {
    var closeButton = document.getElementById('world-close');
    if (closeButton) closeButton.click();
  });
  document.getElementById('mdm1-browser-reload').addEventListener('click', function () {
    var tab = currentTab();
    if (tab && tab.url) { programmaticLoad = true; frame.src = tab.url; }
  });
  backButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab || tab.index <= 0) return;
    tab.index -= 1; tab.url = tab.history[tab.index]; tab.title = labelFor(tab.url); loadTab(tab);
  });
  forwardButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab || tab.index < 0 || tab.index >= tab.history.length - 1) return;
    tab.index += 1; tab.url = tab.history[tab.index]; tab.title = labelFor(tab.url); loadTab(tab);
  });
  document.getElementById('mdm1-browser-new-tab').addEventListener('click', function () { addTab('', 'علامة تبويب جديدة'); });
  var externalButton = document.getElementById('mdm1-browser-external');
  var copyButton = document.getElementById('mdm1-browser-copy');
  if (externalButton) externalButton.addEventListener('click', openExternal);
  if (copyButton) copyButton.addEventListener('click', copyAddress);
  var bookmarkButton = document.getElementById('mdm1-browser-bookmark');
  if (bookmarkButton) bookmarkButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab || !tab.url || !window.MDM1WorldFavorites) return;
    window.MDM1WorldFavorites.toggle(tab.url, tab.title || labelFor(tab.url));
    renderTabs();
  });
  if (historyClearButton) historyClearButton.addEventListener('click', function () {
    var tab = currentTab();
    if (!tab) return;
    tab.history = tab.url ? [tab.url] : [];
    tab.index = tab.url ? 0 : -1;
    persist();
    renderTabs();
    var status = document.getElementById('world-frame-status');
    if (status) {
      status.hidden = false;
      status.textContent = 'تم مسح سجل علامة التبويب الحالية مع الاحتفاظ بالصفحة المفتوحة.';
    }
  });
  if (historyClearAllButton) historyClearAllButton.addEventListener('click', function () {
    tabs.forEach(function (tab) {
      tab.history = tab.url && isPersistableUrl(tab.url) ? [tab.url] : [];
      tab.index = tab.history.length ? 0 : -1;
    });
    persist();
    renderTabs();
    var status = document.getElementById('world-frame-status');
    if (status) {
      status.hidden = false;
      status.textContent = 'تم مسح سجل جميع علامات التبويب مع الإبقاء على الصفحات المفتوحة.';
    }
  });
  if (historyButton && historyPanel) {
    historyButton.addEventListener('click', function () {
      var opening = historyPanel.hidden;
      historyPanel.hidden = !opening;
      historyButton.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) renderHistory();
    });
    historyPanel.addEventListener('click', function (event) {
      var item = event.target.closest('[data-history-index]');
      if (!item) return;
      var tab = currentTab();
      var index = Number(item.getAttribute('data-history-index'));
      if (!tab || !Number.isInteger(index) || index < 0 || index >= tab.history.length) return;
      tab.index = index;
      tab.url = tab.history[index];
      tab.title = labelFor(tab.url);
      historyPanel.hidden = true;
      historyButton.setAttribute('aria-expanded', 'false');
      loadTab(tab);
    });
  }

  strip.addEventListener('keydown', function (event) {
    var focused = event.target.closest('[data-tab-id]');
    if (!focused || !tabs.length) return;
    var currentIndex = tabs.findIndex(function (tab) { return tab.id === focused.getAttribute('data-tab-id'); });
    if (currentIndex < 0) return;
    var nextIndex = currentIndex;
    var rtl = document.documentElement.dir === 'rtl';
    if (event.key === 'ArrowRight') nextIndex = rtl ? Math.max(0, currentIndex - 1) : Math.min(tabs.length - 1, currentIndex + 1);
    else if (event.key === 'ArrowLeft') nextIndex = rtl ? Math.min(tabs.length - 1, currentIndex + 1) : Math.max(0, currentIndex - 1);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    loadTab(tabs[nextIndex]);
    var nextButton = strip.querySelector('[data-tab-id="' + tabs[nextIndex].id + '"]');
    if (nextButton) nextButton.focus();
  });

  strip.addEventListener('click', function (event) {
    var close = event.target.closest('[data-close-tab]');
    if (close) {
      event.stopPropagation();
      var id = close.getAttribute('data-close-tab');
      var index = tabs.findIndex(function (tab) { return tab.id === id; });
      if (index < 0) return;
      var wasActive = activeId === id;
      tabs.splice(index, 1);
      if (!tabs.length) { addTab('', 'علامة تبويب جديدة'); return; }
      var focusIndex = wasActive ? Math.max(0, index - 1) : Math.min(index, tabs.length - 1);
      if (wasActive) loadTab(tabs[focusIndex]);
      else { renderTabs(); persist(); }
      var focusTarget = strip.querySelector('[data-tab-id="' + tabs[focusIndex].id + '"]');
      if (focusTarget) focusTarget.focus();
      return;
    }
    var button = event.target.closest('[data-tab-id]');
    if (!button) return;
    var tab = tabs.find(function (item) { return item.id === button.getAttribute('data-tab-id'); });
    if (tab) loadTab(tab);
  });

  frame.addEventListener('load', function () {
    var tab = currentTab();
    if (!tab) return;
    if (programmaticLoad) { programmaticLoad = false; return; }
    var url = frame.src;
    if (!url || url === 'about:blank') return;
    var safe = safeAddress(url);
    if (!safe) return;
    if (tab.url !== safe) {
      tab.history = tab.history.slice(0, tab.index + 1);
      tab.history.push(safe);
      tab.history = tab.history.slice(-MAX_HISTORY);
      tab.index = tab.history.length - 1;
      tab.url = safe;
      tab.title = labelFor(safe);
      renderTabs();
      persist();
    }
  });

  document.addEventListener('keydown', function (event) {
    var key = event.key.toLowerCase();
    if (key === 'escape' && historyPanel && !historyPanel.hidden) {
      historyPanel.hidden = true;
      if (historyButton) historyButton.setAttribute('aria-expanded', 'false');
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    if (key === 'l') { event.preventDefault(); viewer.classList.add('active'); document.documentElement.classList.add('world-viewing'); address.focus(); address.select(); }
    if (key === 't') { event.preventDefault(); addTab('', 'علامة تبويب جديدة'); }
    if (key === 'w' && tabs.length > 1) {
      event.preventDefault();
      var tab = currentTab();
      if (!tab) return;
      var index = tabs.findIndex(function (item) { return item.id === tab.id; });
      tabs.splice(index, 1);
      loadTab(tabs[Math.max(0, index - 1)]);
    }
  });

  window.MDM1Browser = {
    open: function (url, title) {
      var safe = safeAddress(url);
      if (!safe) return false;
      var active = currentTab();
      if (active && !active.url) {
        active.url = safe;
        active.title = title || labelFor(safe);
        active.history = [safe];
        active.index = 0;
        viewer.classList.add('active');
        document.documentElement.classList.add('world-viewing');
        loadTab(active);
      } else addTab(safe, title || labelFor(safe));
      return true;
    },
    navigate: navigate,
    getTabCount: function () { return tabs.length; },
    getTabs: function () { return tabs.map(function (tab) { return { title: tab.title, url: tab.url, active: tab.id === activeId }; }); }
  };
})();
