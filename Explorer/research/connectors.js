/* المفسّر — connectors & tools. Independently enable/disable; permissions; approvals for mutation. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MufassirConnectors = api;
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var state = {};                                         // per-connector user state (persisted by UI in kv)

  function Connectors(catalog, persisted) { this.catalog = catalog || { connectors: [], toolsCatalog: [], approvalRules: [], agentGrants: [], principles: [] }; this.state = persisted || {}; }

  Connectors.load = async function (fetchFn, persisted) {
    var saved = persisted && typeof persisted === 'object' && !Array.isArray(persisted) ? persisted : {};
    try { var r = await (fetchFn || fetch)('connectors.json'); if (!r || r.ok === false) throw new Error('تعذر تحميل كتالوج الموصلات'); var cat = await r.json(); return new Connectors(cat, saved); }
    catch (e) { return new Connectors({ connectors: [], toolsCatalog: [], approvalRules: [], agentGrants: [], principles: [] }, saved); }
  };

  Connectors.prototype.list = function () {
    return (this.catalog.connectors || []).map(function (c) { var s = this.state[c.id] || {}; return Object.assign({}, c, { enabled: !!s.enabled, permissionsGranted: s.permissionsGranted || {} }); }, this);
  };
  Connectors.prototype.tools = function () { return this.catalog.toolsCatalog || []; };
  Connectors.prototype.principles = function () { return this.catalog.principles || []; };
  Connectors.prototype.approvalRules = function () { return this.catalog.approvalRules || []; };

  /* enable/disable independently; nothing auto-enables. */
  Connectors.prototype.setEnabled = function (id, enabled, permissionsGranted) { this.state[id] = Object.assign({}, this.state[id], { enabled: !!enabled, permissionsGranted: permissionsGranted || (this.state[id] && this.state[id].permissionsGranted) || {} }); return this.exportState(); };
  Connectors.prototype.exportState = function () { return JSON.parse(JSON.stringify(this.state)); };

  /* Is an action permitted? Mutating/external actions require an explicit grant
     AND approval. Unknown actions are denied (least privilege). */
  Connectors.prototype.checkAction = function (connectorId, action) {
    var c = (this.catalog.connectors || []).filter(function (x) { return x.id === connectorId; })[0];
    var s = this.state[connectorId] || {};
    if (!c) return { allowed: false, reason: 'موصل غير معروف' };
    if (!s.enabled) return { allowed: false, reason: 'الموصل غير مفعّل' };
    var granted = s.permissionsGranted || {}; var want = String(action || 'read');
    if (want === 'read') {
      if (granted.read === true || c.defaultAccess === 'read') return { allowed: true };
      return { allowed: false, reason: 'لا توجد صلاحية قراءة لهذا الموصل. فعّل الصلاحية صراحةً أولاً.' };
    }
    // write/external mutation -> explicit grant, then human approval
    if (granted[want] !== true) return { allowed: false, needsApproval: true, requiresGrant: true, reason: 'الإجراء الخارجي يحتاج صلاحية صريحة (grant) ثم موافقة قبل التنفيذ.' };
    return { allowed: false, needsApproval: true, reason: 'أي إجراء خارجي (إرسال/نشر/تعديل/حذف) يمر عبر الموافقات ويحتاج قرارك الصريح.' };
  };

  return { Connectors: Connectors };
}));
