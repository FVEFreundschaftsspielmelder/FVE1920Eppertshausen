-- Preview migration. Not applied to the live database.
-- Physical units are configured only after the actual sports grounds are confirmed.
CREATE TABLE IF NOT EXISTS schedule_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS schedule_events (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK(source IN ('official-export','matchcenter','manual')),
  source_key TEXT NOT NULL,
  report_id TEXT REFERENCES reports(id),
  team TEXT NOT NULL,
  opponent TEXT NOT NULL,
  match_date TEXT NOT NULL,
  match_time TEXT NOT NULL,
  competition_type TEXT NOT NULL DEFAULT 'unknown' CHECK(competition_type IN ('league','cup','friendly','tournament','other','unknown')),
  home INTEGER NOT NULL CHECK(home IN (0,1)),
  venue TEXT,
  resource_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('scheduled','open','forwarded','confirmed','cancelled','postponed','deleted')),
  start_minute INTEGER,
  end_minute INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source,source_key),
  CHECK(start_minute IS NULL OR end_minute > start_minute)
);
CREATE INDEX IF NOT EXISTS schedule_events_date ON schedule_events(match_date,home,status);
CREATE TABLE IF NOT EXISTS schedule_event_units (
  event_id TEXT NOT NULL REFERENCES schedule_events(id) ON DELETE CASCADE,
  unit_id TEXT NOT NULL,
  PRIMARY KEY(event_id,unit_id)
);
CREATE INDEX IF NOT EXISTS schedule_units_lookup ON schedule_event_units(unit_id,event_id);
-- Prevent race conditions for new MatchCenter reservations. Official imports represent
-- authoritative existing games and are therefore kept even if they reveal conflicts.
CREATE TRIGGER IF NOT EXISTS schedule_prevent_new_overlap
BEFORE INSERT ON schedule_event_units
WHEN EXISTS (SELECT 1 FROM schedule_events n WHERE n.id=NEW.event_id AND n.source='matchcenter' AND n.home=1 AND n.status IN ('open','forwarded','confirmed'))
AND EXISTS (
  SELECT 1 FROM schedule_events n JOIN schedule_event_units u ON u.unit_id=NEW.unit_id
  JOIN schedule_events e ON e.id=u.event_id
  WHERE n.id=NEW.event_id AND e.id<>n.id AND e.home=1
  AND e.status IN ('scheduled','open','forwarded','confirmed')
  AND n.start_minute < e.end_minute AND e.start_minute < n.end_minute
)
BEGIN
  SELECT RAISE(ABORT,'PLATZ_BELEGT');
END;

-- Recurring bookings are internal club data; never expose or commit live contact data.
CREATE TABLE IF NOT EXISTS schedule_training_rules (
  id TEXT PRIMARY KEY,
  team TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  resource_id TEXT,
  valid_from TEXT,
  valid_to TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS schedule_training_exceptions (
  rule_id TEXT NOT NULL REFERENCES schedule_training_rules(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0 CHECK(cancelled IN (0,1)),
  start_time TEXT,
  end_time TEXT,
  resource_id TEXT,
  PRIMARY KEY(rule_id,date)
);
