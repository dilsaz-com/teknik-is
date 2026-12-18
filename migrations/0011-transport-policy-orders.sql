-- RNX insurance ordered with a tow, sold separately once the customer sees the terms.
-- premium_minor is never part of transport_orders.final_minor or a partner payout.
CREATE TABLE IF NOT EXISTS transport_policy_orders (
  request_key TEXT PRIMARY KEY NOT NULL,
  premium_minor INTEGER NOT NULL CHECK(premium_minor>0),
  offer_version TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  provider TEXT,
  details TEXT,
  terms_url TEXT,
  privacy_url TEXT,
  terms_version TEXT,
  accepted_at INTEGER,
  issued_at INTEGER,
  collected_at INTEGER,
  cancelled_at INTEGER,
  owner_cipher TEXT,
  expires_at INTEGER,
  viewed_at INTEGER,
  CHECK (accepted_at IS NULL OR terms_version IS NOT NULL),
  CHECK (issued_at IS NULL OR accepted_at IS NOT NULL),
  CHECK (collected_at IS NULL OR issued_at IS NOT NULL),
  CHECK (owner_cipher IS NULL OR (accepted_at IS NOT NULL AND expires_at IS NOT NULL
    AND issued_at IS NULL AND cancelled_at IS NULL))
);
CREATE INDEX IF NOT EXISTS transport_policy_erasure ON transport_policy_orders(expires_at) WHERE owner_cipher IS NOT NULL;
