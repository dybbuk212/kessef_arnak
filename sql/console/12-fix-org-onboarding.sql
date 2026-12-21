-- =============================================================================
-- Kessef — Diagnostic & Fix Onboarding Organisation (single D1 "kessef")
-- =============================================================================
-- Adapté au schéma réel (sql/kessef-full-setup.sql) et à wrangler.toml :
--   - d1_database_id  = '055a30b3-dec7-4490-9f70-6c9f4d4a48bd'
--   - d1_binding_name = 'TENANT_DB_001' (PAS 'DB')
--   - created_at      = timestamp en millisecondes (Date.now())
--   - Aucun mot de passe bcrypt en dur : l'auth utilise scrypt (apps/api/src/routes/auth.ts).
--     Créez d'abord votre compte via l'UI /login ("Créer un compte"), puis ce script
--     rattache automatiquement tout utilisateur sans organisation comme 'owner'.
-- =============================================================================

-- 1) DIAGNOSTIC (optionnel — exécuter seul pour inspecter)
-- SELECT id, slug, legal_name, d1_binding_name, d1_database_id, status FROM organizations;
-- SELECT id, email, full_name FROM users;
-- SELECT m.id, m.user_id, m.org_id, m.role, u.email, o.legal_name
--   FROM memberships m
--   LEFT JOIN users u ON u.id = m.user_id
--   LEFT JOIN organizations o ON o.id = m.org_id;
-- SELECT id, code, status FROM fiscal_years;
-- SELECT id, code, label, type FROM journals;

-- 2) Créer l'organisation Atlas Négoce SARL (idempotent)
-- Note : d1_database_id a une contrainte UNIQUE ; si une autre organisation utilise déjà
-- cet ID, elle reste prioritaire (INSERT OR IGNORE ne la duplique pas).
INSERT OR IGNORE INTO organizations (
  id, slug, legal_name, legal_form, ice, identifiant_fiscal,
  rc_number, rc_city, taxe_professionnelle, cnss_number,
  d1_database_id, d1_binding_name, plan, status, created_at
) VALUES (
  'org_atlas_001',
  'atlas-negoce',
  'Atlas Négoce SARL',
  'SARL',
  '001234567000089',
  '12345678',
  '123456',
  'Tanger',
  '87654321',
  '6743214',
  '055a30b3-dec7-4490-9f70-6c9f4d4a48bd',
  'TENANT_DB_001',
  'pro',
  'active',
  CAST(strftime('%s','now') AS INTEGER) * 1000
);

-- 3) Corriger le binding d'une éventuelle org créée avec d1_binding_name = 'DB'
UPDATE organizations
SET d1_binding_name = 'TENANT_DB_001'
WHERE d1_binding_name = 'DB';

-- 4) Rattacher tout utilisateur existant sans membership à la première organisation active
INSERT INTO memberships (id, user_id, org_id, role, created_at)
SELECT
  'mem_' || lower(hex(randomblob(12))),
  u.id,
  (SELECT id FROM organizations WHERE status = 'active' ORDER BY created_at ASC LIMIT 1),
  'owner',
  CAST(strftime('%s','now') AS INTEGER) * 1000
FROM users u
WHERE EXISTS (SELECT 1 FROM organizations WHERE status = 'active')
  AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id);

-- 5) Créer l'exercice fiscal 2026 (si manquant)
INSERT OR IGNORE INTO fiscal_years (
  id, code, start_date, end_date, status, closed_at
) VALUES (
  'fy_2026',
  '2026',
  '2026-01-01',
  '2026-12-31',
  'open',
  NULL
);

-- 6) Créer les 6 journaux CGNC standard (si manquants)
INSERT OR IGNORE INTO journals (id, code, label, type, default_account_code, next_piece_seq, is_active) VALUES
  ('jrn_ac', 'AC', 'Journal des Achats',   'purchase', '4411', 1, 1),
  ('jrn_vt', 'VT', 'Journal des Ventes',   'sales',    '3421', 1, 1),
  ('jrn_bq', 'BQ', 'Journal de Banque',    'bank',     '5141', 1, 1),
  ('jrn_ca', 'CA', 'Journal de Caisse',    'cash',     '5161', 1, 1),
  ('jrn_od', 'OD', 'Opérations Diverses',  'misc',     NULL,   1, 1),
  ('jrn_an', 'AN', 'À-Nouveaux',           'opening',  NULL,   1, 1);

-- 7) Vérification finale
SELECT 'organizations' AS check_name, COUNT(*) AS count FROM organizations
UNION ALL SELECT 'users',        COUNT(*) FROM users
UNION ALL SELECT 'memberships',  COUNT(*) FROM memberships
UNION ALL SELECT 'fiscal_years', COUNT(*) FROM fiscal_years
UNION ALL SELECT 'journals',     COUNT(*) FROM journals;
