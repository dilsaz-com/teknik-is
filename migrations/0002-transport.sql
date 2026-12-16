CREATE TABLE IF NOT EXISTS transport_tariff (
  id INTEGER PRIMARY KEY CHECK (id=1),
  first_km INTEGER NOT NULL CHECK (first_km>0),
  first_price INTEGER NOT NULL CHECK (first_price>0),
  second_km INTEGER NOT NULL CHECK (second_km>first_km),
  second_price INTEGER NOT NULL CHECK (second_price>0),
  revision INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO transport_tariff(id,first_km,first_price,second_km,second_price) VALUES(1,20,1800,40,3900);
CREATE TABLE IF NOT EXISTS transport_requests (
  id INTEGER PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, site TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  phone TEXT NOT NULL, pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
  pickup_lat REAL NOT NULL, pickup_lng REAL NOT NULL, dropoff_lat REAL NOT NULL, dropoff_lng REAL NOT NULL,
  metres REAL, price INTEGER, kind TEXT NOT NULL, revision INTEGER NOT NULL, notified INTEGER NOT NULL DEFAULT 0
);
