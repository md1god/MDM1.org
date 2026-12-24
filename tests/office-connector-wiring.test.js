'use strict';
/* Static wiring checks for the Office connectors after porting them to the
 * Cloudflare relay (office-relay-worker). Keeps the UI, catalog and worker
 * registration in sync without touching the network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const workerIndex = read('office-relay-worker/src/index.js');
const workerConnectors = read('office-relay-worker/src/connectors.js');
const workerMcp = read('office-relay-worker/src/mcp.js');
const ui = read('office/standalone-ui.part.js');
const workflow = read('.github/workflows/deploy-cloudflare-workers.yml');
const catalog = JSON.parse(read('office/connectors.json'));

test('Cloudflare relay routes connector and MCP actions instead of returning 501', () => {
  assert.match(workerIndex, /import \{ handleConnectorAction, handleConnectorCallback \} from '\.\/connectors\.js'/);
  assert.match(workerIndex, /import \{ handleMcpAction \} from '\.\/mcp\.js'/);
  const notPorted = workerIndex.slice(workerIndex.indexOf('const NOT_PORTED'), workerIndex.indexOf('const CONNECTOR_ACTIONS'));
  for (const action of ['connector_send', 'connector_oauth_start', 'connector_telegram_link', 'mcp_tools_list', 'mcp_tool_call', 'mcp_write_tool_call']) {
    assert.equal(notPorted.includes(action), false, action + ' must not stay in NOT_PORTED');
  }
  for (const action of [
    'connector_accounts', 'connector_oauth_start', 'connector_google_start',
    'connector_telegram_link', 'connector_issue_approval_receipt', 'connector_send',
    'connector_google_api', 'connector_github_connect', 'connector_github_api'
  ]) {
    assert.ok(workerIndex.includes("'" + action + "'"), 'missing connector action: ' + action);
  }
  assert.match(workerIndex, /\/oauth\/google\/callback/);
  assert.match(workerIndex, /\/oauth\/meta\/callback/);
});

test('connector implementations keep tokens encrypted and reads read-only', () => {
  assert.match(workerConnectors, /AES-GCM/);
  assert.match(workerConnectors, /spreadsheets\.readonly/);
  assert.match(workerConnectors, /calendar\.readonly/);
  assert.match(workerConnectors, /gmail\.readonly/);
  assert.match(workerConnectors, /body\.approved === true/);
  assert.match(workerConnectors, /verifyApprovalReceipt/);
  assert.match(workerConnectors, /TOKEN_RE/);
  assert.doesNotMatch(workerConnectors, /gmail\.send|messages\/send/, 'Gmail stays read-only');
  assert.match(workerMcp, /OFFICE_MCP_ALLOWLIST/);
  assert.match(workerMcp, /MCP_APPROVAL_REQUIRED/);
  assert.match(workerMcp, /u\.protocol !== 'https:'/);
});

test('connection panel wires every catalog connector to the relay', () => {
  for (const id of ['ocHubGoogle', 'ocHubMeta', 'ocHubTelegram', 'ocHubGithub', 'ocGithubConnect', 'ocGoogleCalendarTest', 'ocMcpRefresh']) {
    assert.ok(ui.includes('id="' + id + '"'), 'missing UI control: ' + id);
  }
  assert.match(ui, /relay\('connector_google_start'/);
  assert.match(ui, /relay\('connector_github_connect'/);
  assert.match(ui, /relay\('connector_telegram_link'/);
  assert.match(ui, /relay\('connector_google_api'/);
  assert.match(ui, /relay\('mcp_servers_list'/);
  assert.doesNotMatch(ui, /fetch\(['"]https:\/\/api\.github\.com/, 'browser must not call api.github.com directly');
});

test('catalog keeps connectors honest until live verification', () => {
  const ids = catalog.connectors.map((c) => c.id).sort();
  assert.deepEqual(ids, ['github', 'gmail', 'google-calendar', 'google-sheets', 'mcp-gateway', 'telegram']);
  for (const c of catalog.connectors) {
    assert.equal(c.status, 'needs_setup', c.id + ' must stay needs_setup until connected and verified live');
    assert.equal(c.auth.tokenStorage === 'supabase-edge-secrets', false, c.id + ' must not claim the undeployed Supabase relay');
  }
  const mcp = catalog.connectors.find((c) => c.id === 'mcp-gateway');
  assert.equal(mcp.setupSteps.join(' ').includes('لم تُنفَّذ بعد'), false);
});

test('worker deploy workflow syncs connector secrets without printing them', () => {
  for (const name of [
    'OFFICE_CONNECTOR_OWNER_USER_ID', 'OFFICE_CONNECTOR_ENCRYPTION_KEY',
    'OFFICE_APPROVAL_SIGNING_SECRET', 'TELEGRAM_BOT_TOKEN', 'OFFICE_TELEGRAM_BOT_USER_ID',
    'META_APP_ID', 'META_APP_SECRET', 'OFFICE_META_REDIRECT_URI',
    'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'OFFICE_GOOGLE_REDIRECT_URI',
    'OFFICE_MCP_ALLOWLIST'
  ]) {
    assert.ok(workflow.includes(name + ': ${{ secrets.' + name + ' }}'), 'missing workflow secret mapping: ' + name);
  }
  assert.match(workflow, /printf '%s' "\$value" \| npx --yes wrangler@4 secret put "\$name"/);
  assert.doesNotMatch(workflow, /echo[^\n]*\$value/, 'secret values must never be echoed');
});
