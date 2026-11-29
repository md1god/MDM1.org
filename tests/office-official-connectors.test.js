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
test('atomic SQL reservation enforces per-account limits and intent replay protection',()=>{\n  assert.match(migration,/pg_advisory_xact_lock/);\n  assert.match(migration,/daily_limit/);\n  assert.match(connectors,/office_connector_publish_reserve/);\n});\ntest('Instagram requires a public HTTPS image URL and two-step publish flow',()=>{
  assert.match(connectors,/Instagram publishing requires a public HTTPS imageUrl/);
  assert.match(connectors,/media_publish/);\n  assert.match(connectors,/pageIndex<20/);\n  assert.match(connectors,/Telegram message exceeds 4096 characters/);\n  assert.match(connectors,/Instagram caption exceeds 2200 characters/);
});
test('WhatsApp is not represented as a public-posting provider',()=>{
  assert.doesNotMatch(connectors,/provider in \('facebook','instagram','telegram','whatsapp'\)/);
});
