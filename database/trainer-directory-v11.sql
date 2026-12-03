-- Additive migration; apply to staging before production. No contact data in Git.
CREATE TABLE IF NOT EXISTS trainer_directory_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trainer_directory_sessions_expiry ON trainer_directory_sessions(expires_at);
CREATE TABLE IF NOT EXISTS trainer_directory_contacts (
  id TEXT PRIMARY KEY,
  team TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS trainer_directory_contacts_team ON trainer_directory_contacts(team);
