import { Hono } from "hono";
import { setCookie, deleteCookie } from "hono/cookie";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { scrypt } from "@noble/hashes/scrypt";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { memberships, organizations, sessions, users } from "@kessef/db/control";
import { sha256Hex, type AppEnv } from "../env";
import { requireAuth } from "../middleware/auth";
import { rateLimit } from "../middleware/rate-limit";

export const authRoute = new Hono<AppEnv>();
const authGuard = rateLimit({ limit: 10, windowMs: 60_000, keyPrefix: "auth" });
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = scrypt(password, salt, { N: 16384, r: 8, p: 1, dkLen: 32 });
  return `scrypt:${bytesToHex(salt)}:${bytesToHex(hash)}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const hash = scrypt(password, hexToBytes(saltHex), { N: 16384, r: 8, p: 1, dkLen: 32 });
  return bytesToHex(hash) === hashHex;
}

async function issueSession(c: any, userId: string) {
  const db = drizzle(c.env.CONTROL_DB);
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  // Pre-select the user's first active organization so cookie-only requests work immediately.
  let defaultOrgId: string | null = null;
  try {
    const [firstOrg] = await db
      .select({ orgId: memberships.orgId })
      .from(memberships)
      .innerJoin(organizations, eq(memberships.orgId, organizations.id))
      .where(and(eq(memberships.userId, userId), eq(organizations.status, "active")))
      .limit(1);
    defaultOrgId = firstOrg?.orgId ?? null;
  } catch {
    defaultOrgId = null;
  }
  await db.insert(sessions).values({
    id: crypto.randomUUID(), userId, activeOrgId: defaultOrgId,
    tokenHash: await sha256Hex(token), expiresAt: now + SESSION_TTL_MS, createdAt: now,
  });
  const cookieName = c.env.SESSION_COOKIE_NAME || "kessef_session";
  // Secure everywhere except plain-http localhost development. SameSite=Lax
  // is correct here: nexoria.my -> api.nexoria.my is same-site (subdomain),
  // so the cookie flows with credentials:'include' fetches. COOKIE_DOMAIN
  // (e.g. ".nexoria.my") is only needed for SSR on the apex domain.
  let isLocalHttp = false;
  try {
    const u = new URL(c.req.url);
    isLocalHttp = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  } catch { /* keep Secure */ }
  const cookieDomain: string | undefined = c.env.COOKIE_DOMAIN || undefined;
  setCookie(c, cookieName, token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_TTL_MS / 1000,
    secure: !isLocalHttp,
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  });
  return token;
}

authRoute.post("/register", authGuard, async (c) => {
  if (c.env.ALLOW_REGISTRATION !== "true")
    return c.json({ code: "REGISTRATION_CLOSED", message: "Public registration is currently closed." }, 403);
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const fullName = String(body.fullName ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10 || !fullName)
    return c.json({ code: "VALIDATION_ERROR", message: "Email valide, mot de passe ≥ 10 caractères et nom requis." }, 400);
  const db = drizzle(c.env.CONTROL_DB);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) return c.json({ code: "EMAIL_TAKEN", message: "Un compte existe déjà avec cet email." }, 409);
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, email, passwordHash: await hashPassword(password), fullName, locale: "fr", createdAt: Date.now() });
  const token = await issueSession(c, id);
  return c.json({ user: { id, email, fullName }, token }, 201);
});

authRoute.post("/login", authGuard, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const db = drizzle(c.env.CONTROL_DB);
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || !(await verifyPassword(password, user.passwordHash)))
    return c.json({ code: "INVALID_CREDENTIALS", message: "Email ou mot de passe incorrect." }, 401);
  const token = await issueSession(c, user.id);
  return c.json({ user: { id: user.id, email: user.email, fullName: user.fullName, locale: user.locale }, token });
});

authRoute.post("/logout", requireAuth, async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  await db.delete(sessions).where(eq(sessions.id, c.get("sessionId")));
  deleteCookie(c, c.env.SESSION_COOKIE_NAME || "kessef_session", { path: "/" });
  return c.json({ ok: true });
});

authRoute.get("/me", requireAuth, async (c) => {
  const db = drizzle(c.env.CONTROL_DB);
  const [user] = await db.select().from(users).where(eq(users.id, c.get("userId"))).limit(1);
  if (!user) return c.json({ code: "USER_NOT_FOUND", message: "User not found." }, 404);
  const orgs = await db
    .select({ org: organizations, role: memberships.role })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.orgId, organizations.id))
    .where(eq(memberships.userId, user.id));
  return c.json({
    user: { id: user.id, email: user.email, fullName: user.fullName, locale: user.locale },
    activeOrgId: c.get("activeOrgId"),
    memberships: orgs.map((m) => ({ role: m.role, organization: m.org })),
  });
});

authRoute.post("/switch-org", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const orgId = String(body.orgId ?? "");
  const db = drizzle(c.env.CONTROL_DB);
  const [membership] = await db.select().from(memberships)
    .where(eq(memberships.userId, c.get("userId"))).limit(50).then((rows) => rows.filter((r) => r.orgId === orgId));
  if (!membership) return c.json({ code: "ORG_ACCESS_DENIED", message: "You do not have access to this organization." }, 403);
  await db.update(sessions).set({ activeOrgId: orgId }).where(eq(sessions.id, c.get("sessionId")));
  return c.json({ activeOrgId: orgId, role: membership.role });
});
