-- Additional line-level commerce evidence and configurable draft posting rules.
-- This database is company-scoped, so no control-plane org foreign keys exist.
CREATE TABLE IF NOT EXISTS pos_closing_lines (
  id TEXT PRIMARY KEY,
  closing_id TEXT NOT NULL REFERENCES pos_closings(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  item_reference TEXT,
  description TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  unit_price_ht_centimes INTEGER NOT NULL,
  vat_rate_id INTEGER REFERENCES vat_rates(id),
  amount_ht_centimes INTEGER NOT NULL,
  vat_centimes INTEGER NOT NULL DEFAULT 0,
  amount_ttc_centimes INTEGER NOT NULL,
  CHECK(amount_ht_centimes + vat_centimes = amount_ttc_centimes)
);
CREATE INDEX IF NOT EXISTS idx_pos_closing_lines_closing ON pos_closing_lines(closing_id);
ALTER TABLE pos_tenders ADD COLUMN external_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_tender_external ON pos_tenders(closing_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  order_line_id TEXT REFERENCES purchase_order_lines(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
  unit_cost_centimes INTEGER NOT NULL CHECK(unit_cost_centimes >= 0),
  accepted INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_product ON goods_receipt_lines(product_id);

CREATE TABLE IF NOT EXISTS card_settlements (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  acquirer_code TEXT NOT NULL,
  settlement_reference TEXT NOT NULL,
  settlement_date TEXT NOT NULL,
  gross_centimes INTEGER NOT NULL,
  commission_centimes INTEGER NOT NULL DEFAULT 0 CHECK(commission_centimes >= 0),
  commission_vat_centimes INTEGER NOT NULL DEFAULT 0 CHECK(commission_vat_centimes >= 0),
  bank_line_id TEXT REFERENCES bank_statement_lines(id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REVIEWED','MATCHED','EXCEPTION')),
  created_at INTEGER NOT NULL,
  UNIQUE(acquirer_code, settlement_reference)
);
CREATE TABLE IF NOT EXISTS card_settlement_tenders (
  settlement_id TEXT NOT NULL REFERENCES card_settlements(id) ON DELETE CASCADE,
  tender_id TEXT NOT NULL REFERENCES pos_tenders(id),
  PRIMARY KEY(settlement_id, tender_id),
  UNIQUE(tender_id)
);

CREATE TABLE IF NOT EXISTS cash_deposits (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  register_id TEXT NOT NULL REFERENCES pos_registers(id),
  closing_id TEXT REFERENCES pos_closings(id),
  bank_line_id TEXT REFERENCES bank_statement_lines(id),
  counted_centimes INTEGER NOT NULL,
  deposited_centimes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REVIEWED','MATCHED','EXCEPTION')),
  created_at INTEGER NOT NULL
);

-- Rules are data owned by one company. The API must validate all accounts and
-- amounts and generate drafts; only the normal ledger post action may post.
CREATE TABLE IF NOT EXISTS posting_rule_sets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL CHECK(event_type IN ('POS_SALE','POS_REFUND','CARD_FEE','CASH_DEPOSIT','PURCHASE','STOCK_CLOSE')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  confirmed_by TEXT,
  confirmed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS posting_rule_lines (
  id TEXT PRIMARY KEY,
  rule_set_id TEXT NOT NULL REFERENCES posting_rule_sets(id) ON DELETE CASCADE,
  account_code TEXT NOT NULL REFERENCES accounts(code),
  side TEXT NOT NULL CHECK(side IN ('debit','credit')),
  amount_basis TEXT NOT NULL CHECK(amount_basis IN ('gross','net','vat','commission','fixed')),
  amount_centimes INTEGER,
  vat_rate_id INTEGER REFERENCES vat_rates(id),
  line_order INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posting_rules_event ON posting_rule_sets(event_type, is_active, effective_from);

CREATE TABLE IF NOT EXISTS stock_period_closes (
  id TEXT PRIMARY KEY,
  fiscal_year_id TEXT NOT NULL REFERENCES fiscal_years(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  warehouse_id TEXT REFERENCES warehouses(id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REVIEWED','POSTED','BLOCKED')),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  difference_tolerance_centimes INTEGER NOT NULL DEFAULT 0 CHECK(difference_tolerance_centimes >= 0),
  closed_by TEXT,
  closed_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE(fiscal_year_id, period_start, period_end, warehouse_id)
);
CREATE TABLE IF NOT EXISTS stock_period_close_lines (
  id TEXT PRIMARY KEY,
  close_id TEXT NOT NULL REFERENCES stock_period_closes(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  opening_quantity_milli INTEGER NOT NULL,
  movement_quantity_milli INTEGER NOT NULL,
  theoretical_quantity_milli INTEGER NOT NULL,
  physical_quantity_milli INTEGER,
  quantity_difference_milli INTEGER,
  theoretical_value_centimes INTEGER NOT NULL,
  ledger_value_centimes INTEGER NOT NULL,
  value_difference_centimes INTEGER NOT NULL,
  exception_code TEXT,
  UNIQUE(close_id, product_id)
);

CREATE TRIGGER IF NOT EXISTS trg_pos_closing_posted_immutable_update
BEFORE UPDATE ON pos_closings WHEN OLD.status = 'POSTED'
BEGIN SELECT RAISE(ABORT, 'posted POS closing is immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_pos_closing_posted_immutable_delete
BEFORE DELETE ON pos_closings WHEN OLD.status = 'POSTED'
BEGIN SELECT RAISE(ABORT, 'posted POS closing is immutable'); END;
