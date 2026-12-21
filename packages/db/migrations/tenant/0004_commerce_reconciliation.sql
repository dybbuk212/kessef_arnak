-- Hypermarket operations and auditable multi-line reconciliation.
-- A tenant database belongs to one company; no control-plane foreign keys.
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pos_registers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(store_id, code)
);

CREATE TABLE IF NOT EXISTS pos_closings (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  register_id TEXT NOT NULL REFERENCES pos_registers(id),
  business_date TEXT NOT NULL,
  z_number TEXT NOT NULL,
  gross_sales_centimes INTEGER NOT NULL,
  vat_centimes INTEGER NOT NULL DEFAULT 0,
  discount_centimes INTEGER NOT NULL DEFAULT 0,
  refund_centimes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REVIEWED','POSTED')),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at INTEGER NOT NULL,
  UNIQUE(register_id, business_date, z_number)
);

CREATE TABLE IF NOT EXISTS pos_tenders (
  id TEXT PRIMARY KEY,
  closing_id TEXT NOT NULL REFERENCES pos_closings(id) ON DELETE CASCADE,
  tender_type TEXT NOT NULL CHECK(tender_type IN ('CASH','CARD','CHEQUE','VOUCHER','OTHER')),
  amount_centimes INTEGER NOT NULL,
  acquirer_reference TEXT,
  settlement_group TEXT
);
CREATE INDEX IF NOT EXISTS idx_pos_tender_settlement ON pos_tenders(settlement_group);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  supplier_tier_id TEXT REFERENCES tiers(id),
  reference TEXT NOT NULL,
  order_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','PART_RECEIVED','RECEIVED','CANCELLED')),
  total_ht_centimes INTEGER NOT NULL DEFAULT 0,
  total_vat_centimes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  description TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  unit_price_centimes INTEGER NOT NULL,
  vat_rate_bp INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS goods_receipts (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  order_id TEXT REFERENCES purchase_orders(id),
  warehouse_id TEXT REFERENCES warehouses(id),
  supplier_reference TEXT,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACCEPTED','REJECTED')),
  created_at INTEGER NOT NULL
);

-- Counter values are reserved with one atomic upsert per year.
CREATE TABLE IF NOT EXISTS sequence_counters (
  name TEXT NOT NULL,
  period TEXT NOT NULL,
  value INTEGER NOT NULL CHECK(value > 0),
  PRIMARY KEY(name, period)
);

CREATE TABLE IF NOT EXISTS match_groups (
  id TEXT PRIMARY KEY,
  match_type TEXT NOT NULL CHECK(match_type IN ('BANK','CARD_SETTLEMENT','CASH_DEPOSIT','PURCHASE','STOCK')),
  status TEXT NOT NULL DEFAULT 'SUGGESTED' CHECK(status IN ('SUGGESTED','CONFIRMED','UNDONE','EXCEPTION')),
  rule_code TEXT NOT NULL,
  score_bp INTEGER NOT NULL DEFAULT 10000 CHECK(score_bp BETWEEN 0 AND 10000),
  difference_centimes INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  confirmed_by TEXT,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
CREATE TABLE IF NOT EXISTS match_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES match_groups(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK(item_type IN ('BANK_LINE','LEDGER_LINE','POS_TENDER','POS_CLOSING','PURCHASE_ORDER','GOODS_RECEIPT','INVOICE','STOCK_COUNT')),
  item_id TEXT NOT NULL,
  amount_centimes INTEGER NOT NULL DEFAULT 0,
  UNIQUE(group_id, item_type, item_id)
);
CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
  id TEXT PRIMARY KEY,
  group_id TEXT REFERENCES match_groups(id),
  exception_type TEXT NOT NULL,
  description TEXT NOT NULL,
  difference_centimes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED','IGNORED')),
  resolved_by TEXT,
  resolved_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_group_status ON match_groups(match_type, status);
CREATE INDEX IF NOT EXISTS idx_match_items_item ON match_items(item_type, item_id);
