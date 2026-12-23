-- These optional fields only record new evidence. No legacy data is backfilled.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS voucher_snapshot_code TEXT;

CREATE TABLE IF NOT EXISTS session_captured_frames (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    frame_id TEXT NOT NULL,
    frame_name TEXT NOT NULL DEFAULT ''
);
