import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";

/**
 * Lightweight in-isolate rate limiter for auth and tenant API endpoints.
 * In production, prefer Cloudflare Rate Limiting bindings / WAF rules in front
 * of /api/* — this is a second, application-level guard.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();
const MAX_BUCKETS = 5000;

export function rateLimit(opts: {
  limit: number;
  windowMs: number;
  keyPrefix: string;
  perOrg?: boolean;
}) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const now = Date.now();
    if (buckets.size > MAX_BUCKETS) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "unknown";
    const scope = opts.perOrg ? (c.get("activeOrgId") || ip) : ip;
    const key = opts.perOrg ? `${opts.keyPrefix}:${scope}` : `${opts.keyPrefix}:${scope}:${c.req.path}`;
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 1, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, opts.limit - bucket.count);
    c.header("X-RateLimit-Limit", String(opts.limit));
    c.header("X-RateLimit-Remaining", String(remaining));

    if (bucket.count > opts.limit) {
      return c.json({ code: "RATE_LIMITED", message: "Too many attempts. Try again later." }, 429);
    }
    await next();
  });
}
