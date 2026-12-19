-- A request keeps the terms confirmed by the customer even after a tariff
-- change. The free option requests a quote only and has no payable amount.
CREATE TABLE IF NOT EXISTS transport_request_choices (
  request_key TEXT PRIMARY KEY NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('guaranteed','free','deferred')),
  appointment TEXT NOT NULL DEFAULT '',
  base_minor INTEGER,
  total_minor INTEGER,
  CHECK (
    (mode='free' AND base_minor IS NULL AND total_minor IS NULL)
    OR (mode='deferred' AND base_minor IS NOT NULL AND total_minor IS NOT NULL
      AND base_minor>=100000 AND total_minor=round(base_minor*1.2))
    OR (mode='guaranteed' AND ((base_minor IS NULL AND total_minor IS NULL)
      OR (base_minor IS NOT NULL AND total_minor IS NOT NULL AND base_minor>=100000 AND total_minor>=base_minor)))
  )
);
