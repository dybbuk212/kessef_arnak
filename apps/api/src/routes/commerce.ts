import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { requireRole } from "../middleware/auth";

export const commerceRoute = new Hono<AppEnv>();
const writeGuard = requireRole("owner", "accountant", "fiduciaire");

const storeSchema = z.object({ code: z.string().trim().min(2).max(32), name: z.string().trim().min(1).max(160), address: z.string().trim().max(300).optional() });
const registerSchema = z.object({ code: z.string().trim().min(1).max(32), label: z.string().trim().min(1).max(120) });
const productSchema = z.object({
  sku: z.string().trim().min(1).max(80), barcode: z.string().trim().max(80).optional(), name: z.string().trim().min(1).max(240),
  productType: z.enum(["GOODS", "SERVICE", "STOCKABLE", "RAW_MATERIAL"]).default("GOODS"),
  purchasePriceHtCentimes: z.number().int().nonnegative(), sellingPriceHtCentimes: z.number().int().nonnegative(),
  vatRateId: z.number().int().positive(), unitCode: z.string().trim().min(1).max(8).default("C62"),
  minStockMilli: z.number().int().nonnegative().default(0), maxStockMilli: z.number().int().nonnegative().default(0),
});
export const closingSchema = z.object({
  sourceKey: z.string().trim().min(1).max(120), registerId: z.string().min(1), businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  zNumber: z.string().trim().min(1).max(80), grossSalesCentimes: z.number().int().refine(Number.isSafeInteger), vatCentimes: z.number().int().nonnegative().refine(Number.isSafeInteger).default(0),
  discountCentimes: z.number().int().nonnegative().refine(Number.isSafeInteger).default(0), refundCentimes: z.number().int().nonnegative().refine(Number.isSafeInteger).default(0),
  tenders: z.array(z.object({ externalId: z.string().trim().min(1).max(120), type: z.enum(["CASH", "CARD", "CHEQUE", "VOUCHER", "OTHER"]), amountCentimes: z.number().int().refine(Number.isSafeInteger), acquirerReference: z.string().trim().max(120).optional(), settlementGroup: z.string().trim().max(120).optional() })).min(1).max(100),
});

export function canonicalClosingPayload(input: z.infer<typeof closingSchema>): string {
  const tenders = input.tenders.map((t) => ({
    externalId: t.externalId,
    type: t.type,
    amountCentimes: t.amountCentimes,
    acquirerReference: t.acquirerReference ?? null,
    settlementGroup: t.settlementGroup ?? null,
  })).sort((a, b) => a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0);
  return JSON.stringify({
    sourceKey: input.sourceKey,
    registerId: input.registerId,
    businessDate: input.businessDate,
    zNumber: input.zNumber,
    grossSalesCentimes: input.grossSalesCentimes,
    vatCentimes: input.vatCentimes,
    discountCentimes: input.discountCentimes,
    refundCentimes: input.refundCentimes,
    tenders,
  });
}

export async function payloadHash(payload: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

commerceRoute.get("/stores", async (c) => {
  const { results = [] } = await c.get("tenantDb").prepare("SELECT id, code, name, address, is_active AS isActive FROM stores ORDER BY code").all();
  return c.json({ items: results });
});

commerceRoute.post("/stores", writeGuard, async (c) => {
  const parsed = storeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", details: parsed.error.issues }, 400);
  const id = crypto.randomUUID();
  try {
    await c.get("tenantDb").prepare("INSERT INTO stores (id,code,name,address,created_at) VALUES (?,?,?,?,?)")
      .bind(id, parsed.data.code, parsed.data.name, parsed.data.address ?? null, Date.now()).run();
  } catch {
    return c.json({ code: "STORE_CODE_EXISTS" }, 409);
  }
  return c.json({ id, ...parsed.data }, 201);
});

commerceRoute.get("/stores/:storeId/registers", async (c) => {
  const { results = [] } = await c.get("tenantDb").prepare("SELECT id,store_id AS storeId,code,label,is_active AS isActive FROM pos_registers WHERE store_id=? ORDER BY code")
    .bind(c.req.param("storeId")).all();
  return c.json({ items: results });
});

commerceRoute.post("/stores/:storeId/registers", writeGuard, async (c) => {
  const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", details: parsed.error.issues }, 400);
  const id = crypto.randomUUID();
  try {
    await c.get("tenantDb").prepare("INSERT INTO pos_registers (id,store_id,code,label) VALUES (?,?,?,?)")
      .bind(id, c.req.param("storeId"), parsed.data.code, parsed.data.label).run();
  } catch {
    return c.json({ code: "STORE_NOT_FOUND_OR_REGISTER_CODE_EXISTS" }, 409);
  }
  return c.json({ id, storeId: c.req.param("storeId"), ...parsed.data }, 201);
});

commerceRoute.get("/products", async (c) => {
  const orgId = c.get("activeOrgId");
  if (!orgId) return c.json({ code: "ORG_REQUIRED" }, 400);
  const { results = [] } = await c.get("tenantDb").prepare(`SELECT id,sku,barcode,name,product_type AS productType,
    purchase_price_ht_centimes AS purchasePriceHtCentimes,selling_price_ht_centimes AS sellingPriceHtCentimes,
    vat_rate_id AS vatRateId,unit_code AS unitCode,current_stock_milli AS currentStockMilli,
    min_stock_milli AS minStockMilli,max_stock_milli AS maxStockMilli FROM products WHERE org_id=? AND is_active=1 ORDER BY sku LIMIT 1000`)
    .bind(orgId).all();
  return c.json({ items: results });
});

commerceRoute.post("/products", writeGuard, async (c) => {
  const parsed = productSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", details: parsed.error.issues }, 400);
  const orgId = c.get("activeOrgId");
  if (!orgId) return c.json({ code: "ORG_REQUIRED" }, 400);
  if (parsed.data.maxStockMilli > 0 && parsed.data.maxStockMilli < parsed.data.minStockMilli) {
    return c.json({ code: "INVALID_STOCK_LIMITS" }, 400);
  }
  const vat = await c.get("tenantDb").prepare("SELECT id FROM vat_rates WHERE id=? AND is_active=1").bind(parsed.data.vatRateId).first();
  if (!vat) return c.json({ code: "VAT_RATE_NOT_FOUND" }, 400);
  const id = crypto.randomUUID();
  try {
    await c.get("tenantDb").prepare(`INSERT INTO products
      (id,org_id,sku,barcode,name,product_type,purchase_price_ht_centimes,selling_price_ht_centimes,vat_rate_id,unit_code,
       min_stock_milli,max_stock_milli) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, orgId, parsed.data.sku, parsed.data.barcode ?? null, parsed.data.name, parsed.data.productType,
        parsed.data.purchasePriceHtCentimes, parsed.data.sellingPriceHtCentimes, parsed.data.vatRateId,
        parsed.data.unitCode, parsed.data.minStockMilli, parsed.data.maxStockMilli).run();
  } catch {
    return c.json({ code: "PRODUCT_SKU_EXISTS_OR_INVALID" }, 409);
  }
  return c.json({ id, orgId, ...parsed.data }, 201);
});

commerceRoute.get("/stock", async (c) => {
  const orgId = c.get("activeOrgId");
  if (!orgId) return c.json({ code: "ORG_REQUIRED" }, 400);
  const { results = [] } = await c.get("tenantDb").prepare(`SELECT id AS productId,sku,name,current_stock_milli AS quantityMilli,
    min_stock_milli AS minimumMilli,purchase_price_ht_centimes AS lastPurchaseHtCentimes FROM products
    WHERE org_id=? AND product_type IN ('GOODS','STOCKABLE','RAW_MATERIAL') AND is_active=1 ORDER BY sku LIMIT 2000`)
    .bind(orgId).all();
  return c.json({ items: results });
});

commerceRoute.post("/pos/closings", writeGuard, async (c) => {
  const parsed = closingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", details: parsed.error.issues }, 400);
  const input = parsed.data;
  const inputHash = await payloadHash(canonicalClosingPayload(input));
  const tenderTotal = input.tenders.reduce((sum, t) => sum + t.amountCentimes, 0);
  if (!Number.isSafeInteger(tenderTotal) || tenderTotal !== input.grossSalesCentimes - input.discountCentimes - input.refundCentimes) {
    return c.json({ code: "TENDER_TOTAL_MISMATCH", tenderTotalCentimes: tenderTotal }, 400);
  }
  const db = c.get("tenantDb");
  const [register, existing] = await Promise.all([
    db.prepare("SELECT id FROM pos_registers WHERE id=? AND is_active=1").bind(input.registerId).first(),
    db.prepare(`SELECT id,status,payload_hash AS payloadHash,register_id AS registerId,business_date AS businessDate,
      z_number AS zNumber,gross_sales_centimes AS grossSalesCentimes,vat_centimes AS vatCentimes,
      discount_centimes AS discountCentimes,refund_centimes AS refundCentimes
      FROM pos_closings WHERE source_key=?`).bind(input.sourceKey).first<{
        id: string; status: string; payloadHash: string | null; registerId: string; businessDate: string; zNumber: string;
        grossSalesCentimes: number; vatCentimes: number; discountCentimes: number; refundCentimes: number;
      }>(),
  ]);
  if (!register) return c.json({ code: "REGISTER_NOT_FOUND" }, 404);
  const resolveDuplicate = async (row: NonNullable<typeof existing>) => {
    let storedHash = row.payloadHash;
    if (!storedHash) {
      const { results = [] } = await db.prepare(`SELECT tender_type AS type,amount_centimes AS amountCentimes,
        acquirer_reference AS acquirerReference,settlement_group AS settlementGroup,external_id AS externalId
        FROM pos_tenders WHERE closing_id=? ORDER BY external_id`).bind(row.id).all<{
          type: "CASH" | "CARD" | "CHEQUE" | "VOUCHER" | "OTHER"; amountCentimes: number;
          acquirerReference: string | null; settlementGroup: string | null; externalId: string | null;
        }>();
      if (results.some((t) => !t.externalId)) return c.json({ code: "IDEMPOTENCY_HASH_UNAVAILABLE", message: "Existing closing has no verifiable tender identities; manual review required." }, 409);
      const storedInput = closingSchema.parse({
        sourceKey: input.sourceKey, registerId: row.registerId, businessDate: row.businessDate, zNumber: row.zNumber,
        grossSalesCentimes: row.grossSalesCentimes, vatCentimes: row.vatCentimes,
        discountCentimes: row.discountCentimes, refundCentimes: row.refundCentimes,
        tenders: results.map((t) => ({ ...t, externalId: t.externalId! })),
      });
      storedHash = await payloadHash(canonicalClosingPayload(storedInput));
      await db.prepare("UPDATE pos_closings SET payload_hash=? WHERE id=? AND payload_hash IS NULL").bind(storedHash, row.id).run();
    }
    if (storedHash !== inputHash) {
      await db.prepare(`INSERT INTO pos_idempotency_conflicts (id,source_key,closing_id,received_payload_hash,recorded_at)
        VALUES (?,?,?,?,?) ON CONFLICT(source_key,received_payload_hash) DO NOTHING`)
        .bind(crypto.randomUUID(), input.sourceKey, row.id, inputHash, Date.now()).run();
      return c.json({ code: "IDEMPOTENCY_PAYLOAD_CONFLICT", message: "This source key was already used with a different POS closing payload." }, 409);
    }
    return c.json({ id: row.id, status: row.status, duplicate: true }, 200);
  };
  if (existing) return resolveDuplicate(existing);
  const closingId = crypto.randomUUID();
  const now = Date.now();
  const statements = [db.prepare(`INSERT INTO pos_closings
    (id,source_key,register_id,business_date,z_number,gross_sales_centimes,vat_centimes,discount_centimes,refund_centimes,status,created_at,payload_hash)
    VALUES (?,?,?,?,?,?,?,?,?,'DRAFT',?,?) ON CONFLICT(source_key) DO NOTHING`)
    .bind(closingId, input.sourceKey, input.registerId, input.businessDate, input.zNumber, input.grossSalesCentimes,
      input.vatCentimes, input.discountCentimes, input.refundCentimes, now, inputHash)];
  for (const tender of input.tenders) {
    statements.push(db.prepare(`INSERT INTO pos_tenders (id,closing_id,tender_type,amount_centimes,acquirer_reference,settlement_group,external_id)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(closing_id,external_id) WHERE external_id IS NOT NULL DO NOTHING`)
      .bind(crypto.randomUUID(), closingId, tender.type, tender.amountCentimes, tender.acquirerReference ?? null,
        tender.settlementGroup ?? null, tender.externalId));
  }
  try {
    await db.batch(statements);
  } catch {
    const duplicate = await db.prepare(`SELECT id,status,payload_hash AS payloadHash,register_id AS registerId,business_date AS businessDate,
      z_number AS zNumber,gross_sales_centimes AS grossSalesCentimes,vat_centimes AS vatCentimes,
      discount_centimes AS discountCentimes,refund_centimes AS refundCentimes FROM pos_closings WHERE source_key=?`)
      .bind(input.sourceKey).first<NonNullable<typeof existing>>();
    if (duplicate) return resolveDuplicate(duplicate);
    return c.json({ code: "POS_CLOSING_CONFLICT" }, 409);
  }
  const saved = await db.prepare("SELECT id,status FROM pos_closings WHERE source_key=?").bind(input.sourceKey).first<{ id: string; status: string }>();
  if (!saved) return c.json({ code: "POS_CLOSING_SAVE_FAILED" }, 500);
  return c.json({ id: saved.id, status: saved.status, duplicate: saved.id !== closingId, posting: "DRAFT_REVIEW_REQUIRED" }, saved.id === closingId ? 201 : 200);
});

commerceRoute.get("/pos/closings", async (c) => {
  const from = c.req.query("from") ?? "0001-01-01";
  const to = c.req.query("to") ?? "9999-12-31";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return c.json({ code: "INVALID_DATE_RANGE" }, 400);
  const { results = [] } = await c.get("tenantDb").prepare(`SELECT c.id,c.source_key AS sourceKey,c.business_date AS businessDate,c.z_number AS zNumber,
    c.gross_sales_centimes AS grossSalesCentimes,c.vat_centimes AS vatCentimes,c.status,r.code AS registerCode,s.name AS storeName
    FROM pos_closings c JOIN pos_registers r ON r.id=c.register_id JOIN stores s ON s.id=r.store_id
    WHERE c.business_date BETWEEN ? AND ? ORDER BY c.business_date DESC LIMIT 500`).bind(from, to).all();
  return c.json({ items: results });
});
