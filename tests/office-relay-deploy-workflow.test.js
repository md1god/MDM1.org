'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(
  path.join(__dirname, '..', '.github', 'workflows', 'deploy-office-relay.yml'),
  'utf8'
);

test('Relay deployment is triggered by schema and migration-runner changes', () => {
  assert.match(workflow, /supabase\/migrations\/\*\*/);
  assert.match(workflow, /scripts\/apply_supabase_migrations\.py/);
});

test('database migrations are applied and verified before the Relay is deployed', () => {
  const migrationStep = workflow.indexOf('name: Apply and verify Supabase hardening and Office migrations');
  const deployCommand = workflow.indexOf('supabase functions deploy office-relay');
  assert.ok(migrationStep >= 0, 'migration step is missing');
  assert.ok(workflow.includes('SUPABASE_DB_URL: ${{ secrets.SUPABASE_DB_URL }}'));
  assert.ok(workflow.includes('python3 scripts/apply_supabase_migrations.py --apply'));
  assert.ok(deployCommand > migrationStep, 'Relay deployment must follow database migration verification');
});

test('missing Supabase access token fails the deployment instead of producing a green skipped job', () => {
  const checkStart = workflow.indexOf('name: Check deployment access');
  const checkEnd = workflow.indexOf('name: Install PostgreSQL client', checkStart);
  const check = workflow.slice(checkStart, checkEnd);
  assert.ok(check.includes('SUPABASE_ACCESS_TOKEN is missing'));
  assert.match(check, /::error::/);
  assert.match(check, /exit 1/);
  assert.doesNotMatch(check, /ready=false|::warning::.*deployment was skipped/);
});

test('connector secrets are synchronized without printing secret values', () => {
  for (const name of [
    'OFFICE_AI_OWNER_USER_ID',
    'OFFICE_CONNECTOR_ENCRYPTION_KEY',
    'META_APP_ID',
    'META_APP_SECRET',
    'OFFICE_META_REDIRECT_URI',
    'TELEGRAM_BOT_TOKEN',
    'OFFICE_TELEGRAM_BOT_USER_ID'
  ]) {
    assert.ok(workflow.includes(name), 'missing secret/config name: ' + name);
  }
  assert.match(workflow, /base64\.b64decode\(value, validate=True\)/);
  assert.match(workflow, /len\(decoded\) != 32/);
  assert.match(workflow, /expected_redirect=.*\/oauth\/meta\/callback/);
  assert.match(workflow, /Meta OAuth requires META_APP_ID/);
  assert.match(workflow, /Telegram setup requires both TELEGRAM_BOT_TOKEN/);
  assert.match(workflow, /supabase secrets set .*--env-file/);
  assert.doesNotMatch(
    workflow,
    /echo[^\n]*\$(?:SUPABASE_DB_URL|META_APP_SECRET|TELEGRAM_BOT_TOKEN|OFFICE_CONNECTOR_ENCRYPTION_KEY)/
  );
});
