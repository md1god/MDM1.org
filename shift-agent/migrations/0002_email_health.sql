/* Inbound email + connector health for the shift agent.
 * Emails: short redacted rows only — no bodies beyond a 300-char snippet,
 * no attachments, no verification codes (redacted at write time in email.js).
 * Security mail rows carry sender + subject only, with an empty snippet. */

CREATE TABLE IF NOT EXISTS agent_emails (
  id TEXT PRIMARY KEY,
  from_addr TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  to_addr TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  lang TEXT NOT NULL DEFAULT 'en',
  draft TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  message_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  decided_at TEXT,
  sent_at TEXT,
  telegram_notified INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_agent_emails_status ON agent_emails (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_emails_created ON agent_emails (created_at DESC);

CREATE TABLE IF NOT EXISTS agent_health (
  service TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'unknown',
  detail TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT ''
);
