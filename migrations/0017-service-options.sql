-- Keep the choice and the original quoted price separate from the job's
-- agreed total. Existing checkouts keep their original terms.
CREATE TABLE IF NOT EXISTS ops_job_options (
  source_key TEXT PRIMARY KEY NOT NULL REFERENCES ops_jobs(source_key),
  mode TEXT NOT NULL CHECK (mode IN ('free','deferred','guaranteed')),
  base_minor INTEGER CHECK (base_minor IS NULL OR base_minor>=100000),
  CHECK (mode<>'deferred' OR base_minor IS NOT NULL),
  CHECK (mode<>'free' OR base_minor IS NULL)
);
