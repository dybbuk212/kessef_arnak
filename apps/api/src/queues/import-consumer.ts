import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { importJobs, organizations } from "@kessef/db/control";
import { entryLines, fiscalYears, journalEntries, journals } from "@kessef/db/tenant";
import { parseImportCsv, type ImportGroup } from "@kessef/import-engine";
import { formatPieceNumber } from "@kessef/ledger-engine";
import { isD1Binding, type AppEnv } from "../env";

export type ImportQueueMessage = {
  jobId: string;
  orgId: string;
  r2ObjectKey: string;
  fiscalYear: number;
  defaultJournalCode?: string;
};

async function auditHash(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Bulk import consumer (kessef-import-jobs queue):
 * R2 CSV -> parse/group/validate (packages/import-engine) -> one DRAFT entry
 * per group in the tenant D1 (single batch per entry, piece numbers claimed
 * sequentially) -> JSON report back to R2 + counters on import_jobs.
 * Unbalanced groups are still created as drafts (accountant fixes them in
 * the grid); nothing is ever posted by the importer.
 */
export async function handleImportQueue(
  batch: MessageBatch<ImportQueueMessage>,
  env: AppEnv["Bindings"],
): Promise<void> {
  const controlDb = drizzle(env.CONTROL_DB);

  for (const message of batch.messages) {
    const { jobId, orgId, r2ObjectKey, fiscalYear, defaultJournalCode } = message.body;
    try {
      await controlDb.update(importJobs).set({ status: "processing", errorMessage: null }).where(eq(importJobs.id, jobId));

      const [org] = await controlDb
        .select({ d1BindingName: organizations.d1BindingName })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);
      if (!org) throw new Error(`Organization "${orgId}" not found.`);
      const binding = env[org.d1BindingName];
      if (!isD1Binding(binding)) throw new Error(`D1 binding "${org.d1BindingName}" is missing.`);
      const tenantDb = drizzle(binding);

      const object = await env.FILES_BUCKET.get(r2ObjectKey);
      if (!object) throw new Error(`Import file missing in R2: ${r2ObjectKey}`);
      const csvText = await object.text();

      const parsed = parseImportCsv(csvText, { fiscalYear, defaultJournalCode });
      if (parsed.fatalErrors.length > 0) throw new Error(parsed.fatalErrors.join(" "));

      const [fy] = await tenantDb.select().from(fiscalYears).where(eq(fiscalYears.code, String(fiscalYear))).limit(1);
      if (!fy || fy.status !== "open") throw new Error(`Fiscal year ${fiscalYear} is missing or not open.`);

      const seqByJournal = new Map<string, number>();
      const journalByCode = new Map<string, { id: string; code: string; nextPieceSeq: number }>();
      async function journalFor(code: string) {
        const cached = journalByCode.get(code);
        if (cached) return cached;
        const [row] = await tenantDb.select().from(journals).where(eq(journals.code, code)).limit(1);
        if (!row) throw new Error(`Journal "${code}" not found (seed AC/VT/BQ/CA/OD/AN first).`);
        journalByCode.set(code, row as never);
        seqByJournal.set(code, (row as { nextPieceSeq: number }).nextPieceSeq);
        return row as { id: string; code: string; nextPieceSeq: number };
      }

      const created: Array<{ pieceNumber: string; journalCode: string; entryDate: string; balanced: boolean }> = [];
      const groupErrors: Array<{ key: string; message: string }> = [];

      for (const group of parsed.groups) {
        try {
          const journal = await journalFor(group.journalCode);
          const seq = seqByJournal.get(group.journalCode)!;
          const pieceNumber = group.pieceNumber ?? formatPieceNumber(journal.code, String(fiscalYear), seq);
          const entryId = crypto.randomUUID();
          const now = Date.now();
          const hash = await auditHash(JSON.stringify({ entryId, pieceNumber, entryDate: group.entryDate, lines: group.lines, importJobId: jobId }));

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (tenantDb as any).batch([
            tenantDb.insert(journalEntries).values({
              id: entryId, fiscalYearId: fy.id, journalId: journal.id, pieceNumber,
              entryDate: group.entryDate, reference: group.reference ?? `IMP:${jobId}`, attachmentR2Key: r2ObjectKey,
              status: "draft", postedAt: null, postedByUserId: null, auditHash: hash, createdAt: now,
            }),
            ...group.lines.map((line, i) =>
              tenantDb.insert(entryLines).values({
                id: crypto.randomUUID(), entryId, lineOrder: i + 1,
                accountCode: line.accountCode, tiersId: null, label: line.label,
                debitCentimes: line.debitCentimes, creditCentimes: line.creditCentimes,
                lettrageCode: null, vatCode: null, dueDate: null,
              })),
          ]);
          if (!group.pieceNumber) seqByJournal.set(group.journalCode, seq + 1);
          created.push({ pieceNumber, journalCode: group.journalCode, entryDate: group.entryDate, balanced: group.isBalanced });
        } catch (err) {
          groupErrors.push({ key: (group as ImportGroup).key, message: err instanceof Error ? err.message.slice(0, 300) : String(err) });
        }
      }

      const errorCount = parsed.rowErrors.length + groupErrors.length + parsed.groups.filter((g) => !g.isBalanced).length;
      const report = {
        jobId, orgId, fiscalYear, createdAt: new Date().toISOString(),
        summary: parsed.summary, createdGroupCount: created.length, errorCount,
        created, rowErrors: parsed.rowErrors, groupErrors,
        unbalancedGroups: parsed.groups.filter((g) => !g.isBalanced).map((g) => ({ key: g.key, errors: g.errors })),
      };
      await env.FILES_BUCKET.put(`imports/${orgId}/${jobId}-report.json`, JSON.stringify(report, null, 2), {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      });

      await controlDb.update(importJobs).set({
        status: "done",
        rowCount: parsed.summary.rowCount,
        groupCount: parsed.summary.groupCount,
        createdGroupCount: created.length,
        errorCount,
        errorMessage: null,
      }).where(eq(importJobs.id, jobId));

      message.ack();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message.slice(0, 500) : String(err);
      try {
        await controlDb.update(importJobs).set({ status: "failed", errorMessage }).where(eq(importJobs.id, jobId));
      } catch { /* retry will surface it */ }
      message.retry();
    }
  }
}
