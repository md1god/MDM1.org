/* MDM1 Browser Agent — visible, user-supervised content script.
   Password fields are never read. fill_credential writes into the field inside
   this extension and reports only "done" or "failed". */
'use strict';
(function () {
  if (window.__mdm1AgentBar) return;
  window.__mdm1AgentBar = true;
  var bar = document.createElement('div');
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#7a1010;color:#fff;font:14px sans-serif;padding:8px 12px;display:flex;gap:10px;align-items:center;direction:rtl';
  var label = document.createElement('span');
  label.textContent = '⚠️ الوكيل يتحكم الآن — يمكنك الإيقاف واستلام السيطرة يدوياً';
  var stop = document.createElement('button');
  stop.textContent = '🛑 إيقاف';
  bar.appendChild(label); bar.appendChild(stop);
  (document.body || document.documentElement).appendChild(bar);
  function halt() { chrome.runtime.sendMessage({ type: 'stop' }); bar.remove(); window.__mdm1AgentBar = false; }
  stop.addEventListener('click', halt);

  function field(selector) {
    var el;
    try { el = document.querySelector(String(selector || '')); } catch (e) { return null; }
    return el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? el : null;
  }
  function typeText(el, value) {
    var setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value') && Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set;
    if (setter) setter.call(el, String(value || '')); else el.value = String(value || '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function act(message) {
    var p = message.params || {};
    if (message.action === 'read_visible_text') {
      var text = String(document.body && document.body.innerText || '').slice(0, 4000);
      return Promise.resolve({ ok: true, text: text });
    }
    if (message.action === 'fill_credential') {
      var input = field(p.selector);
      /* Write only. Never read value, type, cookies or localStorage. */
      if (!input) return Promise.resolve({ ok: false, code: 'FIELD_NOT_FOUND' });
      var value = String(p.value || '');
      if (!value) return Promise.resolve({ ok: false, code: 'NO_VALUE' });
      typeText(input, value);
      return Promise.resolve({ ok: true });
    }
    if (message.action === 'click') {
      var target = field(p.selector) || (function () { try { return document.querySelector(String(p.selector || '')); } catch (e) { return null; } })();
      if (!target) return Promise.resolve({ ok: false, code: 'TARGET_NOT_FOUND' });
      target.click();
      return Promise.resolve({ ok: true });
    }
    if (message.action === 'type') {
      var t = field(p.selector);
      if (!t) return Promise.resolve({ ok: false, code: 'FIELD_NOT_FOUND' });
      typeText(t, p.value);
      return Promise.resolve({ ok: true });
    }
    return Promise.resolve({ ok: false, code: 'ACTION_NOT_ALLOWED' });
  }
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (message && message.type === 'agent_stop') { halt(); sendResponse({ ok: true }); return; }
    if (message && message.type === 'act') {
      act(message).then(sendResponse).catch(function (e) { sendResponse({ ok: false, code: e.message }); });
      return true;
    }
  });
})();
