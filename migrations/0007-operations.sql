CREATE TABLE IF NOT EXISTS ops_jobs(
 id INTEGER PRIMARY KEY, source_key TEXT UNIQUE NOT NULL, ref TEXT UNIQUE NOT NULL,
 created INTEGER DEFAULT (unixepoch()), updated INTEGER DEFAULT (unixepoch()),
 site TEXT NOT NULL, service TEXT NOT NULL, region TEXT NOT NULL,
 name TEXT, contact TEXT, phone TEXT, verified INTEGER DEFAULT 0,
 address TEXT, lat REAL, lon REAL, message TEXT, channel TEXT DEFAULT 'direct',
 urgent INTEGER DEFAULT 0, appointment TEXT, callback INTEGER DEFAULT 0,
 stage TEXT DEFAULT 'yeni', notes TEXT DEFAULT '', partner INTEGER,
 amount INTEGER, collected INTEGER DEFAULT 0, commission INTEGER DEFAULT 0, settled INTEGER DEFAULT 0,
 method TEXT, promo TEXT, discount INTEGER DEFAULT 0, notified INTEGER DEFAULT 0,
 rating INTEGER, review TEXT, published INTEGER DEFAULT 0,
 live_lat REAL, live_lon REAL, live_time INTEGER,
 upload_hash TEXT, ai_consent INTEGER DEFAULT 0, summary TEXT,
 revision INTEGER DEFAULT 1, assigned INTEGER, invited_by TEXT
);
CREATE INDEX IF NOT EXISTS ops_phone ON ops_jobs(phone,id);
CREATE INDEX IF NOT EXISTS ops_dispatch ON ops_jobs(partner,stage);
CREATE INDEX IF NOT EXISTS ops_queue ON ops_jobs(stage,service,region);
CREATE TABLE IF NOT EXISTS ops_partners(
 id INTEGER PRIMARY KEY, phone TEXT NOT NULL, name TEXT NOT NULL, service TEXT NOT NULL,
 address TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, region TEXT, status TEXT DEFAULT 'yeni',
 available INTEGER DEFAULT 0, active_until INTEGER DEFAULT 0, schedule TEXT DEFAULT '',
 created INTEGER DEFAULT (unixepoch()), UNIQUE(phone,service)
);
CREATE TABLE IF NOT EXISTS ops_declined(job INTEGER,partner INTEGER,PRIMARY KEY(job,partner));
CREATE TABLE IF NOT EXISTS ops_sessions(token TEXT PRIMARY KEY, phone TEXT, challenge TEXT UNIQUE, expires INTEGER);
CREATE TABLE IF NOT EXISTS ops_files(owner TEXT,part INTEGER,mime TEXT,bytes BLOB,created INTEGER DEFAULT (unixepoch()),PRIMARY KEY(owner,part));
CREATE TABLE IF NOT EXISTS ops_rates(site TEXT PRIMARY KEY,base INTEGER,unit INTEGER,unit_name TEXT,commission INTEGER,auto INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS ops_campaigns(code TEXT PRIMARY KEY,kind TEXT,percent INTEGER,enabled INTEGER);
CREATE TABLE IF NOT EXISTS ops_spend(month TEXT,channel TEXT,amount INTEGER,PRIMARY KEY(month,channel));
CREATE TABLE IF NOT EXISTS ops_usage(day TEXT,kind TEXT,n INTEGER,PRIMARY KEY(day,kind));
CREATE TABLE IF NOT EXISTS ops_order_source(request_key TEXT PRIMARY KEY,channel TEXT);
CREATE TABLE IF NOT EXISTS ops_vitals(site TEXT,day TEXT,metric TEXT,n INTEGER,good INTEGER,PRIMARY KEY(site,day,metric));
CREATE TABLE IF NOT EXISTS ops_events(id INTEGER PRIMARY KEY,job INTEGER,actor TEXT,event TEXT,created INTEGER DEFAULT (unixepoch()));
CREATE TABLE IF NOT EXISTS ops_index(url TEXT PRIMARY KEY,verdict TEXT,coverage TEXT,checked INTEGER);
CREATE TABLE IF NOT EXISTS ops_referrals(phone TEXT PRIMARY KEY,code TEXT UNIQUE);
