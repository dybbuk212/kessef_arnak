import { Hono } from "hono";
import { and, asc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { accounts, bankAccounts, bankStatementLines, entryLines, journalEntries, tiers } from "@kessef/db/tenant";
import {
  autoMatch,
  suggestBankMatches,
  summarizeReconciliation,
  type BankLineInput,
  type LedgerBankLineInput,
} from "@kessef/reconciliation";
import { formatLettrageCode } from "@kessef/ledger-engine";
import { zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";

export const bankRoute = new Hono<AppEnv>();
const writeGuard = requireRole("owner", "accountant", "fiduciaire");

const createBankAccountSchema = z.object({
  code: z.string().trim().min(2).max(40),
  label: z.string().trim().min(1).max(120),
  bankName: z.string().trim().max(120).optional(),
  accountNumberMasked: z.string().trim().max(40).optional(),
  glAccountCode: z.string().regex(/^[1-9]\d{1,7}$/),
});

const importLinesSchema = z.object({
  valueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  label: z.string().trim().min(1).max(240),
  amountCentimes: z.number().int().refine((v) => v !== 0, "amountCentimes cannot be zero (signed: + in / − out)."),
  reference: z.string().trim().max(80).optional(),
  externalId: z.string().trim().max(80).optional(),
});

const importStatementSchema = z.object({
  importBatchId: z.string().trim().max(80).optional(),
  lines: z.array(importLinesSchema).min(1).max(5000),
});

const manualMatchSchema = z.object({
  bankLineId: z.string().min(1),
  ledgerLineId: z.string().min(1),
});

async function ledgerBankLines(db: ReturnType<typeof drizzle>, glAccountCode: string): Promise<LedgerBankLineInput[]> {
  const rows = await db
    .select({
      id: entryLines.id,
      entryId: entryLines.entryId,
      pieceNumber: journalEntries.pieceNumber,
      entryDate: journalEntries.entryDate,
      label: entryLines.label,
      debitCentimes: entryLines.debitCentimes,
      creditCentimes: entryLines.creditCentimes,
      lettrageCode: entryLines.lettrageCode,
      tiersName: tiers.name,
    })
    .from(entryLines)
    .innerJoin(journalEntries, eq(entryLines.entryId, journalEntries.id))
    .leftJoin(tiers, eq(entryLines.tiersId, tiers.id))
    .where(and(eq(journalEntries.status, "posted"), eq(entryLines.accountCode, glAccountCode)))
    .orderBy(asc(journalEntries.entryDate), asc(entryLines.lineOrder));
  return rows.map((r) => ({ ...r, tiersName: r.tiersName ?? null }));
}

async function nextLettrageCode(db: D1Database, year: number): Promise<number> {
  const row = await db.prepare(`
    INSERT INTO sequence_counters (name, period, value) VALUES ('lettrage', ?, 1)
    ON CONFLICT(name, period) DO UPDATE SET value = sequence_counters.value + 1
    RETURNING value
  `).bind(String(year)).first<{ value: number }>();
  if (!row) throw new Error("Could not reserve lettrage sequence.");
  return row.value;
}

async function applyMatch(db: D1Database, bankLineId: string, ledgerLineId: string, lettrageCode: string): Promise<void> {
  // D1 batch is transactional; guards in migration 0005 abort the batch if
  // either side is no longer open, preventing a half-applied match.
  await db.batch([
    db.prepare(`UPDATE bank_statement_lines SET matched_ledger_line_id = ?, lettrage_code = ?
      WHERE id = ? AND matched_ledger_line_id IS NULL`).bind(ledgerLineId, lettrageCode, bankLineId),
    db.prepare(`UPDATE entry_lines SET lettrage_code = ?
      WHERE id = ? AND lettrage_code IS NULL`).bind(lettrageCode, ledgerLineId),
  ]);
}

// ---- Bank accounts & statement lines ----
bankRoute.get("/accounts", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const rows = await db.select().from(bankAccounts).orderBy(asc(bankAccounts.code));
  return c.json({ items: rows });
});

bankRoute.post("/accounts", writeGuard, async (c) => {
  const parsed = createBankAccountSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const db = drizzle(c.get("tenantDb"));
  const [gl] = await db.select({ code: accounts.code }).from(accounts).where(eq(accounts.code, parsed.data.glAccountCode)).limit(1);
  if (!gl) return c.json({ code: "INVALID_ACCOUNT_OR_TIERS", message: `GL account ${parsed.data.glAccountCode} not in CGNC plan.` }, 400);
  const id = crypto.randomUUID();
  try {
    await db.insert(bankAccounts).values({
      id, code: parsed.data.code, label: parsed.data.label,
      bankName: parsed.data.bankName ?? null, accountNumberMasked: parsed.data.accountNumberMasked ?? null,
      glAccountCode: parsed.data.glAccountCode, currency: "MAD", isActive: true, createdAt: Date.now(),
    });
  } catch {
    return c.json({ code: "DUPLICATE_BANK_ACCOUNT", message: "A bank account with this code already exists." }, 409);
  }
  return c.json({ id, ...parsed.data }, 201);
});

bankRoute.get("/accounts/:id/lines", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const unmatchedOnly = c.req.query("unmatchedOnly") === "1";
  const base = eq(bankStatementLines.bankAccountId, c.req.param("id"));
  const rows = unmatchedOnly
    ? await db.select().from(bankStatementLines).where(and(base, isNull(bankStatementLines.matchedLedgerLineId))).orderBy(asc(bankStatementLines.valueDate))
    : await db.select().from(bankStatementLines).where(base).orderBy(asc(bankStatementLines.valueDate));
  return c.json({ items: rows });
});

bankRoute.post("/accounts/:id/lines", writeGuard, async (c) => {
  const parsed = importStatementSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const db = drizzle(c.get("tenantDb"));
  const bankAccountId = c.req.param("id");
  const [account] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccountId)).limit(1);
  if (!account) return c.json({ code: "BANK_ACCOUNT_NOT_FOUND", message: "Bank account not found." }, 404);
  const batchId = parsed.data.importBatchId ?? crypto.randomUUID();
  const now = Date.now();
  const statements = parsed.data.lines.map((l) =>
    db.insert(bankStatementLines).values({
      id: crypto.randomUUID(), bankAccountId, valueDate: l.valueDate, label: l.label,
      amountCentimes: l.amountCentimes, reference: l.reference ?? null,
      externalId: l.externalId ?? null, importBatchId: batchId,
      matchedLedgerLineId: null, lettrageCode: null, createdAt: now,
    }).onConflictDoNothing(),
  );
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const results = await (db as any).batch(statements);
    const inserted = (results as Array<{ meta?: { changes?: number } }>).reduce((s, r) => s + (r?.meta?.changes ?? 0), 0);
    return c.json({ importBatchId: batchId, submitted: parsed.data.lines.length, inserted, skippedDuplicates: parsed.data.lines.length - inserted }, 201);
  } catch (err) {
    return c.json({ code: "BANK_IMPORT_FAILED", message: err instanceof Error ? err.message : "Import failed." }, 500);
  }
});

// ---- Reconciliation ----
bankRoute.get("/reconciliation/summary", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const bankAccountId = c.req.query("bankAccountId");
  const all = bankAccountId
    ? await db.select().from(bankStatementLines).where(eq(bankStatementLines.bankAccountId, bankAccountId))
    : await db.select().from(bankStatementLines);
  return c.json(summarizeReconciliation(all as BankLineInput[]));
});

bankRoute.get("/reconciliation/suggestions", async (c) => {
  const bankAccountId = c.req.query("bankAccountId");
  if (!bankAccountId) return c.json({ code: "VALIDATION_ERROR", message: "bankAccountId query param is required." }, 400);
  const db = drizzle(c.get("tenantDb"));
  const [account] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccountId)).limit(1);
  if (!account) return c.json({ code: "BANK_ACCOUNT_NOT_FOUND", message: "Bank account not found." }, 404);
  const bankLines = await db.select().from(bankStatementLines)
    .where(and(eq(bankStatementLines.bankAccountId, bankAccountId), isNull(bankStatementLines.matchedLedgerLineId)))
    .orderBy(asc(bankStatementLines.valueDate));
  const ledger = await ledgerBankLines(db, account.glAccountCode);
  return c.json({ items: suggestBankMatches(bankLines as BankLineInput[], ledger) });
});

bankRoute.post("/reconciliation/auto-match", writeGuard, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const bankAccountId = String(body.bankAccountId ?? "");
  if (!bankAccountId) return c.json({ code: "VALIDATION_ERROR", message: "bankAccountId is required." }, 400);
  const db = drizzle(c.get("tenantDb"));
  const [account] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, bankAccountId)).limit(1);
  if (!account) return c.json({ code: "BANK_ACCOUNT_NOT_FOUND", message: "Bank account not found." }, 404);
  const bankLines = await db.select().from(bankStatementLines)
    .where(and(eq(bankStatementLines.bankAccountId, bankAccountId), isNull(bankStatementLines.matchedLedgerLineId)));
  const ledger = await ledgerBankLines(db, account.glAccountCode);
  const chosen = autoMatch(bankLines as BankLineInput[], ledger);
  // Candidates can include fuzzy label/date evidence. Return a review queue;
  // only the explicit /match action writes a lettrage.
  return c.json({ applied: 0, candidateCount: chosen.length, items: chosen });
});

bankRoute.post("/reconciliation/match", writeGuard, async (c) => {
  const parsed = manualMatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const db = drizzle(c.get("tenantDb"));
  const [bankLine] = await db.select().from(bankStatementLines).where(eq(bankStatementLines.id, parsed.data.bankLineId)).limit(1);
  if (!bankLine) return c.json({ code: "BANK_LINE_NOT_FOUND", message: "Bank statement line not found." }, 404);
  if (bankLine.matchedLedgerLineId) return c.json({ code: "ALREADY_MATCHED", message: "This bank line is already matched; unmatch it first." }, 409);
  const [ledgerLine] = await db.select().from(entryLines).where(eq(entryLines.id, parsed.data.ledgerLineId)).limit(1);
  if (!ledgerLine) return c.json({ code: "LEDGER_LINE_NOT_FOUND", message: "Ledger line not found." }, 404);
  if (ledgerLine.lettrageCode) return c.json({ code: "ALREADY_MATCHED", message: "This ledger line is already lettered." }, 409);
  const year = Number(bankLine.valueDate.slice(0, 4)) || new Date().getUTCFullYear();
  const lettrageCode = formatLettrageCode(year, await nextLettrageCode(c.get("tenantDb"), year));
  try {
    await applyMatch(c.get("tenantDb"), bankLine.id, ledgerLine.id, lettrageCode);
  } catch {
    return c.json({ code: "MATCH_CONFLICT", message: "A bank or ledger line was matched concurrently." }, 409);
  }
  return c.json({ bankLineId: bankLine.id, ledgerLineId: ledgerLine.id, lettrageCode }, 201);
});

bankRoute.post("/reconciliation/:bankLineId/unmatch", writeGuard, async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const [bankLine] = await db.select().from(bankStatementLines).where(eq(bankStatementLines.id, c.req.param("bankLineId"))).limit(1);
  if (!bankLine) return c.json({ code: "BANK_LINE_NOT_FOUND", message: "Bank statement line not found." }, 404);
  const code = bankLine.lettrageCode;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: unknown[] = [
    db.update(bankStatementLines).set({ matchedLedgerLineId: null, lettrageCode: null }).where(eq(bankStatementLines.id, bankLine.id)),
  ];
  if (code) statements.push(db.update(entryLines).set({ lettrageCode: null }).where(eq(entryLines.lettrageCode, code)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).batch(statements);
  return c.json({ bankLineId: bankLine.id, unmatched: true, clearedLettrageCode: code });
});
