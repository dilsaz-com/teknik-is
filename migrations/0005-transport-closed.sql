-- A route edit may transfer verification to only one new checkout, on the same site.
CREATE TABLE IF NOT EXISTS transport_closed (
  request_key TEXT PRIMARY KEY REFERENCES transport_orders(request_key),
  replacement_key TEXT UNIQUE,
  valid_until INTEGER NOT NULL,
  closed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
