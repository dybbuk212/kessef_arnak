-- KESSEF 3/6 - BALANCE TRIGGERS (blocks unbalanced posts)
-- Paste ALL of this file only, then Execute. Then continue with the next file.

-- Balance enforcement at the database level.
-- Workflow: insert header as 'draft' + all lines, then flip status='posted'
-- as the last statement of the SAME D1 batch(). These triggers make it
-- impossible to post an unbalanced (or <2 lines) entry, or to edit/delete
-- lines of an already-posted entry — even if application code regresses.

CREATE TRIGGER IF NOT EXISTS trg_block_unbalanced_post
BEFORE UPDATE OF status ON journal_entries
WHEN NEW.status = 'posted' AND OLD.status = 'draft'
BEGIN
  SELECT CASE
    WHEN (SELECT COUNT(*) FROM entry_lines WHERE entry_id = NEW.id) < 2
      THEN RAISE(ABORT, 'ENTRY_REQUIRES_AT_LEAST_TWO_LINES')
    WHEN (
      SELECT COALESCE(SUM(debit_centimes), 0) - COALESCE(SUM(credit_centimes), 0)
      FROM entry_lines WHERE entry_id = NEW.id
    ) != 0
      THEN RAISE(ABORT, 'ENTRY_UNBALANCED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_block_edit_posted_lines
BEFORE UPDATE ON entry_lines
WHEN (SELECT status FROM journal_entries WHERE id = OLD.entry_id) = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'POSTED_ENTRY_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS trg_block_delete_posted_lines
BEFORE DELETE ON entry_lines
WHEN (SELECT status FROM journal_entries WHERE id = OLD.entry_id) = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'POSTED_ENTRY_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS trg_block_delete_posted_entry
BEFORE DELETE ON journal_entries
WHEN OLD.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'POSTED_ENTRY_IMMUTABLE');
END;
