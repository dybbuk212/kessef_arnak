-- =====================================================================
-- 07 — VALIDATIONS CROISÉES (requêtes de contrôle D1 / SQLite)
-- Montants en CENTIMES entiers (convention Kessef). Écritures comptabilisées
-- uniquement (status = 'posted'). Ces requêtes servent au contrôle manuel
-- dans la console D1 ; le contrôle automatique inter-tableaux (liasse
-- TAB1↔TAB2↔TAB4↔TAB6↔TAB8↔TAB9↔TAB12↔TAB20, paie/9421↔617/4441/44525)
-- est implémenté en TypeScript : packages/ma-cgnc/src/validations.ts
-- et packages/ma-payroll/src/etat9421.ts.
-- =====================================================================

-- Solde net (débit − crédit) par préfixe de compte, exercice donné.
-- Exemple : solde net débiteur du compte 617 (charges de personnel).
-- SELECT SUM(l.debit_centimes - l.credit_centimes)
-- FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
-- WHERE e.status = 'posted' AND l.account_code LIKE '617%';

-- Ensemble de contrôles 9421/paie et TVA/capital/stocks en centimes :
SELECT '617 charges de personnel (D-C)' AS controle,
       SUM(l.debit_centimes - l.credit_centimes) AS montant_centimes
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '617%'
UNION ALL
SELECT '4441 CNSS/AMO (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '4441%'
UNION ALL
SELECT '44525 IR retenu (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '44525%'
UNION ALL
SELECT '4455/4456 TVA due (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND (l.account_code LIKE '4455%' OR l.account_code LIKE '4456%')
UNION ALL
SELECT '3456 crédit TVA reporté (D-C)',
       SUM(l.debit_centimes - l.credit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '3456%'
UNION ALL
SELECT '111 capital social (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '111%'
UNION ALL
SELECT '28 amortissements (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '28%'
UNION ALL
SELECT '151 provisions durables (C-D)',
       SUM(l.credit_centimes - l.debit_centimes)
FROM entry_lines l JOIN journal_entries e ON e.id = l.entry_id
WHERE e.status = 'posted' AND l.account_code LIKE '151%';

-- Équilibre général d'une écriture comptabilisée (doit retourner 0 ligne) :
-- SELECT e.id, e.piece_number,
--        SUM(l.debit_centimes) - SUM(l.credit_centimes) AS ecart_centimes
-- FROM journal_entries e JOIN entry_lines l ON l.entry_id = e.id
-- WHERE e.status = 'posted'
-- GROUP BY e.id, e.piece_number
-- HAVING SUM(l.debit_centimes) <> SUM(l.credit_centimes);
