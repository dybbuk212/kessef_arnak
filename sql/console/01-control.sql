-- KESSEF 1/6 - CONTROL PLANE (users, orgs, sessions, edi_jobs, import_jobs)
-- Paste ALL of this file only, then Execute. Then continue with the next file.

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
