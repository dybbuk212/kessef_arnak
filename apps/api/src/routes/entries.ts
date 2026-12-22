import { Hono } from "hono";
import { and, asc, desc, eq, gte, lte, sql, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { accounts, entryLines, fiscalYears, journalEntries, journals } from "@kessef/db/tenant";
import { formatPieceNumber, validateEntry } from "@kessef/ledger-engine";
import { zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";

const lineInputSchema = z
  .object({
    accountCode: z.string().regex(/^[1-9]\d{1,7}$/),
    tiersId: z.string().min(1).optional(),
    label: z.string().trim().min(1).max(240),
    debitCentimes: z.number().int().min(0).default(0),
    creditCentimes: z.number().int().min(0).default(0),
    vatCode: z.string().max(16).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .refine(
    (l) =>
      (l.debitCentimes > 0 && l.creditCentimes === 0) ||
      (l.creditCentimes > 0 && l.debitCentimes === 0),
    { message: "Each line must have either debitCentimes > 0 or creditCentimes > 0." },
  );

const createEntrySchema = z.object({
  fiscalYearId: z.string().min(1),
  journalId: z.string().min(1),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pieceNumber: z.string().trim().min(1).max(32).optional(),
  reference: z.string().trim().max(80).optional(),
  attachmentR2Key: z.string().trim().max(255).optional(),
  // Explicit true is reserved for a user-authorized accounting action. All
  // callers that omit this field, including operational integrations, save drafts.
  postImmediately: z.boolean().default(false),
  lines: z.array(lineInputSchema).min(2),
});

export { createEntrySchema };

const listQuerySchema = z.object({
  fiscalYearId: z.string().min(1).optional(),
  journalId: z.string().min(1).optional(),
  status: z.enum(["draft", "posted"]).optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  includeLines: z.coerce.boolean().optional(),
  offset: z.coerce.number().int().min(0).default(0),
});

export const reverseEntrySchema = z.object({
  reason: z.string().trim().min(3).max(240),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  labelPrefix: z.string().trim().min(1).max(60).default("Contrepassation"),
});

function mapSqliteError(err: unknown): { status: 400 | 409 | 500; code: string; message: string } {
  const raw = err instanceof Error ? `${err.message} ${String((err as { cause?: unknown }).cause ?? "")}` : String(err);
  if (raw.includes("ENTRY_UNBALANCED"))
    return { status: 400, code: "ENTRY_UNBALANCED", message: "Total debit centimes must equal total credit centimes before posting." };
  if (raw.includes("ENTRY_REQUIRES_AT_LEAST_TWO_LINES"))
    return { status: 400, code: "ENTRY_REQUIRES_AT_LEAST_TWO_LINES", message: "A posted journal entry requires at least two lines." };
  if (raw.includes("POSTED_ENTRY_IMMUTABLE"))
    return { status: 409, code: "POSTED_ENTRY_IMMUTABLE", message: "Posted entries cannot be edited or deleted; record a reversal entry instead." };
  if (raw.includes("UNIQUE constraint failed"))
    return { status: 409, code: "DUPLICATE_PIECE_NUMBER", message: "This pieceNumber already exists in the selected journal and fiscal year." };
  if (raw.includes("FOREIGN KEY constraint failed"))
    return { status: 400, code: "INVALID_ACCOUNT_OR_TIERS", message: "One or more accountCode, tiersId, journalId, or fiscalYearId references do not exist." };
  if (raw.includes("chk_one_sided_positive"))
    return { status: 400, code: "INVALID_LINE", message: "Each line must be one-sided: debit XOR credit, strictly positive." };
  return { status: 500, code: "LEDGER_WRITE_FAILED", message: "Failed to persist journal entry." };
}

async function computeAuditHash(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const entriesRoute = new Hono<AppEnv>();

entriesRoute.get("/", async (c) => {
  const parsed = listQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const q = parsed.data;
  const db = drizzle(c.get("tenantDb"));
  const filters = [];
  if (q.fiscalYearId) filters.push(eq(journalEntries.fiscalYearId, q.fiscalYearId));
  if (q.journalId) filters.push(eq(journalEntries.journalId, q.journalId));
  if (q.status) filters.push(eq(journalEntries.status, q.status));
  if (q.fromDate) filters.push(gte(journalEntries.entryDate, q.fromDate));
  if (q.toDate) filters.push(lte(journalEntries.entryDate, q.toDate));

  const rows = await db
    .select()
    .from(journalEntries)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt))
    .limit(q.limit)
    .offset(q.offset);
  if (q.includeLines && rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const lines = await db.select().from(entryLines)
      .where(inArray(entryLines.entryId, ids))
      .orderBy(asc(entryLines.entryId), asc(entryLines.lineOrder));
    const byEntry = new Map<string, typeof lines>();
    for (const l of lines) {
      const arr = byEntry.get(l.entryId) ?? [];
      arr.push(l); byEntry.set(l.entryId, arr);
    }
    return c.json({
      items: rows.map((r) => ({ ...r, lines: byEntry.get(r.id) ?? [] })),
      limit: q.limit, offset: q.offset,
    });
  }
  return c.json({ items: rows, limit: q.limit, offset: q.offset });
});

entriesRoute.get("/:id", async (c) => {
  const entryId = c.req.param("id");
  const db = drizzle(c.get("tenantDb"));
  const [entry] = await db.select().from(journalEntries).where(eq(journalEntries.id, entryId)).limit(1);
  if (!entry) return c.json({ code: "ENTRY_NOT_FOUND", message: "Journal entry not found." }, 404);
  const lines = await db.select().from(entryLines).where(eq(entryLines.entryId, entryId)).orderBy(asc(entryLines.lineOrder));
  return c.json({
    ...entry,
    totalDebitCentimes: lines.reduce((s, l) => s + l.debitCentimes, 0),
    totalCreditCentimes: lines.reduce((s, l) => s + l.creditCentimes, 0),
    lines,
  });
});

/**
 * Create entry. Atomicity: header(draft) + lines + sequence claim (+ post flip)
 * in ONE db.batch(). D1/SQLite triggers are the final balance guard.
 * Piece number: if omitted, assigned from journals.nextPieceSeq with an
 * optimistic-concurrency UPDATE (WHERE next_piece_seq = expected) — a lost
 * race returns 409 PIECE_SEQUENCE_CONFLICT and the client retries.
 */
entriesRoute.post("/", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const parsed = createEntrySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const input = parsed.data;
  const userId = c.get("userId");
  const db = drizzle(c.get("tenantDb"));

  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, input.fiscalYearId)).limit(1);
  if (!fy || fy.status !== "open")
    return c.json({ code: "FISCAL_YEAR_CLOSED", message: "Fiscal year is missing or not open." }, 409);
  if (input.entryDate < fy.startDate || input.entryDate > fy.endDate)
    return c.json({ code: "DATE_OUT_OF_FISCAL_YEAR", message: "Entry date falls outside the fiscal year." }, 400);

  const [journal] = await db
    .select()
    .from(journals)
    .where(and(eq(journals.id, input.journalId), eq(journals.isActive, true)))
    .limit(1);
  if (!journal) return c.json({ code: "JOURNAL_NOT_FOUND", message: "Active journal not found." }, 404);

  const uniqueCodes = [...new Set(input.lines.map((l) => l.accountCode))];
  for (const code of uniqueCodes) {
    const [found] = await db
      .select({ code: accounts.code, allowDirectPosting: accounts.allowDirectPosting })
      .from(accounts)
      .where(eq(accounts.code, code))
      .limit(1);
    if (!found)
      return c.json({ code: "INVALID_ACCOUNT_OR_TIERS", message: `Account ${code} does not exist in CGNC plan.` }, 400);
    if (!found.allowDirectPosting)
      return c.json({ code: "ACCOUNT_NOT_POSTABLE", message: `Account ${code} is a summary account and cannot receive direct postings.` }, 400);
  }

  // Shared pure validator (same rules as web) — fast failure before any write.
  const check = validateEntry(input.lines);
  if (input.postImmediately && !check.ok) {
    return c.json(
      { code: "ENTRY_UNBALANCED", message: "Total debit centimes must equal total credit centimes before posting.", totalDebitCentimes: check.totalDebitCentimes, totalCreditCentimes: check.totalCreditCentimes, issues: check.ok ? [] : check.issues },
      400,
    );
  }

  const now = Date.now();
  const entryId = crypto.randomUUID();
  const autoNumber = !input.pieceNumber;
  const pieceNumber = input.pieceNumber ?? formatPieceNumber(journal.code, fy.code, journal.nextPieceSeq);
  const auditHash = input.postImmediately
    ? await computeAuditHash(JSON.stringify({ entryId, journalCode: journal.code, pieceNumber, entryDate: input.entryDate, lines: input.lines }))
    : null;

  try {
    const statements: unknown[] = [
      db.insert(journalEntries).values({
        id: entryId, fiscalYearId: input.fiscalYearId, journalId: input.journalId, pieceNumber,
        entryDate: input.entryDate, reference: input.reference ?? null,
        attachmentR2Key: input.attachmentR2Key ?? null, status: "draft",
        postedAt: null, postedByUserId: null, auditHash: null, createdAt: now,
      }),
      ...input.lines.map((line, index) =>
        db.insert(entryLines).values({
          id: crypto.randomUUID(), entryId, lineOrder: index + 1,
          accountCode: line.accountCode, tiersId: line.tiersId ?? null, label: line.label,
          debitCentimes: line.debitCentimes, creditCentimes: line.creditCentimes,
          lettrageCode: null, vatCode: line.vatCode ?? null, dueDate: line.dueDate ?? null,
        }),
      ),
    ];
    if (autoNumber) {
      statements.push(
        db.update(journals)
          .set({ nextPieceSeq: sql`${journals.nextPieceSeq} + 1` })
          .where(and(eq(journals.id, journal.id), eq(journals.nextPieceSeq, journal.nextPieceSeq))),
      );
    }
    if (input.postImmediately) {
      statements.push(
        db.update(journalEntries)
          .set({ status: "posted", postedAt: now, postedByUserId: userId, auditHash })
          .where(eq(journalEntries.id, entryId)),
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const results = await (db as any).batch(statements);
    if (autoNumber) {
      const seqResult = results?.[1 + input.lines.length] as { meta?: { changes?: number } } | undefined;
      if ((seqResult?.meta?.changes ?? 0) === 0) {
        return c.json({ code: "PIECE_SEQUENCE_CONFLICT", message: "Another entry claimed the next pieceNumber; retry the request." }, 409);
      }
    }
    return c.json(
      { id: entryId, pieceNumber, status: input.postImmediately ? "posted" : "draft", totalDebitCentimes: check.totalDebitCentimes, totalCreditCentimes: check.totalCreditCentimes, auditHash },
      201,
    );
  } catch (err) {
    const mapped = mapSqliteError(err);
    return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
  }
});

entriesRoute.post("/:id/post", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const entryId = c.req.param("id");
  const userId = c.get("userId");
  const db = drizzle(c.get("tenantDb"));
  const [entry] = await db.select().from(journalEntries).where(eq(journalEntries.id, entryId)).limit(1);
  if (!entry) return c.json({ code: "ENTRY_NOT_FOUND", message: "Journal entry not found." }, 404);
  if (entry.status === "posted") return c.json({ code: "ALREADY_POSTED", message: "This journal entry is already posted." }, 409);

  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, entry.fiscalYearId)).limit(1);
  if (!fy || fy.status !== "open") return c.json({ code: "FISCAL_YEAR_CLOSED", message: "Fiscal year is not open." }, 409);

  const lines = await db.select().from(entryLines).where(eq(entryLines.entryId, entryId)).orderBy(asc(entryLines.lineOrder));
  const now = Date.now();
  const auditHash = await computeAuditHash(JSON.stringify({ entryId, pieceNumber: entry.pieceNumber, entryDate: entry.entryDate, lines }));
  try {
    await db.update(journalEntries)
      .set({ status: "posted", postedAt: now, postedByUserId: userId, auditHash })
      .where(and(eq(journalEntries.id, entryId), eq(journalEntries.status, "draft")));
    return c.json({ id: entryId, pieceNumber: entry.pieceNumber, status: "posted", postedAt: now, auditHash });
  } catch (err) {
    const mapped = mapSqliteError(err);
    return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
  }
});

/** Reversal (contrepassation): posted entries are immutable — never edit them, reverse them. */
entriesRoute.post("/:id/reverse", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const originalId = c.req.param("id");
  const parsed = reverseEntrySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const userId = c.get("userId");
  const db = drizzle(c.get("tenantDb"));

  // A retry (including one racing the first request) returns the same reversal.
  const [existingReversal] = await db.select().from(journalEntries)
    .where(eq(journalEntries.reversesEntryId, originalId)).limit(1);
  if (existingReversal) return c.json({
    id: existingReversal.id,
    pieceNumber: existingReversal.pieceNumber,
    reversedEntryId: originalId,
    status: existingReversal.status,
    duplicate: true,
    auditHash: existingReversal.auditHash,
  }, 200);

  const [original] = await db.select().from(journalEntries).where(eq(journalEntries.id, originalId)).limit(1);
  if (!original || original.status !== "posted")
    return c.json({ code: "ENTRY_NOT_REVERSIBLE", message: "Only posted entries can be reversed." }, 409);

  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, original.fiscalYearId)).limit(1);
  const [journal] = await db.select().from(journals).where(eq(journals.id, original.journalId)).limit(1);
  if (!fy || fy.status !== "open" || !journal)
    return c.json({ code: "FISCAL_YEAR_CLOSED", message: "Cannot reverse entry into a closed fiscal year." }, 409);

  const originalLines = await db.select().from(entryLines).where(eq(entryLines.entryId, originalId)).orderBy(asc(entryLines.lineOrder));
  const reversalId = crypto.randomUUID();
  const pieceNumber = formatPieceNumber(journal.code, fy.code, journal.nextPieceSeq);
  const entryDate = parsed.data.entryDate ?? original.entryDate;
  const now = Date.now();
  const reversedLines = originalLines.map((l, idx) => ({
    id: crypto.randomUUID(), entryId: reversalId, lineOrder: idx + 1,
    accountCode: l.accountCode, tiersId: l.tiersId,
    label: `${parsed.data.labelPrefix} ${original.pieceNumber} - ${l.label}`.slice(0, 240),
    debitCentimes: l.creditCentimes, creditCentimes: l.debitCentimes,
    lettrageCode: null, vatCode: l.vatCode, dueDate: l.dueDate,
  }));
  const auditHash = await computeAuditHash(JSON.stringify({ reversalId, reverses: original.pieceNumber, reason: parsed.data.reason, pieceNumber, entryDate, reversedLines }));

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (db as any).batch([
      db.insert(journalEntries).values({
        id: reversalId, fiscalYearId: original.fiscalYearId, journalId: original.journalId, pieceNumber,
        entryDate, reference: `REV:${original.pieceNumber} | ${parsed.data.reason}`.slice(0, 80), attachmentR2Key: null,
        reversesEntryId: originalId,
        status: "draft", postedAt: null, postedByUserId: null, auditHash: null, createdAt: now,
      }),
      ...reversedLines.map((line) => db.insert(entryLines).values(line)),
      db.update(journals)
        .set({ nextPieceSeq: sql`${journals.nextPieceSeq} + 1` })
        .where(and(eq(journals.id, journal.id), eq(journals.nextPieceSeq, journal.nextPieceSeq))),
      db.update(journalEntries)
        .set({ status: "posted", postedAt: now, postedByUserId: userId, auditHash })
        .where(eq(journalEntries.id, reversalId)),
    ]);
    return c.json({ id: reversalId, pieceNumber, reversedEntryId: originalId, status: "posted", duplicate: false, auditHash }, 201);
  } catch (err) {
    // The unique DB index is the concurrency arbiter. If another request won,
    // return its durable result rather than creating or reporting a second one.
    const [winner] = await db.select().from(journalEntries)
      .where(eq(journalEntries.reversesEntryId, originalId)).limit(1);
    if (winner) return c.json({
      id: winner.id, pieceNumber: winner.pieceNumber, reversedEntryId: originalId,
      status: winner.status, duplicate: true, auditHash: winner.auditHash,
    }, 200);
    const mapped = mapSqliteError(err);
    return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
  }
});

entriesRoute.delete("/:id", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const entryId = c.req.param("id");
  const db = drizzle(c.get("tenantDb"));
  const [entry] = await db.select().from(journalEntries).where(eq(journalEntries.id, entryId)).limit(1);
  if (!entry) return c.json({ code: "ENTRY_NOT_FOUND", message: "Journal entry not found." }, 404);
  if (entry.status === "posted")
    return c.json({ code: "POSTED_ENTRY_IMMUTABLE", message: "Posted entries cannot be deleted; record a reversal instead." }, 409);
  try {
    await db.delete(journalEntries).where(and(eq(journalEntries.id, entryId), eq(journalEntries.status, "draft")));
    return c.json({ id: entryId, deleted: true });
  } catch (err) {
    const mapped = mapSqliteError(err);
    return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
  }
});
