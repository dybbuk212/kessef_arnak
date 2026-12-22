# Accounting data ownership matrix

| Data / action | Authoritative owner | Consumers | Prohibited duplicate |
|---|---|---|---|
| User, session, organization, membership, tenant routing | Control D1 (`packages/db/migrations/control`) | All Worker routes | Enterprise users/tenants as another live identity plane |
| CGNC chart of accounts | Tenant D1 `accounts`, seeded/configured by `ma-cgnc` | Ledger, invoices, payroll, commerce posting rules, reports | Enterprise `accounts` as a second account registry |
| Journals and fiscal years | Tenant D1 `journals`, `fiscal_years` | All posting modules | POS/purchase-specific journal registries |
| Posted accounting transactions | Tenant D1 `journal_entries` and `entry_lines` | Reports and operational status views | Any `enterprise_*` ledger or independent POS accounting entry |
| Draft generation and post/reverse invariants | `ledger-engine` plus ledger API and tenant SQL guards | POS/purchases/stock/payroll/fixed assets/tax | Module-specific debit-credit posting engines |
| Operational sales, tenders, stores, POS closes | Tenant commerce tables | Commerce UI, reconciliation, draft-posting adapter | Separate POS D1 that duplicates accounting data |
| Purchases, receipts, supplier documents | Tenant business tables; accounting projection in shared ledger | Purchasing, inventory, supplier reports | Enterprise invoice/journal copy treated as posted truth |
| Product and stock quantity/value | Tenant product/warehouse/movement/count tables; `ma-cgnc` and reconciliation package rules | POS, purchase, stock and accounting views | A second authoritative stock ledger in another database |
| Bank, settlement and matching outcomes | Tenant banking/commerce/reconciliation tables and `packages/reconciliation` | Treasury, commerce, accounting review | Separate match engine or unlinked duplicate financial posting |
| Documents and import files | R2 object; metadata in tenant/control rows according to ownership | Worker routes and Queue jobs | File contents as a second accounting system |
| Event delivery state | Tenant integration outbox/inbox to be implemented; Queue message is transport | Worker Queue consumers | Queue as the only durable business record |

All tenant business and financial records for one company belong together in that company's tenant D1. Control D1 holds routing and access metadata only. The current physical database alias violates this target and is a pre-activation blocker.
