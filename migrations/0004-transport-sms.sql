CREATE TABLE IF NOT EXISTS transport_sms (
  id TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('teklif','talep','odeme')),
  phone_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  sent INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_for TEXT
);
CREATE INDEX IF NOT EXISTS transport_sms_phone ON transport_sms(phone_hash,created);
CREATE INDEX IF NOT EXISTS transport_sms_ip ON transport_sms(ip_hash,created);
CREATE INDEX IF NOT EXISTS transport_sms_created ON transport_sms(created);
