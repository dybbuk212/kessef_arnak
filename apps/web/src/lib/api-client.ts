/**
 * Typed API client.
 * Requests go through the Vite dev proxy (/api -> http://127.0.0.1:8787) in dev
 * and through VITE_API_URL (https://api.nexoria.my) in production.
 * Cookie sessions + X-Kessef-Org-Id header are sent on every request.
 */
const API_BASE_URL = import.meta.env.VITE_API_URL?.replace(/\/+$/, "") || "";
const ORG_STORAGE_KEY = "kessef_active_org_id";

function readStoredOrgId(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return (
      window.localStorage.getItem(ORG_STORAGE_KEY) ||
      window.localStorage.getItem("kessef_org_id") ||
      window.localStorage.getItem("org_id") ||
      null
    );
  } catch {
    return null;
  }
}

let activeOrgId: string | null = readStoredOrgId();
export function setActiveOrgId(orgId: string | null): void {
  activeOrgId = orgId;
  try {
    if (typeof window === "undefined") return;
    if (orgId) {
      window.localStorage.setItem(ORG_STORAGE_KEY, orgId);
    } else {
      window.localStorage.removeItem(ORG_STORAGE_KEY);
      window.localStorage.removeItem("kessef_org_id");
      window.localStorage.removeItem("org_id");
    }
  } catch {
    /* ignore storage errors (private mode / sandbox) */
  }
}
export function getActiveOrgId(): string | null {
  if (!activeOrgId) activeOrgId = readStoredOrgId();
  return activeOrgId;
}

export type OrgSummary = {
  id: string;
  slug?: string;
  legalName: string;
  legalForm?: string;
  ice?: string;
  status?: string;
};
export type MeResponse = {
  user: ApiUser;
  activeOrgId: string | null;
  memberships: Array<{ role: string; organization: OrgSummary }>;
};

export type CreateOrgPayload = {
  slug: string;
  legalName: string;
  legalForm: "SARL" | "SARL_AU" | "SA" | "SNC" | "AUTO_ENTREPRENEUR" | "OTHER";
  ice: string;
  identifiantFiscal: string;
  d1BindingName?: string;
  rcCity?: string;
};

type OrgRequiredListener = () => void;
const orgRequiredListeners = new Set<OrgRequiredListener>();
export function onOrgRequired(listener: OrgRequiredListener): () => void {
  orgRequiredListeners.add(listener);
  return () => { orgRequiredListeners.delete(listener); };
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  const currentOrgId = getActiveOrgId();
  if (currentOrgId) headers.set("X-Kessef-Org-Id", currentOrgId);
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: "include" });
  if ((res.status === 400 || res.status === 403) && !path.startsWith("/api/auth") && !path.startsWith("/api/orgs")) {
    try {
      const cloned = (await res.clone().json()) as { code?: string };
      if (cloned.code === "ORG_REQUIRED" || cloned.code === "ORG_ACCESS_DENIED") {
        for (const cb of orgRequiredListeners) cb();
      }
    } catch {
      /* ignore non-JSON error responses */
    }
  }
  return res;
}

export type LedgerApiError = {
  code: string;
  message: string;
  totalDebitCentimes?: number;
  totalCreditCentimes?: number;
};

export async function readApiError(res: Response): Promise<LedgerApiError> {
  try {
    const body = (await res.json()) as Partial<LedgerApiError>;
    return {
      code: body.code ?? `HTTP_${res.status}`,
      message: body.message ?? res.statusText,
      totalDebitCentimes: body.totalDebitCentimes,
      totalCreditCentimes: body.totalCreditCentimes,
    };
  } catch {
    return { code: `HTTP_${res.status}`, message: res.statusText };
  }
}

/** Open or download an authenticated API response (HTML/XML/CSV) using fetch + Blob URL. */
export async function openAuthenticatedDocument(path: string, filename?: string): Promise<void> {
  const res = await apiFetch(path, { method: "GET" });
  if (!res.ok) {
    const err = await readApiError(res);
    throw new Error(err.message || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export const ledgerApi = {
  createEntry: (payload: unknown) =>
    apiFetch("/api/ledger/entries", { method: "POST", body: JSON.stringify(payload) }),
  listEntries: (qs = "") => apiFetch(`/api/ledger/entries${qs}`),
  balance: (qs = "") => apiFetch(`/api/ledger/reports/balance${qs}`),
  bilan: (qs = "") => apiFetch(`/api/liasse/bilan${qs}`),
  liasse: (qs = "") => apiFetch(`/api/liasse/liasse${qs}`),
  liasse20: (qs = "") => apiFetch(`/api/liasse/liasse20${qs}`),
  liasseTabs: (qs = "") => apiFetch(`/api/liasse/tabs${qs}`),
  liasseTab: (n: number, qs = "") => apiFetch(`/api/liasse/tab/${n}${qs}`),
  exportLiasseTabCsv: (n: number, exerciceId?: string) => {
    const qs = new URLSearchParams({ tab: String(n) });
    if (exerciceId) qs.set("exercice_id", exerciceId);
    return `/api/liasse/export-csv?${qs.toString()}`;
  },
  recalculerLiasse: (qs = "") => apiFetch(`/api/liasse/recalculer${qs}`, { method: "POST" }),
  payrollEmployes: () => apiFetch("/api/payroll/employes"),
  payrollCreateEmploye: (payload: unknown) =>
    apiFetch("/api/payroll/employes", { method: "POST", body: JSON.stringify(payload) }),
  payrollCalculate: (payload: unknown) =>
    apiFetch("/api/payroll/calculate", { method: "POST", body: JSON.stringify(payload) }),
  payrollBulletins: (qs = "") => apiFetch(`/api/payroll/bulletins${qs}`),
  payrollSaveBulletin: (payload: unknown) =>
    apiFetch("/api/payroll/bulletins", { method: "POST", body: JSON.stringify(payload) }),
  payrollEtat9421: (annee?: number) =>
    apiFetch(`/api/payroll/etat-9421${annee ? `?annee=${annee}` : ""}`),
  calculateAmortissements: (payload: unknown) =>
    apiFetch("/api/ledger/reports/amortissements/calculate", { method: "POST", body: JSON.stringify(payload) }),
  accounts: () => apiFetch("/api/ledger/accounts"),
  journals: () => apiFetch("/api/ledger/journals"),
  exercices: () => apiFetch("/api/exercices"),
  validationReport: (exerciceId: string) =>
    apiFetch(`/api/exercices/${encodeURIComponent(exerciceId)}/validation-report`),
  closeExercice: (exerciceId: string) =>
    apiFetch(`/api/exercices/${encodeURIComponent(exerciceId)}/close`, { method: "POST" }),
  listInvoices: (status?: string) =>
    apiFetch(`/api/invoices${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  getInvoice: (id: number) => apiFetch(`/api/invoices/${id}`),
  createInvoice: (payload: unknown) =>
    apiFetch("/api/invoices", { method: "POST", body: JSON.stringify(payload) }),
  emitInvoice: (id: number) =>
    apiFetch(`/api/invoices/${id}/emit`, { method: "POST" }),
  deleteInvoice: (id: number) =>
    apiFetch(`/api/invoices/${id}`, { method: "DELETE" }),
  listVatRates: () => apiFetch("/api/invoices/vat-rates"),
  listCustomers: () => apiFetch("/api/invoices/customers"),
  createCustomer: (payload: unknown) =>
    apiFetch("/api/invoices/customers", { method: "POST", body: JSON.stringify(payload) }),
  bankAccounts: () => apiFetch("/api/ledger/bank/accounts"),
  createBankAccount: (payload: unknown) =>
    apiFetch("/api/ledger/bank/accounts", { method: "POST", body: JSON.stringify(payload) }),
  bankSuggestions: (bankAccountId: string) =>
    apiFetch(`/api/ledger/bank/reconciliation/suggestions?bankAccountId=${encodeURIComponent(bankAccountId)}`),
  bankAutoMatch: (bankAccountId: string) =>
    apiFetch("/api/ledger/bank/reconciliation/auto-match", { method: "POST", body: JSON.stringify({ bankAccountId }) }),
  treasuryAccounts: () => apiFetch("/api/treasury/accounts"),
  treasuryTransactions: (bankAccountId?: string, limit = 100) =>
    apiFetch(
      `/api/treasury/transactions?limit=${limit}${bankAccountId ? `&bankAccountId=${encodeURIComponent(bankAccountId)}` : ""}`,
    ),
  treasuryReconciliation: (bankAccountId?: string) =>
    apiFetch(
      `/api/treasury/reconciliation${bankAccountId ? `?bankAccountId=${encodeURIComponent(bankAccountId)}` : ""}`,
    ),
  createImportJob: (payload: { fiscalYear: number; defaultJournalCode?: string; filename?: string; csvText: string }) =>
    apiFetch("/api/ledger/imports", { method: "POST", body: JSON.stringify(payload) }),
  importJobs: () => apiFetch("/api/ledger/imports"),
};

// ---------------------------------------------------------------------------
// Real-mode helpers (production build with VITE_API_URL set, e.g.
// https://api.nexoria.my). In demo/preview builds hasRealApi is false and
// the app keeps its in-memory demo state; these helpers are never called.
// ---------------------------------------------------------------------------

export const hasRealApi = API_BASE_URL.length > 0;

export type ApiUser = { id: string; email: string; fullName: string; locale?: string };
export type AuthResponse = { user: ApiUser; token?: string };

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    const err = await readApiError(res);
    throw new Error(err.message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export function apiLogin(email: string, password: string): Promise<AuthResponse> {
  return apiJson<AuthResponse>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}

export function apiRegister(email: string, password: string, fullName: string): Promise<AuthResponse> {
  return apiJson<AuthResponse>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password, fullName }) });
}

export function apiMe(): Promise<MeResponse> {
  return apiJson<MeResponse>("/api/auth/me");
}

export function apiLogout(): Promise<Response> {
  return apiFetch("/api/auth/logout", { method: "POST" });
}

export function apiSwitchOrg(orgId: string): Promise<unknown> {
  return apiJson("/api/auth/switch-org", { method: "POST", body: JSON.stringify({ orgId }) });
}

export function apiListOrgs(): Promise<{ items: MeResponse["memberships"] }> {
  return apiJson<{ items: MeResponse["memberships"] }>("/api/orgs");
}

export function apiCreateOrg(payload: CreateOrgPayload): Promise<{ id: string; slug: string; legalName: string; d1BindingName: string }> {
  return apiJson("/api/orgs", {
    method: "POST",
    body: JSON.stringify({
      ...payload,
      d1BindingName: payload.d1BindingName || "TENANT_DB_001",
    }),
  });
}
