import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ediJobs } from "@kessef/db/control";
import type { AppEnv } from "../env";
import { requireRole } from "../middleware/auth";
import type { EdiQueueMessage } from "../queues/edi-consumer";

export const ediRoute = new Hono<AppEnv>();

async function enqueue(c: any, kind: "SIMPL_IS" | "SIMPL_TVA") {
  const body = await c.req.json().catch(() => ({}));
  const periodCode = String(body.periodCode ?? "").trim();
  if (!/^\d{4}(-\d{2}|-Q[1-4])?$/.test(periodCode))
    return c.json({ code: "VALIDATION_ERROR", message: "periodCode must be YYYY, YYYY-MM or YYYY-Qn." }, 400);
  const orgId = c.get("activeOrgId");
  const db = drizzle(c.env.CONTROL_DB);
  const jobId = crypto.randomUUID();
  await db.insert(ediJobs).values({
    id: jobId, orgId, kind, periodCode, status: "queued", r2ObjectKey: null, errorMessage: null, createdAt: Date.now(),
  });
  const message: EdiQueueMessage = { jobId, orgId, kind, periodCode };
  await c.env.EDI_QUEUE.send(message);
  return c.json({ jobId, kind, periodCode, status: "queued" }, 202);
}

ediRoute.post("/simpl-is", requireRole("owner", "accountant", "fiduciaire"), (c) => enqueue(c, "SIMPL_IS"));
ediRoute.post("/simpl-tva", requireRole("owner", "accountant", "fiduciaire"), (c) => enqueue(c, "SIMPL_TVA"));

ediRoute.get("/jobs", async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const rows = await db.select().from(ediJobs)
    .where(eq(ediJobs.orgId, c.get("activeOrgId")!))
    .orderBy(desc(ediJobs.createdAt)).limit(50);
  return c.json({ items: rows });
});

ediRoute.get("/jobs/:id/download", async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const [job] = await db.select().from(ediJobs)
    .where(and(eq(ediJobs.id, c.req.param("id")), eq(ediJobs.orgId, c.get("activeOrgId")!))).limit(1);
  if (!job) return c.json({ code: "JOB_NOT_FOUND", message: "Job not found." }, 404);
  if (job.status !== "done" || !job.r2ObjectKey)
    return c.json({ code: "JOB_NOT_READY", message: `Job is ${job.status}.`, status: job.status, errorMessage: job.errorMessage }, 409);
  const object = await c.env.FILES_BUCKET.get(job.r2ObjectKey);
  if (!object) return c.json({ code: "OBJECT_NOT_FOUND", message: "Generated file missing in R2." }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${job.kind}-${job.periodCode}.xml"`,
    },
  });
});
