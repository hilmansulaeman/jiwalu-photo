-- Private non-bearer evidence of the exact URL originally issued. Never backfill legacy galleries.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS gallery_qr_receipt_sha256 TEXT;
