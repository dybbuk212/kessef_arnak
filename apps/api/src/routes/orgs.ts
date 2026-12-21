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
  const body = await c.req.json().catch(() => ({}));
  const slug = String(body.slug ?? "").trim().toLowerCase();
  const legalName = String(body.legalName ?? "").trim();
  const ice = String(body.ice ?? "").replace(/[^\d]/g, "");
  const identifiantFiscal = String(body.identifiantFiscal ?? "").replace(/[^\d]/g, "");
  const d1BindingName = String(body.d1BindingName ?? "").trim();
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug) || !legalName || !isValidIce(ice) || !isValidIf(identifiantFiscal) || !/^TENANT_DB_[A-Z0-9_]+$/.test(d1BindingName))
    return c.json({ code: "VALIDATION_ERROR", message: "slug, legalName, ICE (15 chiffres), IF (7-8 chiffres) et d1BindingName (TENANT_DB_...) requis valides." }, 400);

  const db = drizzle(c.env.CONTROL_DB);
  const [dup] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
  if (dup) return c.json({ code: "SLUG_TAKEN", message: "Ce slug est déjà utilisé." }, 409);

  const orgId = crypto.randomUUID();
  const now = Date.now();
  await db.insert(organizations).values({
    id: orgId, slug, legalName,
    legalForm: body.legalForm ?? "SARL_AU", ice, identifiantFiscal,
    rcNumber: body.rcNumber ?? null, rcCity: body.rcCity ?? null,
    taxeProfessionnelle: body.taxeProfessionnelle ?? null, cnssNumber: body.cnssNumber ?? null,
    d1DatabaseId: String(body.d1DatabaseId ?? `pending-${slug}`), d1BindingName,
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
