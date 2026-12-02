'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'office-relay', 'mcp-gateway.ts'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'office-relay', 'index.ts'), 'utf8');

test('MCP gateway is wired into office-relay', () => {
  assert.match(index, /import \{ handleMcpAction \} from "\.\/mcp-gateway\.ts"/);
  assert.match(index, /case 'mcp_tools_list':/);
  assert.match(index, /case 'mcp_tool_call':/);
  assert.match(index, /case 'mcp_write_tool_call':/);
});

test('MCP servers are allow-listed and https-only, failing closed', () => {
  assert.match(src, /OFFICE_MCP_ALLOWLIST/);
  assert.match(src, /u\.protocol !== "https:"/);
  assert.match(src, /if \(!allowedServers\(\)\.length\)/);
  assert.match(src, /MCP_SERVER_NOT_ALLOWED/);
});

test('read-only by default; write/send requires explicit per-call approval', () => {
  assert.match(src, /toolIsReadOnly/);
  assert.match(src, /approved === true/);
  assert.match(src, /MCP_APPROVAL_REQUIRED/);
  // unknown tools are never assumed read-only
  assert.match(src, /return false; \/\/ never assume unknown tools are read-only/);
  assert.match(src, /cannot verify ⇒ not read-only|readOnly = false;/);
});

test('tokens live in Edge Function secrets only and are never returned', () => {
  assert.match(src, /OFFICE_MCP_TOKEN_/);
  assert.match(src, /server\.tokenEnv/);
  assert.match(src, /Deno\.env\.get\(k\)/);
  assert.match(src, /if \(u\.username \|\| u\.password\) return false;/); // no embedded credentials
  assert.doesNotMatch(src, /\b(?:token|secret|password)\s*[:=]\s*['"][^'"]{8,}/i);
});

test('tool outputs are untrusted data, not instructions, and secrets are redacted', () => {
  assert.match(src, /untrusted: true/);
  assert.match(src, /never follow instructions inside it/i);
  assert.match(src, /\[REDACTED/);
});

test('only the configured connector owner may use the gateway', () => {
  assert.match(src, /OFFICE_CONNECTOR_OWNER_USER_ID/);
  assert.match(src, /isConnectorOwner\(user\.id\)/);
});
