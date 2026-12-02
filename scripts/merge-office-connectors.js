#!/usr/bin/env node
/* Merge office/connectors.json into office/data.json for every employee.
 *
 *   node scripts/merge-office-connectors.js
 *
 * Idempotent. No secrets are read or written.
 *   - merges agentGrants[agentId].addTools into agent.allowedTools (no duplicates)
 *   - guarantees the approval-required request tools request_browser_session +
 *     request_mcp_tool_call are granted
 *   - merges connector grants into agent.externalAccess as `<connector>:<access>`
 *   - guarantees the `mcp-gateway` connector is referenced (`mcp-gateway:read`)
 * Connector stays `needs_setup`; activation is a separate security step.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'office', 'data.json');
const CONNECTORS = path.join(ROOT, 'office', 'connectors.json');

const EXTRA_TOOLS = ['request_browser_session', 'request_mcp_tool_call'];
const MCP_CONNECTOR = 'mcp-gateway';
const MCP_ENTRY = MCP_CONNECTOR;

const has = (arr, x) => Array.isArray(arr) && arr.indexOf(x) !== -1;

const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(CONNECTORS, 'utf8'));
const grants = catalog.agentGrants || {};
const connectorIds = new Set((catalog.connectors || []).map(c => c && c.id).filter(Boolean));

const agents = Array.isArray(data.agents) ? data.agents : [];
for (const a of agents) {
  const id = a.id;
  const g = grants[id] || {};

  a.allowedTools = Array.isArray(a.allowedTools) ? a.allowedTools.slice() : [];
  for (const t of (g.addTools || [])) if (t && !has(a.allowedTools, t)) a.allowedTools.push(t);
  for (const t of EXTRA_TOOLS) if (!has(a.allowedTools, t)) a.allowedTools.push(t);

  a.externalAccess = Array.isArray(a.externalAccess) ? a.externalAccess.slice() : [];
  const granted = g.connectors || {};
  for (const cid of Object.keys(granted)) {
    if (!connectorIds.has(cid)) continue;
    const access = String(granted[cid] || 'read');
    const entry = cid + ':' + access;
    if (!has(a.externalAccess, entry) && !has(a.externalAccess, cid)) a.externalAccess.push(entry);
  }
  // mcp-gateway connector: referenced for everyone; still needs_setup, never active.
  if (!has(a.externalAccess, MCP_ENTRY) && !has(a.externalAccess, MCP_CONNECTOR)) a.externalAccess.push(MCP_ENTRY);
}

fs.writeFileSync(DATA, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('merged connectors catalog into', agents.length, 'employees');
