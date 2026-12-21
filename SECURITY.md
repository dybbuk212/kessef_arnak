# Security — Dependabot remediation (Dec 2026)

All GitHub Dependabot alerts from the first push were resolved by upgrading
direct dependencies and pinning patched transitives. `pnpm audit` after the
fix: **0 vulnerabilities (critical/high/moderate/low)**.

| Alert (original) | Package(s) | Fix |
|---|---|---|
| Vite dev-server RCE (#53), fs.deny/path-traversal (#23/#18/#45/#46), launch-editor (#43/#44/#42/#24), esbuild dev-server (#12) | vite 6 → **8.4.4**, plugin-react 6, rolldown/esbuild 0.28 | Upgraded; dev server now binds **127.0.0.1 by default** (`VITE_DEV_HOST` opt-in) |
| Vitest UI arbitrary file read/RCE (#21/#8/#5), @vitest/mocker traversal (#33/#34/#9/#6), manual-mock code injection (#47), Tinypool prototype pollution (#39/#40) | vitest 2 → **4.1.12** (bundles patched @vitest/mocker + tinypool) | Upgraded root + package devDeps |
| SheetJS prototype pollution + ReDoS (#10/#3/#11/#4) | xlsx 0.18.5 (unmaintained on npm) | **Replaced with `exceljs` 4.4.0**; lazy-loaded in the import page only |
| Zod memory exhaustion (#48/#2) | zod 3.23 → **4.6.7** | Upgraded; `error.flatten()` replaced by `zodIssues()` helper |
| Drizzle ORM SQL injection via identifiers (#19/#1) | drizzle-orm 0.38 → **0.45.4** | Upgraded (db + api) |
| sharp/libvips CVEs (#41/#35/#29), undici/ws/busboy transitives (#50/#51/#37/#38/#22/#52/#14/#15/#13/#16/#17/#20/#25/#26/#27/#28/#30/#31/#32/#36/#49) | via wrangler 3 / miniflare | **wrangler 4.176** (pulls patched undici/ws/@fastify/busboy/sharp trees) |
| exceljs transitives: unzipper zip-slip, uuid bounds, glob bypass | unzipper 0.10 / uuid 8 / glob 7 | `pnpm.overrides` in root `package.json`: unzipper ^0.12.5, uuid ^11.1.1, glob ^15.0.9 (read+write smoke-tested) |
| Deprecated @esbuild-kit chain (esbuild 0.18) via drizzle-kit | drizzle-kit devDep | **Removed** — migrations are hand-maintained SQL applied with Wrangler; drizzle configs kept for optional local re-add |
| CodeQL #3 polynomial regex on uncontrolled data (`csv.ts`) | import-engine, ledger-engine tokenize | Rewrote `normalizeHeader()`/`tokenize()` as manual character scans (no regex on user input) |
| CodeQL #1/#2 workflow permissions | CI/deploy workflows | Top-level `permissions: contents: read` on both workflows |

## Runtime requirements after the upgrades

- **Node >= 22.12** (Vite 8 / Vitest 4 / Wrangler 4 engines). CI already uses Node 22.
- Production runtime is unchanged: static web on Cloudflare Pages + Worker API.
  No dev server is ever deployed.

## Credentials

Never commit API tokens or R2 S3 keys. Use `wrangler login` locally, `.dev.vars`
(git-ignored; see `.dev.vars.example`) for local secrets, GitHub Secrets in CI,
and `wrangler secret put` in production. Rotate any credential that was ever
pasted into a chat/ticket.
