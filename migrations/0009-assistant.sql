-- Only new explicit opt-ins are processed. No historic admin summaries are published.
CREATE TABLE IF NOT EXISTS ops_ai_turns(
 id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES ops_jobs(id), client TEXT NOT NULL,
 question TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
 started INTEGER NOT NULL DEFAULT (unixepoch()), lease TEXT NOT NULL, answered INTEGER,
 answer TEXT, technical TEXT, operator TEXT, sms TEXT NOT NULL DEFAULT 'pending',
 UNIQUE(job,client)
);
CREATE UNIQUE INDEX IF NOT EXISTS ops_ai_busy ON ops_ai_turns(job) WHERE state IN ('upload','pending');
CREATE INDEX IF NOT EXISTS ops_ai_history ON ops_ai_turns(job,id);
CREATE INDEX IF NOT EXISTS ops_ai_receipts ON ops_ai_turns(answered);
CREATE TABLE IF NOT EXISTS ops_ai_photos(
 turn INTEGER PRIMARY KEY REFERENCES ops_ai_turns(id), jpeg BLOB NOT NULL, created INTEGER DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS ops_ai_transport(
 request_key TEXT PRIMARY KEY, question TEXT NOT NULL, created INTEGER DEFAULT (unixepoch())
);
