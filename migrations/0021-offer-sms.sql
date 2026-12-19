-- Only new publications create a notification. A previously issued offer
-- must not trigger a text when this migration or a scheduled job runs.
CREATE TABLE IF NOT EXISTS ops_offer_sms (
  offer INTEGER PRIMARY KEY REFERENCES ops_offers(id),
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN
    ('pending','sending','accepted','failed','unknown','unavailable','skipped')),
  attempted INTEGER
);
CREATE INDEX IF NOT EXISTS ops_offer_sms_queue ON ops_offer_sms(state,attempted)
  WHERE state IN ('pending','sending');

CREATE TRIGGER IF NOT EXISTS ops_offer_sms_enqueue AFTER INSERT ON ops_offers
WHEN NEW.status='offered'
BEGIN
  INSERT INTO ops_offer_sms(offer) VALUES(NEW.id);
END;
