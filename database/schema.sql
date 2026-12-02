CREATE TABLE IF NOT EXISTS reports (
 id TEXT PRIMARY KEY,
 team TEXT NOT NULL,
 opponent TEXT NOT NULL CHECK(length(trim(opponent)) BETWEEN 1 AND 200),
 match_date TEXT NOT NULL,
 match_time TEXT NOT NULL,
 venue TEXT NOT NULL,
 match_type TEXT NOT NULL,
 players INTEGER,
 class_leader TEXT,
 remarks TEXT,
 internal_notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','forwarded','confirmed','cancelled')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 forwarded_at TEXT,
 confirmed_at TEXT,
 deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS reports_match_date ON reports(match_date);
CREATE INDEX IF NOT EXISTS reports_status ON reports(status);
CREATE TABLE IF NOT EXISTS report_status_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 report_id TEXT NOT NULL REFERENCES reports(id),
 old_status TEXT,
 new_status TEXT NOT NULL CHECK(new_status IN ('open','forwarded','confirmed','cancelled')),
 changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS history_report ON report_status_history(report_id);
