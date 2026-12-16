CREATE TABLE IF NOT EXISTS transport_orders (
  request_key TEXT PRIMARY KEY, site TEXT NOT NULL, phone TEXT NOT NULL, pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
  pickup_lat REAL NOT NULL, pickup_lng REAL NOT NULL, dropoff_lat REAL NOT NULL, dropoff_lng REAL NOT NULL,
  metres REAL NOT NULL, price INTEGER NOT NULL, revision INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  method TEXT CHECK (method IN ('later','paid')), final_minor INTEGER
);
