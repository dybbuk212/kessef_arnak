/**
 * Tenant onboarding CLI.
 * Run from the monorepo root:
 *   npx tsx scripts/provision-tenant-d1.ts \
 *     --slug atlas-negoce --name "Atlas Négoce SARL" \
 *     --ice 001234567890123 --if 1234567 \
 *     --binding TENANT_DB_001 --owner-user-id <user-uuid> \
 *     [--rc 45231] [--rc-city Tanger] [--plan starter] [--year 2026] [--local]
 * Remote changes additionally require --remote --confirm-remote.
 *
 * Steps: wrangler d1 create -> apply packages/db/migrations/tenant ->
 * seed CGNC accounts + Moroccan journals + fiscal year -> register the org +
 * owner membership in CONTROL_DB -> print the [[d1_databases]] block to paste
 * into apps/api/wrangler.toml (then `pnpm --filter @kessef/api deploy`).
 * Requires wrangler authenticated (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  CGNC_ACCOUNTS_SEED,
  DEFAULT_MOROCCAN_JOURNALS,
} from "../packages/ma-cgnc/src/accounts-seed.ts";

const WRANGLER_CONFIG = resolve("apps/api/wrangler.toml");

function sqlString(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function runWrangler(args: string[]): string {
  return execFileSync("pnpm", ["exec", "wrangler", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function buildTenantSeedSql(fiscalYear: number): string {
  const statements: string[] = [];
  for (const a of CGNC_ACCOUNTS_SEED) {
    statements.push(
      `INSERT OR IGNORE INTO accounts (code, label_fr, label_ar, cgnc_class, normal_side, allow_direct_posting, is_reconcilable, vat_rate_bp) ` +
        `VALUES (${sqlString(a.code)}, ${sqlString(a.labelFr)}, ${sqlString(a.labelAr)}, ${a.cgncClass}, ${sqlString(a.normalSide)}, ${a.allowDirectPosting ? 1 : 0}, ${a.isReconcilable ? 1 : 0}, ${a.vatRateBp ?? "NULL"});`,
    );
  }
  for (const j of DEFAULT_MOROCCAN_JOURNALS) {
    statements.push(
      `INSERT OR IGNORE INTO journals (id, code, label, type, default_account_code, next_piece_seq, is_active) ` +
        `VALUES (${sqlString(j.id)}, ${sqlString(j.code)}, ${sqlString(j.label)}, ${sqlString(j.type)}, ${sqlString(j.defaultAccountCode)}, 1, 1);`,
    );
  }
  const yearCode = String(fiscalYear);
  statements.push(
    `INSERT OR IGNORE INTO fiscal_years (id, code, start_date, end_date, status, closed_at) ` +
      `VALUES (${sqlString(`fy_${yearCode}`)}, ${sqlString(yearCode)}, ${sqlString(`${yearCode}-01-01`)}, ${sqlString(`${yearCode}-12-31`)}, 'open', NULL);`,
  );
  return statements.join("\n") + "\n";
}

function parseCreatedDatabaseId(output: string): string {
  const jsonMatch = output.match(/\{[\s\S]*"uuid"\s*:\s*"([0-9a-f-]+)"[\s\S]*\}/i);
  if (jsonMatch?.[1]) return jsonMatch[1];
  const textMatch = output.match(/database_id\s*=\s*"([0-9a-f-]+)"/i);
  if (textMatch?.[1]) return textMatch[1];
  throw new Error(`Could not extract database_id from wrangler output:\n${output}`);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      slug: { type: "string" },
      name: { type: "string" },
      form: { type: "string", default: "SARL_AU" },
      ice: { type: "string" },
      if: { type: "string" },
      rc: { type: "string" },
      "rc-city": { type: "string", default: "Tanger" },
      tp: { type: "string" },
      cnss: { type: "string" },
      binding: { type: "string" },
      "owner-user-id": { type: "string" },
      plan: { type: "string", default: "starter" },
      year: { type: "string", default: "2026" },
      env: { type: "string" },
      local: { type: "boolean", default: false },
      remote: { type: "boolean", default: false },
      "confirm-remote": { type: "boolean", default: false },
    },
  });

  if (!values.slug || !values.name || !values.ice || !values.if || !values.binding || !values["owner-user-id"]) {
    throw new Error("Required flags: --slug --name --ice --if --binding --owner-user-id");
  }
  if (values.local === values.remote) throw new Error("Choose exactly one mode: --local, or --remote --confirm-remote.");
  if (values.remote && !values["confirm-remote"]) throw new Error("Remote provisioning is blocked without --confirm-remote.");
  if (values.local && values["confirm-remote"]) throw new Error("Do not combine --local with --confirm-remote.");
  if (!/^\d{15}$/.test(values.ice)) throw new Error(`Invalid Moroccan ICE "${values.ice}": expected 15 digits.`);
  if (!/^\d{7,8}$/.test(values.if)) throw new Error(`Invalid Identifiant Fiscal "${values.if}": expected 7-8 digits.`);

  const fiscalYear = Number(values.year);
  if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) {
    throw new Error(`Invalid --year "${values.year}".`);
  }

  const dbName = `kessef-tenant-${values.slug.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
  const modeFlags = [values.local ? "--local" : "--remote", ...(values.env ? ["--env", values.env] : [])];

  let databaseId = `local-${dbName}`;
  if (!values.local) {
    const createOut = runWrangler(["d1", "create", dbName, "--json"]);
    databaseId = parseCreatedDatabaseId(createOut);
  }

  const tempDir = mkdtempSync(join(tmpdir(), "kessef-provision-"));
  try {
    const seedSqlPath = join(tempDir, "seed-cgnc.sql");
    writeFileSync(seedSqlPath, buildTenantSeedSql(fiscalYear), "utf8");

    const tempWranglerPath = join(tempDir, "wrangler.tenant.toml");
    writeFileSync(
      tempWranglerPath,
      [
        `name = "kessef-tenant-provision"`,
        `compatibility_date = "2026-12-01"`,
        `[[d1_databases]]`,
        `binding = ${JSON.stringify(values.binding)}`,
        `database_name = ${JSON.stringify(dbName)}`,
        `database_id = ${JSON.stringify(databaseId)}`,
        `migrations_dir = ${JSON.stringify(resolve("packages/db/migrations/tenant"))}`,
      ].join("\n") + "\n",
      "utf8",
    );

    runWrangler(["d1", "migrations", "apply", dbName, "--config", tempWranglerPath, ...modeFlags]);
    runWrangler(["d1", "execute", dbName, "--config", tempWranglerPath, "--file", seedSqlPath, ...modeFlags]);

    const orgId = `org_${crypto.randomUUID()}`;
    const membershipId = `mem_${crypto.randomUUID()}`;
    const now = Date.now();
    const controlSqlPath = join(tempDir, "register-org.sql");
    writeFileSync(
      controlSqlPath,
      [
        `INSERT INTO organizations (id, slug, legal_name, legal_form, ice, identifiant_fiscal, rc_number, rc_city, taxe_professionnelle, cnss_number, d1_database_id, d1_binding_name, plan, status, created_at)`,
        `VALUES (${sqlString(orgId)}, ${sqlString(values.slug)}, ${sqlString(values.name)}, ${sqlString(values.form)}, ${sqlString(values.ice)}, ${sqlString(values.if)}, ${sqlString(values.rc)}, ${sqlString(values["rc-city"])}, ${sqlString(values.tp)}, ${sqlString(values.cnss)}, ${sqlString(databaseId)}, ${sqlString(values.binding)}, ${sqlString(values.plan)}, 'active', ${now});`,
        `INSERT INTO memberships (id, user_id, org_id, role, created_at)`,
        `VALUES (${sqlString(membershipId)}, ${sqlString(values["owner-user-id"])}, ${sqlString(orgId)}, 'owner', ${now});`,
      ].join("\n") + "\n",
      "utf8",
    );

    runWrangler(["d1", "execute", "CONTROL_DB", "--config", WRANGLER_CONFIG, "--file", controlSqlPath, ...modeFlags]);

    console.log(`Provisioned ${values.name} (${orgId}) -> ${dbName} (${databaseId})`);
    console.log("\nAdd this binding to apps/api/wrangler.toml and redeploy kessef-api:\n");
    console.log(
      [
        `[[d1_databases]]`,
        `binding = "${values.binding}"`,
        `database_name = "${dbName}"`,
        `database_id = "${databaseId}"`,
        `migrations_dir = "../../packages/db/migrations/tenant"`,
      ].join("\n"),
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
