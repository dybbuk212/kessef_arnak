-- Durable guards for reversal uniqueness and POS retry payload integrity.
-- Additive migration: existing records remain readable and immutable.
ALTER TABLE journal_entries ADD COLUMN reverses_entry_id TEXT REFERENCES journal_entries(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entry_reversal
  ON journal_entries(reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

ALTER TABLE pos_closings ADD COLUMN payload_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_pos_closings_payload_hash ON pos_closings(payload_hash);

CREATE TABLE IF NOT EXISTS pos_idempotency_conflicts (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  closing_id TEXT NOT NULL REFERENCES pos_closings(id),
  received_payload_hash TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  UNIQUE(source_key, received_payload_hash)
);
