-- KESSEF 4/6 - BANK RECONCILIATION TABLES
-- Paste ALL of this file only, then Execute. Then continue with the next file.

-- Kessef tenant: bank reconciliation (rapprochement bancaire).
-- Amounts are signed integer centimes from the bank's point of view (+ in / - out).

CREATE TABLE IF NOT EXISTS bank_accounts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  bank_name TEXT,
  account_number_masked TEXT,
  gl_account_code TEXT NOT NULL REFERENCES accounts(code),
  currency TEXT NOT NULL DEFAULT 'MAD',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id TEXT PRIMARY KEY,
  bank_account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  value_date TEXT NOT NULL,
  label TEXT NOT NULL,
  amount_centimes INTEGER NOT NULL,
  reference TEXT,
  external_id TEXT,
  import_batch_id TEXT,
  matched_ledger_line_id TEXT REFERENCES entry_lines(id) ON DELETE SET NULL,
  lettrage_code TEXT,
  created_at INTEGER NOT NULL,
  CHECK (amount_centimes != 0)
);
CREATE INDEX IF NOT EXISTS idx_bank_lines_unmatched ON bank_statement_lines(bank_account_id, matched_ledger_line_id);
CREATE INDEX IF NOT EXISTS idx_bank_lines_date ON bank_statement_lines(value_date);
-- SQLite treats NULLs as distinct in UNIQUE indexes: dedupe only applies when external_id is supplied.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_external ON bank_statement_lines(bank_account_id, external_id);
