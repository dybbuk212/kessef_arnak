import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { fiscalYears, journals } from "@kessef/db/tenant";
import type { AppEnv } from "../env";

export const journalsRoute = new Hono<AppEnv>();

journalsRoute.get("/", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const rows = await db.select().from(journals).orderBy(asc(journals.code));
  return c.json({ items: rows });
});

journalsRoute.get("/fiscal-years", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const rows = await db.select().from(fiscalYears).orderBy(asc(fiscalYears.code));
  return c.json({ items: rows });
});

journalsRoute.post("/fiscal-years", async (c) => {
  if (c.get("orgRole") === "viewer") return c.json({ code: "FORBIDDEN_ROLE", message: "Viewers are read-only." }, 403);
  const body = await c.req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim();
  if (!/^\d{4}$/.test(code)) return c.json({ code: "VALIDATION_ERROR", message: "code must be a 4-digit year, e.g. 2026." }, 400);
  const db = drizzle(c.get("tenantDb"));
  const id = `fy_${code}`;
  await db.insert(fiscalYears).values({
    id, code, startDate: `${code}-01-01`, endDate: `${code}-12-31`, status: "open", closedAt: null,
  }).onConflictDoNothing();
  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, id)).limit(1);
  return c.json(fy, 201);
});
