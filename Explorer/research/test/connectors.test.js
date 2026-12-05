'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { Connectors } = require('../connectors.js');

function load() { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'connectors.json'), 'utf8')); }

test('connectors catalog valid; no secrets; needs_setup honest', () => {
  const cat = load(); assert.ok(Array.isArray(cat.connectors) && cat.connectors.length >= 1);
  const txt = JSON.stringify(cat); assert.ok(!/api[_-]?key\s*[:=]\s*["'][A-Za-z0-9]{12,}/i.test(txt));
  for (const c of cat.connectors) { assert.ok(c.id && c.name); assert.ok(c.status); }
});

test('independent enable/disable; mutation needs approval', () => {
  const cat = load(); const conn = new Connectors(cat, {});
  const id = cat.connectors[0].id;
  assert.equal(conn.checkAction(id, 'read').allowed === true || conn.checkAction(id, 'read').needsApproval !== true, true);
  // disabled by default
  assert.equal(conn.list()[0].enabled, false);
  assert.equal(conn.checkAction(id, 'write').allowed, false);
  conn.setEnabled(id, true, { read: true });
  assert.equal(conn.list().find(c => c.id === id).enabled, true);
  // write/external still needs approval, not auto-allowed
  const w = conn.checkAction(id, 'write'); assert.equal(w.allowed, false); assert.equal(w.needsApproval, true);
  // disable again independently
  conn.setEnabled(id, false); assert.equal(conn.checkAction(id, 'read').allowed, false);
});

test('principles present (least privilege, untrusted content, approvals)', () => {
  const conn = new Connectors(load(), {}); assert.ok(conn.principles().length >= 1);
});

test('loads persisted connector enablement and permissions', async () => {
  const persisted = { web: { enabled: true, permissionsGranted: { read: true } } };
  const conn = await Connectors.load(async () => ({ ok: true, json: async () => ({ connectors: [{ id: 'web', name: 'Web', defaultAccess: 'none' }] }) }), persisted);
  assert.equal(conn.list()[0].enabled, true);
  assert.equal(conn.list()[0].permissionsGranted.read, true);
});

test('preserves saved state if catalog fetch is unavailable without enabling tools', async () => {
  const persisted = { web: { enabled: false, permissionsGranted: {} } };
  const conn = await Connectors.load(async () => { throw new Error('offline'); }, persisted);
  assert.equal(conn.list().length, 0);
  assert.deepEqual(conn.exportState(), persisted);
});

test('ignores malformed persisted connector state', async () => {
  const conn = await Connectors.load(async () => ({ ok: true, json: async () => ({ connectors: [] }) }), []);
  assert.deepEqual(conn.exportState(), {});
});

test('connector health is persisted independently from enabled state', () => {
  const cat = load(); const id = 'tavily-web-search'; const conn = new Connectors(cat, {});
  assert.equal(conn.list().find(c => c.id === id).health, null);
  conn.setHealth(id, { ok: true, latencyMs: 42 });
  assert.equal(conn.getHealth(id).ok, true);
  assert.equal(conn.list().find(c => c.id === id).enabled, false);
  assert.equal(conn.checkAction(id, 'read').allowed, false);
  conn.setEnabled(id, true);
  assert.equal(conn.checkAction(id, 'read').allowed, true);
  conn.setHealth(id, { ok: false, error: 'CORS blocked' });
  assert.equal(conn.getHealth(id).ok, false);
});
test('research connectors and tool assignments exist without enabling them', () => {
  const cat = load();
  for (const id of ['tavily-web-search','dorar-hadith','sunnah-reference','ai-model-providers']) {
    const item = cat.connectors.find(c => c.id === id); assert.ok(item); assert.equal(item.status, 'needs_setup'); assert.equal(item.requiresConnectionTest, true);
  }
  assert.ok(cat.agentGrants['web-researcher'].addTasks.length);
  assert.ok(cat.agentGrants['hadith-researcher'].addTasks.length);
  assert.equal(cat.agentGrants['web-researcher'].connectors['tavily-web-search'],'read');
});

test('connection-required connector cannot be enabled without a successful health check', () => {
 const cat=load(), conn=new Connectors(cat, {});
 assert.throws(()=>conn.setEnabled('tavily-web-search',true),/اختبار الاتصال/);
 conn.setHealth('tavily-web-search',{ok:true,latencyMs:10});
 conn.setEnabled('tavily-web-search',true);
 assert.equal(conn.checkAction('tavily-web-search','read').allowed,true);
 conn.setHealth('tavily-web-search',{ok:false,error:'401'});
 assert.equal(conn.list().find(c=>c.id==='tavily-web-search').enabled,false);
 assert.equal(conn.checkAction('tavily-web-search','read').allowed,false);
});
