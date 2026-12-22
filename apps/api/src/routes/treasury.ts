import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { bankAccounts, bankStatementLines, entryLines, journalEntries } from "@kessef/db/tenant";
import { summarizeReconciliation, type BankLineInput } from "@kessef/reconciliation";
import type { AppEnv } from "../env";

export const treasuryRoute = new Hono<AppEnv>();

/** Active bank accounts enriched with live posted GL balances (debit − credit). */
treasuryRoute.get("/accounts", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const accounts = await db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.isActive, true));

  const postedLines = await db
    .select({
      accountCode: entryLines.accountCode,
      debitCentimes: entryLines.debitCentimes,
      creditCentimes: entryLines.creditCentimes,
    })
    .from(entryLines)
    .innerJoin(journalEntries, eq(entryLines.entryId, journalEntries.id))
    .where(eq(journalEntries.status, "posted"));

  const balByGl = new Map<string, number>();
  for (const l of postedLines) {
    balByGl.set(l.accountCode, (balByGl.get(l.accountCode) ?? 0) + l.debitCentimes - l.creditCentimes);
  }

  const items = accounts.map((acc) => ({
    ...acc,
    currentBalanceCentimes: balByGl.get(acc.glAccountCode) ?? 0,
  }));
  const totalBalanceCentimes = items.reduce((sum, a) => sum + a.currentBalanceCentimes, 0);

  return c.json({ items, totalBalanceCentimes });
});

treasuryRoute.get("/transactions", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const bankAccountId = c.req.query("bankAccountId") ?? c.req.query("bank_account_id");
  const rawLimit = Number(c.req.query("limit") || 100);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500) : 100;

  const rows = bankAccountId
    ? await db
        .select()
        .from(bankStatementLines)
        .where(eq(bankStatementLines.bankAccountId, bankAccountId))
        .orderBy(desc(bankStatementLines.valueDate))
        .limit(limit)
    : await db
        .select()
        .from(bankStatementLines)
        .orderBy(desc(bankStatementLines.valueDate))
        .limit(limit);

  return c.json({ items: rows });
});

treasuryRoute.get("/reconciliation", async (c) => {
  const bankAccountId = c.req.query("bankAccountId") ?? c.req.query("bank_account_id");
  const db = drizzle(c.get("tenantDb"));
  const rows = bankAccountId
    ? await db
        .select()
        .from(bankStatementLines)
        .where(and(eq(bankStatementLines.bankAccountId, bankAccountId)))
    : await db.select().from(bankStatementLines);

  const summary = summarizeReconciliation(rows as BankLineInput[]);
  return c.json({
    bankAccountId: bankAccountId ?? null,
    matchedCount: summary.matchedCount,
    unmatchedCount: summary.unmatchedCount,
    matchedPercent: summary.matchedPercent,
    unmatchedAmountCentimes: summary.unmatchedAmountCentimes,
    total: summary.bankLineCount,
  });
});
