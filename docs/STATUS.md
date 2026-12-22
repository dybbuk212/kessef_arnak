# Implementation status

Status as of 2026-12-22. `DONE` means the listed behavior exists and has a local automated test. `PARTIAL` means a usable foundation exists but the end-to-end workflow is incomplete. `MISSING` means no implementation was found. No production deployment or remote D1 operation was performed.

| Feature | Status | Evidence |
|---|---|---|
| Single Worker serves API and built web assets | PARTIAL | `apps/api/wrangler.toml`, `apps/api/src/index.ts`; local build must pass before deploy |
| Public registration closed by default | PARTIAL | `apps/api/src/routes/auth.ts`, `apps/api/wrangler.toml`; response-path test pending |
| Client cannot choose tenant D1 binding or database ID | PARTIAL | `apps/api/src/routes/orgs.ts`; server currently supports only `TENANT_DB_001`, with onboarding off by default |
| One dedicated D1 per company | MISSING | Current Wrangler config maps `CONTROL_DB` and `TENANT_DB_001` to the same database ID; no safe tenant registry/provisioner |
| Owner-only company status changes | DONE | `apps/api/src/routes/orgs.ts` checks owner membership before update |
| Entry creation defaults to DRAFT | DONE | `apps/api/src/routes/entries.ts`; `apps/api/test/accounting-idempotency.test.ts` |
| Single full reversal per posted entry | PARTIAL | `0007_accounting_idempotency.sql` unique relationship and retry lookup; in-memory migration constraint check passed, route concurrency test remains |
| POS same-key payload conflict protection | DONE | `apps/api/src/routes/commerce.ts`; API test covers same and changed payload |
| Tenant migration safe default | PARTIAL | `scripts/migrate-tenants.ts` defaults to dry-run; remote requires `--remote --confirm-remote --apply` |
| Tenant provisioning safe default | PARTIAL | `scripts/provision-tenant-d1.ts` requires explicit `--local` or `--remote --confirm-remote`; provisioning still needs rehearsal and static-binding automation |
| Lettrage atomic counter and one-to-one match integrity | DONE | `packages/ledger-engine`, control and tenant migration triggers; existing tests |
| Store/register/product and POS Z-close APIs plus shared ERP commerce view | PARTIAL | `apps/api/src/routes/commerce.ts`, `apps/web/src/pages/CommercePage.tsx`; no write screens or complete accounting workflow |
| Purchases, receipts and stock movements | MISSING | Purchasing tables exist; no complete API and UI workflow |
| Stock count at current CUMP including receipts | DONE | `packages/reconciliation/src/stock.ts` and `packages/reconciliation/test/commerce-reconciliation.test.ts` |
| Stock-to-books quantity/value review | PARTIAL | Reconciliation engine exists; no close-period gate or operational drill-down |
| Card, cash and three-way match functions | PARTIAL | `packages/reconciliation/src/{settlement,cash,three-way}.ts`; not connected end to end to API/screens |
| Draft journal entries from Z close, receipts and stock close | MISSING | No posting workflow found |
| File import mapping and rejected-row reporting for commerce | PARTIAL | Generic import/queue foundation exists; no full hypermarket adapters |
| Cloudflare Vectorize semantic suggestions | MISSING | Unused binding removed; do not enable until implemented and tested |
| CI typecheck, tests and build | DONE | `.github/workflows/ci.yml` runs all three Turbo tasks |
| One-month accounting proof (ledger, balance, VAT, stock) | MISSING | No end-to-end fixture or proof report |
| Operator runbook and rollback process | PARTIAL | `docs/DEPLOY.md`; local backup/migration/rollback runbook still needed |

## Immediate security constraint

Registration and organization creation are disabled in Wrangler variables. Do not enable organization creation while the control and tenant D1 bindings point to the same database. The current single `TENANT_DB_001` route cannot safely scale to separate databases without a server-managed provisioned tenant registry and per-tenant binding strategy.
