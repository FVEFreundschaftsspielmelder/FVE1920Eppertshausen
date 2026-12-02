-- Apply exactly once to a test database, then production after review.
ALTER TABLE reports ADD COLUMN archived_at TEXT;
CREATE TABLE IF NOT EXISTS admin_sessions (
 token_hash TEXT PRIMARY KEY,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS reports_archive ON reports(deleted_at, archived_at);
