# Current architecture inventory

Audit date: 2026-12-22. Scope: this checkout and the adjacent `KESSEF-Enterprise-v1.1.3-main (1) (1).zip`. This is a source inspection only. No production database was queried.

## Kessef repository

- Root `pnpm-workspace.yaml` includes `apps/*` and `packages/*`; Turbo coordinates the workspace.
- `apps/api/src/index.ts` is the Hono entry point and mounts auth, org, ledger, invoice, payroll, bank, import and commerce routes. `apps/api/wrangler.toml` serves `apps/web/dist` as Worker assets.
- `apps/web` is the single React/Vite app. The `/commerce` page reads existing `/api/commerce/*` endpoints using the same authenticated API client and active organization as accounting.
- `packages/db/migrations/control` owns users, organizations, memberships, sessions and EDI job metadata. `packages/db/migrations/tenant` owns fiscal years, journals, accounts, entries/lines and operational tables (invoices, payroll, banking, stock, stores/registers, POS closings/tenders, purchasing and reconciliation).
- `packages/ledger-engine` owns shared entry validation, piece numbering, lettrage and balance calculations. The API persists entries in the active tenant DB.
- `packages/reconciliation` owns bank, card settlement, cash, three-way purchase and stock review rules.
- `packages/ma-cgnc`, `ma-payroll`, `ma-edi`, `import-engine` and `ui` are shared packages in this same workspace.

## Enterprise archive

The archive contains separate NestJS API, Vue/Vite dashboards, POS/offline app, Supabase/PostgreSQL migrations, a PostgreSQL init schema, Kafka-related code, and D1/Cloudflare related samples. Its initial SQL includes `accounts`, `journal_entries`, `journal_lines`, `invoices`, `vat_declarations`, `products`, `stock_movements`, `stock_levels`, and POS tables. The Nest accounting service creates drafts but its balance reports return empty placeholders; `postJournalEntry` changes status without invoking Kessef's validation/numbering/audit rules. POS persists operational sales but does not call Kessef's ledger.

The archive is treated as a reference source. It has not been extracted or copied into the active workspace. `.env.example` is not copied.

## Current runtime blockers

1. `apps/api/wrangler.toml` maps `CONTROL_DB` and `TENANT_DB_001` to the identical database ID. The organization onboarding gate is false, so this must not be enabled in this state.
2. `scripts/provision-tenant-d1.ts` can create and mutate remote D1 by default, then writes an organization and membership. Do not run it during this audit.
3. D1 access uses named Worker bindings (`env[d1BindingName]`). New tenant databases require bindings configured on the Worker; the code cannot safely accept an arbitrary database chosen by a browser.
4. On the implementation branch, omitted `postImmediately` now defaults to false. Explicit user-authorized accounting entry submission can still request immediate posting; operational event APIs must not use that path. Posting remains role-gated.
5. Commerce APIs include store/register/product reads/writes and POS Z-closing intake. POS source-key reuse now checks canonical payload hash, logs changed-payload conflicts, and ledger reversals have a database-backed unique link. The `/commerce` view is read-only. Purchase, goods-receipt, stock-movement, event-to-draft and end-to-end reconciliation workflows remain incomplete (`docs/STATUS.md`).

## Evidence boundary

No tenant data dump, Enterprise customer export, production schema introspection, credentials, or sample financial files were provided for this audit. Therefore historical duplicates, balances, record counts, and migration dispositions are **unknown**, not zero.
