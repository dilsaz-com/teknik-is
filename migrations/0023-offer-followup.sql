-- A read receipt is separate from SMS delivery, token redemption and payment.
-- Replacing a price creates a different offer. Rotating a ticket does not.
CREATE TABLE IF NOT EXISTS ops_offer_views (
  offer INTEGER PRIMARY KEY REFERENCES ops_offers(id),
  first_viewed INTEGER NOT NULL DEFAULT (unixepoch()),
  last_viewed INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (last_viewed>=first_viewed)
);

-- An explicit operator retry has its own sequence. Never turn a retry into
-- a new quote, a scheduled retry or a new checkout key.
CREATE TABLE IF NOT EXISTS ops_offer_resends (
  offer INTEGER NOT NULL REFERENCES ops_offers(id),
  seq INTEGER NOT NULL CHECK (seq>0),
  attempted INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (offer,seq)
) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS ops_offer_resend_claim AFTER INSERT ON ops_offer_resends
BEGIN
  INSERT INTO ops_offer_sms(offer,state,attempted) VALUES(NEW.offer,'sending',NEW.attempted)
    ON CONFLICT(offer) DO UPDATE SET state='sending',attempted=excluded.attempted;
  INSERT INTO ops_events(job,actor,event)
    SELECT job,'Yönetici','Yeni teklif bağlantısı için SMS gönderimi başlatıldı'
    FROM ops_offers WHERE id=NEW.offer;
END;
