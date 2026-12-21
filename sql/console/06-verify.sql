-- KESSEF 6/6 - VERIFICATION (expect accounts=116, journals=6)
-- Paste ALL of this file only, then Execute. Then continue with the next file.

SELECT 'accounts' AS tbl, COUNT(*) AS n FROM accounts
UNION ALL SELECT 'journals', COUNT(*) FROM journals
UNION ALL SELECT 'fiscal_years', COUNT(*) FROM fiscal_years
UNION ALL SELECT 'bank_accounts', COUNT(*) FROM bank_accounts
UNION ALL SELECT 'users_control', COUNT(*) FROM users;
