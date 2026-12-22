/**
 * Apply tenant migrations to every tenant D1 database listed in CONTROL_DB.
 * Run from the monorepo root:
 *   npx tsx scripts/migrate-tenants.ts                         # dry-run plan only
 *   npx tsx scripts/migrate-tenants.ts --apply --local
 *   npx tsx scripts/migrate-tenants.ts --apply --remote --confirm-remote --env staging
 * Reads organizations.d1_binding_name / database_name from wrangler.toml via
 * `wrangler d1 migrations apply <db> --remote` per binding found there.
 * (Tenants are discovered from apps/api/wrangler.toml — the source of truth
 * for which D1 databases the Worker can actually bind.)
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

function runWrangler(args: string[]): void {
  execFileSync("pnpm", ["exec", "wrangler", ...args], { stdio: "inherit" });
}

function main(): void {
  const { values } = parseArgs({
    options: {
      local: { type: "boolean", default: false },
      remote: { type: "boolean", default: false },
      apply: { type: "boolean", default: false },
      "confirm-remote": { type: "boolean", default: false },
      env: { type: "string" },
    },
  });

  const toml = readFileSync(resolve("apps/api/wrangler.toml"), "utf8");
  const blocks = toml.matchAll(/\[\[(?:env\.\w+\.)?d1_databases\]\]\s*\nbinding\s*=\s*"([^"]+)"\s*\ndatabase_name\s*=\s*"([^"]+)"/g);
  const tenants: Array<{ binding: string; databaseName: string }> = [];
  for (const m of blocks) {
    if (m[1] === "CONTROL_DB") continue; // control plane migrated separately
    tenants.push({ binding: m[1]!, databaseName: m[2]! });
  }

  if (tenants.length === 0) {
    console.log("No tenant D1 databases found in apps/api/wrangler.toml.");
    return;
  }

  if (values.local && values.remote) throw new Error("Choose one migration mode: --local or --remote.");
  if (values.apply && !values.local && !values.remote) throw new Error("--apply requires an explicit --local or --remote mode.");
  if (values["confirm-remote"] && !values.remote) throw new Error("--confirm-remote requires --remote.");
  if (values.remote && !values["confirm-remote"]) throw new Error("Remote migration is blocked without --confirm-remote.");
  const modeFlags = [values.local ? "--local" : "--remote", ...(values.env ? ["--env", values.env] : [])];
  for (const t of tenants) {
    console.log(`\n${values.apply ? "== APPLY" : "DRY RUN"} ${t.binding} (${t.databaseName}) ==`);
    if (!values.apply) continue;
    runWrangler([
      "d1", "migrations", "apply", t.databaseName,
      "--config", resolve("apps/api/wrangler.toml"),
      ...modeFlags,
    ]);
  }
  if (values.apply) console.log(`\nMigration command completed for ${tenants.length} tenant database(s).`);
  else console.log(`\nNo database changed. Add --apply with an explicit mode to execute.`);
}

main();
