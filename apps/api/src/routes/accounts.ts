import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { accounts } from "@kessef/db/tenant";
import type { AppEnv } from "../env";

export const accountsRoute = new Hono<AppEnv>();

accountsRoute.get("/", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const cls = c.req.query("class");
  const rows = cls
    ? await db.select().from(accounts).where(eq(accounts.cgncClass, Number(cls))).orderBy(asc(accounts.code))
    : await db.select().from(accounts).orderBy(asc(accounts.code));
  return c.json({ items: rows });
});

accountsRoute.get("/:code", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const [row] = await db.select().from(accounts).where(eq(accounts.code, c.req.param("code"))).limit(1);
  if (!row) return c.json({ code: "ACCOUNT_NOT_FOUND", message: "Account not found." }, 404);
  return c.json(row);
});
