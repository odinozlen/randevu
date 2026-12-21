-- Bookings made through this page. Used to block taken times before Google Calendar
-- reflects them, to enforce the daily limit and to stop two people booking the same time.
CREATE TABLE IF NOT EXISTS bookings (
  start_utc TEXT PRIMARY KEY,
  end_utc TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  email TEXT NOT NULL,
  ip TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | booked | demo
  event_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS bookings_email ON bookings (email, created_at);
CREATE INDEX IF NOT EXISTS bookings_ip ON bookings (ip, created_at);

-- One row per slot-step block a booking covers. The primary key makes overlapping
-- bookings fail atomically, even if two requests arrive at the same moment.
CREATE TABLE IF NOT EXISTS booking_blocks (
  block_utc TEXT PRIMARY KEY,
  booking_start TEXT NOT NULL
);
