const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const relay = fs.readFileSync('supabase/functions/office-relay/index.ts', 'utf8');
const connectors = fs.readFileSync('supabase/functions/office-relay/connectors.ts', 'utf8');
const migration = fs.readFileSync('supabase/migrations/013_office_connector_key_rotation.sql', 'utf8');
const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
const workflow = fs.readFileSync('.github/workflows/deploy-office-relay.yml', 'utf8');
const engine = fs.readFileSync('office/standalone-engine.part.js', 'utf8');

test('approval receipt is a separate authenticated Relay action and send requires it', () => {
  assert.match(relay, /case 'connector_issue_approval_receipt'/);
  assert.match(connectors, /action==="connector_issue_approval_receipt"/);
  assert.match(connectors, /if \(!approvalReceipt\)/);
  assert.match(connectors, /verifyApprovalReceipt\(approvalReceipt/);
  assert.match(connectors, /body\.approved===true/);
});

test('approval receipt binds user, provider, account, intent, content and expiry', () => {
  assert.match(connectors, /sub:userId,provider,accountId,intentId,contentHash,exp/);
  assert.match(connectors, /payload\.sub!==userId/);
  assert.match(connectors, /payload\.contentHash!==contentHash/);
  assert.match(connectors, /Number\(payload\.exp\|\|0\)<Math\.floor\(Date\.now\(\)\/1000\)/);
  assert.match(connectors, /OFFICE_APPROVAL_SIGNING_SECRET/);
});

test('both UI publishing paths obtain a receipt before sending', () => {
  assert.match(ui, /relay\('connector_issue_approval_receipt'/);
  assert.match(ui, /approvalReceipt: approval\.approvalReceipt/);
  assert.match(engine, /relayApi\('connector_issue_approval_receipt'/);
  assert.match(engine, /publishPayload\.approvalReceipt = approval\.approvalReceipt/);
});

test('key rotation migration versions ciphertext and protects the audit table', () => {
  assert.match(migration, /encryption_key_version integer not null default 1/);
  assert.match(migration, /office_connector_key_rotations/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public\.office_connector_key_rotations from anon, authenticated/);
  assert.match(connectors, /OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION/);
  assert.match(connectors, /JSON\.stringify\(\{v:version,c:/);
  assert.match(connectors, /encryption_key_version:currentKeyVersion\(\)/);
});

test('legacy ciphertext is supported and stale ciphertext is rotated after decrypt', () => {
  assert.match(connectors, /legacy raw ciphertext uses version 1/);
  assert.match(connectors, /envelope\?\.v && envelope\?\.c/);
  assert.match(connectors, /Number\(account\.encryption_key_version\|\|1\)!==currentKeyVersion\(\)/);
  assert.match(connectors, /encrypted_token:rotated,encryption_key_version:currentKeyVersion\(\)/);
});

test('production workflow synchronizes new secret names without exposing values', () => {
  assert.match(workflow, /OFFICE_APPROVAL_SIGNING_SECRET/);
  assert.match(workflow, /OFFICE_CONNECTOR_ENCRYPTION_KEY_V1/);
  assert.match(workflow, /OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION/);
  assert.match(workflow, /secrets synchronized \(names only\)/);
});

test('source does not contain real provider secret values', () => {
  assert.doesNotMatch(connectors, /sk_live_[A-Za-z0-9]+/);
  assert.doesNotMatch(connectors, /whsec_[A-Za-z0-9]+/);
});
