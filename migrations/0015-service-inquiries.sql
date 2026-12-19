-- A draft is not a dispatchable request. Only the private payment service can
-- release it. The browser lookup token is independent of the payment key.
CREATE TABLE IF NOT EXISTS service_inquiries(
  service_key TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  site TEXT NOT NULL,
  path TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  total_minor INTEGER CHECK(total_minor IS NULL OR total_minor>=100000),
  payload TEXT,
  attachment INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK(state IN ('file','ready','checking','processing','done','cancelled')),
  job INTEGER UNIQUE REFERENCES ops_jobs(id),
  result TEXT,
  lease TEXT,
  created INTEGER DEFAULT (unixepoch()) NOT NULL,
  next_check INTEGER DEFAULT (unixepoch()+120) NOT NULL
);
CREATE INDEX IF NOT EXISTS service_inquiries_due ON service_inquiries(next_check)
  WHERE state NOT IN ('done','cancelled');
