CREATE TABLE IF NOT EXISTS transport_partners (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE CHECK (length(phone)=12 AND phone GLOB '905[0-9]*'),
  kind TEXT NOT NULL CHECK(kind IN ('arac','firma')),
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  address TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('site','instagram','facebook')),
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'yeni' CHECK(status IN ('yeni','arandi','tekrar','uygun','kapali')),
  delivery_key TEXT NOT NULL UNIQUE,
  sending_until INTEGER NOT NULL DEFAULT 0,
  notified INTEGER NOT NULL DEFAULT 0
);
