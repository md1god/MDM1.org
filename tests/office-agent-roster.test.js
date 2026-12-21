'use strict';
/* Roster contract for the Office: every agent must resolve with a real role,
 * skills and tools, every tool must exist, and the advertised roster (40)
 * must match base + QA trios + special agents. Static check of the shipped
 * files, so it runs in CI without a browser. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'office', 'data.json'), 'utf8'));
const connectors = JSON.parse(fs.readFileSync(path.join(ROOT, 'office', 'connectors.json'), 'utf8'));
const core = fs.readFileSync(path.join(ROOT, 'office', 'standalone-core.part.js'), 'utf8');

function knownTools() {
  const block = core.match(/var TOOL_CAPABILITY = \{([\s\S]*?)\n  \};/);
  assert.ok(block, 'TOOL_CAPABILITY map must exist in standalone-core.part.js');
  const known = new Set([...block[1].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)].map((m) => m[1]));
  Object.keys(connectors.toolsCatalog || {}).forEach((t) => known.add(t));
  return known;
}

test('every base agent has a unique id, a real role, skills and tools', () => {
  const agents = data.agents;
  assert.ok(agents.length >= 16, 'base roster must keep at least 16 agents');
  const ids = agents.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length, 'agent ids must be unique');
  for (const a of agents) {
    assert.match(a.id, /^[a-z][a-z0-9-]+$/, 'agent id must be a slug');
    assert.ok(a.name && a.avatar, a.id + ' needs a name and avatar');
    assert.ok(String(a.roleMd || '').length >= 40, a.id + ' needs a real role description');
    assert.ok(String(a.skillsMd || '').length >= 20, a.id + ' needs skills');
    assert.ok(Array.isArray(a.allowedTools) && a.allowedTools.length, a.id + ' needs tools');
    assert.ok(Array.isArray(a.requiresApprovalFor), a.id + ' needs an approval policy');
  }
});

test('every tool an agent can use exists in the runtime', () => {
  const known = knownTools();
  for (const a of data.agents) {
    for (const t of a.allowedTools) assert.ok(known.has(t), a.id + ' uses unknown tool ' + t);
  }
});

test('existing roles carry UX design and implementation skills without adding duplicate agents', () => {
  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a]));
  assert.match(byId['product-manager'].skillsMd, /RTL/);
  assert.match(byId['product-manager'].skillsMd, /WCAG 2\.2 AA/);
  assert.match(byId['customization-dev'].skillsMd, /HTML دلالي/);
  assert.match(byId['customization-dev'].skillsMd, /تقليل الحركة/);
  assert.match(core, /بنية المعلومات ورحلات المستخدم/);
  assert.match(core, /HTML دلالي ولوحة المفاتيح/);
});

test('the existing web research role qualifies leads with evidence and never contacts prospects', () => {
  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a]));
  assert.match(byId['web-research-team'].skillsMd, /درجة تأهيل/);
  assert.match(byId['web-research-team'].skillsMd, /لا تتواصل/);
  assert.match(core, /تأهيل العميل والميزانية والحداثة وملاءمة الخدمة/);
});

test('the full roster is 19 base + 18 QA trios + special agents = 43', () => {
  const qaCount = (core.match(/qaAgent\('/g) || []).length;
  assert.equal(qaCount, 18, 'six departments x monitor/auditor/corrector');
  const special = new Set([...core.matchAll(/id: '(dev-auto|sec-scout|legal-accountant|legal-advisor|rea-lead|rea-web-analyst|rea-native-analyst)'/g)].map((m) => m[1]));
  assert.equal(special.size, 7, 'special agents must stay defined');
  const base = new Set(data.agents.map((a) => a.id));
  const total = data.agents.length + qaCount + [...special].filter((id) => !base.has(id)).length;
  assert.equal(total, 43, 'the Office advertises 43 agents');
});

test('the demand team has a researcher, a proposal writer and a customization developer', () => {
  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a]));
  for (const id of ['demand-researcher', 'proposal-writer', 'customization-dev']) {
    assert.ok(byId[id], id + ' must exist in the base roster');
    assert.match(core, new RegExp("id: '" + id + "'"), id + ' must also resolve offline from fallbackAgents');
  }
  for (const t of ['market_research', 'web_search']) assert.ok(byId['demand-researcher'].allowedTools.includes(t));
  for (const t of ['draft_ad_copy', 'draft_email']) assert.ok(byId['proposal-writer'].allowedTools.includes(t));
  for (const t of ['code', 'propose_patch_via_pr']) assert.ok(byId['customization-dev'].allowedTools.includes(t));
  assert.ok(byId['proposal-writer'].requiresApprovalFor.includes('send_customer_message'));
  assert.ok(byId['customization-dev'].requiresApprovalFor.includes('deploy'));
});

test('every QA zone has its monitor/auditor/corrector trio', () => {
  const zones = ['executive', 'finance-security', 'hr-training', 'marketing', 'research-lab', 'legal'];
  for (const z of zones) {
    for (const kind of ['monitor', 'auditor', 'corrector']) {
      assert.match(core, new RegExp("qaAgent\\('qa-[a-z]+-" + kind + "'"), 'missing ' + kind + ' for ' + z);
    }
  }
});

test('site-management agents keep the tools they need', () => {
  const byId = Object.fromEntries(data.agents.map((a) => [a.id, a]));
  const need = {
    'auditors-experts-devs': ['read_repo', 'review_pull_request', 'propose_patch_via_pr', 'code_audit', 'phase_bug_triage'],
    'security-officer': ['scan_repo_for_secrets', 'secret_scan', 'review_connector_request'],
    'operations-manager': ['track_tasks', 'manage_daily_brief', 'read_spreadsheet', 'read_repo'],
    'web-research-team': ['market_research', 'read_repo']
  };
  for (const [id, tools] of Object.entries(need)) {
    for (const t of tools) assert.ok((byId[id].allowedTools || []).includes(t), id + ' must keep ' + t);
  }
});

test('every agent can search the shared knowledge base', () => {
  for (const a of data.agents) assert.ok((a.allowedTools || []).includes('knowledge_base_search'), a.id + ' needs knowledge_base_search');
});

test('the daily site doctor schedule has a handler', () => {
  assert.match(core, /id: 'daily-site-doctor'/, 'schedule must be registered');
  const api = fs.readFileSync(path.join(ROOT, 'office', 'standalone-api.part.js'), 'utf8');
  assert.match(api, /'daily-site-doctor': function \(\) \{ return runSiteDoctor\(\); \}/, 'handler must be wired');
  assert.match(api, /function runSiteDoctor\(\)/, 'handler must exist');
});
