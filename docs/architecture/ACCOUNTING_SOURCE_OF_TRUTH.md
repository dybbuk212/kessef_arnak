# Accounting source of truth

## Decision

Kessef's tenant D1 schema plus `packages/ledger-engine` is the sole target accounting authority. Enterprise accounting code and schema are not an alternative ledger and will not be copied as live tables/services.

## Existing invariants and gaps

- Kessef owns accounts, journals, fiscal years, entries and lines in tenant migrations.
- `packages/ledger-engine` provides shared pure validation, balances, numbering and lettrage functions.
- `apps/api/src/routes/entries.ts` validates tenant period/journal/accounts and uses a D1 batch plus database triggers for write integrity.
- The implementation branch changes the create-entry default to `postImmediately: false`. Explicit posting through that endpoint remains available to an authenticated accounting role; operational integrations must omit the flag and use the separate role-protected post action for human approval.
- Posted-entry immutability and reversal rules exist in SQL/API. Any imported legacy posted transaction must preserve its original reference and go through a separately rehearsed conversion.
- Existing reports calculate from Kessef entry lines; no Enterprise balances are authoritative.

## Required shared contract

Commerce, payroll, asset and tax workflows produce a typed source event and call one ledger draft service. That service resolves the tenant's configured accounts/journal/period, creates a balanced draft, stores source identity and audit metadata, and returns the Kessef entry ID. A human with posting permission validates and posts through the ordinary ledger API. Corrections use reversal entries.

No separate `enterprise_ledger`, POS ledger, stock accounting ledger, duplicate account registry or module-owned post operation is allowed. Reconciliation projections may be cached only if they can be rebuilt from the authoritative ledger and carry a clear freshness/version marker.
