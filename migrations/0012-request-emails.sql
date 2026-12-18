-- Optional, private contact information. Never join this table to public, AI or team queries.
CREATE TABLE IF NOT EXISTS request_emails (
  request_key TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254)
);
