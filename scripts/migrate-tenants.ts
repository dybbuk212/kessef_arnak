/**
 * Apply tenant migrations to every tenant D1 database listed in CONTROL_DB.
 * Run from the monorepo root:
 *   npx tsx scripts/migrate-tenants.ts [--local] [--env staging]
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

  const modeFlags = [values.local ? "--local" : "--remote", ...(values.env ? ["--env", values.env] : [])];
  for (const t of tenants) {
    console.log(`\n== ${t.binding} (${t.databaseName}) ==`);
    runWrangler([
      "d1", "migrations", "apply", t.databaseName,
      "--config", resolve("apps/api/wrangler.toml"),
      ...modeFlags,
    ]);
  }
  console.log(`\nMigrated ${tenants.length} tenant database(s).`);
}

main();
