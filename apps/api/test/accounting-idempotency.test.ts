import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../src/env";
import { createEntrySchema, reverseEntrySchema } from "../src/routes/entries";
import { canonicalClosingPayload, closingSchema, commerceRoute, payloadHash } from "../src/routes/commerce";

const closingInput = (grossSalesCentimes = 1_000, tenderOrder = ["cash", "card"]) => closingSchema.parse({
  sourceKey: "register-1:2026-12-22:Z-10",
  registerId: "register-1",
  businessDate: "2026-12-22",
  zNumber: "Z-10",
  grossSalesCentimes,
  vatCentimes: 100,
  discountCentimes: 0,
  refundCentimes: 0,
  tenders: tenderOrder.map((id) => ({
    externalId: id,
    type: id === "cash" ? "CASH" : "CARD",
    amountCentimes: grossSalesCentimes / 2,
  })),
});

function makeCommerceApp(existing: { id: string; payloadHash: string } | null = null) {
  const conflicts: string[] = [];
  const closings = new Map<string, { id: string; status: string; payloadHash: string; input: ReturnType<typeof closingInput> }>();
  if (existing) closings.set("register-1:2026-12-22:Z-10", {
    id: existing.id, status: "DRAFT", payloadHash: existing.payloadHash, input: closingInput(),
  });
  const d1 = {
    prepare(sql: string) {
      let params: unknown[] = [];
      const statement: any = {
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return statement; },
        async first() {
          if (sql.includes("FROM pos_registers")) return { id: "register-1" };
          if (sql.includes("FROM pos_closings")) {
            const row = closings.get(String(params[0]));
            if (!row) return null;
            return {
              id: row.id, status: row.status, payloadHash: row.payloadHash,
              registerId: row.input.registerId, businessDate: row.input.businessDate, zNumber: row.input.zNumber,
              grossSalesCentimes: row.input.grossSalesCentimes, vatCentimes: row.input.vatCentimes,
              discountCentimes: row.input.discountCentimes, refundCentimes: row.input.refundCentimes,
            };
          }
          return null;
        },
        async all() {
          if (sql.includes("FROM pos_tenders")) {
            const row = [...closings.values()].find((x) => x.id === params[0]);
            return { results: row?.input.tenders.map((t) => ({
              type: t.type, amountCentimes: t.amountCentimes, acquirerReference: t.acquirerReference ?? null,
              settlementGroup: t.settlementGroup ?? null, externalId: t.externalId,
            })) ?? [] };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes("pos_idempotency_conflicts")) conflicts.push(String(params[3]));
          return { success: true };
        },
      };
      return statement;
    },
    async batch(statements: any[]) {
      const closingStatement = statements[0];
      const values = closingStatement.params as unknown[];
      const sourceKey = String(values[1]);
      if (closings.has(sourceKey)) throw new Error("UNIQUE constraint failed: pos_closings.source_key");
      const input = closingInput(Number(values[5]));
      const hash = String(values[11]);
      closings.set(sourceKey, { id: String(values[0]), status: "DRAFT", payloadHash: hash, input });
      return statements.map(() => ({ success: true }));
    },
  } as unknown as D1Database;
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("tenantDb", d1);
    c.set("orgRole", "owner");
    c.set("activeOrgId", "org-1");
    await next();
  });
  app.route("/", commerceRoute);
  return { app, conflicts };
}

describe("accounting and POS idempotency safeguards", () => {
  it("defaults new journal entries to draft when posting is omitted", () => {
    const parsed = createEntrySchema.parse({
      fiscalYearId: "fy-2026", journalId: "journal-vt", entryDate: "2026-12-22",
      lines: [
        { accountCode: "3421", label: "Sale", debitCentimes: 1_000 },
        { accountCode: "7111", label: "Sale", creditCentimes: 1_000 },
      ],
    });
    expect(parsed.postImmediately).toBe(false);
    expect(reverseEntrySchema.safeParse({ reason: "Correction documentée" }).success).toBe(true);
    expect(reverseEntrySchema.safeParse({ reason: "x" }).success).toBe(false);
  });

  it("canonicalizes tender order and hashes changed amounts differently", async () => {
    const first = closingInput();
    expect(canonicalClosingPayload(first)).toBe(canonicalClosingPayload(closingInput(1_000, ["card", "cash"])));
    expect(await payloadHash(canonicalClosingPayload(first))).not.toBe(await payloadHash(canonicalClosingPayload(closingInput(1_200))));
  });

  it("accepts an identical POS retry and rejects a changed payload under the same key", async () => {
    const original = closingInput();
    const originalHash = await payloadHash(canonicalClosingPayload(original));
    const { app, conflicts } = makeCommerceApp({ id: "close-1", payloadHash: originalHash });

    const retry = await app.request("/pos/closings", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(original),
    });
    expect(retry.status).toBe(200);
    expect((await retry.json() as { duplicate: boolean }).duplicate).toBe(true);

    const changed = await app.request("/pos/closings", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(closingInput(1_200)),
    });
    expect(changed.status).toBe(409);
    expect((await changed.json() as { code: string }).code).toBe("IDEMPOTENCY_PAYLOAD_CONFLICT");
    expect(conflicts).toHaveLength(1);
  });
});
