-- Fail the whole D1 batch if only one side of a one-to-one match is available.
CREATE TRIGGER IF NOT EXISTS trg_bank_match_requires_open_ledger
BEFORE UPDATE OF matched_ledger_line_id, lettrage_code ON bank_statement_lines
WHEN NEW.matched_ledger_line_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM entry_lines
    WHERE id = NEW.matched_ledger_line_id AND lettrage_code IS NULL
  ) THEN RAISE(ABORT, 'ledger line is not open') END;
END;

CREATE TRIGGER IF NOT EXISTS trg_ledger_match_requires_bank_line
BEFORE UPDATE OF lettrage_code ON entry_lines
WHEN NEW.lettrage_code IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM bank_statement_lines
    WHERE matched_ledger_line_id = NEW.id AND lettrage_code = NEW.lettrage_code
  ) THEN RAISE(ABORT, 'bank line is not atomically matched') END;
END;
