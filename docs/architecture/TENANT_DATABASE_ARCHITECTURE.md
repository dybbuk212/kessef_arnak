# Tenant database architecture

## Decision target

Use one control D1 for identities, organizations, memberships, sessions and routing metadata. Use one tenant D1 for each company; that database contains both accounting and operational business records for that company. POS, purchasing and inventory must never get a separate live D1 when they feed the same company's ledger.

## Current deployment evidence

`apps/api/wrangler.toml` contains a `CONTROL_DB` and `TENANT_DB_001` binding with the same `database_id`. Registration and organization creation are set false in vars. Do not activate onboarding or use this alias for company data.

`apps/api/src/middleware/tenant-router.ts` validates membership against control D1, reads the organization's `d1BindingName`, then selects a Worker environment binding. The request cannot create a new binding. `scripts/provision-tenant-d1.ts` currently creates databases and prints a static binding block; `scripts/migrate-tenants.ts` discovers configured static bindings from Wrangler TOML.

## Scalability finding

Cloudflare's current D1 limits page states approximately 5,000 bindings per Worker script (excluding env vars), while D1 binding API access is through Worker `env` bindings. Therefore static per-company D1 bindings have a finite deployment/configuration ceiling and are not arbitrary dynamic lookup. This approach is viable for a bounded tenant count only with automated, tested binding generation and controlled Worker rollout. Before scale approaches the binding limit, Cloudflare architecture must be revisited; any alternative must preserve one accounting authority per tenant.

Sources: [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/), [Wrangler D1 bindings](https://developers.cloudflare.com/workers/wrangler/configuration/).

## Required activation gates

- Control and tenant IDs are distinct.
- Every organization references a registered provisioned tenant ID and exact server-known binding.
- Unique database ID and binding ownership are enforced on control records.
- Tenant migrations and CGNC seed succeed on a local/rehearsal copy.
- Tenant isolation test proves cross-org read/write denial.
- Backup and restore rehearsal passes.
- Binding config is reviewed and deployed atomically with control metadata.

No production IDs or binding config were changed in this audit.
