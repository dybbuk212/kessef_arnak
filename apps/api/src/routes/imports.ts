import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { importJobs } from "@kessef/db/control";
import { zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";
import type { ImportQueueMessage } from "../queues/import-consumer";

export const importsRoute = new Hono<AppEnv>();

const createImportSchema = z.object({
  fiscalYear: z.number().int().min(2000).max(2100),
  defaultJournalCode: z.string().trim().min(1).max(8).optional(),
  filename: z.string().trim().max(200).optional(),
  // CSV text. The web app converts XLSX -> CSV in the browser (SheetJS) so the
  // uploaded payload is always plain text the Queue consumer can parse.
  csvText: z.string().min(10).max(5_000_000),
});

/**
 * Bulk Excel/CSV journal import.
 * Flow: CSV text -> R2 (imports/{orgId}/{jobId}.csv) -> IMPORT_QUEUE ->
 * consumer parses/groups/validates (packages/import-engine) and creates
 * DRAFT entries in the tenant D1. Nothing is posted automatically.
 */
importsRoute.post("/", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const parsed = createImportSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ code: "VALIDATION_ERROR", issues: zodIssues(parsed.error) }, 400);
  const orgId = c.get("activeOrgId")!;
  const jobId = crypto.randomUUID();
  const r2ObjectKey = `imports/${orgId}/${jobId}.csv`;

  await c.env.FILES_BUCKET.put(r2ObjectKey, parsed.data.csvText, {
    httpMetadata: { contentType: "text/csv; charset=utf-8" },
    customMetadata: { filename: parsed.data.filename ?? "import.csv" },
  });

  const db = drizzle(c.env.CONTROL_DB);
  await db.insert(importJobs).values({
    id: jobId, orgId, kind: "EXCEL_JOURNAL", fiscalYear: parsed.data.fiscalYear,
    defaultJournalCode: parsed.data.defaultJournalCode ?? null,
    r2ObjectKey, status: "queued",
    rowCount: null, groupCount: null, createdGroupCount: null, errorCount: null,
    errorMessage: null, createdAt: Date.now(),
  });

  const message: ImportQueueMessage = {
    jobId, orgId, r2ObjectKey,
    fiscalYear: parsed.data.fiscalYear,
    defaultJournalCode: parsed.data.defaultJournalCode,
  };
  await c.env.IMPORT_QUEUE.send(message);
  return c.json({ jobId, status: "queued", r2ObjectKey }, 202);
});

importsRoute.get("/", async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const rows = await db.select().from(importJobs)
    .where(eq(importJobs.orgId, c.get("activeOrgId")!))
    .orderBy(desc(importJobs.createdAt)).limit(50);
  return c.json({ items: rows });
});

importsRoute.get("/:id/report", async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const [job] = await db.select().from(importJobs)
    .where(and(eq(importJobs.id, c.req.param("id")), eq(importJobs.orgId, c.get("activeOrgId")!))).limit(1);
  if (!job) return c.json({ code: "JOB_NOT_FOUND", message: "Import job not found." }, 404);
  if (job.status !== "done") return c.json({ code: "JOB_NOT_READY", message: `Job is ${job.status}.`, status: job.status, errorMessage: job.errorMessage }, 409);
  const reportKey = `imports/${c.get("activeOrgId")}/${job.id}-report.json`;
  const object = await c.env.FILES_BUCKET.get(reportKey);
  if (!object) return c.json({ code: "REPORT_NOT_FOUND", message: "Import report missing in R2." }, 404);
  return new Response(object.body, { headers: { "Content-Type": "application/json; charset=utf-8" } });
});
