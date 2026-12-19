-- Each customer-visible version has its own private checkout key. The original
-- request and tracking number survive a change from quote to paid service.
CREATE TABLE IF NOT EXISTS ops_offers (
  id INTEGER PRIMARY KEY,
  job INTEGER NOT NULL REFERENCES ops_jobs(id),
  service_key TEXT NOT NULL UNIQUE,
  total_minor INTEGER NOT NULL CHECK(total_minor BETWEEN 100000 AND 100000000),
  commission_bps INTEGER NOT NULL CHECK(commission_bps BETWEEN 0 AND 10000),
  note TEXT NOT NULL CHECK(length(note)<=400),
  status TEXT NOT NULL DEFAULT 'offered' CHECK(status IN
    ('offered','superseded','withdrawn','declined','checkout','cancelled','paid')),
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  accepted INTEGER,
  paid INTEGER,
  payment_id TEXT UNIQUE,
  next_check INTEGER,
  CHECK ((status='paid')=(paid IS NOT NULL) AND (status='paid')=(payment_id IS NOT NULL)),
  CHECK ((status IN ('checkout','paid','cancelled'))=(accepted IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ops_offers_latest ON ops_offers(job,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ops_offers_active ON ops_offers(job) WHERE status IN ('offered','checkout','paid');
CREATE INDEX IF NOT EXISTS ops_offers_check ON ops_offers(next_check) WHERE status='checkout';

CREATE TRIGGER IF NOT EXISTS ops_offer_replace BEFORE INSERT ON ops_offers
BEGIN
  UPDATE ops_offers SET status='superseded' WHERE job=NEW.job AND status='offered';
END;

CREATE TRIGGER IF NOT EXISTS ops_offer_created AFTER INSERT ON ops_offers
BEGIN
  UPDATE ops_jobs SET revision=revision+1,updated=unixepoch() WHERE id=NEW.job;
  INSERT INTO ops_events(job,actor,event) VALUES(NEW.job,'Yönetici',
    'Teklif sunuldu · '||printf('%.2f',NEW.total_minor/100.0)||' TL');
END;

CREATE TRIGGER IF NOT EXISTS ops_offer_guard BEFORE UPDATE ON ops_offers
WHEN NEW.id<>OLD.id OR NEW.job<>OLD.job OR NEW.service_key<>OLD.service_key OR NEW.total_minor<>OLD.total_minor
  OR NEW.commission_bps<>OLD.commission_bps OR NEW.note<>OLD.note OR NEW.created<>OLD.created OR (OLD.accepted IS NOT NULL AND OLD.accepted IS NOT NEW.accepted)
  OR NOT ((OLD.status='offered' AND NEW.status IN ('withdrawn','superseded','declined','checkout'))
       OR (OLD.status='checkout' AND NEW.status IN ('checkout','cancelled','paid')))
BEGIN
  SELECT RAISE(ABORT,'Invalid offer change');
END;

-- No competing manual settlement or cancellation between acceptance and
-- confirmation. The paid transition, receipt and ledger are one statement.
CREATE TRIGGER IF NOT EXISTS ops_offer_job_lock BEFORE UPDATE ON ops_jobs
WHEN (NEW.amount IS NOT OLD.amount OR NEW.partner IS NOT OLD.partner OR NEW.method IS NOT OLD.method
  OR NEW.stage NOT IN ('yeni','arandi') OR NEW.collected OR NEW.settled OR NEW.discount
  OR NEW.phone IS NOT OLD.phone OR NEW.verified<>1 OR NEW.source_key<>OLD.source_key
  OR NEW.site<>OLD.site OR NEW.service<>OLD.service)
  AND EXISTS(SELECT 1 FROM ops_offers WHERE job=OLD.id AND status IN ('offered','checkout'))
BEGIN
  SELECT RAISE(ABORT,'Active offer');
END;

CREATE TRIGGER IF NOT EXISTS ops_offer_paid AFTER UPDATE OF status ON ops_offers
WHEN NEW.status='paid'
BEGIN
  SELECT CASE WHEN NOT EXISTS(
    SELECT 1 FROM ops_jobs j JOIN ops_job_options opt ON opt.source_key=j.source_key
    WHERE j.id=NEW.job AND j.method='quote' AND opt.mode='free' AND j.amount IS NULL
      AND j.partner IS NULL AND j.stage IN ('yeni','arandi') AND j.verified=1
      AND j.collected=0 AND j.settled=0 AND j.discount=0
  ) THEN RAISE(ABORT,'Job already changed') END;
  INSERT INTO ops_service_fees(source_key,fee_minor,payment_id)
    SELECT source_key,100000,NEW.payment_id FROM ops_jobs WHERE id=NEW.job;
  UPDATE ops_job_options SET mode='guaranteed',base_minor=NEW.total_minor
    WHERE source_key=(SELECT source_key FROM ops_jobs WHERE id=NEW.job);
  UPDATE ops_jobs SET method='service',amount=NEW.total_minor,commission=NEW.commission_bps,collected=(NEW.total_minor=100000)
    WHERE id=NEW.job;
END;

CREATE TRIGGER IF NOT EXISTS ops_offer_log AFTER UPDATE OF status ON ops_offers
WHEN NEW.status<>'superseded' AND OLD.status<>NEW.status
BEGIN
  UPDATE ops_jobs SET revision=revision+1,updated=unixepoch() WHERE id=NEW.job;
  INSERT INTO ops_events(job,actor,event) VALUES(NEW.job,
    CASE NEW.status WHEN 'withdrawn' THEN 'Yönetici' WHEN 'paid' THEN 'RNX Payment' ELSE 'Müşteri' END,
    CASE NEW.status WHEN 'checkout' THEN 'Teklif kabul edildi · 1.000 TL ödeme bekleniyor'
      WHEN 'paid' THEN '1.000 TL tahsil edildi · garantili hizmet'
      WHEN 'cancelled' THEN 'Teklif ödemesi iptal edildi'
      WHEN 'withdrawn' THEN 'Teklif geri çekildi'
      WHEN 'declined' THEN 'Teklif reddedildi' END);
END;
