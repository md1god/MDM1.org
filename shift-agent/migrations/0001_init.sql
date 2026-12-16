/* Shift agent storage (D1). Public request text is stored for the owner's
   review only; no email addresses or phone numbers are collected from leads. */

CREATE TABLE IF NOT EXISTS agent_leads (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'en',
  budget REAL,
  currency TEXT,
  posted_at TEXT,
  found_at TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  fits INTEGER NOT NULL DEFAULT 0,
  blockers TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  requires_owner INTEGER NOT NULL DEFAULT 0,
  reply_text TEXT,
  reply_lang TEXT,
  reason TEXT,
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_leads_status ON agent_leads (status, score DESC, found_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_leads_found ON agent_leads (found_at DESC);

CREATE TABLE IF NOT EXISTS agent_replies (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  thread_id TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  posted_at TEXT,
  posted_url TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_agent_replies_status ON agent_replies (status, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_replies_thread ON agent_replies (thread_id, status);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  found INTEGER NOT NULL DEFAULT 0,
  drafted INTEGER NOT NULL DEFAULT 0,
  queued INTEGER NOT NULL DEFAULT 0,
  needs_owner INTEGER NOT NULL DEFAULT 0,
  errors TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_at ON agent_runs (at DESC);

CREATE TABLE IF NOT EXISTS sitecheck_sites (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  email TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  verified INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_check_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'unknown',
  last_ok_at TEXT,
  fail_streak INTEGER NOT NULL DEFAULT 0,
  ssl_days INTEGER,
  last_alert_at TEXT,
  last_weekly_at TEXT,
  UNIQUE (email, host)
);
CREATE INDEX IF NOT EXISTS idx_sitecheck_due ON sitecheck_sites (active, verified, last_check_at);

CREATE TABLE IF NOT EXISTS sitecheck_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL,
  at TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  https_ok INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  ssl_days INTEGER,
  blocklisted INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sitecheck_checks_site ON sitecheck_checks (site_id, id DESC);

CREATE TABLE IF NOT EXISTS agent_rate (
  ip TEXT NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip, day)
);
