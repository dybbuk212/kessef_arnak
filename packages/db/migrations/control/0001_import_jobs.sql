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
