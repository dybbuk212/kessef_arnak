import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { memberships, organizations } from "@kessef/db/control";
import { isValidIce, isValidIf } from "@kessef/ma-cgnc";
import type { AppEnv } from "../env";
import { requireAuth } from "../middleware/auth";
import { invalidateTenantRoute } from "../middleware/tenant-router";

export const orgsRoute = new Hono<AppEnv>();

orgsRoute.get("/", requireAuth, async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const rows = await db
    .select({ org: organizations, role: memberships.role })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.orgId, organizations.id))
    .where(eq(memberships.userId, c.get("userId")));
  return c.json({ items: rows.map((r) => ({ role: r.role, organization: r.org })) });
});

/**
 * Create organization shell in CONTROL_DB. The tenant D1 database itself is
 * provisioned out-of-band by scripts/provision-tenant-d1.ts (wrangler d1 create
 * + migrations + CGNC seed), which prints the binding to add in wrangler.toml.
 */
orgsRoute.post("/", requireAuth, async (c) => {
  if (c.env.ALLOW_ORG_CREATION !== "true")
    return c.json({ code: "ORG_CREATION_CLOSED", message: "Company onboarding is closed until a dedicated tenant database is provisioned." }, 403);
  const tenantDatabaseId = c.env.TENANT_DB_001_ID?.trim();
  if (!tenantDatabaseId || !c.env.TENANT_DB_001)
    return c.json({ code: "TENANT_DATABASE_UNAVAILABLE", message: "The server has no provisioned tenant database." }, 503);
  const body = await c.req.json().catch(() => ({}));
  const slug = String(body.slug ?? "").trim().toLowerCase();
  const legalName = String(body.legalName ?? "").trim();
  const ice = String(body.ice ?? "").replace(/[^\d]/g, "");
  const identifiantFiscal = String(body.identifiantFiscal ?? "").replace(/[^\d]/g, "");
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug) || !legalName || !isValidIce(ice) || !isValidIf(identifiantFiscal))
    return c.json({ code: "VALIDATION_ERROR", message: "slug, legalName, ICE (15 chiffres) et IF (7-8 chiffres) requis valides." }, 400);

  const db = drizzle(c.env.CONTROL_DB);
  const [dup] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
  if (dup) return c.json({ code: "SLUG_TAKEN", message: "Ce slug est déjà utilisé." }, 409);

  // This build has no tenant D1 registry/provisioning API yet. Never let a
  // client select a binding or silently route a second company to shared data.
  const d1BindingName = "TENANT_DB_001";
  const [assigned] = await db.select({ id: organizations.id }).from(organizations)
    .where(eq(organizations.d1DatabaseId, tenantDatabaseId)).limit(1);
  if (assigned) return c.json({ code: "TENANT_DATABASE_UNAVAILABLE", message: "No unassigned tenant database is provisioned." }, 503);

  const orgId = crypto.randomUUID();
  const now = Date.now();
  await db.insert(organizations).values({
    id: orgId, slug, legalName,
    legalForm: body.legalForm ?? "SARL_AU", ice, identifiantFiscal,
    rcNumber: body.rcNumber ?? null, rcCity: body.rcCity ?? null,
    taxeProfessionnelle: body.taxeProfessionnelle ?? null, cnssNumber: body.cnssNumber ?? null,
    d1DatabaseId: tenantDatabaseId, d1BindingName,
    plan: body.plan ?? "starter", status: "active", createdAt: now,
  });
  await db.insert(memberships).values({ id: crypto.randomUUID(), userId: c.get("userId"), orgId, role: "owner", createdAt: now });
  return c.json({ id: orgId, slug, legalName, d1BindingName }, 201);
});

orgsRoute.patch("/:id/status", requireAuth, async (c) => {
  const orgId = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const status = String(body.status ?? "");
  if (!["active", "suspended", "archived"].includes(status))
    return c.json({ code: "VALIDATION_ERROR", message: "status must be active|suspended|archived." }, 400);
  const db = drizzle(c.env.CONTROL_DB);
  const [membership] = await db.select().from(memberships)
    .where(and(eq(memberships.userId, c.get("userId")), eq(memberships.orgId, orgId), eq(memberships.role, "owner"))).limit(1);
  if (!membership) return c.json({ code: "FORBIDDEN_ROLE", message: "Only the owner can change organization status." }, 403);
  await db.update(organizations).set({ status: status as "active" | "suspended" | "archived" }).where(eq(organizations.id, orgId));
  await invalidateTenantRoute(c.env, c.get("userId"), orgId);
  return c.json({ id: orgId, status });
});
