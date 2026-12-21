import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../src/env";
import { orgIdHeaderSchema, requireAuth } from "../src/middleware/auth";
import { resolveTenant } from "../src/middleware/tenant-router";
import { rateLimit } from "../src/middleware/rate-limit";
import { auditLog } from "../src/middleware/audit";
import { reportsRoute } from "../src/routes/reports";
import { createDefaultState, createMockD1 } from "./d1-mock";
import { sha256Hex } from "../src/env";

function makeControlAndTenantDb(opts: {
  sessionActiveOrgId: string | null;
  memberships: Array<{ user_id: string; org_id: string; role: string }>;
  tokenHash: string;
}) {
  const state = createDefaultState();
  const baseD1 = createMockD1(state);
  const sessions = [
    {
      id: "sess-1",
      user_id: "u-1",
      active_org_id: opts.sessionActiveOrgId,
      token_hash: opts.tokenHash,
      expires_at: Date.now() + 3600_000,
    },
  ];
  const orgRows = [
    { id: "org-1", d1_binding_name: "TENANT_DB_001", status: "active" },
  ];

  const controlDb: any = {
    prepare(sql: string) {
      const low = sql.toLowerCase();
      let bound: any[] = [];
      const stmt: any = {
        bind(...args: any[]) {
          bound = args;
          return stmt;
        },
        async raw() {
          if (low.includes('from "sessions"')) {
            const [hash, now] = bound;
            const hit = sessions.find((s) => s.token_hash === hash && s.expires_at > now);
            return hit ? [[hit.id, hit.user_id, hit.active_org_id]] : [];
          }
          if (low.includes('from "memberships"') && low.includes('inner join "organizations"')) {
            const userId = bound[0];
            // Single-org lookup (orgId provided) vs first active org fallback
            const matches = opts.memberships.filter((m) => m.user_id === userId);
            if (low.includes('"memberships"."org_id" = ?')) {
              const orgId = bound[1];
              const m = matches.find((x) => x.org_id === orgId);
              const o = orgRows.find((x) => x.id === orgId);
              return m && o ? [[o.d1_binding_name, o.status, m.role]] : [];
            }
            for (const m of matches) {
              const o = orgRows.find((x) => x.id === m.org_id && x.status === "active");
              if (o) return [[m.org_id, o.d1_binding_name, o.status, m.role]];
            }
            return [];
          }
          throw new Error(`Unexpected control SQL: ${sql}`);
        },
        async all() { return { success: true, results: [] }; },
        async first() { return null; },
        async run() { return { success: true, results: [] }; },
      };
      return stmt;
    },
  };

  return { controlDb: controlDb as D1Database, tenantDb: baseD1 };
}

describe("Security middleware, org header resolution & CSV export", () => {
  it("validates org ID header format strictly via Zod", () => {
    expect(orgIdHeaderSchema.safeParse("org-1").success).toBe(true);
    expect(orgIdHeaderSchema.safeParse("org_test_001").success).toBe(true);
    expect(orgIdHeaderSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success).toBe(true);
    expect(orgIdHeaderSchema.safeParse("ab").success).toBe(false);
    expect(orgIdHeaderSchema.safeParse("../admin").success).toBe(false);
    expect(orgIdHeaderSchema.safeParse("org id with spaces").success).toBe(false);
    expect(orgIdHeaderSchema.safeParse("org;DROP TABLE").success).toBe(false);
  });

  it("rejects malformed X-Kessef-Org-Id header with 400, accepts legacy X-Org-Id, and auto-selects first active org", async () => {
    const rawToken = "valid-test-token-123";
    const tokenHash = await sha256Hex(rawToken);
    const { controlDb, tenantDb } = makeControlAndTenantDb({
      sessionActiveOrgId: null,
      memberships: [{ user_id: "u-1", org_id: "org-1", role: "owner" }],
      tokenHash,
    });

    const app = new Hono<AppEnv>();
    app.use("/api/*", requireAuth, resolveTenant);
    app.get("/api/ping", (c) => c.json({ orgId: c.get("activeOrgId"), role: c.get("orgRole") }));

    const env = {
      CONTROL_DB: controlDb,
      TENANT_DB_001: tenantDb,
      SESSION_COOKIE_NAME: "kessef_session",
    } as unknown as AppEnv["Bindings"];

    // 1. Malformed header -> 400 INVALID_ORG_ID
    const badRes = await app.request(
      "/api/ping",
      { headers: { Authorization: `Bearer ${rawToken}`, "X-Kessef-Org-Id": "../bad!" } },
      env,
    );
    expect(badRes.status).toBe(400);
    expect(((await badRes.json()) as any).code).toBe("INVALID_ORG_ID");

    // 2. Legacy X-Org-Id header -> 200
    const legacyRes = await app.request(
      "/api/ping",
      { headers: { Authorization: `Bearer ${rawToken}`, "X-Org-Id": "org-1" } },
      env,
    );
    expect(legacyRes.status).toBe(200);
    expect(await legacyRes.json()).toEqual({ orgId: "org-1", role: "owner" });

    // 3. No header & null session.activeOrgId -> falls back to user's first active org
    const autoRes = await app.request(
      "/api/ping",
      { headers: { Authorization: `Bearer ${rawToken}` } },
      env,
    );
    expect(autoRes.status).toBe(200);
    expect(await autoRes.json()).toEqual({ orgId: "org-1", role: "owner" });

    // 4. User with zero memberships -> 400 ORG_REQUIRED
    const empty = makeControlAndTenantDb({
      sessionActiveOrgId: null,
      memberships: [],
      tokenHash,
    });
    const emptyRes = await app.request(
      "/api/ping",
      { headers: { Authorization: `Bearer ${rawToken}` } },
      { ...env, CONTROL_DB: empty.controlDb } as unknown as AppEnv["Bindings"],
    );
    expect(emptyRes.status).toBe(400);
    expect(((await emptyRes.json()) as any).code).toBe("ORG_REQUIRED");
  });

  it("enforces per-org rateLimit headers and returns 429 when exceeded", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("activeOrgId", "org-rate-test");
      await next();
    });
    app.use("*", rateLimit({ limit: 2, windowMs: 60_000, keyPrefix: "test-rl", perOrg: true }));
    app.get("/ping", (c) => c.json({ ok: true }));

    const r1 = await app.request("/ping");
    expect(r1.status).toBe(200);
    expect(r1.headers.get("X-RateLimit-Limit")).toBe("2");
    expect(r1.headers.get("X-RateLimit-Remaining")).toBe("1");

    const r2 = await app.request("/ping");
    expect(r2.status).toBe(200);
    expect(r2.headers.get("X-RateLimit-Remaining")).toBe("0");

    const r3 = await app.request("/ping");
    expect(r3.status).toBe(429);
  });

  it("logs structured JSON audit entries only for mutating requests", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const app = new Hono<AppEnv>();
      app.use("*", async (c, next) => {
        c.set("activeOrgId", "org-1");
        c.set("userId", "u-1");
        await next();
      });
      app.use("*", auditLog);
      app.get("/items", (c) => c.json({ ok: true }));
      app.post("/items", (c) => c.json({ created: true }, 201));

      await app.request("/items");
      expect(spy).not.toHaveBeenCalled();

      await app.request("/items", { method: "POST" });
      expect(spy).toHaveBeenCalledTimes(1);
      const entry = JSON.parse(String(spy.mock.calls[0]?.[0]));
      expect(entry.type).toBe("audit");
      expect(entry.method).toBe("POST");
      expect(entry.path).toBe("/items");
      expect(entry.status).toBe(201);
      expect(entry.orgId).toBe("org-1");
      expect(entry.userId).toBe("u-1");
    } finally {
      spy.mockRestore();
    }
  });

  it("exports per-tab CSV for valid tab (1..20) and returns 400 on invalid tab", async () => {
    const state = createDefaultState();
    const db = createMockD1(state);
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("userId", "u-1");
      c.set("activeOrgId", "org-1");
      c.set("orgRole", "owner");
      c.set("tenantDb", db);
      await next();
    });
    app.route("/api/liasse", reportsRoute);
    const env = { CONTROL_DB: db } as AppEnv["Bindings"];

    const csvRes = await app.request("/api/liasse/export-csv?tab=1&year=2026", {}, env);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
    expect(csvRes.headers.get("Content-Disposition")).toContain("tab-1-2026.csv");
    const bytes = new Uint8Array(await csvRes.arrayBuffer());
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(text).toContain("ACTIF");
    expect(text).toContain("PASSIF");

    const bad = await app.request("/api/liasse/export-csv?tab=25", {}, env);
    expect(bad.status).toBe(400);
  });
});
