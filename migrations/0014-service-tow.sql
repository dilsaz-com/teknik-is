-- The presence of a snapshot distinguishes a new deposit order from a
-- pre-existing full-price checkout, even if configuration changes later.
CREATE TABLE IF NOT EXISTS transport_fee_orders (
  request_key TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fixed','long','manual')),
  price INTEGER, metres REAL,
  fee_minor INTEGER NOT NULL CHECK (fee_minor=100000),
  payment_id TEXT UNIQUE,
  CHECK ((kind='fixed' AND price IS NOT NULL AND price>=1000)
      OR (kind<>'fixed' AND price IS NULL))
);
