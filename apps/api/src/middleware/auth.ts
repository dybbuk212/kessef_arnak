import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { sessions } from "@kessef/db/control";
import { sha256Hex, type AppEnv } from "../env";

export const orgIdHeaderSchema = z
  .string()
  .trim()
  .min(3)
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid organization ID format.");

/** Session auth: HttpOnly cookie (or Bearer for tests/tools), SHA-256 hashed at rest. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const cookieName = c.env.SESSION_COOKIE_NAME || "kessef_session";
  const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const rawToken = getCookie(c, cookieName) ?? bearer;

  if (!rawToken) {
    return c.json({ code: "UNAUTHORIZED", message: "Authentication required." }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const controlDb = drizzle(c.env.CONTROL_DB);
  const now = Date.now();

  const [session] = await controlDb
    .select({ id: sessions.id, userId: sessions.userId, activeOrgId: sessions.activeOrgId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!session) {
    return c.json({ code: "SESSION_EXPIRED", message: "Session is invalid or expired." }, 401);
  }

  // Accept canonical X-Kessef-Org-Id or legacy X-Org-Id header (never query params).
  const rawHeaderOrg = c.req.header("x-kessef-org-id") ?? c.req.header("x-org-id");
  let headerOrgId: string | null = null;
  if (rawHeaderOrg !== undefined && rawHeaderOrg.trim() !== "") {
    const parsed = orgIdHeaderSchema.safeParse(rawHeaderOrg);
    if (!parsed.success) {
      return c.json(
        { code: "INVALID_ORG_ID", message: "Invalid X-Kessef-Org-Id header format." },
        400,
      );
    }
    headerOrgId = parsed.data;
  }

  c.set("sessionId", session.id);
  c.set("userId", session.userId);
  c.set("activeOrgId", headerOrgId ?? session.activeOrgId);
  c.set("orgRole", null);
  await next();
});

/** Role guard: viewer is read-only; posting requires accountant/fiduciaire/owner. */
export function requireRole(...roles: Array<"owner" | "accountant" | "fiduciaire">) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const role = c.get("orgRole");
    if (!role || role === "viewer" || !roles.includes(role as never)) {
      return c.json({ code: "FORBIDDEN_ROLE", message: `Role "${role ?? "none"}" cannot perform this action.` }, 403);
    }
    await next();
  });
}
