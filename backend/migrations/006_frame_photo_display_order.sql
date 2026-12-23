-- Older installations keep their created-at order until an owner saves a sequence.
-- Leaving new rows NULL preserves the existing newest-first insertion behavior.
ALTER TABLE frames ADD COLUMN IF NOT EXISTS display_order BIGINT;
