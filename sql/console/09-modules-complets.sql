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
