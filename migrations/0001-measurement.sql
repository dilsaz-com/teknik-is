CREATE TABLE IF NOT EXISTS daily_counts (
  day TEXT NOT NULL,
  site TEXT NOT NULL,
  path TEXT NOT NULL,
  event TEXT NOT NULL,
  total INTEGER NOT NULL,
  PRIMARY KEY (day, site, path, event)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS counted_deliveries (
  receipt TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS counted_deliveries_expiry ON counted_deliveries(expires);
