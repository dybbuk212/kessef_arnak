# Cloudflare build and deployment

## Runtime

`apps/api` is the only deployable Worker. It handles Hono `/api/*`, Queue consumers and the web app static assets from `apps/web/dist`. R2 stores company-prefixed files, KV caches tenant routing, and D1 stores the control plane and company books. The current Wrangler file retains the existing shared D1 bootstrap IDs for compatibility; production multi-company routing requires a separate D1 binding per company and matching `organizations.d1_binding_name` values.

Workers AI and Vectorize are bound as `AI` and `VECTORIZE`. Before deployment, create the 1024-dimension cosine index once in the target Cloudflare account:

```sh
pnpm --filter @kessef/api exec wrangler vectorize create kessef-semantic --dimensions=1024 --metric=cosine
```

That command creates a remote Cloudflare resource; it was not run. The configured model is `@cf/baai/bge-m3`. Vector queries must use the active organization ID as the Vectorize namespace. The bindings are optional in application code, so the app can fall back to deterministic SQL/rule matching when AI or Vectorize is unavailable. AI inference runs on Cloudflare even during local development and can incur usage charges.

## Local setup

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @kessef/api dev
```

The web build runs before Worker asset serving. Wrangler's local D1/R2/KV/Queues emulators are used by `wrangler dev`. For clean migration validation, apply control and tenant migration directories to separate local D1 databases using their respective `CONTROL_DB` and `TENANT_DB_001` bindings.

## Existing production database

Do not rerun `sql/kessef-full-setup.sql` on every deploy. Back up the current D1 first, validate the migrations against a copy of that schema/data, then apply the control and tenant migration histories. The new SQL uses `IF NOT EXISTS` for schema additions, but this does not replace a data backup or check for drift in tables created by old setup scripts. Never apply tenant migrations to a company D1 until that database has its own migration history.

The GitHub `Deploy Cloudflare Worker` workflow is manual (`workflow_dispatch`) and uses the `production` GitHub environment. Configure required reviewers on that environment and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as environment secrets. A reviewer must approve the job before it runs migrations or deploys. It runs typecheck, the full test suite and build before applying D1 migrations, then deploys the Worker with web assets. A production D1 backup and copy validation remain prerequisites for the first migration run.

## Manual local command

After the data review and with explicit production authorization, the equivalents are:

```sh
pnpm --filter @kessef/api exec wrangler d1 migrations apply CONTROL_DB --remote
pnpm --filter @kessef/api exec wrangler d1 migrations apply TENANT_DB_001 --remote
pnpm build
pnpm --filter @kessef/api deploy
```

These commands contact or change Cloudflare. They were not run as part of this project work.

## File key convention

Use `<organization-id>/<module>/<random-id>/<filename>` for R2 object keys. Never accept a company prefix from an untrusted request without comparing it to the authenticated active organization. Queue payloads must carry stable source IDs so consumers can safely retry.

## Known rollout boundary

The schema now provides core operational tables, but the commerce routes and screens, card/cash/purchase reconciliation workflows, queue consumers, configurable posting rules, Vectorize integration, and accountant-reviewed account configuration still need implementation. See [MERGE_INVENTORY.md](docs/MERGE_INVENTORY.md) and [ACCOUNT_MAPPING.md](docs/ACCOUNT_MAPPING.md).
