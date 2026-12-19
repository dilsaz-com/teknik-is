-- The identifier is independent of the login credential and the payment processor.
-- Existing jobs, cards and OTP attempts are not migrated into a guessed account.
CREATE TABLE IF NOT EXISTS rnx_identities (
  member_id TEXT PRIMARY KEY NOT NULL,
  phone_tag TEXT UNIQUE NOT NULL,
  payment_customer TEXT UNIQUE,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS rnx_devices (
  id TEXT PRIMARY KEY NOT NULL,
  member_id TEXT NOT NULL REFERENCES rnx_identities(member_id),
  verified INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK (expires>verified)
);
CREATE INDEX IF NOT EXISTS rnx_member_devices ON rnx_devices(member_id);
CREATE INDEX IF NOT EXISTS rnx_device_expiry ON rnx_devices(expires);
CREATE TABLE IF NOT EXISTS rnx_device_tickets (
  digest TEXT PRIMARY KEY NOT NULL,
  device TEXT NOT NULL REFERENCES rnx_devices(id) ON DELETE CASCADE,
  audience TEXT NOT NULL,
  source TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rnx_ticket_expiry ON rnx_device_tickets(expires);
CREATE INDEX IF NOT EXISTS rnx_ticket_device ON rnx_device_tickets(device);
