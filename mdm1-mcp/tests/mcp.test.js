import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { signPayload } from '../src/crypto.js';

const SECRET = 'unit-test-secret-not-a-real-key';
const env = { HMAC_SECRET: SECRET, ALLOWED_GITHUB_LOGIN: 'md1god' };

async function ownerToken() {
  return signPayload(SECRET, { p: 'token', sub: 'md1god', exp: Math.floor(Date.now() / 1000) + 600 });
}

function rpc(method, params, id = 1) {
  return new Request('https://mcp.test/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + rpc.token },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
}

test('/mcp is never open: missing bearer gets 401 with resource metadata', async () => {
  const res = await worker.fetch(new Request('https://mcp.test/mcp', { method: 'POST', body: '{}' }), env);
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate') || '', /oauth-protected-resource/);
});

test('OAuth metadata endpoints describe this origin', async () => {
  const pr = await worker.fetch(new Request('https://mcp.test/.well-known/oauth-protected-resource'), env);
  assert.equal(pr.status, 200);
  const prj = await pr.json();
  assert.equal(prj.resource, 'https://mcp.test');
  assert.deepEqual(prj.authorization_servers, ['https://mcp.test']);

  const as = await worker.fetch(new Request('https://mcp.test/.well-known/oauth-authorization-server'), env);
  const asj = await as.json();
  assert.equal(asj.issuer, 'https://mcp.test');
  assert.equal(asj.registration_endpoint, 'https://mcp.test/register');
  assert.deepEqual(asj.code_challenge_methods_supported, ['S256']);
});

test('initialize and tools/list work with an owner token', async () => {
  rpc.token = await ownerToken();
  const init = await worker.fetch(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }), env);
  assert.equal(init.status, 200);
  const initJson = await init.json();
  assert.equal(initJson.result.serverInfo.name, 'mdm1-mcp');
  assert.ok(initJson.result.capabilities.tools);

  const list = await worker.fetch(rpc('tools/list', {}, 2), env);
  const listJson = await list.json();
  const names = listJson.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['add_task', 'failure_log', 'list_tasks', 'repo_status', 'run_autofix', 'send_report']);
});

test('notifications get 202 and unsupported methods get a JSON-RPC error', async () => {
  rpc.token = await ownerToken();
  const note = await worker.fetch(new Request('https://mcp.test/mcp', {
    method: 'POST', headers: { authorization: 'Bearer ' + rpc.token, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
  }), env);
  assert.equal(note.status, 202);

  const bad = await worker.fetch(rpc('resources/list', {}, 3), env);
  const badJson = await bad.json();
  assert.equal(badJson.error.code, -32601);

  const unknownTool = await worker.fetch(rpc('tools/call', { name: 'shell', arguments: {} }, 4), env);
  const unknownJson = await unknownTool.json();
  assert.equal(unknownJson.error.code, -32602);
});

test('GET /mcp (SSE) is refused with 405', async () => {
  rpc.token = await ownerToken();
  const res = await worker.fetch(new Request('https://mcp.test/mcp', { headers: { authorization: 'Bearer ' + rpc.token } }), env);
  assert.equal(res.status, 405);
});
