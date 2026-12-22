import { Hono } from "hono";
import { logger } from "hono/logger";
import type { AppEnv } from "./env";
import { requireAuth } from "./middleware/auth";
import { resolveTenant } from "./middleware/tenant-router";
import { rateLimit } from "./middleware/rate-limit";
import { auditLog } from "./middleware/audit";
import { entriesRoute } from "./routes/entries";
import { accountsRoute } from "./routes/accounts";
import { journalsRoute } from "./routes/journals";
import { handleGrandLivre, reportsRoute } from "./routes/reports";
import { orgsRoute } from "./routes/orgs";
import { authRoute } from "./routes/auth";
import { ediRoute } from "./routes/edi";
import { bankRoute } from "./routes/bank";
import { importsRoute } from "./routes/imports";
import { invoicesRoute } from "./routes/invoices";
import { exercicesRoute } from "./routes/exercices";
import { treasuryRoute } from "./routes/treasury";
import { payrollRoute } from "./routes/payroll";
import { handleEdiQueue, type EdiQueueMessage } from "./queues/edi-consumer";
import { handleImportQueue, type ImportQueueMessage } from "./queues/import-consumer";
import { commerceRoute } from "./routes/commerce";

const base = new Hono<AppEnv>();

base.use("*", logger());
// Security headers on EVERY response — CSP, anti-clickjacking, HSTS, nosniff,
// referrer/permissions policy. API/JSON bodies are never cached.
base.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("Content-Security-Policy")) {
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  }
  c.header("X-Frame-Options", "DENY");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  c.header("Cross-Origin-Resource-Policy", "cross-origin");
  c.header("Cross-Origin-Opener-Policy", "same-origin");
  if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
});

// Strict allowlist CORS: Access-Control-Allow-Origin is set ONLY when the
// request Origin is listed in ALLOWED_ORIGINS — never reflected otherwise.
base.use("/api/*", async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS || "https://kessef-web.pages.dev")
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean);
  const origin = c.req.header("Origin");
  if (origin && allowed.includes(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Kessef-Org-Id, X-Org-Id");
    c.header("Access-Control-Expose-Headers", "X-RateLimit-Limit, X-RateLimit-Remaining");
    c.header("Access-Control-Max-Age", "600");
    c.header("Vary", "Origin");
  }
  if (c.req.method === "OPTIONS") return c.body(null, 204);
  await next();
});

// Control-plane routes: auth only (no tenant DB needed).
// /api/memberships aliases orgsRoute securely (authenticated via requireAuth — no arbitrary user_id query param).
base.route("/api/auth", authRoute);
base.route("/api/orgs", orgsRoute);
base.route("/api/memberships", orgsRoute);

const tenantApiLimit = rateLimit({ limit: 120, windowMs: 60_000, keyPrefix: "tenant", perOrg: true });

// Tenant-plane routes: session + membership + tenant D1 binding + rate limit + audit log
base.use("/api/ledger", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/ledger/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
// Alias /api/liasse/* (bilan, liasse20, tabs 1-20, PDF/CSV/SIMPL exports, closing gatekeeper) — same guards.
base.use("/api/liasse/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/invoices/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/exercices/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/treasury/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/payroll/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/commerce/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/grand-livre", requireAuth, resolveTenant, tenantApiLimit, auditLog);
base.use("/api/grand-livre/*", requireAuth, resolveTenant, tenantApiLimit, auditLog);

export const app = base
  .get("/health", (c) => c.json({ ok: true, service: "kessef-api", timestamp: Date.now() }))
  .get("/api/ledger", (c) =>
    c.json({
      ok: true,
      orgId: c.get("activeOrgId"),
      endpoints: [
        "/api/ledger/accounts",
        "/api/ledger/journals",
        "/api/ledger/journals/fiscal-years",
        "/api/ledger/entries",
        "/api/ledger/reports/balance",
        "/api/ledger/reports/bilan",
        "/api/ledger/reports/grand-livre",
        "/api/ledger/payroll",
      ],
    }),
  )
  .get("/api/grand-livre", handleGrandLivre)
  .route("/api/ledger/entries", entriesRoute)
  .route("/api/ledger/accounts", accountsRoute)
  .route("/api/ledger/journals", journalsRoute)
  .route("/api/ledger/reports", reportsRoute)
  .route("/api/liasse", reportsRoute)
  .route("/api/ledger/invoices", invoicesRoute)
  .route("/api/invoices", invoicesRoute)
  .route("/api/exercices", exercicesRoute)
  .route("/api/treasury", treasuryRoute)
  .route("/api/ledger/payroll", payrollRoute)
  .route("/api/payroll", payrollRoute)
  .route("/api/ledger/edi", ediRoute)
  .route("/api/ledger/bank", bankRoute)
  .route("/api/ledger/imports", importsRoute);

app.route("/api/commerce", commerceRoute);

app.onError((err, c) => {
  console.error("Unhandled Worker error:", err);
  return c.json({ code: "INTERNAL_ERROR", message: "Unexpected server error." }, 500);
});

app.notFound((c) => c.json({ code: "NOT_FOUND", message: "Route not found." }, 404));

export type AppType = typeof app;

/** Strip trailing slashes on /api/* paths so e.g. /api/ledger/journals/ never 404s. */
function stripTrailingApiSlash(request: Request): Request {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/") && url.pathname.length > 5 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
    return new Request(url.toString(), request);
  }
  return request;
}

/** Same Worker serves HTTP + queue consumers (EDI + bulk import). */
export default {
  async fetch(request: Request, env: AppEnv["Bindings"], ctx: ExecutionContext) {
    const normalized = stripTrailingApiSlash(request);
    const response = await app.fetch(normalized, env, ctx);
    const path = new URL(normalized.url).pathname;
    if (response.status === 404 && !path.startsWith("/api/") && env.ASSETS) {
      return env.ASSETS.fetch(normalized);
    }
    return response;
  },
  async queue(batch: MessageBatch<unknown>, env: AppEnv["Bindings"]) {
    if (batch.queue === "kessef-import-jobs") {
      await handleImportQueue(batch as MessageBatch<ImportQueueMessage>, env);
    } else {
      await handleEdiQueue(batch as MessageBatch<EdiQueueMessage>, env);
    }
  },
};
