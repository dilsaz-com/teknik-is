-- Keep the price and the terms of the selected offer even after erasing the identity.
CREATE TABLE IF NOT EXISTS transport_insurance (
  request_key TEXT PRIMARY KEY,
  premium_minor INTEGER NOT NULL CHECK (premium_minor > 0),
  offer_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  terms_url TEXT NOT NULL,
  privacy_url TEXT NOT NULL,
  details TEXT NOT NULL,
  owner_cipher TEXT,
  checkout_resolved INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL,
  viewed_at INTEGER,
  issued_at INTEGER
);
CREATE INDEX IF NOT EXISTS transport_insurance_erasure
  ON transport_insurance(expires_at) WHERE owner_cipher IS NOT NULL;
CREATE INDEX IF NOT EXISTS transport_insurance_checkouts
  ON transport_insurance(expires_at) WHERE checkout_resolved=0;
