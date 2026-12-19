-- A text contains one random ticket. Redeeming it swaps its digest for a
-- separate short-lived session digest. Neither value grants account access.
CREATE TABLE IF NOT EXISTS ops_offer_links (
  offer INTEGER PRIMARY KEY REFERENCES ops_offers(id),
  token_hash TEXT UNIQUE,
  expires INTEGER NOT NULL,
  session_hash TEXT UNIQUE,
  session_expires INTEGER,
  CHECK ((token_hash IS NULL) = (session_hash IS NOT NULL)),
  CHECK ((session_hash IS NULL) = (session_expires IS NULL))
);
CREATE INDEX IF NOT EXISTS ops_offer_link_expiry
  ON ops_offer_links(coalesce(session_expires,expires));

-- An existing session can show the receipt for its own payment. An unread
-- text cannot open a completed order, or any replacement offer.
CREATE TRIGGER IF NOT EXISTS ops_offer_link_revoke AFTER UPDATE OF status ON ops_offers
WHEN NEW.status NOT IN ('offered','checkout')
BEGIN
  DELETE FROM ops_offer_links WHERE offer=NEW.id AND (NEW.status<>'paid' OR session_hash IS NULL);
END;

CREATE TRIGGER IF NOT EXISTS ops_offer_link_owner AFTER UPDATE OF phone,verified,stage ON ops_jobs
WHEN NEW.phone IS NOT OLD.phone OR NEW.verified IS NOT 1 OR NEW.stage IN ('iptal','arsiv')
BEGIN
  DELETE FROM ops_offer_links WHERE offer IN (SELECT id FROM ops_offers WHERE job=NEW.id);
END;
