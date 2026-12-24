-- Connector state for the Cloudflare relay (owner-scoped, ciphertext only).
-- Mirrors the Supabase connector tables (migration 009) on D1.

CREATE TABLE IF NOT EXISTS office_connected_accounts (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_name TEXT NOT NULL DEFAULT '',
  encrypted_token TEXT NOT NULL DEFAULT '',
  encryption_key_version INTEGER NOT NULL DEFAULT 1,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'connected',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, provider, account_id)
);

CREATE TABLE IF NOT EXISTS office_connector_oauth_states (
  state_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'meta',
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS office_connector_publications (
  user_id TEXT NOT NULL,
  intent_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  account_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_result TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  completed_at TEXT,
  PRIMARY KEY (user_id, intent_id)
);

CREATE INDEX IF NOT EXISTS idx_office_connector_publications_daily
  ON office_connector_publications (user_id, provider, account_id, created_at);
