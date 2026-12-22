# Rollback and recovery plan

## Current state

No database schema or production state changed by the Phase 0 audit. The documents can be reverted as a normal Git commit without affecting a Worker or D1.

## Future local/rehearsal migration

1. Take a named D1 backup/export for each target database and record database ID, migration version and timestamp.
2. Restore to a separate rehearsal D1/local copy and verify row counts, unique keys, balance totals, and application behavior before migration.
3. Apply forward-only additive migrations. Do not rely on destructive rollback against financial rows. Prefer a corrective migration that preserves audit history.
4. Keep event consumers paused during cutover; preserve source outbox IDs and replay only after uniqueness checks.
5. If validation fails, keep writes disabled, restore the rehearsed snapshot to a new isolated DB or apply a reviewed forward fix. Do not repoint production without owner approval.
6. Reconcile counts, debits, credits, VAT and inventory totals before reopening workflows.

## Production gate

Production backup/restore, database IDs, retention, and rollback command sequence must be verified against the deployed Cloudflare environment by an authorized operator. This document is not a claim that such recovery was tested. Do not run remote migrations or deployment from this plan.
