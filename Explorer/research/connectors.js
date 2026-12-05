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
    return (this.catalog.connectors || []).map(function (c) { var s = this.state[c.id] || {}; return Object.assign({}, c, { enabled: !!s.enabled, permissionsGranted: s.permissionsGranted || {}, health: s.health || null, status: c.requiresConnectionTest ? (s.enabled ? 'connected' : (s.health && s.health.ok ? 'tested-not-enabled' : c.status)) : c.status }); }, this);
  };
  Connectors.prototype.tools = function () { return this.catalog.toolsCatalog || []; };
  Connectors.prototype.principles = function () { return this.catalog.principles || []; };
  Connectors.prototype.approvalRules = function () { return this.catalog.approvalRules || []; };

  /* enable/disable independently; nothing auto-enables. */
  Connectors.prototype.setEnabled = function (id, enabled, permissionsGranted) { var c=(this.catalog.connectors||[]).filter(function(x){return x.id===id;})[0]; if(!c)throw new Error('موصل غير معروف'); var current=this.state[id]||{}; if(enabled&&c.requiresConnectionTest&&!(current.health&&current.health.ok))throw new Error('يجب نجاح اختبار الاتصال قبل تفعيل هذا الموصل.'); this.state[id] = Object.assign({}, current, { enabled: !!enabled, permissionsGranted: permissionsGranted || current.permissionsGranted || {} }); return this.exportState(); };
  Connectors.prototype.setHealth = function (id, result) {
    if (!(this.catalog.connectors || []).some(function (c) { return c.id === id; })) throw new Error('موصل غير معروف');
    result = result || {};
    var health = { ok: result.ok === true, checkedAt: result.checkedAt || new Date().toISOString(),
      latencyMs: Number.isFinite(Number(result.latencyMs)) ? Number(result.latencyMs) : null,
      error: result.ok === true ? null : String(result.error || 'فشل اختبار الاتصال').slice(0, 500) };
    this.state[id] = Object.assign({}, this.state[id], { health: health, enabled: health.ok ? !!(this.state[id] && this.state[id].enabled) : false });
    return this.exportState();
  };
  Connectors.prototype.getHealth = function (id) { var s = this.state[id] || {}; return s.health || null; };
  Connectors.prototype.exportState = function () { return JSON.parse(JSON.stringify(this.state)); };

  /* Is an action permitted? Mutating/external actions require approval. */
  Connectors.prototype.checkAction = function (connectorId, action) {
    var c = (this.catalog.connectors || []).filter(function (x) { return x.id === connectorId; })[0];
    var s = this.state[connectorId] || {};
    if (!c) return { allowed: false, reason: 'موصل غير معروف' };
    if (!s.enabled) return { allowed: false, reason: 'الموصل غير مفعّل' };
    var granted = s.permissionsGranted || {}; var want = action || 'read';
    if (want === 'read') { return (granted.read || c.defaultAccess === 'read') ? { allowed: true } : { allowed: true, reason: 'read default' }; }
    // write/external mutation -> require explicit approval
    return { allowed: false, needsApproval: true, reason: 'أي إجراء خارجي (إرسال/نشر/تعديل/حذف) يمر عبر الموافقات ويحتاج قرارك الصريح.' };
  };

  return { Connectors: Connectors };
}));
