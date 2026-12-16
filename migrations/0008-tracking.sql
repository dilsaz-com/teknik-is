-- One public namespace across forms, transport and provider applications.
CREATE TABLE IF NOT EXISTS rnx_tracking(
  subject TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE CHECK(code GLOB '[1-9][0-9][0-9][0-9][0-9][0-9]'),
  prior TEXT,
  sms_state TEXT NOT NULL DEFAULT 'pending',
  sms_at INTEGER,
  recipient_hash TEXT,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS rnx_sms_recipient ON rnx_tracking(recipient_hash,sms_at);
CREATE INDEX IF NOT EXISTS rnx_sms_time ON rnx_tracking(sms_at);
CREATE INDEX IF NOT EXISTS rnx_prior ON rnx_tracking(prior);

INSERT OR IGNORE INTO ops_partners(phone,name,service,address,lat,lon,created)
  SELECT phone,name,'cekici',address,lat,lon,unixepoch(created) FROM transport_partners;

-- Import old receipts without queuing any messages. Retain the original reference for lookup.
INSERT OR IGNORE INTO rnx_tracking(subject,code,prior,sms_state)
  SELECT subject,CAST(100000+abs(random()%900000) AS TEXT),prior,'legacy'
  FROM (
    SELECT source_key subject,ref prior FROM ops_jobs
    UNION ALL SELECT 'tow:'||id,'T-'||id FROM transport_requests
    UNION ALL SELECT 'partner:'||id,NULL FROM ops_partners
  ) existing WHERE NOT EXISTS (SELECT 1 FROM rnx_tracking t WHERE t.subject=existing.subject);

UPDATE ops_jobs SET ref=(SELECT code FROM rnx_tracking t WHERE t.subject=ops_jobs.source_key)
  WHERE EXISTS (SELECT 1 FROM rnx_tracking t WHERE t.subject=ops_jobs.source_key AND t.prior=ops_jobs.ref AND t.code<>ops_jobs.ref);
