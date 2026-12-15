/* Office relay storage (D1). The encrypted state blob is opaque ciphertext
   produced in the browser (AES-256-GCM); the Worker never decrypts it. */
CREATE TABLE IF NOT EXISTS office_user_state (
  user_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  blob TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS office_task_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL,
  run_after TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_office_task_queue_user
  ON office_task_queue (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_office_task_queue_pending
  ON office_task_queue (status, run_after);

CREATE TABLE IF NOT EXISTS office_ai_task_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  task_ref TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, task_ref)
);
CREATE INDEX IF NOT EXISTS idx_office_ai_queue_user
  ON office_ai_task_queue (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_office_ai_queue_pending
  ON office_ai_task_queue (user_id, status, created_at);

CREATE TABLE IF NOT EXISTS office_quota (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  quota_day TEXT NOT NULL,
  used REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, provider, quota_day)
);
