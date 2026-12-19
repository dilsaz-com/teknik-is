-- Register the fee and the job together after RNX Payment has confirmed the charge.
-- The amount in ops_jobs is the whole price. Its collected flag means fully paid.
CREATE TABLE IF NOT EXISTS ops_service_fees (
  source_key TEXT PRIMARY KEY NOT NULL REFERENCES ops_jobs(source_key),
  fee_minor INTEGER NOT NULL CHECK (fee_minor=100000),
  payment_id TEXT UNIQUE,
  refunded_minor INTEGER NOT NULL DEFAULT 0 CHECK (refunded_minor BETWEEN 0 AND fee_minor),
  pending_minor INTEGER NOT NULL DEFAULT 0 CHECK (pending_minor BETWEEN 0 AND fee_minor-refunded_minor),
  recorded INTEGER NOT NULL DEFAULT (unixepoch()),
  checked INTEGER
);
CREATE INDEX IF NOT EXISTS ops_fee_check ON ops_service_fees(checked)
  WHERE refunded_minor<fee_minor;
