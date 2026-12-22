# Database duplication audit

## Finding

There are two competing schema definitions in source, but there is no evidence in this workspace that Enterprise historical rows were imported into Kessef. The Enterprise archive defines a second accounting model in PostgreSQL/Supabase. Kessef has the active D1 model and application routes. Keep only Kessef accounting as the live authority.

| Risk | Evidence | Severity | Disposition |
|---|---|---:|---|
| Two ledger schemas | Kessef `journal_entries`/`entry_lines`; Enterprise `journal_entries`/`journal_lines` | Critical if both active | Enterprise schema is reference only; never run its migrations against Kessef D1 |
| Two chart of accounts | Kessef `accounts` keyed by CGNC code; Enterprise `accounts` keyed by UUID/tenant with PCG labels | High | Use Kessef CGNC account registry only; map references during any approved historical conversion |
| Two invoice schemas | Kessef tenant `invoices` and Enterprise tenant `invoices` | High | Treat Enterprise invoices as business records to map, not a second live invoice ledger; distinguish source refs and posted Kessef entry |
| Two VAT models | Kessef rates/declarations and Enterprise `vat_declarations` | High | Keep Kessef VAT config and declaration authority; accountant review required |
| Two stock models | Kessef `products`, `warehouses`, `stock_movements`, count tables and commerce tables; Enterprise `products`, `stock_levels`, `stock_movements` | High | Port operational behavior only; use Kessef integer milli-units and centimes |
| Duplicate control/auth | Kessef control `users`, `organizations`, `memberships`, `sessions`; Enterprise `users`, `tenants` | Critical | Do not import Enterprise auth tables as live identity; use Kessef membership and tenant routing |
| Physical D1 alias | Wrangler currently binds control and tenant names to same D1 ID | Critical | Keep onboarding disabled; establish distinct IDs before any real tenant activation |
| Historical record duplication | No actual exports/DB snapshot available | Unknown | No claim of duplicate detection or successful reconciliation; requires controlled source exports and dry-run |

## Detection queries (run on local copies only)

Kessef ledger structural checks:

```sql
SELECT fiscal_year_id, journal_id, piece_number, COUNT(*) AS n
FROM journal_entries GROUP BY fiscal_year_id, journal_id, piece_number HAVING COUNT(*) > 1;

SELECT e.id, COALESCE(SUM(l.debit_centimes),0) AS debit,
       COALESCE(SUM(l.credit_centimes),0) AS credit
FROM journal_entries e LEFT JOIN entry_lines l ON l.entry_id=e.id
WHERE e.status='posted' GROUP BY e.id
HAVING debit <> credit;

SELECT d1_database_id, COUNT(*) AS n FROM organizations
GROUP BY d1_database_id HAVING COUNT(*) > 1;
```

These are checks, not evidence they have been executed against production. Never compare Enterprise and Kessef by amount/date alone: use source IDs and business references, then review near-duplicates manually.
