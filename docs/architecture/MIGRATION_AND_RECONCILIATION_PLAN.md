# Migration and reconciliation plan

This plan follows the master prompt's controlled phases. Phase 0 is source-only; Phase 1 changes are gated by approval of ownership and this plan.

## Phase 0 — source inventory (current)

Complete repository/archive inventory, ownership matrix, schema overlap, risk report, target decisions, and limitation documentation. No live data read, production D1 command, schema change, or Enterprise code copy.

## Phase 1 — authoritative data plane (approval required)

1. Keep Kessef tenant schema and `ledger-engine`; do not import Enterprise ledger structures.
2. Correctly separate control and tenant D1 for local/rehearsal configuration; preserve current production config until explicit infrastructure approval.
3. Design trusted tenant registry and static binding manifest automation; detect duplicate database IDs/binding reuse.
4. Change commerce source events to create drafts through one shared service; make retries idempotent.
5. Add tenant isolation and unique source identity constraints only after duplicate detection and local baseline rehearsal.
6. Make new company/tenant onboarding require server-side provisioning metadata; keep closed by default until an isolated environment is verified.

## Phase 2 — operational modules

Port POS sales/lines/returns, purchasing/orders/receipts, stock movements/counts, supplier/customer workflow and integrated screens into the current React/Hono/D1 monorepo. Use the Kessef schema/ledger and Cloudflare Queues for durable event delivery. Do not copy alternate accounting engines or stacks.

## Phase 3 — historical reconciliation (data required)

Obtain read-only exports and backup copies from both systems. Build staging-only import candidates, stable-key duplicate detection, centime conversion validation, account/period mapping, and disposition reports. Rehearse on a copy and reconcile entry counts, sums, VAT and stock. Accountant signs unresolved classifications. Do not directly bulk-copy Enterprise journal or balance tables.

## Phase 4 — controlled activation

Enable events only after acceptance tests prove one event -> one draft, balanced entry, correct status reverse-link, retries, dead-letter recovery and audit trail. Human posting only. Check grand livre and balances against expected totals.

## Phase 5 — production readiness

Backup/restore rehearsal, isolation review, observability, rate-limit/queue failure drill, migration rollback/forward-fix, operator runbook, accountant sign-off, and manual deployment approval. No production activation is part of this repository audit.
