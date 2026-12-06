/* Unified safe HTML helpers for Office. No markup from data is trusted. */
(function () {
  'use strict';
  var HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var OFFICIAL_ONION = Object.freeze([
    'duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion',
    '2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion',
    'www.facebookwkhpilnemxj7asaniu7vnjjbiltxjqhye3mhbshg7kx5tfyd.onion',
    'protonmailrmez3lotccipshtkleegetolb73fuirgj7r4o4vfu7ozyd.onion'
  ]);
  var ALLOWED_TAGS = Object.freeze({
    a:1, abbr:1, b:1, blockquote:1, br:1, code:1, dd:1, div:1, dl:1, dt:1, em:1,
    figcaption:1, figure:1, h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, hr:1, i:1,
    kbd:1, li:1, mark:1, ol:1, p:1, pre:1, q:1, s:1, small:1, span:1, strong:1,
    sub:1, sup:1, table:1, tbody:1, td:1, tfoot:1, th:1, thead:1, tr:1, u:1, ul:1
  });
  var ALLOWED_ATTRS = Object.freeze({ title:1, dir:1, lang:1, colspan:1, rowspan:1, start:1, type:1 });
  var LOCAL_HOST = /^(?:localhost|localhost\.localdomain|\[::1\]|::1|127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|10(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|0\.0\.0\.0|169\.254\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)|192\.168\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)|172\.(?:1[6-9]|2\d|3[01])\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d))$/i;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return HTML_ENTITIES[c]; });
  }
  // Escape the JavaScript string before HTML-attribute encoding. HTML entities
  // are decoded before the inline handler is parsed, so apostrophes must remain
  // backslash-escaped rather than being represented as &#39;.
  function jsAttr(value) {
    var js = String(value == null ? '' : value)
      .replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      .replace(/\r/g, '\\r').replace(/\n/g, '\\n')
      .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return js.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function safeUrl(value, options) {
    options = options || {};
    var raw = String(value == null ? '' : value).trim();
    if (!raw || raw.length > 2048 || /[\u0000-\u001f\u007f]/.test(raw)) return '';
    var hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
    var isProtocolRelative = raw.slice(0, 2) === '//';
    var isRelative = !hasScheme;
    if (isProtocolRelative || (isRelative && !options.allowRelative)) return '';
    try {
      var base = options.base || (typeof location !== 'undefined' && location.href) || 'https://mdm1.org/';
      var u = new URL(raw, base);
      var scheme = u.protocol.toLowerCase();
      var host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
      if (u.username || u.password) return '';
      if (scheme === 'https:' && hasScheme) {
        if (/(?:^|\.)onion$/.test(host) && OFFICIAL_ONION.indexOf(host) === -1 && !options.allowAnyOnion) return '';
        return u.href;
      }
      if (scheme === 'http:' && hasScheme && /(?:^|\.)onion$/.test(host)) {
        return (OFFICIAL_ONION.indexOf(host) !== -1 || options.allowAnyOnion) ? u.href : '';
      }
      if (scheme === 'http:' && hasScheme && options.allowLocal && (LOCAL_HOST.test(host) || /^(?:\.local|\.internal)$/.test(host))) return u.href;
      if (isRelative && options.allowRelative && scheme === (typeof location !== 'undefined' ? location.protocol : 'https:') && u.origin === (typeof location !== 'undefined' ? location.origin : u.origin)) return u.href;
      return '';
    } catch (e) { return ''; }
  }
  function sanitizeHtml(html) {
    var template = document.createElement('template');
    template.innerHTML = String(html == null ? '' : html);
    var walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT);
    var remove = [];
    while (walker.nextNode()) {
      var node = walker.currentNode;
      if (node.nodeType === Node.COMMENT_NODE) { remove.push(node); continue; }
      var tag = node.tagName.toLowerCase();
      if (!ALLOWED_TAGS[tag]) { remove.push(node); continue; }
      Array.prototype.slice.call(node.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        if (name.indexOf('on') === 0 || name === 'style' || name === 'srcdoc' || name === 'formaction' || name === 'xmlns') { node.removeAttribute(attr.name); return; }
        if (name === 'href') {
          var clean = safeUrl(attr.value, { allowRelative: true });
          if (!clean) node.removeAttribute(attr.name); else node.setAttribute(attr.name, clean);
          return;
        }
        if (!ALLOWED_ATTRS[name] && name.indexOf('data-') !== 0) node.removeAttribute(attr.name);
      });
    }
    remove.forEach(function (node) { if (node.parentNode) node.parentNode.removeChild(node); });
    return template.innerHTML;
  }
  function replaceChildren(node, text) { if (!node) return; node.replaceChildren(document.createTextNode(text == null ? '' : String(text))); }
  var api = { esc: esc, escAttr: esc, jsAttr: jsAttr, safeUrl: safeUrl, sanitizeHtml: sanitizeHtml, replaceChildren: replaceChildren, officialOnion: OFFICIAL_ONION };
  window.MDM1Sanitize = api;
  window.esc = window.esc || esc;
  window.escAttr = window.escAttr || esc;
  window.jsAttr = window.jsAttr || jsAttr;
  window.safeUrl = window.safeUrl || safeUrl;
  window.sanitizeHtml = window.sanitizeHtml || sanitizeHtml;
})();
, 'i');

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return HTML_ENTITIES[c]; });
  }
  // Escape the JavaScript string before HTML-attribute encoding. HTML entities
  // are decoded before the inline handler is parsed, so apostrophes must remain
  // backslash-escaped rather than being represented as &#39;.
  function jsAttr(value) {
    var js = String(value == null ? '' : value)
      .replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      .replace(/\r/g, '\\r').replace(/\n/g, '\\n')
      .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return js.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function safeUrl(value, options) {
    options = options || {};
    var raw = String(value == null ? '' : value).trim();
    if (!raw || raw.length > 2048 || /[\u0000-\u001f\u007f]/.test(raw)) return '';
    var hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
    var isProtocolRelative = raw.slice(0, 2) === '//';
    var isRelative = !hasScheme;
    if (isProtocolRelative || (isRelative && !options.allowRelative)) return '';
    try {
      var base = options.base || (typeof location !== 'undefined' && location.href) || 'https://mdm1.org/';
      var u = new URL(raw, base);
      var scheme = u.protocol.toLowerCase();
      var host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
      if (u.username || u.password) return '';
      if (scheme === 'https:' && hasScheme) {
        if (/(?:^|\.)onion$/.test(host) && OFFICIAL_ONION.indexOf(host) === -1 && !options.allowAnyOnion) return '';
        return u.href;
      }
      if (scheme === 'http:' && hasScheme && /(?:^|\.)onion$/.test(host)) {
        return (OFFICIAL_ONION.indexOf(host) !== -1 || options.allowAnyOnion) ? u.href : '';
      }
      if (scheme === 'http:' && hasScheme && options.allowLocal && (LOCAL_HOST.test(host) || /^(?:\.local|\.internal)$/.test(host))) return u.href;
      if (isRelative && options.allowRelative && scheme === (typeof location !== 'undefined' ? location.protocol : 'https:') && u.origin === (typeof location !== 'undefined' ? location.origin : u.origin)) return u.href;
      return '';
    } catch (e) { return ''; }
  }
  function sanitizeHtml(html) {
    var template = document.createElement('template');
    template.innerHTML = String(html == null ? '' : html);
    var walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT);
    var remove = [];
    while (walker.nextNode()) {
      var node = walker.currentNode;
      if (node.nodeType === Node.COMMENT_NODE) { remove.push(node); continue; }
      var tag = node.tagName.toLowerCase();
      if (!ALLOWED_TAGS[tag]) { remove.push(node); continue; }
      Array.prototype.slice.call(node.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        if (name.indexOf('on') === 0 || name === 'style' || name === 'srcdoc' || name === 'formaction' || name === 'xmlns') { node.removeAttribute(attr.name); return; }
        if (name === 'href') {
          var clean = safeUrl(attr.value, { allowRelative: true });
          if (!clean) node.removeAttribute(attr.name); else node.setAttribute(attr.name, clean);
          return;
        }
        if (!ALLOWED_ATTRS[name] && name.indexOf('data-') !== 0) node.removeAttribute(attr.name);
      });
    }
    remove.forEach(function (node) { if (node.parentNode) node.parentNode.removeChild(node); });
    return template.innerHTML;
  }
  function replaceChildren(node, text) { if (!node) return; node.replaceChildren(document.createTextNode(text == null ? '' : String(text))); }
  var api = { esc: esc, escAttr: esc, jsAttr: jsAttr, safeUrl: safeUrl, sanitizeHtml: sanitizeHtml, replaceChildren: replaceChildren, officialOnion: OFFICIAL_ONION };
  window.MDM1Sanitize = api;
  window.esc = window.esc || esc;
  window.escAttr = window.escAttr || esc;
  window.jsAttr = window.jsAttr || jsAttr;
  window.safeUrl = window.safeUrl || safeUrl;
  window.sanitizeHtml = window.sanitizeHtml || sanitizeHtml;
})();
