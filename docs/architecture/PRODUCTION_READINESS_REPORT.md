# Production readiness report

**Result: not production ready for multi-company hypermarket accounting.** The repository has a coherent Kessef accounting core and shared commerce foundations, but does not meet the master prompt's full definition of done.

| Gate | Result | Evidence |
|---|---|---|
| One Kessef ledger/CGNC/journal authority in target code | PARTIAL/PASS | Kessef ledger tables and `ledger-engine` are authoritative; Enterprise code not copied |
| Separate control and tenant D1 in current config | FAIL | Same ID appears for both bindings in `apps/api/wrangler.toml` |
| Server-side tenant provisioning/unique assignment | FAIL | Onboarding closed; static binding and provision script need redesign/rehearsal |
| Operational events create one draft and require human post | FAIL | Complete event-to-draft path absent; create-entry API allows immediate post |
| End-to-end hypermarket operations/reconciliation | FAIL | Commerce APIs/views partial; purchasing, receipt, stock lifecycle and posting links incomplete |
| Historical duplicate/financial reconciliation | UNKNOWN | No source data/export provided |
| CGNC accountant approval | UNKNOWN | Mappings are provisional in `docs/ACCOUNT_MAPPING.md` |
| Backup/restore and production rollback rehearsal | NOT RUN | No production operations performed |
| Local CI build/test/typecheck | PASS (latest known run) | Previous local `pnpm turbo typecheck test build` completed successfully |
| Cloudflare deployment | NOT RUN | Explicitly outside audit scope |

Production onboarding must remain closed until the failing gates are resolved and verified.
