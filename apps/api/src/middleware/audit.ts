import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Structured audit trail for every mutating API request (never logs cookies,
 * tokens, or request bodies).
 */
export const auditLog = createMiddleware<AppEnv>(async (c, next) => {
  if (!MUTATION_METHODS.has(c.req.method)) {
    return next();
  }
  const startedAt = Date.now();
  await next();
  console.log(
    JSON.stringify({
      type: "audit",
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      orgId: c.get("activeOrgId") ?? null,
      userId: c.get("userId") ?? null,
      durationMs: Date.now() - startedAt,
      ts: startedAt,
    }),
  );
});
