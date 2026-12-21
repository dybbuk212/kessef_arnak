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
