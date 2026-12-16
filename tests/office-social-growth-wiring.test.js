'use strict';
/* Wiring of the Social Growth tab: it must reuse the existing Office systems
   (state, approvals, connectors catalog, CRM) and never post by itself. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('the office page loads the module and has the growth tab', () => {
  const html = read('office/index.html');
  assert.match(html, /social-growth\.js\?v=/);
  assert.match(html, /id="tab-growth"/);
  assert.match(html, /data-tab="growth"/);
  assert.match(html, /id="growthCommentsList"/);
  assert.match(html, /id="growthInboundList"/);
});

test('app.js registers the renderer and delegates actions to the API', () => {
  const app = read('office/app.js');
  assert.match(app, /growth:\[renderSocialGrowth\]/);
  assert.match(app, /async function renderSocialGrowth\(/);
  assert.match(app, /\/api\/social-growth\/comments/);
  assert.match(app, /\/api\/social-growth\/inbound/);
  assert.doesNotMatch(app, /growth[\s\S]{0,200}connector_send/, 'the growth UI never calls the publish connector');
});

test('the runtime owns the data with state, merge defaults and audit', () => {
  const core = read('office/standalone-core.part.js');
  assert.match(core, /socialGrowth:\s*\{\s*groups: \[\], posts: \[\], comments: \[\], inbound: \[\], events: \[\] \}/);
  assert.match(core, /merged\.socialGrowth/);
  const apiSrc = read('office/standalone-api.part.js');
  assert.match(apiSrc, /function handleSocialGrowth\(/);
  assert.match(apiSrc, /path\.indexOf\('\/api\/social-growth'\) === 0/);
  assert.match(apiSrc, /socialGrowthEvent\(/);
  assert.match(apiSrc, /logAudit\(type/);
});

test('nothing posts externally: no connector call inside the growth handler', () => {
  const apiSrc = read('office/standalone-api.part.js');
  const start = apiSrc.indexOf('function handleSocialGrowth(');
  const end = apiSrc.indexOf('function handleApi(', start);
  assert.ok(start > 0 && end > start);
  const body = apiSrc.slice(start, end);
  assert.doesNotMatch(body, /connector_send|connector_issue_approval_receipt/);
  assert.doesNotMatch(body, /fetch\(/, 'no network call in the local growth handler');
});

test('approval is required before a comment can be recorded as posted', () => {
  const apiSrc = read('office/standalone-api.part.js');
  const start = apiSrc.indexOf('function handleSocialGrowth(');
  const end = apiSrc.indexOf('function handleApi(', start);
  const body = apiSrc.slice(start, end);
  assert.match(body, /APPROVAL_REQUIRED/);
  assert.match(body, /approval\.status.*approved|indexOf\(approval\.status\)/, 'reads the real approval status');
  assert.match(body, /normalizeUrl\(b\.url\)/);
});

test('editing invalidates the previous approval and duplicates are refused', () => {
  const apiSrc = read('office/standalone-api.part.js');
  const start = apiSrc.indexOf('function handleSocialGrowth(');
  const end = apiSrc.indexOf('function handleApi(', start);
  const body = apiSrc.slice(start, end);
  assert.match(body, /approval_cancelled|cancelLinked/);
  assert.match(body, /DUPLICATE_COMMENT/);
  assert.match(body, /textFingerprint/);
});

test('routine tasks are added to existing agents only', () => {
  const connectors = JSON.parse(read('office/connectors.json'));
  const data = JSON.parse(read('office/data.json'));
  const known = new Set((data.agents || []).map((a) => a.id));
  for (const id of Object.keys(connectors.agentGrants || {})) {
    assert.ok(known.has(id), 'grant for unknown/new agent: ' + id);
  }
  const titles = [];
  for (const g of Object.values(connectors.agentGrants)) {
    for (const t of g.addTasks || []) titles.push(t.title);
  }
  for (const wanted of ['اكتشاف جروبات ومناقشات النمو العضوي', 'تجهيز تعليقات مفيدة لفرص التفاعل', 'مراجعة أولويات النمو العضوي وجودة التعليقات', 'متابعة التعليقات الواردة وتصنيف العملاء المحتملين', 'تقرير أسبوعي عن النمو العضوي']) {
    assert.ok(titles.includes(wanted), 'missing routine task: ' + wanted);
  }
});

test('competitor intelligence reuses the same gate and agents', () => {
  const apiSrc = read('office/standalone-api.part.js');
  const start = apiSrc.indexOf('function handleSocialGrowth(');
  const end = apiSrc.indexOf('function handleApi(', start);
  const body = apiSrc.slice(start, end);
  assert.match(body, /\/api\/social-growth\/competitors/);
  assert.match(body, /competitor_reviews_analyzed/);
  assert.match(body, /competitor_task_assigned/);
  assert.match(body, /allowedAgents = \['web-research-team', 'marketing-lead', 'content-creator', 'sales-customer-success'\]/, 'no new employee is invented');
  assert.doesNotMatch(body, /fetch\(/, 'no scraping from the local handler');
  const html = read('office/index.html');
  assert.match(html, /id="growthCompetitorsList"/);
  assert.match(html, /id="growthCompetitorAddBtn"/);
  const app = read('office/app.js');
  assert.match(app, /growthAddCompetitor/);
  assert.match(app, /data-growth="analyze:/);
  const connectors = JSON.parse(read('office/connectors.json'));
  const titles = [];
  for (const g of Object.values(connectors.agentGrants)) for (const t of g.addTasks || []) titles.push(t.title);
  assert.ok(titles.includes('مسح المنافسين وجمع تقييماتهم العامة'));
  assert.ok(titles.includes('تحويل نقاط ضعف المنافسين إلى ميزة في عرضنا'));
});

test('the growth documents are not part of the public deploy', () => {
  const deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /docs/, 'docs stays excluded from the published artifact');
});
