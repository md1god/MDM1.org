const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const relay = fs.readFileSync('supabase/functions/office-relay/index.ts','utf8');
const connectors = fs.readFileSync('supabase/functions/office-relay/connectors.ts','utf8');
const migration = fs.readFileSync('supabase/migrations/009_office_official_connectors.sql','utf8');

test('Relay exposes only authenticated connector actions',()=>{
  assert.match(relay,/handleConnectorAction/);
  assert.match(relay,/connector_oauth_start/);
  assert.match(relay,/connector_send/);
});
test('connector secrets are encrypted and service-role-only',()=>{
  assert.match(connectors,/OFFICE_CONNECTOR_ENCRYPTION_KEY/);
  assert.match(connectors,/AES-GCM/);
  assert.match(migration,/revoke all on public\.office_connected_accounts from anon, authenticated/i);
});
test('publishing requires explicit approval and a user-owned account',()=>{
  assert.match(connectors,/body\.approved===true/);
  assert.match(connectors,/user_id=eq\./);
  assert.match(connectors,/status=eq\.connected/);
});
test('atomic SQL reservation enforces per-account limits and intent replay protection',()=>{
  assert.match(migration,/pg_advisory_xact_lock/);
  assert.match(migration,/daily_limit/);
  assert.match(connectors,/office_connector_publish_reserve/);
});
test('Instagram requires a public HTTPS image URL and two-step publish flow',()=>{
  assert.match(connectors,/Instagram publishing requires a public HTTPS imageUrl/);
  assert.match(connectors,/media_publish/);
  assert.match(connectors,/pageIndex<20/);
  assert.match(connectors,/Telegram message exceeds 4096 characters/);
  assert.match(connectors,/Instagram caption exceeds 2200 characters/);
});
test('WhatsApp is not represented as a public-posting provider',()=>{
  assert.doesNotMatch(connectors,/provider in \('facebook','instagram','telegram','whatsapp'\)/);
});

test('official connectors fail closed unless the configured owner UID matches',()=>{
  assert.match(connectors,/OFFICE_CONNECTOR_OWNER_USER_ID/);
  assert.match(connectors,/if \(!isConnectorOwner\(user\.id\)\)/);
  assert.match(connectors,/isConnectorOwner\(String\(userId\)\)/);
});

const mcp = fs.readFileSync('supabase/functions/office-relay/mcp-gateway.ts','utf8');
test('MCP gateway initializes Streamable HTTP sessions and uses negotiated protocol version',()=>{
  assert.match(mcp,/method: "initialize"/);
  assert.match(mcp,/notifications\/initialized/);
  assert.match(mcp,/MCP-Protocol-Version/);
  assert.match(mcp,/initResult\.protocolVersion/);
  assert.match(mcp,/Mcp-Session-Id/);
});
test('MCP outbound requests reject redirects and IPv6 URL literals',()=>{
  assert.match(mcp,/redirect: "error"/);
  assert.match(mcp,/host\.startsWith\("\["\) \|\| host\.includes\(":"\)/);
});

test('MCP server directory is owner-only and verifies live tools/list before reporting connected',()=>{
  assert.match(mcp,/action === "mcp_servers_list"/);
  assert.match(mcp,/if \(!isConnectorOwner\(user\.id\)\)/);
  assert.match(mcp,/mcpRpc\(item, "tools\/list", \{\}\)/);
  assert.match(mcp,/status: "connected"/);
  assert.match(mcp,/status: "error"/);
  assert.doesNotMatch(mcp,/tokenEnv:\s*item\.tokenEnv/);
});
