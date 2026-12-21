-- KESSEF 2/6 - TENANT LEDGER (accounts/CGNC, journals, entries)
-- Paste ALL of this file only, then Execute. Then continue with the next file.

-- Kessef tenant ledger (one D1 per company). Money = INTEGER centimes.
-- (foreign_keys enforcement is ON by default in Cloudflare D1)

CREATE TABLE IF NOT EXISTS fiscal_years (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closing','closed')),
  closed_at INTEGER
);

CREATE TABLE IF NOT EXISTS journals (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('purchase','sales','bank','cash','misc','opening')),
  default_account_code TEXT,
  next_piece_seq INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS accounts (
  code TEXT PRIMARY KEY,
  label_fr TEXT NOT NULL,
  label_ar TEXT,
  cgnc_class INTEGER NOT NULL CHECK (cgnc_class BETWEEN 1 AND 9),
  normal_side TEXT NOT NULL CHECK (normal_side IN ('debit','credit')),
  allow_direct_posting INTEGER NOT NULL DEFAULT 1,
  is_reconcilable INTEGER NOT NULL DEFAULT 0,
  vat_rate_bp INTEGER
);
CREATE INDEX IF NOT EXISTS idx_accounts_class ON accounts(cgnc_class);

CREATE TABLE IF NOT EXISTS tiers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('client','supplier','both')),
  name TEXT NOT NULL,
  ice TEXT,
  identifiant_fiscal TEXT,
  account_code TEXT NOT NULL REFERENCES accounts(code),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tiers_ice ON tiers(ice);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  fiscal_year_id TEXT NOT NULL REFERENCES fiscal_years(id),
  journal_id TEXT NOT NULL REFERENCES journals(id),
  piece_number TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  reference TEXT,
  attachment_r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  posted_at INTEGER,
  posted_by_user_id TEXT,
  audit_hash TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_piece ON journal_entries(fiscal_year_id, journal_id, piece_number);
CREATE INDEX IF NOT EXISTS idx_entries_date ON journal_entries(entry_date);
CREATE INDEX IF NOT EXISTS idx_entries_status ON journal_entries(status);

CREATE TABLE IF NOT EXISTS entry_lines (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL,
  account_code TEXT NOT NULL REFERENCES accounts(code),
  tiers_id TEXT REFERENCES tiers(id),
  label TEXT NOT NULL,
  debit_centimes INTEGER NOT NULL DEFAULT 0,
  credit_centimes INTEGER NOT NULL DEFAULT 0,
  lettrage_code TEXT,
  vat_code TEXT,
  due_date TEXT,
  CHECK ((debit_centimes > 0 AND credit_centimes = 0) OR (credit_centimes > 0 AND debit_centimes = 0))
);
CREATE INDEX IF NOT EXISTS idx_lines_entry ON entry_lines(entry_id, line_order);
CREATE INDEX IF NOT EXISTS idx_lines_account ON entry_lines(account_code);
CREATE INDEX IF NOT EXISTS idx_lines_lettrage ON entry_lines(account_code, lettrage_code);
