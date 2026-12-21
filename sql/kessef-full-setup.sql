-- =====================================================================
-- KESSEF - FULL D1 SETUP SCRIPT (single database quickstart)
-- =====================================================================
-- Run either:
--   A) Wrangler (recommended for the whole file):
--      cd apps/api && pnpm exec wrangler d1 execute kessef --remote --file=../../sql/kessef-full-setup.sql
--   B) D1 Console: paste files from sql/console/ ONE AT A TIME, in order
--      01-control.sql -> 02-tenant-ledger.sql -> 03-triggers.sql ->
--      04-bank.sql -> 05-seed.sql   (the Console chokes on one giant
--      multi-statement paste with "No SQL statements detected")
-- Idempotent: CREATE ... IF NOT EXISTS + INSERT OR IGNORE. Safe to re-run.
-- =====================================================================


-- =====================================================================
-- 1) CONTROL PLANE
-- =====================================================================

-- Kessef control plane (kessef-control D1): users, orgs, sessions, EDI jobs.
-- (foreign_keys enforcement is ON by default in Cloudflare D1)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr','ar','en')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  legal_name TEXT NOT NULL,
  legal_form TEXT NOT NULL CHECK (legal_form IN ('SARL','SARL_AU','SA','SNC','AUTO_ENTREPRENEUR','OTHER')),
  ice TEXT NOT NULL,
  identifiant_fiscal TEXT NOT NULL,
  rc_number TEXT,
  rc_city TEXT,
  taxe_professionnelle TEXT,
  cnss_number TEXT,
  d1_database_id TEXT NOT NULL UNIQUE,
  d1_binding_name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter','pro','fiduciaire')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orgs_ice ON organizations(ice);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','accountant','fiduciaire','viewer')),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_membership_user_org ON memberships(user_id, org_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS edi_jobs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('SIMPL_IS','SIMPL_TVA','BALANCE_PDF')),
  period_code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','processing','done','failed')),
  r2_object_key TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_edi_jobs_org ON edi_jobs(org_id, created_at);


-- Kessef control plane: bulk Excel/CSV import jobs via Cloudflare Queues.

CREATE TABLE IF NOT EXISTS import_jobs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'EXCEL_JOURNAL' CHECK (kind IN ('EXCEL_JOURNAL','CSV_JOURNAL')),
  fiscal_year INTEGER NOT NULL,
  default_journal_code TEXT,
  r2_object_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','processing','done','failed')),
  row_count INTEGER,
  group_count INTEGER,
  created_group_count INTEGER,
  error_count INTEGER,
  error_message TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_import_jobs_org ON import_jobs(org_id, created_at);


-- =====================================================================
-- 2) TENANT LEDGER
-- =====================================================================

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


-- =====================================================================
-- 3) BALANCE TRIGGERS
-- =====================================================================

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


-- =====================================================================
-- 4) BANK RECONCILIATION
-- =====================================================================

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


-- =====================================================================
-- 5) SEED - CGNC accounts, journals, FY2026, sample bank account
-- =====================================================================

INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1111','Capital social','رأس المال الاجتماعي',1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1117','Capital personnel',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1121','Primes d''émission',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1140','Réserve légale','الاحتياطي القانوني',1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1151','Réserves statutaires ou contractuelles',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1152','Réserves facultatives',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1161','Report à nouveau (solde créditeur)',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1169','Report à nouveau (solde débiteur)',NULL,1,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1181','Résultats nets en instance d''affectation (solde créditeur)',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1191','Résultat net de l''exercice (solde créditeur)',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1199','Résultat net de l''exercice (solde débiteur)',NULL,1,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1481','Emprunts auprès des établissements de crédit',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1486','Fournisseurs d''immobilisations',NULL,1,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('1511','Provisions pour litiges et charges',NULL,1,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2111','Frais de constitution',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2117','Frais de publicité',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2220','Brevets, marques, droits et valeurs similaires',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2230','Fonds commercial',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2313','Terrains bâtis',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2321','Bâtiments',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2327','Agencements et aménagements des constructions',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2331','Installations techniques',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2332','Matériel et outillage',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2340','Matériel de transport',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2351','Mobilier de bureau',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2352','Matériel de bureau',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2355','Matériel informatique',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2486','Dépôts et cautionnements versés',NULL,2,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2811','Amortissements des frais préliminaires',NULL,2,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2822','Amortissements des brevets, marques, droits et valeurs similaires',NULL,2,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2833','Amortissements des installations techniques, matériel et outillage',NULL,2,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2834','Amortissements du matériel de transport',NULL,2,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('2835','Amortissements du mobilier, matériel de bureau et aménagements divers',NULL,2,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3111','Marchandises (groupe A)',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3121','Matières premières',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3123','Emballages',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3411','Fournisseurs - avances et acomptes versés sur commandes d''exploitation',NULL,3,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3421','Clients','الزبناء',3,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3424','Clients douteux ou litigieux',NULL,3,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3425','Clients - effets à recevoir',NULL,3,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3427','Clients - factures à établir et créances sur travaux non encore facturables',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3431','Avances et acomptes au personnel',NULL,3,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3453','Acomptes sur impôts sur les résultats (acomptes IS)',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('34551','État - TVA récupérable sur immobilisations',NULL,3,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('34552','État - TVA récupérable sur charges',NULL,3,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3456','État - crédit de TVA (suivant déclaration)',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3491','Charges constatées d''avance',NULL,3,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3911','Provisions pour dépréciation des marchandises',NULL,3,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('3942','Provisions pour dépréciation des clients et comptes rattachés',NULL,3,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4411','Fournisseurs','الموردون',4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4415','Fournisseurs - effets à payer',NULL,4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4417','Fournisseurs - factures non parvenues',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4421','Clients - avances et acomptes reçus sur commandes en cours',NULL,4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4432','Rémunérations dues au personnel',NULL,4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4441','Caisse Nationale de la Sécurité Sociale (CNSS)',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4211','Personnel — rémunérations dues',NULL,4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4443','Caisses de retraite',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4445','Mutuelles (AMO)',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('44525','État - IR (retenue à la source)',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4453','État - impôts sur les résultats',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4455','État - TVA facturée','الدولة - الضريبة على القيمة المضافة المفوترة',4,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4456','État - TVA due (suivant déclarations)',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4463','Comptes courants des associés créditeurs',NULL,4,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('4491','Produits constatés d''avance',NULL,4,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5111','Chèques à encaisser ou à l''encaissement',NULL,5,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5115','Virements de fonds',NULL,5,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5141','Banques (soldes débiteurs)','الأبناك',5,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5146','Chèques postaux',NULL,5,'debit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5161','Caisses','الصندوق',5,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('5541','Banques (soldes créditeurs)',NULL,5,'credit',1,1,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6111','Achats de marchandises « groupe A »',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6114','Variation des stocks de marchandises',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6119','Rabais, remises et ristournes obtenus sur achats de marchandises',NULL,6,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6121','Achats de matières premières',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6123','Achats d''emballages',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('61251','Achats de fournitures non stockables (eau, électricité)',NULL,6,'debit',1,0,700);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('61254','Achats de fournitures de bureau',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6131','Locations et charges locatives',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6133','Entretien et réparations',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6134','Primes d''assurances',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6136','Rémunérations d''intermédiaires et honoraires',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6141','Études, recherches et documentation',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6142','Transports',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6143','Déplacements, missions et réceptions',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6144','Publicité, publications et relations publiques',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6145','Frais postaux et frais de télécommunications',NULL,6,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6147','Services bancaires',NULL,6,'debit',1,0,1000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6161','Impôts et taxes directs',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6163','Impôts, taxes et droits assimilés (autres)',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6167','Impôts, taxes et droits assimilés',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6171','Rémunérations du personnel',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6174','Charges sociales',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6191','Dotations d''exploitation aux amortissements de l''immobilisation en non-valeurs',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6192','Dotations d''exploitation aux amortissements des immobilisations incorporelles',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6193','Dotations d''exploitation aux amortissements des immobilisations corporelles',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6311','Intérêts des emprunts et dettes',NULL,6,'debit',1,0,1000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6331','Pertes de change propres à l''exercice',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6585','Créances devenues irrécouvrables',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6701','Impôts sur les bénéfices',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('6705','Imposition minimale annuelle des sociétés (cotisation minimale)',NULL,6,'debit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7111','Ventes de marchandises au Maroc',NULL,7,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7113','Ventes de marchandises à l''étranger (export)',NULL,7,'credit',1,0,0);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7119','Rabais, remises et ristournes accordés par l''entreprise',NULL,7,'debit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7121','Ventes de biens produits au Maroc',NULL,7,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7124','Ventes de services produits au Maroc',NULL,7,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7125','Ventes de services produits à l''étranger (export)',NULL,7,'credit',1,0,0);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7126','Redevances pour brevets, marques, droits et valeurs similaires',NULL,7,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7127','Ventes et produits accessoires',NULL,7,'credit',1,0,2000);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7331','Gains de change propres à l''exercice',NULL,7,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7381','Intérêts et produits assimilés',NULL,7,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('7513','Produits des cessions des immobilisations corporelles',NULL,7,'credit',1,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8100','Résultat d''exploitation',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8300','Résultat financier',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8400','Résultat courant',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8500','Résultat non courant',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8600','Résultat avant impôts',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES ('8800','Résultat après impôts',NULL,8,'credit',0,0,NULL);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_ac','AC','Journal des Achats','purchase','4411',1,1);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_vt','VT','Journal des Ventes','sales','3421',1,1);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_bq','BQ','Journal de Banque','bank','5141',1,1);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_ca','CA','Journal de Caisse','cash','5161',1,1);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_od','OD','Opérations Diverses','misc',NULL,1,1);
INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES ('jrn_an','AN','À-Nouveaux','opening',NULL,1,1);
INSERT OR IGNORE INTO fiscal_years (id,code,start_date,end_date,status,closed_at) VALUES ('fy_2026','2026','2026-01-01','2026-12-31','open',NULL);
INSERT OR IGNORE INTO bank_accounts (id,code,label,bank_name,account_number_masked,gl_account_code,currency,is_active,created_at) VALUES ('bank_atlas_001','BQ-ATLAS-001','Banque Atlas — compte principal','Banque Populaire / CIH (à adapter)',NULL,'5141','MAD',1,CAST(strftime('%s','2026-12-21') AS INTEGER)*1000);


-- ===== Mise à jour fiscale 2026 (console/08) =====
-- =====================================================================
-- 08 — MISE À JOUR FISCALE 2026 (adaptée à Kessef)
-- Intègre le document « Complete D1 Production Build 2026 » aux tables
-- existantes, avec les corrections suivantes :
--   * Montants en CENTIMES entiers (jamais de REAL) — convention Kessef.
--   * Pas de « PRAGMA foreign_keys » (refusé par D1) ; pas de tables
--     parallèles : on s'appuie sur organizations / fiscal_years /
--     entry_lines existants.
--   * Vue ESG récursive du document remplacée par v_balance_par_compte ;
--     le calcul ESG/liasse reste dans le moteur TS testé (ma-cgnc).
--   * TAUX du moteur paie (programme source) : AMO patronale 4,52 %,
--     plafond frais pro 2 916,67 MAD — le document indiquait 4,11 %
--     et 2 500 MAD : à reconfirmer avec la fiduciaire.
--   * Comptes de rapprochement paie Kessef : 617 (brut + patronal),
--     4441 (CNSS/AMO salarié + patronal), 44525 (IR) — 4491 est ici
--     « produits constatés d'avance », pas un compte CNSS.
--   * Coquille du document corrigée : liasse_capital (et non IFasse_capital).
-- Exécuter après 01→07. Idempotent (IF NOT EXISTS / INSERT OR IGNORE).
-- =====================================================================

-- ── Paramètres fiscaux 2026 (miroir de packages/ma-payroll/src/parametres.ts)
CREATE TABLE IF NOT EXISTS parametres_fiscaux (
  code TEXT PRIMARY KEY,
  valeur_centimes INTEGER,
  valeur_bp INTEGER,
  libelle TEXT,
  annee INTEGER NOT NULL DEFAULT 2026
);

INSERT OR IGNORE INTO parametres_fiscaux (code, valeur_centimes, valeur_bp, libelle, annee) VALUES
  ('SMIG_MENSUEL', 342300, NULL, 'SMIG mensuel (MAD)', 2026),
  ('CNSS_PLAFOND_MENSUEL', 600000, NULL, 'Plafond CNSS mensuel', 2026),
  ('CNSS_TAUX_SALARIAL', NULL, 448, 'CNSS salarié 4,48 %', 2026),
  ('CNSS_TAUX_PATRONAL', NULL, 898, 'CNSS patronal 8,98 %', 2026),
  ('AMO_TAUX_SALARIAL', NULL, 226, 'AMO salarié 2,26 % (brut global)', 2026),
  ('AMO_TAUX_PATRONAL', NULL, 452, 'AMO patronale 4,52 % (programme source)', 2026),
  ('TFP_TAUX', NULL, 160, 'Taxe de formation professionnelle 1,60 %', 2026),
  ('FRAIS_PRO_TAUX', NULL, 2000, 'Frais professionnels 20 %', 2026),
  ('FRAIS_PRO_PLAFOND_MENSUEL', 291667, NULL, 'Plafond frais pro mensuel (2 916,67 MAD)', 2026),
  ('IR_DEDUCTION_FAMILIALE_ENFANT', 5000, NULL, 'Déduction familiale / enfant (mensuelle)', 2026),
  ('TIMBRE_ESPECES_TAUX', NULL, 25, 'Droit de timbre espèces 0,25 %', 2026),
  ('TIMBRE_ESPECES_MIN', 1000, NULL, 'Timbre minimum 10 MAD', 2026),
  ('TIMBRE_ESPECES_MAX', 50000, NULL, 'Timbre maximum 500 MAD', 2026),
  ('SEUIL_ESPECES_NON_DEDUCTIBLE', 500000, NULL, 'Espèces non déductibles au-delà de 5 000 MAD (Art. 230)', 2026);

-- ── Taux TVA 2026 (actifs + archivés pour l'historique)
CREATE TABLE IF NOT EXISTS vat_rates (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  rate_bp INTEGER NOT NULL,
  label_fr TEXT NOT NULL,
  cgi_article TEXT NOT NULL,
  regime TEXT NOT NULL,
  has_deduction_right INTEGER NOT NULL DEFAULT 1,
  cgnc_collected_account TEXT,
  cgnc_deductible_account TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL,
  effective_to TEXT
);

INSERT OR IGNORE INTO vat_rates VALUES
  (1, 'TVA_20', 2000, 'TVA taux normal 20 %', 'Art. 99-A', 'STANDARD', 1, '4455', '34552', 1, '2026-01-01', NULL),
  (2, 'TVA_10_DED', 1000, 'TVA taux réduit 10 % (avec déduction)', 'Art. 99-B-1°', 'REDUCED', 1, '4455', '34552', 1, '2026-01-01', NULL),
  (3, 'TVA_10_NODED', 1000, 'TVA taux réduit 10 % (sans déduction)', 'Art. 99-B-2°', 'REDUCED', 0, '4455', NULL, 1, '2026-01-01', NULL),
  (4, 'EXO_EXPORT', 0, 'Exportation / exonéré avec déduction', 'Art. 92', 'EXEMPT_WITH_DEDUCTION', 1, NULL, '34552', 1, '2026-01-01', NULL),
  (5, 'EXO_SANS_DED', 0, 'Exonéré sans droit à déduction', 'Art. 91', 'EXEMPT_WITHOUT_DEDUCTION', 0, NULL, NULL, 1, '2026-01-01', NULL),
  (6, 'HORS_CHAMP', 0, 'Hors champ TVA', 'Art. 88', 'OUT_OF_SCOPE', 0, NULL, NULL, 1, '2026-01-01', NULL),
  (10, 'TVA_14_LEGACY', 1400, 'TVA 14 % (abrogé — historique uniquement)', 'Art. 99 (ancien)', 'DEPRECATED', 1, '4455', '34552', 0, '2000-01-01', '2023-12-31'),
  (11, 'TVA_7_LEGACY', 700, 'TVA 7 % (abrogé — historique uniquement)', 'Art. 99 (ancien)', 'DEPRECATED', 1, '4455', '34552', 0, '2000-01-01', '2023-12-31');

-- ── Employés, bulletins de paie et État 9421 (centimes)
CREATE TABLE IF NOT EXISTS employes (
  id TEXT PRIMARY KEY,
  matricule TEXT NOT NULL UNIQUE,
  nom_prenom TEXT NOT NULL,
  cin TEXT UNIQUE,
  cnss_num TEXT,
  situation_familiale TEXT CHECK (situation_familiale IN ('C','M','D','V')),
  nb_enfants INTEGER NOT NULL DEFAULT 0,
  date_embauche TEXT,
  salaire_base_centimes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bulletins_paie (
  id TEXT PRIMARY KEY,
  employe_id TEXT NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  exercice_id TEXT REFERENCES fiscal_years(id),
  mois INTEGER NOT NULL CHECK (mois BETWEEN 1 AND 12),
  annee INTEGER NOT NULL,
  salaire_base_centimes INTEGER NOT NULL DEFAULT 0,
  prime_anciennete_centimes INTEGER NOT NULL DEFAULT 0,
  indemnites_centimes INTEGER NOT NULL DEFAULT 0,
  avantages_nature_centimes INTEGER NOT NULL DEFAULT 0,
  salaire_brut_centimes INTEGER NOT NULL DEFAULT 0,
  salaire_brut_imposable_centimes INTEGER NOT NULL DEFAULT 0,
  cnss_salarial_centimes INTEGER NOT NULL DEFAULT 0,
  amo_salarial_centimes INTEGER NOT NULL DEFAULT 0,
  frais_professionnels_centimes INTEGER NOT NULL DEFAULT 0,
  cimr_centimes INTEGER NOT NULL DEFAULT 0,
  ir_centimes INTEGER NOT NULL DEFAULT 0,
  salaire_net_imposable_centimes INTEGER NOT NULL DEFAULT 0,
  salaire_net_centimes INTEGER NOT NULL DEFAULT 0,
  cnss_patronal_centimes INTEGER NOT NULL DEFAULT 0,
  amo_patronal_centimes INTEGER NOT NULL DEFAULT 0,
  tfp_centimes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (employe_id, mois, annee)
);

CREATE TABLE IF NOT EXISTS etat_9421 (
  id TEXT PRIMARY KEY,
  exercice_id TEXT REFERENCES fiscal_years(id),
  mois INTEGER NOT NULL CHECK (mois BETWEEN 1 AND 12),
  annee INTEGER NOT NULL,
  employe_id TEXT NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  col_1_montant_brut_centimes INTEGER NOT NULL DEFAULT 0,
  col_2_avantages_nature_centimes INTEGER NOT NULL DEFAULT 0,
  col_3_indemnites_frais_pro_centimes INTEGER NOT NULL DEFAULT 0,
  col_4_elements_exoneres_centimes INTEGER NOT NULL DEFAULT 0,
  col_5_revenu_brut_imposable_centimes INTEGER NOT NULL DEFAULT 0,
  col_6_taux_frais_pro_bp INTEGER NOT NULL DEFAULT 2000,
  col_7_frais_professionnels_centimes INTEGER NOT NULL DEFAULT 0,
  col_8_cotisations_retraite_centimes INTEGER NOT NULL DEFAULT 0,
  col_9_autres_retenues_centimes INTEGER NOT NULL DEFAULT 0,
  col_10_echeances_prelevees_centimes INTEGER NOT NULL DEFAULT 0,
  col_11_revenu_net_imposable_centimes INTEGER NOT NULL DEFAULT 0,
  nb_reductions_charges_famille INTEGER NOT NULL DEFAULT 0,
  ir_preleve_centimes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (employe_id, mois, annee)
);

CREATE INDEX IF NOT EXISTS idx_9421_periode ON etat_9421(annee, mois);
CREATE INDEX IF NOT EXISTS idx_bp_periode ON bulletins_paie(annee, mois);

-- ── Catalogue et factures e-invoicing (UBL 2.1, chaîne de hachage)
CREATE TABLE IF NOT EXISTS catalog_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('GOODS','SERVICE')),
  name_fr TEXT NOT NULL,
  unit_code TEXT NOT NULL DEFAULT 'C62',
  unit_label_fr TEXT NOT NULL DEFAULT 'Unité',
  unit_price_ht_centimes INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'MAD',
  vat_rate_id INTEGER NOT NULL REFERENCES vat_rates(id),
  cgnc_revenue_account TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, sku)
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  invoice_type TEXT NOT NULL DEFAULT '380' CHECK (invoice_type IN ('380','381','384','386')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ISSUED','SENT','PARTIALLY_PAID','PAID','CANCELLED')),
  issue_date TEXT NOT NULL,
  issue_seq INTEGER,
  due_date TEXT,
  seller_name TEXT NOT NULL,
  seller_ice TEXT NOT NULL,
  seller_address TEXT NOT NULL,
  buyer_name TEXT,
  buyer_ice TEXT,
  currency TEXT NOT NULL DEFAULT 'MAD',
  total_ht_centimes INTEGER NOT NULL DEFAULT 0,
  total_tva_centimes INTEGER NOT NULL DEFAULT 0,
  total_ttc_centimes INTEGER NOT NULL DEFAULT 0,
  stamp_duty_centimes INTEGER NOT NULL DEFAULT 0,
  grand_total_centimes INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT CHECK (payment_method IN ('VIREMENT','CHEQUE','LCN','ESPECES','CARTE_CMI','PRELEVEMENT')),
  einv_uuid TEXT UNIQUE,
  einv_format TEXT NOT NULL DEFAULT 'UBL_2.1',
  einv_hash_sha256 TEXT,
  einv_previous_hash TEXT,
  einv_dgi_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (einv_dgi_status IN ('PENDING','SUBMITTED','VALIDATED','REJECTED','NOT_REQUIRED')),
  einv_xml_r2_key TEXT,
  einv_pdf_r2_key TEXT,
  notes_fr TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (org_id, invoice_number)
);

-- Séquence monotone par organisation (les brouillons à issue_seq NULL coexistent)
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_org_seq ON invoices(org_id, issue_seq) WHERE issue_seq IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inv_org_status ON invoices(org_id, status);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL,
  item_code TEXT,
  item_name_fr TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL DEFAULT 1000,
  unit_price_ht_centimes INTEGER NOT NULL,
  line_total_ht_centimes INTEGER NOT NULL,
  vat_rate_id INTEGER NOT NULL REFERENCES vat_rates(id),
  vat_code TEXT NOT NULL,
  vat_rate_bp INTEGER NOT NULL,
  vat_category_code TEXT NOT NULL CHECK (vat_category_code IN ('S','Z','E','O','K','G','L','M')),
  vat_amount_centimes INTEGER NOT NULL,
  line_total_ttc_centimes INTEGER NOT NULL,
  cgnc_revenue_account TEXT NOT NULL,
  cgnc_collected_account TEXT,
  tax_exemption_reason_fr TEXT,
  UNIQUE (invoice_id, line_number)
);

-- ── Journal d'audit (données fiscales sensibles)
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
  old_data TEXT,
  new_data TEXT,
  changed_by TEXT,
  changed_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_table ON audit_log(table_name, record_id);

CREATE TRIGGER IF NOT EXISTS trg_audit_9421_update
AFTER UPDATE ON etat_9421
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'etat_9421', OLD.id, 'UPDATE',
    json_object('ir_preleve_centimes', OLD.ir_preleve_centimes,
                'col_11_centimes', OLD.col_11_revenu_net_imposable_centimes),
    json_object('ir_preleve_centimes', NEW.ir_preleve_centimes,
                'col_11_centimes', NEW.col_11_revenu_net_imposable_centimes),
    'system'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_invoices_update
AFTER UPDATE ON invoices
WHEN OLD.einv_hash_sha256 IS NOT NEW.einv_hash_sha256 OR OLD.status IS NOT NEW.status
BEGIN
  INSERT INTO audit_log (id, org_id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), NEW.org_id, 'invoices', CAST(OLD.id AS TEXT), 'UPDATE',
    json_object('status', OLD.status, 'hash', OLD.einv_hash_sha256),
    json_object('status', NEW.status, 'hash', NEW.einv_hash_sha256),
    'system'
  );
END;

-- ── Vue balance par compte (écritures comptabilisées, centimes)
-- Remplace les vues v_calc_* en REAL du document : le calcul détaillé de
-- la liasse (TAB1→20) est assuré par le moteur TS testé (ma-cgnc).
CREATE VIEW IF NOT EXISTS v_balance_par_compte AS
SELECT l.account_code AS compte_code,
       SUM(l.debit_centimes) AS total_debit_centimes,
       SUM(l.credit_centimes) AS total_credit_centimes,
       SUM(l.debit_centimes - l.credit_centimes) AS solde_debit_moins_credit_centimes
FROM entry_lines l
JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted'
GROUP BY l.account_code;

-- ── Ventilation TVA par facture (PDF/UBL)
CREATE VIEW IF NOT EXISTS v_invoice_vat_breakdown AS
SELECT invoice_id,
       vat_code,
       vat_category_code,
       vat_rate_bp,
       cgnc_collected_account,
       SUM(line_total_ht_centimes) AS base_ht_centimes,
       SUM(vat_amount_centimes) AS tva_centimes,
       SUM(line_total_ttc_centimes) AS total_ttc_centimes,
       MAX(tax_exemption_reason_fr) AS exemption_mention_fr
FROM invoice_items
GROUP BY invoice_id, vat_code, vat_category_code, vat_rate_bp, cgnc_collected_account;


-- ===== Modules complets (console/09) =====
-- =====================================================================
-- 09 — MODULES COMPLETS (facturation clients, stocks, immobilisations,
-- multi-devises, déclarations fiscales, caisse) — adaptation Kessef
-- du document « Full Accounting App » :
--   * centimes entiers partout (les REAL du document deviennent des
--     *_centimes INTEGER) ; quantités en milli-unités (quantity_milli) ;
--   * tenant_id du document -> org_id REFERENCES organizations(id) ;
--   * pas de table customer_invoices parallèle : c'est `invoices` (08) ;
--   * banque/rapprochement déjà en place (bank_accounts,
--     bank_statement_lines) : non dupliqués ici ;
--   * taux de change en micro-unités (rate_micro = taux × 1 000 000).
-- Prérequis : schéma de base + 08. Idempotent (IF NOT EXISTS).
-- =====================================================================

-- ── Clients ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  ice TEXT,
  identifiant_fiscal TEXT,
  rc TEXT,
  address TEXT,
  city TEXT,
  country TEXT NOT NULL DEFAULT 'MA',
  phone TEXT,
  email TEXT,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  payment_method TEXT NOT NULL DEFAULT 'VIREMENT',
  currency TEXT NOT NULL DEFAULT 'MAD',
  credit_limit_centimes INTEGER NOT NULL DEFAULT 0,
  revenue_account TEXT NOT NULL DEFAULT '7124',
  receivable_account TEXT NOT NULL DEFAULT '3421',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_tax_exempt INTEGER NOT NULL DEFAULT 0,
  tax_exempt_reason TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (org_id, code)
);
CREATE INDEX IF NOT EXISTS idx_customers_org ON customers(org_id);

-- ── Paiements clients et allocations aux factures (invoices, fichier 08)
CREATE TABLE IF NOT EXISTS customer_payments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payment_number TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  customer_id TEXT REFERENCES customers(id),
  amount_centimes INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'MAD',
  payment_method TEXT NOT NULL CHECK (payment_method IN (
    'VIREMENT','CHEQUE','ESPECES','CARTE_CMI','LCN','PRELEVEMENT','COMPENSATION')),
  reference TEXT,
  allocated_centimes INTEGER NOT NULL DEFAULT 0,
  unallocated_centimes INTEGER GENERATED ALWAYS AS (amount_centimes - allocated_centimes) STORED,
  status TEXT NOT NULL DEFAULT 'VALIDATED' CHECK (status IN ('PENDING','VALIDATED','CANCELLED','REJECTED')),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (org_id, payment_number)
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL REFERENCES customer_payments(id) ON DELETE CASCADE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  allocated_centimes INTEGER NOT NULL DEFAULT 0,
  allocated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (payment_id, invoice_id)
);

-- ── Stocks et inventaire ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  product_type TEXT NOT NULL DEFAULT 'GOODS' CHECK (product_type IN (
    'GOODS','SERVICE','STOCKABLE','RAW_MATERIAL')),
  purchase_price_ht_centimes INTEGER NOT NULL DEFAULT 0,
  selling_price_ht_centimes INTEGER NOT NULL DEFAULT 0,
  vat_rate_id INTEGER NOT NULL REFERENCES vat_rates(id),
  unit_code TEXT NOT NULL DEFAULT 'C62',
  stock_account TEXT NOT NULL DEFAULT '3111',
  purchase_account TEXT NOT NULL DEFAULT '6111',
  sales_account TEXT NOT NULL DEFAULT '7111',
  valuation_method TEXT NOT NULL DEFAULT 'CUMP' CHECK (valuation_method IN ('FIFO','LIFO','CUMP','CMUP')),
  current_stock_milli INTEGER NOT NULL DEFAULT 0,
  min_stock_milli INTEGER NOT NULL DEFAULT 0,
  max_stock_milli INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, sku)
);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  manager_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, code)
);

-- Quantités signées en milli-unités (1000 = 1 unité) ; coûts en centimes.
-- La valorisation CUMP est calculée par le moteur TS (ma-cgnc/inventory).
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  movement_date TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id TEXT REFERENCES warehouses(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'PURCHASE_IN','SALE_OUT','RETURN_IN','RETURN_TO_SUPPLIER',
    'TRANSFER','ADJUSTMENT','PRODUCTION_IN','PRODUCTION_OUT')),
  quantity_milli INTEGER NOT NULL,
  unit_cost_centimes INTEGER,
  total_cost_centimes INTEGER,
  stock_before_milli INTEGER NOT NULL,
  stock_after_milli INTEGER NOT NULL,
  cump_after_centimes INTEGER,
  source_document_type TEXT,
  source_document_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stockmov_product_date ON stock_movements(product_id, movement_date);

CREATE TABLE IF NOT EXISTS inventory_counts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  warehouse_id TEXT REFERENCES warehouses(id),
  count_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','COMPLETED','VALIDATED','POSTED')),
  counted_by TEXT,
  validated_by TEXT,
  notes TEXT,
  UNIQUE (org_id, reference)
);

CREATE TABLE IF NOT EXISTS inventory_count_lines (
  id TEXT PRIMARY KEY,
  count_id TEXT NOT NULL REFERENCES inventory_counts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  system_quantity_milli INTEGER NOT NULL,
  counted_quantity_milli INTEGER NOT NULL,
  difference_milli INTEGER GENERATED ALWAYS AS (counted_quantity_milli - system_quantity_milli) STORED,
  unit_cost_centimes INTEGER NOT NULL DEFAULT 0,
  difference_value_centimes INTEGER GENERATED ALWAYS AS (difference_milli * unit_cost_centimes / 1000) STORED,
  notes TEXT
);

-- ── Immobilisations (le calcul des dotations reste dans ma-cgnc/amortissement)
CREATE TABLE IF NOT EXISTS fixed_assets (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  asset_code TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('NON_VALEUR','INCORPORELLE','CORPORELLE','FINANCIERE')),
  acquisition_date TEXT NOT NULL,
  acquisition_price_ht_centimes INTEGER NOT NULL DEFAULT 0,
  accessory_costs_centimes INTEGER NOT NULL DEFAULT 0,
  total_cost_centimes INTEGER GENERATED ALWAYS AS (acquisition_price_ht_centimes + accessory_costs_centimes) STORED,
  depreciation_method TEXT NOT NULL DEFAULT 'LINEAR' CHECK (depreciation_method IN ('LINEAR','DEGRESSIVE')),
  depreciation_rate_bp INTEGER NOT NULL DEFAULT 0,
  useful_life_years INTEGER NOT NULL,
  residual_value_centimes INTEGER NOT NULL DEFAULT 0,
  accumulated_depreciation_centimes INTEGER NOT NULL DEFAULT 0,
  net_value_centimes INTEGER GENERATED ALWAYS AS (total_cost_centimes - accumulated_depreciation_centimes) STORED,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FULLY_DEPRECIATED','DISPOSED','SCRAPPED')),
  asset_account TEXT NOT NULL,
  depreciation_account TEXT NOT NULL,
  expense_account TEXT NOT NULL,
  location TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (org_id, asset_code)
);

CREATE TABLE IF NOT EXISTS depreciation_entries (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  fiscal_year INTEGER NOT NULL,
  start_net_value_centimes INTEGER NOT NULL DEFAULT 0,
  depreciation_amount_centimes INTEGER NOT NULL DEFAULT 0,
  end_net_value_centimes INTEGER NOT NULL DEFAULT 0,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  posted INTEGER NOT NULL DEFAULT 0,
  tax_deductible INTEGER NOT NULL DEFAULT 1,
  UNIQUE (asset_id, fiscal_year)
);

CREATE TABLE IF NOT EXISTS asset_disposals (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  disposal_date TEXT NOT NULL,
  disposal_type TEXT NOT NULL CHECK (disposal_type IN ('SALE','SCRAP','DONATION','EXCHANGE')),
  disposal_price_ht_centimes INTEGER NOT NULL DEFAULT 0,
  accumulated_depreciation_centimes INTEGER NOT NULL DEFAULT 0,
  net_value_at_disposal_centimes INTEGER NOT NULL DEFAULT 0,
  capital_gain_centimes INTEGER GENERATED ALWAYS AS (disposal_price_ht_centimes - net_value_at_disposal_centimes) STORED,
  capital_loss_centimes INTEGER GENERATED ALWAYS AS (
    CASE WHEN net_value_at_disposal_centimes > disposal_price_ht_centimes
         THEN net_value_at_disposal_centimes - disposal_price_ht_centimes ELSE 0 END) STORED,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT DEFAULT (datetime('now'))
);

-- ── Multi-devises ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  decimal_places INTEGER NOT NULL DEFAULT 2,
  is_base_currency INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO currencies VALUES
  ('MAD', 'Dirham marocain', 'د.م.', 2, 1),
  ('EUR', 'Euro', '€', 2, 0),
  ('USD', 'Dollar américain', '$', 2, 0),
  ('GBP', 'Livre sterling', '£', 2, 0);

-- Taux en micro-unités : rate_micro = taux × 1 000 000 (ex. EUR/MAD 10,85 -> 10850000)
CREATE TABLE IF NOT EXISTS exchange_rates (
  id TEXT PRIMARY KEY,
  from_currency TEXT NOT NULL REFERENCES currencies(code),
  to_currency TEXT NOT NULL REFERENCES currencies(code),
  rate_date TEXT NOT NULL,
  rate_micro INTEGER NOT NULL,
  source TEXT,
  UNIQUE (from_currency, to_currency, rate_date)
);

CREATE TABLE IF NOT EXISTS forex_adjustments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  exercice_id TEXT REFERENCES fiscal_years(id),
  adjustment_date TEXT NOT NULL,
  document_type TEXT,
  document_id TEXT,
  original_amount_centimes INTEGER NOT NULL DEFAULT 0,
  original_currency TEXT NOT NULL,
  original_rate_micro INTEGER NOT NULL DEFAULT 0,
  new_rate_micro INTEGER NOT NULL DEFAULT 0,
  converted_amount_centimes INTEGER NOT NULL DEFAULT 0,
  forex_gain_centimes INTEGER GENERATED ALWAYS AS (converted_amount_centimes - original_amount_centimes) STORED,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT DEFAULT (datetime('now'))
);

-- ── Déclarations fiscales (TVA / IS) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS tva_declarations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_type TEXT NOT NULL CHECK (period_type IN ('MONTHLY','QUARTERLY')),
  period_year INTEGER NOT NULL,
  period_number INTEGER NOT NULL,
  tva_collected_20_centimes INTEGER NOT NULL DEFAULT 0,
  tva_collected_10_centimes INTEGER NOT NULL DEFAULT 0,
  tva_collected_total_centimes INTEGER GENERATED ALWAYS AS (tva_collected_20_centimes + tva_collected_10_centimes) STORED,
  tva_deductible_charges_centimes INTEGER NOT NULL DEFAULT 0,
  tva_deductible_immobilisations_centimes INTEGER NOT NULL DEFAULT 0,
  tva_deductible_total_centimes INTEGER GENERATED ALWAYS AS (tva_deductible_charges_centimes + tva_deductible_immobilisations_centimes) STORED,
  tva_due_centimes INTEGER GENERATED ALWAYS AS (tva_collected_total_centimes - tva_deductible_total_centimes) STORED,
  credit_reported_centimes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','VALIDATED','SUBMITTED','PAID')),
  submitted_at TEXT,
  paid_at TEXT,
  payment_reference TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (org_id, period_type, period_year, period_number)
);

CREATE TABLE IF NOT EXISTS is_declarations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  exercice_id TEXT REFERENCES fiscal_years(id),
  resultat_net_comptable_centimes INTEGER NOT NULL DEFAULT 0,
  reintegrations_centimes INTEGER NOT NULL DEFAULT 0,
  deductions_centimes INTEGER NOT NULL DEFAULT 0,
  resultat_brut_fiscal_centimes INTEGER GENERATED ALWAYS AS (resultat_net_comptable_centimes + reintegrations_centimes - deductions_centimes) STORED,
  reports_deficitaires_centimes INTEGER NOT NULL DEFAULT 0,
  resultat_net_fiscal_centimes INTEGER GENERATED ALWAYS AS (resultat_brut_fiscal_centimes - reports_deficitaires_centimes) STORED,
  is_rate_bp INTEGER NOT NULL DEFAULT 2000,
  is_calculated_centimes INTEGER NOT NULL DEFAULT 0,
  base_cm_centimes INTEGER NOT NULL DEFAULT 0,
  cm_rate_bp INTEGER NOT NULL DEFAULT 25,
  cm_calculated_centimes INTEGER NOT NULL DEFAULT 0,
  is_to_pay_centimes INTEGER GENERATED ALWAYS AS (MAX(is_calculated_centimes, cm_calculated_centimes)) STORED,
  advances_paid_centimes INTEGER NOT NULL DEFAULT 0,
  cm_previous_year_centimes INTEGER NOT NULL DEFAULT 0,
  balance_to_pay_centimes INTEGER GENERATED ALWAYS AS (is_to_pay_centimes - advances_paid_centimes - cm_previous_year_centimes) STORED,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  submitted_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- ── Caisse ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cash_registers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  cgnc_account TEXT NOT NULL DEFAULT '5161',
  opening_balance_centimes INTEGER NOT NULL DEFAULT 0,
  current_balance_centimes INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  cash_register_id TEXT NOT NULL REFERENCES cash_registers(id) ON DELETE CASCADE,
  movement_date TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('IN','OUT')),
  amount_centimes INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  reference TEXT,
  linked_document_id TEXT,
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TRIGGER IF NOT EXISTS trg_cash_movement_balance
AFTER INSERT ON cash_movements
BEGIN
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes +
    CASE WHEN NEW.movement_type = 'IN' THEN NEW.amount_centimes ELSE -NEW.amount_centimes END
  WHERE id = NEW.cash_register_id;
END;

-- ── Workflows d'approbation ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS approval_workflows (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  threshold_centimes INTEGER NOT NULL DEFAULT 0,
  approver_roles TEXT,
  auto_approve_below_centimes INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);


-- ===== Correctifs caisse (console/10) =====
-- =====================================================================
-- 10 — CORRECTIFS CAISSE : triggers UPDATE/DELETE + audit des mouvements
-- Le trigger INSERT (09 : trg_cash_movement_balance) mettait le solde à
-- jour à la création seulement : toute correction/suppression de
-- mouvement laissait current_balance_centimes faux. Ce fichier ajoute
-- les triggers symétriques. Idempotent. À exécuter dans la console D1.
-- =====================================================================

CREATE TRIGGER IF NOT EXISTS trg_cash_movement_update
AFTER UPDATE ON cash_movements
BEGIN
  -- Annuler l'ancien mouvement
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes -
    CASE WHEN OLD.movement_type = 'IN' THEN OLD.amount_centimes ELSE -OLD.amount_centimes END
  WHERE id = OLD.cash_register_id;
  -- Appliquer le nouveau
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes +
    CASE WHEN NEW.movement_type = 'IN' THEN NEW.amount_centimes ELSE -NEW.amount_centimes END
  WHERE id = NEW.cash_register_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_movement_delete
AFTER DELETE ON cash_movements
BEGIN
  UPDATE cash_registers
  SET current_balance_centimes = current_balance_centimes -
    CASE WHEN OLD.movement_type = 'IN' THEN OLD.amount_centimes ELSE -OLD.amount_centimes END
  WHERE id = OLD.cash_register_id;
END;

-- Audit des mouvements de caisse (triggers séparés INSERT/UPDATE/DELETE :
-- NEW/OLD n'existent pas pour tous les événements dans un trigger unique)
CREATE TRIGGER IF NOT EXISTS trg_audit_cash_insert
AFTER INSERT ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', NEW.id, 'INSERT', NULL,
    json_object('amount_centimes', NEW.amount_centimes, 'type', NEW.movement_type,
                'cash_register_id', NEW.cash_register_id),
    'system'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_cash_update
AFTER UPDATE ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', NEW.id, 'UPDATE',
    json_object('amount_centimes', OLD.amount_centimes, 'type', OLD.movement_type,
                'cash_register_id', OLD.cash_register_id),
    json_object('amount_centimes', NEW.amount_centimes, 'type', NEW.movement_type,
                'cash_register_id', NEW.cash_register_id),
    'system'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_cash_delete
AFTER DELETE ON cash_movements
BEGIN
  INSERT INTO audit_log (id, table_name, record_id, action, old_data, new_data, changed_by)
  VALUES (
    lower(hex(randomblob(16))), 'cash_movements', OLD.id, 'DELETE',
    json_object('amount_centimes', OLD.amount_centimes, 'type', OLD.movement_type,
                'cash_register_id', OLD.cash_register_id),
    NULL, 'system'
  );
END;
