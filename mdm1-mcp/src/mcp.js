/* Minimal MCP Streamable HTTP server (JSON responses, no SSE stream).
   Supports initialize, ping, tools/list and tools/call. Authentication is
   enforced by the router before this handler runs. */
import { TOOLS, callTool } from './tools.js';

export const PROTOCOL_VERSION = '2025-06-18';
export const SERVER_INFO = { name: 'mdm1-mcp', version: '0.1.0' };

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function rpcResult(id, result) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { status: 200, headers: JSON_HEADERS });
}
function rpcError(id, code, message) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }), { status: 200, headers: JSON_HEADERS });
}

function log(event, fields) {
  try { console.log(JSON.stringify(Object.assign({ event }, fields || {}))); } catch { /* logging never breaks a request */ }
}

export async function handleMcp(request, env, user) {
  if (request.method === 'GET' || request.method === 'DELETE') {
    return new Response('SSE stream is not supported by this server.', { status: 405, headers: { allow: 'POST' } });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });

  let msg;
  try { msg = await request.json(); } catch { return rpcError(null, -32700, 'Parse error'); }
  if (Array.isArray(msg)) return rpcError(null, -32600, 'Batch requests are not supported');
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg && msg.id != null ? msg.id : null, -32600, 'Invalid Request');

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
  if (!hasId) return new Response(null, { status: 202 }); // notifications/initialized
  const id = msg.id;

  switch (msg.method) {
    case 'initialize':
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO
      });
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS });
    case 'tools/call': {
      const params = msg.params || {};
      const name = String(params.name || '');
      if (!TOOLS.some((tool) => tool.name === name)) return rpcError(id, -32602, 'Unknown tool: ' + name);
      const started = Date.now();
      try {
        const text = await callTool(name, params.arguments || {}, env);
        log('tool_call', { tool: name, user, ok: true, ms: Date.now() - started });
        return rpcResult(id, { content: [{ type: 'text', text }] });
      } catch (e) {
        const message = String((e && e.message) || e);
        log('tool_call', { tool: name, user, ok: false, ms: Date.now() - started, error: message.slice(0, 160) });
        return rpcResult(id, { content: [{ type: 'text', text: 'Error: ' + message }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, 'Method not found: ' + msg.method);
  }
}
