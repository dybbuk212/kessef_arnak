import { and, eq, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ediJobs, organizations } from "@kessef/db/control";
import { entryLines, journalEntries } from "@kessef/db/tenant";
import { buildSimplIsXml, buildSimplTvaXml, resolvePeriodRange } from "@kessef/ma-edi";
import { isD1Binding, type AppEnv } from "../env";

export type EdiQueueMessage = {
  jobId: string;
  orgId: string;
  kind: "SIMPL_IS" | "SIMPL_TVA";
  periodCode: string; // "2026" for SIMPL_IS, "2026-12" / "2026-Q4" for SIMPL_TVA
};

/**
 * Async EDI pipeline: aggregate posted lines from the tenant D1 -> build XML
 * (packages/ma-edi, integer centimes only) -> store in R2 -> mark edi_jobs done.
 * Queue retries (max_retries in wrangler.toml) re-run failed messages; the DLQ
 * collects poison messages. Idempotent: R2 key contains the jobId.
 */
export async function handleEdiQueue(
  batch: MessageBatch<EdiQueueMessage>,
  env: AppEnv["Bindings"],
): Promise<void> {
  const controlDb = drizzle(env.CONTROL_DB);

  for (const message of batch.messages) {
    const { jobId, orgId, kind, periodCode } = message.body;
    try {
      await controlDb.update(ediJobs).set({ status: "processing", errorMessage: null }).where(eq(ediJobs.id, jobId));

      const [org] = await controlDb
        .select({
          ice: organizations.ice,
          identifiantFiscal: organizations.identifiantFiscal,
          legalName: organizations.legalName,
          d1BindingName: organizations.d1BindingName,
        })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);
      if (!org) throw new Error(`Organization "${orgId}" not found.`);

      const binding = env[org.d1BindingName];
      if (!isD1Binding(binding)) throw new Error(`D1 binding "${org.d1BindingName}" is missing.`);

      const period = resolvePeriodRange(periodCode);
      const tenantDb = drizzle(binding);
      const postedLines = await tenantDb
        .select({
          accountCode: entryLines.accountCode,
          label: entryLines.label,
          debitCentimes: entryLines.debitCentimes,
          creditCentimes: entryLines.creditCentimes,
          vatCode: entryLines.vatCode,
          entryDate: journalEntries.entryDate,
          pieceNumber: journalEntries.pieceNumber,
          reference: journalEntries.reference,
        })
        .from(entryLines)
        .innerJoin(journalEntries, eq(entryLines.entryId, journalEntries.id))
        .where(
          and(
            eq(journalEntries.status, "posted"),
            gte(journalEntries.entryDate, period.startDate),
            lte(journalEntries.entryDate, period.endDate),
          ),
        );

      const xml =
        kind === "SIMPL_IS"
          ? buildSimplIsXml({ ice: org.ice, identifiantFiscal: org.identifiantFiscal, legalName: org.legalName }, period, postedLines)
          : buildSimplTvaXml({ ice: org.ice, identifiantFiscal: org.identifiantFiscal, legalName: org.legalName }, period, postedLines);

      const r2ObjectKey = `edi/${orgId}/${kind.toLowerCase()}/${periodCode}-${jobId}.xml`;
      await env.FILES_BUCKET.put(r2ObjectKey, xml, {
        httpMetadata: { contentType: "application/xml; charset=utf-8" },
      });

      await controlDb.update(ediJobs).set({ status: "done", r2ObjectKey, errorMessage: null }).where(eq(ediJobs.id, jobId));
      message.ack();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message.slice(0, 500) : String(err);
      try {
        await controlDb.update(ediJobs).set({ status: "failed", errorMessage }).where(eq(ediJobs.id, jobId));
      } catch {
        /* control DB down — queue retry will surface it */
      }
      message.retry();
    }
  }
}
