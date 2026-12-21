-- =====================================================================
-- 11 — Compte CGNC optionnel pour le droit de timbre collecté (espèces)
-- Utilisé automatiquement lors de l'émission de factures payées en espèces
-- (repli sur 4456 / 7127 si absent). Idempotent.
-- =====================================================================
INSERT OR IGNORE INTO accounts (code, label_fr, cgnc_class, normal_side, allow_direct_posting, is_reconcilable)
VALUES ('4457', 'État - droits de timbre collectés', 4, 'credit', 1, 0);
