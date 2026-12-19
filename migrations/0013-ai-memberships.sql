-- A single billable order per verified account. The POS alone can confirm a paid interval.
CREATE TABLE IF NOT EXISTS ops_memberships (
  order_key TEXT PRIMARY KEY NOT NULL,
  phone TEXT NOT NULL, plan TEXT NOT NULL CHECK(plan IN ('plus','plus_max','gold')),
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  consent_at INTEGER NOT NULL, auto_requested INTEGER NOT NULL CHECK(auto_requested IN (0,1)),
  state TEXT NOT NULL CHECK(state IN ('starting','open','pending','paid','review','failed','cancelled','replaced')),
  previous_key TEXT REFERENCES ops_memberships(order_key),
  renewal_stopped INTEGER NOT NULL DEFAULT 0,
  period_start INTEGER, period_end INTEGER, renewing INTEGER NOT NULL DEFAULT 0,
  checkout TEXT, checked_at INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ops_membership_current ON ops_memberships(phone)
  WHERE state NOT IN ('failed','cancelled','replaced');
CREATE INDEX IF NOT EXISTS ops_membership_sync ON ops_memberships(state,checked_at);
-- Each turn is counted once, even for a retry. No message, photo, card or phone is copied here.
CREATE TABLE IF NOT EXISTS ops_ai_meter (
  turn INTEGER PRIMARY KEY REFERENCES ops_ai_turns(id),
  bucket TEXT NOT NULL
);
