export type OrgRole = "owner" | "accountant" | "fiduciaire" | "viewer";

export type AppEnv = {
  Bindings: {
    ASSETS?: { fetch(request: Request): Promise<Response> };
    AI?: Ai;
    VECTORIZE?: VectorizeIndex;
    CONTROL_DB: D1Database;
    TENANT_CACHE: KVNamespace;
    FILES_BUCKET: R2Bucket;
    EDI_QUEUE: Queue;
    IMPORT_QUEUE: Queue;
    ALLOWED_ORIGINS: string; // comma-separated, e.g. "https://kessef.ma,http://localhost:5173"
    SESSION_COOKIE_NAME?: string;
    COOKIE_DOMAIN?: string; // e.g. ".nexoria.my" (optional)
    ALLOW_REGISTRATION?: string; // closed unless explicitly set to "true"
    ALLOW_ORG_CREATION?: string; // closed until unique tenant D1 bindings are provisioned
    TENANT_DB_001_ID?: string; // provisioned Cloudflare D1 ID; never accepted from clients
    [bindingName: string]: unknown; // TENANT_DB_001, TENANT_DB_002, ...
  };
  Variables: {
    userId: string;
    sessionId: string;
    activeOrgId: string | null;
    orgRole: OrgRole | null;
    tenantDb: D1Database;
  };
};

export function isD1Binding(value: unknown): value is D1Database {
  return (
    typeof value === "object" &&
    value !== null &&
    "prepare" in value &&
    "batch" in value
  );
}

export async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Zod v4-compatible replacement for the removed `error.flatten()`:
 *  same { formErrors, fieldErrors } shape the API has always returned. */
export function zodIssues(error: {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}): { formErrors: string[]; fieldErrors: Record<string, string[]> } {
  const formErrors: string[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    if (issue.path.length === 0) { formErrors.push(issue.message); continue; }
    const field = issue.path.map((seg) => String(seg)).join(".");
    (fieldErrors[field] ??= []).push(issue.message);
  }
  return { formErrors, fieldErrors };
}
