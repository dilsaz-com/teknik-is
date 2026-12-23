-- Null is reserved for one-time purchases and legacy orders that predate
-- provider-specific consent. Never infer their card store from current settings.
ALTER TABLE ops_memberships ADD COLUMN renewal_provider TEXT
  CHECK (renewal_provider IS NULL OR (auto_requested=1 AND renewal_provider IN ('paytr','rnx')));
