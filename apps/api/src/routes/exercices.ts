import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { fiscalYears } from "@kessef/db/tenant";
import type { AppEnv } from "../env";
import { requireRole } from "../middleware/auth";
import { computeClosingReportForPeriod } from "./reports";

export const exercicesRoute = new Hono<AppEnv>();
const writeGuard = requireRole("owner", "accountant", "fiduciaire");

exercicesRoute.get("/", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const rows = await db.select().from(fiscalYears).orderBy(desc(fiscalYears.startDate));
  return c.json({ items: rows });
});

exercicesRoute.get("/:id/validation-report", async (c) => {
  const id = c.req.param("id");
  const db = drizzle(c.get("tenantDb"));
  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, id)).limit(1);
  if (!fy) {
    return c.json({ code: "NOT_FOUND", message: "Exercice fiscal introuvable." }, 404);
  }
  const { checks, gate } = await computeClosingReportForPeriod(c, fy.endDate, fy.id);
  const passed = checks.filter((chk) => chk.ok).length;
  return c.json({
    exerciceId: fy.id,
    code: fy.code,
    status: fy.status,
    endDate: fy.endDate,
    checks,
    passed,
    failed: gate.blocking.length,
    total: checks.length,
    readyToClose: gate.canClose,
    blocking: gate.blocking,
  });
});

exercicesRoute.post("/:id/close", writeGuard, async (c) => {
  const id = c.req.param("id");
  const db = drizzle(c.get("tenantDb"));
  const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, id)).limit(1);
  if (!fy) {
    return c.json({ code: "NOT_FOUND", message: "Exercice fiscal introuvable." }, 404);
  }
  if (fy.status === "closed") {
    return c.json({ code: "ALREADY_CLOSED", message: "Exercice déjà clôturé." }, 409);
  }
  const { checks, gate } = await computeClosingReportForPeriod(c, fy.endDate, fy.id);
  if (!gate.canClose) {
    return c.json(
      {
        code: "CLOSING_BLOCKED",
        message: `Clôture bloquée : ${gate.blocking.length} règle(s) non conforme(s).`,
        checks,
        failures: gate.blocking,
        blocking: gate.blocking,
      },
      422,
    );
  }
  const closedAt = Date.now();
  await db.update(fiscalYears).set({ status: "closed", closedAt }).where(eq(fiscalYears.id, fy.id));
  return c.json({
    ok: true,
    fiscalYearId: fy.id,
    code: fy.code,
    closedAt,
    message: "Exercice clôturé avec succès.",
    checksPassed: checks.length,
  });
});
