/* Explorer ↔ NOVA research bridge.
 * Stores raw observations and NOVA run artifacts in the active Explorer project.
 * This is a persistence/integration adapter, NOT a NOVA interpreter or a semantic decoder.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExplorerNovaBridge = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_BYTES = 2 * 1024 * 1024;
  var MAX_DEPTH = 24;
  var ALLOWED_KINDS = ['observation', 'nova-run', 'hypothesis', 'comparison'];

  function cleanJson(value, depth) {
    depth = depth || 0;
    if (depth > MAX_DEPTH) throw new Error('بيانات التجربة متداخلة أكثر من الحد المسموح');
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('القيم الرقمية يجب أن تكون محدودة وصالحة');
      return value;
    }
    if (Array.isArray(value)) return value.map(function (v) { return cleanJson(v, depth + 1); });
    if (typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
      var out = {};
      Object.keys(value).forEach(function (key) {
        if (['__proto__', 'prototype', 'constructor'].indexOf(key) >= 0) throw new Error('مفتاح بيانات غير مسموح');
        out[key] = cleanJson(value[key], depth + 1);
      });
      return out;
    }
    throw new Error('يسمح بحفظ بيانات JSON فقط؛ لا تحفظ كائنات تنفيذية أو ملفات مباشرة');
  }

  function byteLength(value) {
    var text = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  function makeId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return 'nova-' + crypto.randomUUID();
    return 'nova-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function Bridge(options) {
    options = options || {};
    if (!options.store || typeof options.store.put !== 'function' || typeof options.store.all !== 'function') {
      throw new Error('ExplorerNovaBridge يحتاج إلى MufassirStore');
    }
    this.store = options.store;
    this.projectId = String(options.projectId || '').trim();
    if (!this.projectId) throw new Error('معرّف مشروع Explorer مطلوب');
    this.clock = typeof options.now === 'function' ? options.now : function () { return new Date().toISOString(); };
  }

  Bridge.prototype.save = function (input) {
    input = input || {};
    var kind = String(input.kind || 'observation');
    if (ALLOWED_KINDS.indexOf(kind) < 0) throw new Error('نوع سجل NOVA غير معروف');
    var payload = cleanJson(input.payload == null ? {} : input.payload);
    var metadata = cleanJson(input.metadata == null ? {} : input.metadata);
    var record = {
      id: makeId(),
      projectId: this.projectId,
      type: 'nova-experiment',
      kind: kind,
      title: String(input.title || 'تجربة NOVA').slice(0, 180),
      createdAt: this.clock(),
      source: String(input.source || 'explorer').slice(0, 100),
      payload: payload,
      metadata: metadata,
      status: String(input.status || 'captured').slice(0, 40),
      evidenceLevel: 'raw-or-unverified'
    };
    if (byteLength(record) > MAX_BYTES) throw new Error('حجم سجل التجربة يتجاوز 2 ميغابايت');
    var self = this;
    return this.store.put('reports', record).then(function () { return record; });
  };

  Bridge.prototype.list = function (filter) {
    filter = filter || {};
    var self = this;
    return this.store.all('reports').then(function (rows) {
      return (rows || []).filter(function (row) {
        return row && row.projectId === self.projectId && row.type === 'nova-experiment' &&
          (!filter.kind || row.kind === filter.kind);
      }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    });
  };

  Bridge.prototype.get = function (id) {
    var self = this;
    return this.store.get('reports', id).then(function (row) {
      return row && row.projectId === self.projectId && row.type === 'nova-experiment' ? row : null;
    });
  };

  Bridge.prototype.remove = function (id, confirmed) {
    if (confirmed !== true) return Promise.reject(new Error('حذف سجل التجربة يحتاج تأكيداً صريحاً'));
    var self = this;
    return this.get(id).then(function (row) {
      if (!row) return false;
      return self.store.del('reports', id).then(function () { return true; });
    });
  };

  return {
    create: function (options) { return new Bridge(options); },
    ALLOWED_KINDS: ALLOWED_KINDS.slice(),
    MAX_BYTES: MAX_BYTES
  };
}));
