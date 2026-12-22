-- Snapshot imported off line. The public API only reads these three tables.
CREATE TABLE IF NOT EXISTS names (
  b INTEGER PRIMARY KEY, items TEXT NOT NULL CHECK(json_valid(items))
);
CREATE TABLE IF NOT EXISTS neighbors (
  b INTEGER PRIMARY KEY, items TEXT NOT NULL CHECK(json_valid(items))
);
CREATE TABLE IF NOT EXISTS catalog_state (
  key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(json_valid(value))
) WITHOUT ROWID;

-- Public MusicBrainz IDs from aggregate ListenBrainz charts. Never receive user submissions.
CREATE TABLE IF NOT EXISTS chart_recordings (
  k TEXT NOT NULL, rec TEXT NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL,
  observed INTEGER NOT NULL, PRIMARY KEY(k,rec)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS chart_observed ON chart_recordings(observed);
