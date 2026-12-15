-- PageBell initial SQLite schema (0001_initial)
-- Requires PRAGMA foreign_keys = ON on every connection.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

-- ============================================================================
-- S01 Sites and access
-- ============================================================================

CREATE TABLE sites (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  greeting TEXT NOT NULL,
  color TEXT NOT NULL,
  position TEXT NOT NULL CHECK (position IN ('left', 'right')),
  timezone TEXT NOT NULL,
  settings_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE allowed_origins (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  origin TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  revoked_at INTEGER,
  UNIQUE (site_id, id)
);

CREATE UNIQUE INDEX idx_allowed_origins_active
  ON allowed_origins(site_id, origin)
  WHERE revoked_at IS NULL;

CREATE TABLE owners (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL UNIQUE REFERENCES sites(id),
  email_normalized TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (site_id, id)
);

CREATE TABLE owner_sessions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  FOREIGN KEY (site_id, owner_id) REFERENCES owners(site_id, id)
);

CREATE INDEX idx_owner_sessions_owner
  ON owner_sessions(site_id, owner_id, expires_at);

CREATE TABLE visitor_sessions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  origin_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, origin_id) REFERENCES allowed_origins(site_id, id)
);

CREATE INDEX idx_visitor_sessions_origin
  ON visitor_sessions(site_id, origin_id, expires_at);

CREATE TABLE rate_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL REFERENCES sites(id),
  bucket TEXT NOT NULL,
  key_hmac TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  action_id TEXT NOT NULL
);

CREATE INDEX idx_rate_hits_lookup
  ON rate_hits(site_id, bucket, key_hmac, occurred_at);

CREATE TABLE actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL REFERENCES sites(id),
  principal_type TEXT NOT NULL CHECK (principal_type IN ('visitor', 'owner')),
  principal_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  resource_id TEXT,
  result_code INTEGER NOT NULL,
  safe_result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (site_id, principal_type, principal_id, action_id)
);

CREATE INDEX idx_actions_created_at
  ON actions(created_at);

-- ============================================================================
-- S02 Articles and vectors
-- ============================================================================

CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  kind TEXT NOT NULL CHECK (kind IN ('faq', 'text', 'pdf')),
  seed_key TEXT,
  active_revision_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  retired_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (site_id, id)
);

CREATE UNIQUE INDEX idx_articles_seed_key
  ON articles(site_id, seed_key)
  WHERE seed_key IS NOT NULL;

CREATE TABLE revisions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  question TEXT,
  body TEXT,
  pages_json TEXT,
  content_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('indexing', 'published', 'superseded', 'failed', 'retired')),
  warning TEXT,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  published_at INTEGER,
  UNIQUE (site_id, id),
  UNIQUE (site_id, article_id, id),
  UNIQUE (article_id, number),
  FOREIGN KEY (site_id, article_id) REFERENCES articles(site_id, id)
);

CREATE UNIQUE INDEX idx_revisions_one_indexing
  ON revisions(article_id)
  WHERE state = 'indexing';

CREATE UNIQUE INDEX idx_revisions_one_published
  ON revisions(article_id)
  WHERE state = 'published';

CREATE TRIGGER trg_articles_active_revision_insert
BEFORE INSERT ON articles
WHEN NEW.active_revision_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'active_revision_id must belong to this article and site')
  WHERE NOT EXISTS (
    SELECT 1 FROM revisions
    WHERE id = NEW.active_revision_id
      AND article_id = NEW.id
      AND site_id = NEW.site_id
  );
END;

CREATE TRIGGER trg_articles_active_revision_update
BEFORE UPDATE OF active_revision_id ON articles
WHEN NEW.active_revision_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'active_revision_id must belong to this article and site')
  WHERE NOT EXISTS (
    SELECT 1 FROM revisions
    WHERE id = NEW.active_revision_id
      AND article_id = NEW.id
      AND site_id = NEW.site_id
  );
END;

CREATE TABLE pending_uploads (
  revision_id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  bytes BLOB NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (site_id, revision_id) REFERENCES revisions(site_id, id) ON DELETE CASCADE
);

CREATE TABLE chunks (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  page_number INTEGER,
  text TEXT NOT NULL,
  units_json TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  model_fingerprint TEXT NOT NULL,
  vector BLOB NOT NULL CHECK (length(vector) = 1536),
  UNIQUE (revision_id, ordinal),
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, revision_id) REFERENCES revisions(site_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_chunks_retrieval
  ON chunks(site_id, model_fingerprint, revision_id);

CREATE TABLE seed_runs (
  site_id TEXT NOT NULL REFERENCES sites(id),
  seed_version TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (site_id, seed_version)
);

-- ============================================================================
-- S03 Conversations and search
-- ============================================================================

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  visitor_session_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('bot', 'waiting', 'human', 'closed')),
  waiting_reason TEXT CHECK (
    waiting_reason IS NULL OR waiting_reason IN ('visitor_request', 'knowledge_gap', 'service_error')
  ),
  human_requested_at INTEGER,
  control_version INTEGER NOT NULL DEFAULT 1,
  active_turn_id TEXT,
  next_seq INTEGER NOT NULL DEFAULT 1,
  last_message_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, visitor_session_id) REFERENCES visitor_sessions(site_id, id)
);

CREATE UNIQUE INDEX idx_conversations_one_open_per_session
  ON conversations(visitor_session_id)
  WHERE state != 'closed';

CREATE INDEX idx_conversations_inbox
  ON conversations(site_id, state, last_message_at DESC);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('visitor', 'assistant', 'owner', 'system')),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'answer', 'unknown', 'notice')),
  status TEXT NOT NULL CHECK (status IN ('partial', 'complete', 'interrupted')),
  body TEXT NOT NULL,
  reply_to_id TEXT,
  sender_owner_id TEXT,
  client_action_id TEXT,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  UNIQUE (site_id, id),
  UNIQUE (conversation_id, seq),
  FOREIGN KEY (site_id, conversation_id) REFERENCES conversations(site_id, id)
);

CREATE INDEX idx_messages_thread
  ON messages(conversation_id, seq);

CREATE UNIQUE INDEX idx_messages_one_completed_reply
  ON messages(conversation_id, reply_to_id)
  WHERE role = 'assistant' AND status = 'complete' AND reply_to_id IS NOT NULL;

CREATE VIRTUAL TABLE messages_fts USING fts5(
  body,
  content='messages',
  content_rowid='rowid',
  tokenize='unicode61'
);

CREATE TRIGGER trg_messages_fts_insert
AFTER INSERT ON messages
WHEN NEW.status = 'complete' AND NEW.kind IN ('text', 'answer', 'unknown')
BEGIN
  INSERT INTO messages_fts(rowid, body) VALUES (NEW.rowid, NEW.body);
END;

CREATE TRIGGER trg_messages_fts_delete
AFTER DELETE ON messages
WHEN OLD.status = 'complete' AND OLD.kind IN ('text', 'answer', 'unknown')
BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, body) VALUES ('delete', OLD.rowid, OLD.body);
END;

CREATE TRIGGER trg_messages_fts_update
AFTER UPDATE ON messages
BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, body)
  SELECT 'delete', OLD.rowid, OLD.body
  WHERE OLD.status = 'complete' AND OLD.kind IN ('text', 'answer', 'unknown');

  INSERT INTO messages_fts(rowid, body)
  SELECT NEW.rowid, NEW.body
  WHERE NEW.status = 'complete' AND NEW.kind IN ('text', 'answer', 'unknown');
END;

CREATE TABLE citations (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  unit_index INTEGER NOT NULL,
  article_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  chunk_id_snapshot TEXT NOT NULL,
  title_snapshot TEXT NOT NULL,
  excerpt_snapshot TEXT NOT NULL,
  page_number INTEGER,
  UNIQUE (message_id, unit_index),
  FOREIGN KEY (site_id, message_id) REFERENCES messages(site_id, id) ON DELETE CASCADE
);

CREATE TABLE gaps (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  visitor_message_id TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL CHECK (reason IN ('knowledge_gap', 'service_error')),
  state TEXT NOT NULL CHECK (state IN ('open', 'resolved')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  resolution_article_id TEXT,
  FOREIGN KEY (site_id, conversation_id) REFERENCES conversations(site_id, id),
  FOREIGN KEY (site_id, visitor_message_id) REFERENCES messages(site_id, id)
);

CREATE INDEX idx_gaps_lookup
  ON gaps(site_id, state, created_at DESC);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL REFERENCES sites(id),
  conversation_id TEXT,
  audience TEXT NOT NULL CHECK (audience IN ('owner', 'thread', 'both')),
  type TEXT NOT NULL,
  message_id TEXT,
  control_version INTEGER,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_events_thread
  ON events(site_id, conversation_id, id);

CREATE INDEX idx_events_site
  ON events(site_id, id);

CREATE TABLE event_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pruned_through INTEGER NOT NULL DEFAULT 0
);

INSERT INTO event_meta (id, pruned_through) VALUES (1, 0);

-- ============================================================================
-- S04 Work and accounting
-- ============================================================================

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  kind TEXT NOT NULL CHECK (kind IN ('index', 'answer')),
  revision_id TEXT,
  visitor_message_id TEXT,
  expected_control_version INTEGER,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'failed', 'canceled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT,
  lease_until INTEGER,
  next_run_at INTEGER NOT NULL,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (
    (kind = 'index' AND revision_id IS NOT NULL AND visitor_message_id IS NULL) OR
    (kind = 'answer' AND visitor_message_id IS NOT NULL AND revision_id IS NULL)
  ),
  UNIQUE (kind, revision_id),
  UNIQUE (kind, visitor_message_id)
);

CREATE INDEX idx_jobs_ready
  ON jobs(kind, state, next_run_at)
  WHERE state IN ('queued', 'running');

CREATE TABLE model_calls (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  visitor_message_id TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('started', 'completed', 'abstained', 'failed', 'interrupted')),
  input_tokens INTEGER,
  cached_tokens INTEGER,
  output_tokens INTEGER,
  thought_tokens INTEGER,
  total_tokens INTEGER,
  usage_state TEXT NOT NULL CHECK (usage_state IN ('pending', 'complete', 'incomplete', 'missing')),
  price_snapshot_json TEXT NOT NULL,
  estimated_usd_nanos INTEGER,
  FOREIGN KEY (site_id, visitor_message_id) REFERENCES messages(site_id, id)
);

CREATE INDEX idx_model_calls_site_time
  ON model_calls(site_id, started_at);

CREATE TABLE worker_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  worker_id TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL,
  model_fingerprint TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ready', 'degraded', 'error')),
  safe_error_code TEXT
);
