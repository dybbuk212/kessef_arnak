import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { organizations } from "@kessef/db/control";
import {
  checkCashDeductibility,
  computeStampDutyCentimes,
  hashInvoicePayload,
} from "@kessef/ma-cgnc";
import { formatPieceNumber } from "@kessef/ledger-engine";
import { centimesToDecimal, escapeXml } from "@kessef/ma-edi";
import { sha256Hex, zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";
import { rateLimit } from "../middleware/rate-limit";

export const invoicesRoute = new Hono<AppEnv>();
const writeGuard = requireRole("owner", "accountant", "fiduciaire");
const emitRateLimit = rateLimit({ limit: 30, windowMs: 60_000, keyPrefix: "inv-emit" });

const roundHalfUpDiv = (num: number, denom: number): number =>
  num >= 0
    ? Math.floor((num + denom / 2) / denom)
    : -Math.floor((-num + denom / 2) / denom);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMadHtml(centimes: number): string {
  const neg = centimes < 0;
  const abs = Math.abs(centimes);
  const intPart = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return `${neg ? "-" : ""}${intPart},${String(abs % 100).padStart(2, "0")}\u00a0MAD`;
}

const DEFAULT_VAT_RATES = [
  { id: 1, code: "TVA_20", rate_bp: 2000, label_fr: "TVA taux normal 20 %", cgi_article: "Art. 99-A", category_code: "S", cgnc_collected_account: "4455" },
  { id: 2, code: "TVA_10_DED", rate_bp: 1000, label_fr: "TVA taux réduit 10 % (avec déduction)", cgi_article: "Art. 99-B-1°", category_code: "S", cgnc_collected_account: "4455" },
  { id: 3, code: "TVA_10_NODED", rate_bp: 1000, label_fr: "TVA taux réduit 10 % (sans déduction)", cgi_article: "Art. 99-B-2°", category_code: "S", cgnc_collected_account: "4455" },
  { id: 4, code: "EXO_EXPORT", rate_bp: 0, label_fr: "Exportation / exonéré avec déduction", cgi_article: "Art. 92", category_code: "Z", cgnc_collected_account: null },
  { id: 5, code: "EXO_SANS_DED", rate_bp: 0, label_fr: "Exonéré sans droit à déduction", cgi_article: "Art. 91", category_code: "E", cgnc_collected_account: null },
  { id: 6, code: "HORS_CHAMP", rate_bp: 0, label_fr: "Hors champ TVA", cgi_article: "Art. 88", category_code: "O", cgnc_collected_account: null },
];

const invoiceLineSchema = z.object({
  itemCode: z.string().trim().max(40).optional(),
  itemNameFr: z.string().trim().min(1).max(240),
  quantityMilli: z.number().int().positive().max(1_000_000_000),
  unitPriceHtCentimes: z.number().int().nonnegative().max(100_000_000_000),
  vatRateId: z.number().int().positive().default(1),
  vatCode: z.string().trim().min(1).max(32).default("TVA_20"),
  vatRateBp: z.number().int().min(0).max(10_000).default(2000),
  vatCategoryCode: z.enum(["S", "Z", "E", "O", "K", "G", "L", "M"]).default("S"),
  cgncRevenueAccount: z.string().regex(/^[1-9]\d{1,7}$/).default("7124"),
  cgncCollectedAccount: z.string().regex(/^[1-9]\d{1,7}$/).nullable().optional(),
  taxExemptionReasonFr: z.string().trim().max(240).optional(),
});

const createInvoiceSchema = z.object({
  invoiceType: z.enum(["380", "381", "384", "386"]).default("380"),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  customerId: z.string().trim().min(1).optional(),
  buyerName: z.string().trim().min(1).max(200).optional(),
  buyerIce: z.string().trim().max(20).optional(),
  sellerName: z.string().trim().min(1).max(200).optional(),
  sellerIce: z.string().trim().max(20).optional(),
  sellerAddress: z.string().trim().min(1).max(240).optional(),
  paymentMethod: z.enum(["VIREMENT", "CHEQUE", "LCN", "ESPECES", "CARTE_CMI", "PRELEVEMENT"]).default("VIREMENT"),
  notesFr: z.string().trim().max(500).optional(),
  lines: z.array(invoiceLineSchema).min(1).max(100),
});

const createCustomerSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(1).max(200),
  ice: z.string().trim().max(20).optional(),
  identifiantFiscal: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
  email: z.string().trim().email().max(160).optional(),
});

async function getOrgSellerInfo(c: any): Promise<{ legalName: string; ice: string; address: string }> {
  const orgId = c.get("activeOrgId") as string;
  try {
    const controlDb = drizzle(c.env.CONTROL_DB);
    const [org] = await controlDb
      .select({
        legalName: organizations.legalName,
        ice: organizations.ice,
        rcCity: organizations.rcCity,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    if (org) {
      return {
        legalName: org.legalName,
        ice: org.ice,
        address: org.rcCity ? `${org.rcCity}, Maroc` : "Maroc",
      };
    }
  } catch {
    /* fallback below */
  }
  return { legalName: orgId, ice: "000000000000000", address: "Maroc" };
}

type InvoiceRow = {
  id: number;
  org_id: string;
  invoice_number: string;
  invoice_type: string;
  status: string;
  issue_date: string;
  issue_seq: number | null;
  due_date: string | null;
  seller_name: string;
  seller_ice: string;
  seller_address: string;
  buyer_name: string | null;
  buyer_ice: string | null;
  currency: string;
  total_ht_centimes: number;
  total_tva_centimes: number;
  total_ttc_centimes: number;
  stamp_duty_centimes: number;
  grand_total_centimes: number;
  payment_method: string | null;
  einv_uuid: string | null;
  einv_format: string;
  einv_hash_sha256: string | null;
  einv_previous_hash: string | null;
  einv_dgi_status: string;
  notes_fr: string | null;
  created_at: string;
  updated_at: string;
};

type InvoiceItemRow = {
  id: number;
  invoice_id: number;
  line_number: number;
  item_code: string | null;
  item_name_fr: string;
  quantity_milli: number;
  unit_price_ht_centimes: number;
  line_total_ht_centimes: number;
  vat_rate_id: number;
  vat_code: string;
  vat_rate_bp: number;
  vat_category_code: string;
  vat_amount_centimes: number;
  line_total_ttc_centimes: number;
  cgnc_revenue_account: string;
  cgnc_collected_account: string | null;
  tax_exemption_reason_fr: string | null;
};

function mapInvoice(row: InvoiceRow) {
  return {
    id: row.id,
    orgId: row.org_id,
    invoiceNumber: row.invoice_number,
    invoiceType: row.invoice_type,
    status: row.status,
    issueDate: row.issue_date,
    issueSeq: row.issue_seq,
    dueDate: row.due_date,
    sellerName: row.seller_name,
    sellerIce: row.seller_ice,
    sellerAddress: row.seller_address,
    buyerName: row.buyer_name,
    buyerIce: row.buyer_ice,
    currency: row.currency,
    totalHtCentimes: row.total_ht_centimes,
    totalTvaCentimes: row.total_tva_centimes,
    totalTtcCentimes: row.total_ttc_centimes,
    stampDutyCentimes: row.stamp_duty_centimes,
    grandTotalCentimes: row.grand_total_centimes,
    paymentMethod: row.payment_method,
    einvUuid: row.einv_uuid,
    einvFormat: row.einv_format,
    einvHashSha256: row.einv_hash_sha256,
    einvPreviousHash: row.einv_previous_hash,
    einvDgiStatus: row.einv_dgi_status,
    notesFr: row.notes_fr,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvoiceItem(r: InvoiceItemRow) {
  return {
    id: r.id,
    invoiceId: r.invoice_id,
    lineNumber: r.line_number,
    itemCode: r.item_code,
    itemNameFr: r.item_name_fr,
    quantityMilli: r.quantity_milli,
    unitPriceHtCentimes: r.unit_price_ht_centimes,
    lineTotalHtCentimes: r.line_total_ht_centimes,
    vatRateId: r.vat_rate_id,
    vatCode: r.vat_code,
    vatRateBp: r.vat_rate_bp,
    vatCategoryCode: r.vat_category_code,
    vatAmountCentimes: r.vat_amount_centimes,
    lineTotalTtcCentimes: r.line_total_ttc_centimes,
    cgncRevenueAccount: r.cgnc_revenue_account,
    cgncCollectedAccount: r.cgnc_collected_account,
    taxExemptionReasonFr: r.tax_exemption_reason_fr,
  };
}

// ---- Reference endpoints (must be registered before /:id) ----
invoicesRoute.get("/vat-rates", async (c) => {
  const db = c.get("tenantDb");
  try {
    const res = await db
      .prepare(`SELECT id, code, rate_bp, label_fr, cgi_article, regime, cgnc_collected_account FROM vat_rates WHERE is_active = 1 ORDER BY rate_bp DESC, id ASC`)
      .all();
    if (res.results && res.results.length > 0) {
      return c.json({ items: res.results });
    }
  } catch {
    /* fallback to 2026 constants */
  }
  return c.json({ items: DEFAULT_VAT_RATES });
});

invoicesRoute.get("/customers", async (c) => {
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  try {
    const res = await db
      .prepare(`SELECT id, code, name, ice, identifiant_fiscal, city, email, is_active FROM customers WHERE org_id = ? AND is_active = 1 ORDER BY name ASC`)
      .bind(orgId)
      .all();
    return c.json({ items: res.results ?? [] });
  } catch {
    return c.json({ items: [] });
  }
});

invoicesRoute.post("/customers", writeGuard, async (c) => {
  const parsed = createCustomerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Données client invalides.", ...zodIssues(parsed.error) }, 400);
  }
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const id = crypto.randomUUID();
  const d = parsed.data;
  try {
    await db
      .prepare(
        `INSERT INTO customers (id, org_id, code, name, ice, identifiant_fiscal, city, email, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .bind(id, orgId, d.code, d.name, d.ice ?? null, d.identifiantFiscal ?? null, d.city ?? null, d.email ?? null)
      .run();
    return c.json({ id, ...d }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) {
      return c.json({ code: "DUPLICATE_CUSTOMER", message: "Un client avec ce code existe déjà." }, 409);
    }
    return c.json({ code: "CUSTOMER_CREATE_FAILED", message: msg || "Impossible de créer le client." }, 500);
  }
});

// ---- Invoice CRUD ----
invoicesRoute.get("/", async (c) => {
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const status = c.req.query("status")?.trim();
  const allowedStatuses = new Set(["DRAFT", "ISSUED", "SENT", "PARTIALLY_PAID", "PAID", "CANCELLED"]);

  let query = `SELECT * FROM invoices WHERE org_id = ?`;
  const params: unknown[] = [orgId];
  if (status && allowedStatuses.has(status)) {
    query += ` AND status = ?`;
    params.push(status);
  }
  query += ` ORDER BY issue_date DESC, id DESC LIMIT 200`;

  const res = await db.prepare(query).bind(...params).all<InvoiceRow>();
  return c.json({ items: (res.results ?? []).map(mapInvoice) });
});

invoicesRoute.post("/", writeGuard, async (c) => {
  const parsed = createInvoiceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Données facture invalides.", ...zodIssues(parsed.error) }, 400);
  }

  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const body = parsed.data;
  const seller = await getOrgSellerInfo(c);

  let buyerName = body.buyerName ?? null;
  let buyerIce = body.buyerIce ?? null;
  if (body.customerId && (!buyerName || !buyerIce)) {
    try {
      const customer = await db
        .prepare(`SELECT name, ice FROM customers WHERE id = ? AND org_id = ?`)
        .bind(body.customerId, orgId)
        .first<{ name: string; ice: string | null }>();
      if (!customer) {
        return c.json({ code: "CUSTOMER_NOT_FOUND", message: "Client introuvable." }, 404);
      }
      buyerName = buyerName ?? customer.name;
      buyerIce = buyerIce ?? customer.ice ?? null;
    } catch {
      return c.json({ code: "CUSTOMER_LOOKUP_FAILED", message: "Table customers indisponible — renseignez buyerName." }, 400);
    }
  }
  if (!buyerName) {
    return c.json({ code: "BUYER_REQUIRED", message: "Le nom du client (buyerName ou customerId) est requis." }, 400);
  }

  const year = body.issueDate.slice(0, 4);
  const seqRes = await db
    .prepare(
      `SELECT COALESCE(MAX(CAST(SUBSTR(invoice_number, 10) AS INTEGER)), 0) AS n
       FROM invoices WHERE org_id = ? AND invoice_number LIKE ?`,
    )
    .bind(orgId, `FAC-${year}-%`)
    .first<{ n: number }>();
  const nextNum = Number(seqRes?.n ?? 0) + 1;
  const invoiceNumber = `FAC-${year}-${String(nextNum).padStart(4, "0")}`;

  let totalHt = 0;
  let totalTva = 0;
  const linesComputed = body.lines.map((l, idx) => {
    const lineHt = roundHalfUpDiv(l.quantityMilli * l.unitPriceHtCentimes, 1000);
    const vatAmount = roundHalfUpDiv(lineHt * l.vatRateBp, 10_000);
    totalHt += lineHt;
    totalTva += vatAmount;
    return {
      ...l,
      lineNumber: idx + 1,
      lineTotalHtCentimes: lineHt,
      vatAmountCentimes: vatAmount,
      lineTotalTtcCentimes: lineHt + vatAmount,
      cgncCollectedAccount: l.cgncCollectedAccount !== undefined
        ? l.cgncCollectedAccount
        : (l.vatRateBp > 0 ? "4455" : null),
    };
  });

  const totalTtc = totalHt + totalTva;
  const stampDuty = computeStampDutyCentimes(body.paymentMethod, totalTtc);
  const grandTotal = totalTtc + stampDuty;
  const cashWarning = body.paymentMethod === "ESPECES" ? checkCashDeductibility(totalTtc) : { warning: false };

  const insertInv = await db
    .prepare(
      `INSERT INTO invoices (
         org_id, invoice_number, invoice_type, status, issue_date, due_date,
         seller_name, seller_ice, seller_address, buyer_name, buyer_ice, currency,
         total_ht_centimes, total_tva_centimes, total_ttc_centimes,
         stamp_duty_centimes, grand_total_centimes, payment_method, notes_fr
       ) VALUES (?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, 'MAD', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      orgId,
      invoiceNumber,
      body.invoiceType,
      body.issueDate,
      body.dueDate ?? null,
      body.sellerName ?? seller.legalName,
      body.sellerIce ?? seller.ice,
      body.sellerAddress ?? seller.address,
      buyerName,
      buyerIce,
      totalHt,
      totalTva,
      totalTtc,
      stampDuty,
      grandTotal,
      body.paymentMethod,
      body.notesFr ?? null,
    )
    .run();

  const invoiceId = Number(insertInv.meta?.last_row_id ?? 0);
  if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
    return c.json({ code: "INVOICE_INSERT_FAILED", message: "Impossible de récupérer l'ID de la facture créée." }, 500);
  }

  const itemStatements = linesComputed.map((line) =>
    db
      .prepare(
        `INSERT INTO invoice_items (
           invoice_id, line_number, item_code, item_name_fr, quantity_milli,
           unit_price_ht_centimes, line_total_ht_centimes, vat_rate_id, vat_code,
           vat_rate_bp, vat_category_code, vat_amount_centimes, line_total_ttc_centimes,
           cgnc_revenue_account, cgnc_collected_account, tax_exemption_reason_fr
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        invoiceId,
        line.lineNumber,
        line.itemCode ?? null,
        line.itemNameFr,
        line.quantityMilli,
        line.unitPriceHtCentimes,
        line.lineTotalHtCentimes,
        line.vatRateId,
        line.vatCode,
        line.vatRateBp,
        line.vatCategoryCode,
        line.vatAmountCentimes,
        line.lineTotalTtcCentimes,
        line.cgncRevenueAccount,
        line.cgncCollectedAccount,
        line.taxExemptionReasonFr ?? null,
      ),
  );
  await db.batch(itemStatements);

  return c.json(
    {
      id: invoiceId,
      invoiceNumber,
      status: "DRAFT",
      totalHtCentimes: totalHt,
      totalTvaCentimes: totalTva,
      totalTtcCentimes: totalTtc,
      stampDutyCentimes: stampDuty,
      grandTotalCentimes: grandTotal,
      cashWarning: cashWarning.warning ? cashWarning.message : null,
    },
    201,
  );
});

invoicesRoute.get("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ code: "INVALID_ID", message: "Identifiant de facture invalide." }, 400);
  }
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const invoice = await db
    .prepare(`SELECT * FROM invoices WHERE id = ? AND org_id = ?`)
    .bind(id, orgId)
    .first<InvoiceRow>();
  if (!invoice) return c.json({ code: "NOT_FOUND", message: "Facture introuvable." }, 404);

  const itemsRes = await db
    .prepare(`SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_number ASC`)
    .bind(id)
    .all<InvoiceItemRow>();
  const cashWarning = invoice.payment_method === "ESPECES"
    ? checkCashDeductibility(invoice.total_ttc_centimes)
    : { warning: false };

  return c.json({
    ...mapInvoice(invoice),
    items: (itemsRes.results ?? []).map(mapInvoiceItem),
    cashWarning: cashWarning.warning ? cashWarning.message : null,
  });
});

invoicesRoute.delete("/:id", writeGuard, async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ code: "INVALID_ID", message: "Identifiant de facture invalide." }, 400);
  }
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const res = await db
    .prepare(`DELETE FROM invoices WHERE id = ? AND org_id = ? AND status = 'DRAFT'`)
    .bind(id, orgId)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    return c.json({ code: "NOT_DELETABLE", message: "Facture introuvable ou déjà émise (immuable)." }, 409);
  }
  return c.json({ ok: true, id });
});

/**
 * Emit a DRAFT invoice:
 *  - Monotonic issue_seq per org
 *  - Canonical SHA-256 hash chaining (previous hash or GENESIS) via @kessef/ma-cgnc
 *  - Balanced sales journal entry inserted as 'draft', lines inserted, then flipped
 *    to 'posted' as the final statement of the same D1 batch() (honors D1 triggers!).
 */
invoicesRoute.post("/:id/emit", writeGuard, emitRateLimit, async (c) => {
  const invoiceId = Number(c.req.param("id"));
  if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
    return c.json({ code: "INVALID_ID", message: "Identifiant de facture invalide." }, 400);
  }

  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const userId = c.get("userId");

  const inv = await db
    .prepare(`SELECT * FROM invoices WHERE id = ? AND org_id = ? AND status = 'DRAFT'`)
    .bind(invoiceId, orgId)
    .first<InvoiceRow>();
  if (!inv) {
    return c.json({ code: "NOT_FOUND_OR_ISSUED", message: "Facture introuvable ou déjà émise." }, 404);
  }

  const fy = await db
    .prepare(
      `SELECT id, code, status FROM fiscal_years
       WHERE start_date <= ? AND end_date >= ? AND status = 'open'
       LIMIT 1`,
    )
    .bind(inv.issue_date, inv.issue_date)
    .first<{ id: string; code: string; status: string }>();
  if (!fy) {
    return c.json(
      { code: "FISCAL_YEAR_CLOSED", message: `Aucun exercice fiscal ouvert ne couvre la date ${inv.issue_date}.` },
      409,
    );
  }

  const journal = await db
    .prepare(
      `SELECT id, code, next_piece_seq FROM journals
       WHERE (type = 'sales' OR code = 'VT') AND is_active = 1
       ORDER BY CASE WHEN code = 'VT' THEN 0 ELSE 1 END
       LIMIT 1`,
    )
    .first<{ id: string; code: string; next_piece_seq: number }>();
  if (!journal) {
    return c.json({ code: "JOURNAL_NOT_FOUND", message: "Journal des ventes (VT) introuvable ou inactif." }, 404);
  }

  const prev = await db
    .prepare(
      `SELECT einv_hash_sha256 FROM invoices
       WHERE org_id = ? AND issue_seq IS NOT NULL
       ORDER BY issue_seq DESC LIMIT 1`,
    )
    .bind(orgId)
    .first<{ einv_hash_sha256: string | null }>();
  const seqRow = await db
    .prepare(`SELECT COALESCE(MAX(issue_seq), 0) + 1 AS next_seq FROM invoices WHERE org_id = ?`)
    .bind(orgId)
    .first<{ next_seq: number }>();

  const nextSeq = Number(seqRow?.next_seq ?? 1);
  const previousHash = prev?.einv_hash_sha256 || "GENESIS";
  const hash = await hashInvoicePayload({
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    issueDate: inv.issue_date,
    totalHtCentimes: inv.total_ht_centimes,
    totalTvaCentimes: inv.total_tva_centimes,
    totalTtcCentimes: inv.total_ttc_centimes,
    grandTotalCentimes: inv.grand_total_centimes,
    previousHash,
  });
  const einvUuid = crypto.randomUUID();

  // Group revenue lines by CGNC account so the posted entry stays crisp & exact.
  const itemsRes = await db
    .prepare(`SELECT cgnc_revenue_account, line_total_ht_centimes FROM invoice_items WHERE invoice_id = ?`)
    .bind(inv.id)
    .all<{ cgnc_revenue_account: string; line_total_ht_centimes: number }>();
  const revByAccount = new Map<string, number>();
  for (const item of itemsRes.results ?? []) {
    if (item.line_total_ht_centimes <= 0) continue;
    const acc = item.cgnc_revenue_account || "7124";
    revByAccount.set(acc, (revByAccount.get(acc) ?? 0) + item.line_total_ht_centimes);
  }
  if (revByAccount.size === 0 && inv.total_ht_centimes > 0) {
    revByAccount.set("7124", inv.total_ht_centimes);
  }

  let stampAccount = "4456";
  if (inv.stamp_duty_centimes > 0) {
    const foundStamp = await db
      .prepare(
        `SELECT code FROM accounts WHERE code IN ('4457', '4456', '7127')
         ORDER BY CASE code WHEN '4457' THEN 0 WHEN '4456' THEN 1 ELSE 2 END LIMIT 1`,
      )
      .first<{ code: string }>();
    if (foundStamp?.code) stampAccount = foundStamp.code;
  }

  const now = Date.now();
  const entryId = crypto.randomUUID();
  const pieceNumber = formatPieceNumber(journal.code, fy.code, Number(journal.next_piece_seq));

  const linesToPost: Array<{ accountCode: string; label: string; debit: number; credit: number }> = [
    {
      accountCode: "3421",
      label: `Facture ${inv.invoice_number} — ${inv.buyer_name || "Client"}`.slice(0, 240),
      debit: inv.grand_total_centimes,
      credit: 0,
    },
  ];
  for (const [acc, ht] of revByAccount.entries()) {
    linesToPost.push({
      accountCode: acc,
      label: `Ventes ${inv.invoice_number}`.slice(0, 240),
      debit: 0,
      credit: ht,
    });
  }
  if (inv.total_tva_centimes > 0) {
    linesToPost.push({
      accountCode: "4455",
      label: `TVA facturée ${inv.invoice_number}`.slice(0, 240),
      debit: 0,
      credit: inv.total_tva_centimes,
    });
  }
  if (inv.stamp_duty_centimes > 0) {
    linesToPost.push({
      accountCode: stampAccount,
      label: `Droit de timbre ${inv.invoice_number}`.slice(0, 240),
      debit: 0,
      credit: inv.stamp_duty_centimes,
    });
  }

  const auditHash = await sha256Hex(
    JSON.stringify({ entryId, journalCode: journal.code, pieceNumber, entryDate: inv.issue_date, invoiceHash: hash, lines: linesToPost }),
  );

  // Batch: update invoice + insert draft entry + insert balanced lines + bump piece seq + flip posted.
  const statements = [
    db
      .prepare(
        `UPDATE invoices
         SET status = 'ISSUED', issue_seq = ?, einv_uuid = ?, einv_hash_sha256 = ?,
             einv_previous_hash = ?, einv_dgi_status = 'SUBMITTED', updated_at = datetime('now')
         WHERE id = ? AND org_id = ? AND status = 'DRAFT'`,
      )
      .bind(nextSeq, einvUuid, hash, previousHash, inv.id, orgId),
    db
      .prepare(
        `INSERT INTO journal_entries (id, fiscal_year_id, journal_id, piece_number, entry_date, reference, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .bind(entryId, fy.id, journal.id, pieceNumber, inv.issue_date, inv.invoice_number, now),
    ...linesToPost.map((line, i) =>
      db
        .prepare(
          `INSERT INTO entry_lines (id, entry_id, line_order, account_code, label, debit_centimes, credit_centimes)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), entryId, i + 1, line.accountCode, line.label, line.debit, line.credit),
    ),
    db
      .prepare(`UPDATE journals SET next_piece_seq = next_piece_seq + 1 WHERE id = ? AND next_piece_seq = ?`)
      .bind(journal.id, Number(journal.next_piece_seq)),
    db
      .prepare(
        `UPDATE journal_entries
         SET status = 'posted', posted_at = ?, posted_by_user_id = ?, audit_hash = ?
         WHERE id = ?`,
      )
      .bind(now, userId, auditHash, entryId),
  ];

  try {
    await db.batch(statements);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Emission failed.";
    if (msg.includes("UNIQUE") || msg.includes("uq_inv_org_seq")) {
      return c.json({ code: "SEQUENCE_CONFLICT", message: "Conflit de numérotation — réessayez l'émission." }, 409);
    }
    return c.json({ code: "EMIT_FAILED", message: msg }, 500);
  }

  const cashWarning = inv.payment_method === "ESPECES"
    ? checkCashDeductibility(inv.total_ttc_centimes)
    : { warning: false };

  return c.json({
    ok: true,
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    seq: nextSeq,
    uuid: einvUuid,
    hash,
    previousHash,
    journalEntryId: entryId,
    pieceNumber,
    cashWarning: cashWarning.warning ? cashWarning.message : null,
  });
});

/** UBL 2.1 XML representation of a single invoice. */
invoicesRoute.get("/:id/ubl", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ code: "INVALID_ID", message: "Identifiant invalide." }, 400);
  }
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const inv = await db
    .prepare(`SELECT * FROM invoices WHERE id = ? AND org_id = ?`)
    .bind(id, orgId)
    .first<InvoiceRow>();
  if (!inv) return c.json({ code: "NOT_FOUND", message: "Facture introuvable." }, 404);

  const itemsRes = await db
    .prepare(`SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_number ASC`)
    .bind(id)
    .all<InvoiceItemRow>();
  const items = itemsRes.results ?? [];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>${escapeXml(inv.invoice_number)}</cbc:ID>
  ${inv.einv_uuid ? `<cbc:UUID>${escapeXml(inv.einv_uuid)}</cbc:UUID>` : ""}
  <cbc:IssueDate>${escapeXml(inv.issue_date)}</cbc:IssueDate>
  ${inv.due_date ? `<cbc:DueDate>${escapeXml(inv.due_date)}</cbc:DueDate>` : ""}
  <cbc:InvoiceTypeCode>${escapeXml(inv.invoice_type)}</cbc:InvoiceTypeCode>
  ${inv.einv_hash_sha256 ? `<cbc:Note>SHA256:${escapeXml(inv.einv_hash_sha256)}|PREV:${escapeXml(inv.einv_previous_hash || "GENESIS")}</cbc:Note>` : ""}
  <cbc:DocumentCurrencyCode>${escapeXml(inv.currency || "MAD")}</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyIdentification><cbc:ID>${escapeXml(inv.seller_ice)}</cbc:ID></cac:PartyIdentification>
    <cac:PartyName><cbc:Name>${escapeXml(inv.seller_name)}</cbc:Name></cac:PartyName>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    ${inv.buyer_ice ? `<cac:PartyIdentification><cbc:ID>${escapeXml(inv.buyer_ice)}</cbc:ID></cac:PartyIdentification>` : ""}
    <cac:PartyName><cbc:Name>${escapeXml(inv.buyer_name || "")}</cbc:Name></cac:PartyName>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="MAD">${centimesToDecimal(inv.total_tva_centimes)}</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="MAD">${centimesToDecimal(inv.total_ht_centimes)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="MAD">${centimesToDecimal(inv.total_ht_centimes)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="MAD">${centimesToDecimal(inv.total_ttc_centimes)}</cbc:TaxInclusiveAmount>
    <cbc:ChargeTotalAmount currencyID="MAD">${centimesToDecimal(inv.stamp_duty_centimes)}</cbc:ChargeTotalAmount>
    <cbc:PayableAmount currencyID="MAD">${centimesToDecimal(inv.grand_total_centimes)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${items.map((l) => `
  <cac:InvoiceLine>
    <cbc:ID>${l.line_number}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">${(l.quantity_milli / 1000).toFixed(3)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="MAD">${centimesToDecimal(l.line_total_ht_centimes)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${escapeXml(l.item_name_fr)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${escapeXml(l.vat_category_code)}</cbc:ID>
        <cbc:Percent>${(l.vat_rate_bp / 100).toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="MAD">${centimesToDecimal(l.unit_price_ht_centimes)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`).join("")}
</Invoice>`;

  return c.text(xml, 200, {
    "Content-Type": "application/xml; charset=utf-8",
    "Content-Disposition": `attachment; filename="${inv.invoice_number}.xml"`,
  });
});

/** Printable HTML invoice preview (Art. 145 CGI mentions + SHA-256 hash chain footer). */
invoicesRoute.get("/:id/pdf", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ code: "INVALID_ID", message: "Identifiant invalide." }, 400);
  }
  const db = c.get("tenantDb");
  const orgId = c.get("activeOrgId")!;
  const inv = await db
    .prepare(`SELECT * FROM invoices WHERE id = ? AND org_id = ?`)
    .bind(id, orgId)
    .first<InvoiceRow>();
  if (!inv) return c.json({ code: "NOT_FOUND", message: "Facture introuvable." }, 404);

  const itemsRes = await db
    .prepare(`SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_number ASC`)
    .bind(id)
    .all<InvoiceItemRow>();
  const items = itemsRes.results ?? [];

  c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>Facture ${escapeHtml(inv.invoice_number)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 36px; margin: 0; font-size: 12px; }
  .top { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 24px; }
  h1 { margin: 0; font-size: 22px; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; font-size: 11px; font-weight: 600; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px; }
  .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
  .box h3 { margin: 0 0 6px 0; font-size: 10px; text-transform: uppercase; color: #64748b; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px; text-align: left; }
  th { background: #f1f5f9; font-size: 11px; color: #334155; }
  .num { text-align: right; font-family: ui-monospace, monospace; white-space: nowrap; }
  .totals { width: 320px; margin-left: auto; }
  .totals td { padding: 5px 8px; }
  .grand { font-weight: 700; font-size: 14px; border-top: 2px solid #0f172a; background: #f8fafc; }
  .hash { margin-top: 28px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-family: ui-monospace, monospace; font-size: 10px; color: #475569; word-break: break-all; }
  @media print { body { padding: 12px; } }
</style>
</head>
<body>
  <div class="top">
    <div>
      <h1>FACTURE ${escapeHtml(inv.invoice_number)}</h1>
      <p style="margin:4px 0 0;color:#475569">Émise le ${escapeHtml(inv.issue_date)}${inv.due_date ? ` · Échéance ${escapeHtml(inv.due_date)}` : ""}</p>
    </div>
    <div><span class="badge">${escapeHtml(inv.status)} · ${escapeHtml(inv.einv_dgi_status)}</span></div>
  </div>
  <div class="parties">
    <div class="box">
      <h3>Émetteur</h3>
      <strong>${escapeHtml(inv.seller_name)}</strong><br />
      ICE : ${escapeHtml(inv.seller_ice)}<br />
      ${escapeHtml(inv.seller_address)}
    </div>
    <div class="box">
      <h3>Client</h3>
      <strong>${escapeHtml(inv.buyer_name || "—")}</strong><br />
      ${inv.buyer_ice ? `ICE : ${escapeHtml(inv.buyer_ice)}<br />` : ""}
      Mode de règlement : ${escapeHtml(inv.payment_method || "VIREMENT")}
    </div>
  </div>
  <table>
    <thead><tr><th>Désignation</th><th class="num">Qté</th><th class="num">PU HT</th><th class="num">TVA</th><th class="num">Total HT</th></tr></thead>
    <tbody>
      ${items.map((l) => `<tr>
        <td>${escapeHtml(l.item_name_fr)}</td>
        <td class="num">${(l.quantity_milli / 1000).toFixed(2)}</td>
        <td class="num">${fmtMadHtml(l.unit_price_ht_centimes)}</td>
        <td class="num">${(l.vat_rate_bp / 100).toFixed(0)} %</td>
        <td class="num">${fmtMadHtml(l.line_total_ht_centimes)}</td>
      </tr>`).join("")}
    </tbody>
  </table>
  <table class="totals">
    <tbody>
      <tr><td>Total HT</td><td class="num">${fmtMadHtml(inv.total_ht_centimes)}</td></tr>
      <tr><td>Total TVA</td><td class="num">${fmtMadHtml(inv.total_tva_centimes)}</td></tr>
      <tr><td>Total TTC</td><td class="num">${fmtMadHtml(inv.total_ttc_centimes)}</td></tr>
      ${inv.stamp_duty_centimes > 0 ? `<tr><td>Droit de timbre (0,25 % espèces)</td><td class="num">${fmtMadHtml(inv.stamp_duty_centimes)}</td></tr>` : ""}
      <tr class="grand"><td>NET À PAYER</td><td class="num">${fmtMadHtml(inv.grand_total_centimes)}</td></tr>
    </tbody>
  </table>
  ${inv.notes_fr ? `<p><strong>Notes :</strong> ${escapeHtml(inv.notes_fr)}</p>` : ""}
  <div class="hash">
    <strong>Chaînage DGI SHA-256 (Art. 145 CGI)</strong><br />
    Séquence : ${inv.issue_seq ?? "—"} · UUID : ${escapeHtml(inv.einv_uuid ?? "—")}<br />
    Hash : ${escapeHtml(inv.einv_hash_sha256 ?? "BROUILLON (non émise)")}<br />
    Précédent : ${escapeHtml(inv.einv_previous_hash ?? "—")}
  </div>
</body>
</html>`;
  return c.html(html);
});
