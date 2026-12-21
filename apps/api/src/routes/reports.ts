import { Hono, type Context } from "hono";
import { z } from "zod";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { accounts, entryLines, fiscalYears, journalEntries } from "@kessef/db/tenant";
import { organizations } from "@kessef/db/control";
import {
  amortissementNatureFor,
  buildAmortizationSchedule,
  buildTableau16Feuillets,
  computeBilan,
  computeLiasse,
  computeLiasse20,
  type AccountMovement,
  type LiasseSheet,
  rollupStatements,
  evaluateClosingGate,
  rollupTableau8,
  validateLiasseCrossChecks,
  type AccountBalance,
  type AmortisableAsset,
} from "@kessef/ma-cgnc";
import { centimesToDecimal, escapeXml } from "@kessef/ma-edi";
import { zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";

export const reportsRoute = new Hono<AppEnv>();

const LIASSE_TAB_DEFS: ReadonlyArray<{
  n: number;
  label: string;
  sheetNames: readonly string[];
}> = [
  { n: 1, label: "Bilan Actif / Passif", sheetNames: ["ACTIF", "PASSIF"] },
  { n: 2, label: "CPC", sheetNames: ["CPC"] },
  { n: 3, label: "Résultat Fiscal", sheetNames: ["TAB 3"] },
  { n: 4, label: "Immobilisations", sheetNames: ["TAB 4"] },
  { n: 5, label: "ESG / CAF", sheetNames: ["ESG"] },
  { n: 6, label: "Détail CPC", sheetNames: ["TAB 6"] },
  { n: 7, label: "Crédit-Bail", sheetNames: ["TAB 7"] },
  { n: 8, label: "Amortissements", sheetNames: ["TAB 8"] },
  { n: 9, label: "Provisions", sheetNames: ["TAB 9"] },
  { n: 10, label: "Plus / Moins Values", sheetNames: ["TAB 10"] },
  { n: 11, label: "Titres Participation", sheetNames: ["TAB 11"] },
  { n: 12, label: "TVA", sheetNames: ["TAB 12"] },
  { n: 13, label: "Capital Social", sheetNames: ["TAB 13"] },
  { n: 14, label: "Affectation Résultats", sheetNames: ["TAB 14"] },
  { n: 15, label: "Encouragement Invest.", sheetNames: ["TAB 15"] },
  { n: 16, label: "Dotations Amort.", sheetNames: ["TAB 16"] },
  { n: 17, label: "Fusion Plus-Values", sheetNames: ["TAB 17"] },
  { n: 18, label: "Intérêts Emprunts", sheetNames: ["TAB 18"] },
  { n: 19, label: "Locations & Baux", sheetNames: ["TAB 19"] },
  { n: 20, label: "Stocks", sheetNames: ["TAB 20"] },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMadHtml(centimes: number): string {
  const neg = centimes < 0;
  const abs = Math.abs(centimes);
  const intPart = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  const decPart = String(abs % 100).padStart(2, "0");
  return `${neg ? "-" : ""}${intPart},${decPart}\u00a0MAD`;
}

async function postedLinesInRange(c: any, from?: string, to?: string) {
  const db = drizzle(c.get("tenantDb"));
  const filters = [eq(journalEntries.status, "posted")];
  if (from) filters.push(gte(journalEntries.entryDate, from));
  if (to) filters.push(lte(journalEntries.entryDate, to));
  return db
    .select({
      accountCode: entryLines.accountCode, label: entryLines.label,
      debitCentimes: entryLines.debitCentimes, creditCentimes: entryLines.creditCentimes,
      entryDate: journalEntries.entryDate, pieceNumber: journalEntries.pieceNumber,
      journalId: journalEntries.journalId,
    })
    .from(entryLines)
    .innerJoin(journalEntries, eq(entryLines.entryId, journalEntries.id))
    .where(and(...filters))
    .orderBy(asc(journalEntries.entryDate), asc(entryLines.lineOrder));
}

function aggregateBalances(lines: Array<{ accountCode: string; debitCentimes: number; creditCentimes: number }>): AccountBalance[] {
  const byAccount = new Map<string, AccountBalance>();
  for (const l of lines) {
    const cur = byAccount.get(l.accountCode) ?? { code: l.accountCode, debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += l.debitCentimes;
    cur.creditCentimes += l.creditCentimes;
    byAccount.set(l.accountCode, cur);
  }
  return [...byAccount.values()];
}

function aggregateMovements(lines: Array<{ accountCode: string; debitCentimes: number; creditCentimes: number }>): AccountMovement[] {
  const byAccount = new Map<string, AccountMovement>();
  for (const l of lines) {
    const cur = byAccount.get(l.accountCode) ?? { code: l.accountCode, debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += l.debitCentimes;
    cur.creditCentimes += l.creditCentimes;
    byAccount.set(l.accountCode, cur);
  }
  return [...byAccount.values()];
}

async function resolveExerciceDates(c: any): Promise<{
  exerciceId: string | null;
  exercice: number;
  to: string;
  prevTo: string;
}> {
  const exerciceId = (c.req.query("exercice_id") ?? c.req.query("fiscalYearId") ?? "").trim() || null;
  let toQ = c.req.query("to") as string | undefined;
  let prevToQ = c.req.query("prevTo") as string | undefined;
  let yearQ = Number(c.req.query("year"));

  if (exerciceId) {
    const db = drizzle(c.get("tenantDb"));
    const [fy] = await db.select().from(fiscalYears).where(eq(fiscalYears.id, exerciceId)).limit(1);
    if (fy) {
      toQ = toQ ?? fy.endDate;
      const parsedYear = Number(fy.code) || Number(fy.endDate.slice(0, 4));
      if (Number.isFinite(parsedYear) && parsedYear > 0) yearQ = parsedYear;
    }
  }

  const exercice = Number.isFinite(yearQ) && yearQ > 0 ? yearQ : toQ ? Number(toQ.slice(0, 4)) : new Date().getUTCFullYear();
  const to = toQ ?? `${exercice}-12-31`;
  const prevTo = prevToQ ?? `${exercice - 1}-12-31`;
  return { exerciceId, exercice, to, prevTo };
}

async function getOrgMeta(c: any): Promise<{ legalName: string; ice: string; identifiantFiscal: string }> {
  const orgId = c.get("activeOrgId") as string | null;
  if (!orgId || !c.env.CONTROL_DB) {
    return { legalName: "Organisation", ice: "", identifiantFiscal: "" };
  }
  try {
    const controlDb = drizzle(c.env.CONTROL_DB);
    const [org] = await controlDb
      .select({
        legalName: organizations.legalName,
        ice: organizations.ice,
        identifiantFiscal: organizations.identifiantFiscal,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    if (org) return org;
  } catch {
    /* ignore lookup failures */
  }
  return { legalName: orgId, ice: "", identifiantFiscal: "" };
}

reportsRoute.get("/balance", async (c) => {
  const db = drizzle(c.get("tenantDb"));
  const lines = await postedLinesInRange(c, c.req.query("from"), c.req.query("to"));
  const byAccount = aggregateBalances(lines);
  const accountRows = await db.select().from(accounts);
  const labels = new Map(accountRows.map((a) => [a.code, a.labelFr]));
  const items = byAccount.sort((a, b) => a.code.localeCompare(b.code)).map((b) => ({
    ...b, labelFr: labels.get(b.code) ?? "", soldeCentimes: b.debitCentimes - b.creditCentimes,
  }));
  const rollup = rollupStatements(items);
  return c.json({ items, totalDebitCentimes: items.reduce((s, i) => s + i.debitCentimes, 0), totalCreditCentimes: items.reduce((s, i) => s + i.creditCentimes, 0), rollup });
});

/**
 * Liasse Bilan (Tableau n°1) au 31/12: cumulative posted balances up to `to`
 * (or the selected `exercice_id`), with optional previous exercice closing (`prevTo`).
 * Actif is Brut / Amortissements & provisions / Net per nature (sheet rows).
 */
reportsRoute.get("/bilan", async (c) => {
  const resolved = await resolveExerciceDates(c);
  const hasExplicitTo = Boolean(c.req.query("to") || c.req.query("exercice_id") || c.req.query("fiscalYearId"));
  const to = hasExplicitTo ? resolved.to : undefined;
  const prevTo = c.req.query("prevTo");
  const lines = await postedLinesInRange(c, undefined, to);
  const prevLines = prevTo ? await postedLinesInRange(c, undefined, prevTo) : undefined;
  const balances = aggregateBalances(lines);
  const bilan = computeBilan(
    balances,
    prevLines ? aggregateBalances(prevLines) : undefined,
  );
  const liasse = computeLiasse(balances, prevLines ? aggregateBalances(prevLines) : undefined);
  return c.json({
    exerciceId: resolved.exerciceId,
    exercice: resolved.exercice,
    closingDate: to ?? null,
    previousClosingDate: prevTo ?? null,
    bilan,
    cpc: {
      produitsCentimes: liasse.cpc.totalProduitsCentimes,
      chargesCentimes: liasse.cpc.totalChargesCentimes,
      resultatNetCentimes: liasse.cpc.resultatNetCentimes,
    },
    equilibre: bilan.ecartEquilibreCentimes === 0,
    generatedAt: new Date().toISOString(),
  });
});

const amortAssetSchema = z.object({
  code: z.string().regex(/^\d{4}$/, "Code CGNC à 4 chiffres requis"),
  label: z.string().max(200).optional(),
  prixAcquisitionCentimes: z.number().int().positive(),
  valeurReevaluationCentimes: z.number().int().positive().nullable().optional(),
  valeurResiduelleCentimes: z.number().int().nonnegative().optional(),
  dateEntree: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date au format YYYY-MM-DD"),
  dureeAnnees: z.number().int().min(1).max(50),
  methode: z.enum(["lineaire", "progressif"]).optional(),
});
const amortBodySchema = z.object({
  exercice: z.number().int().min(2000).max(2100),
  assets: z.array(amortAssetSchema).min(1).max(100),
  sortiesByNature: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

/**
 * Amortissements calculator (Tableau n°8 roll-forward + Tableau n°16 feuillets
 * per nature/taux group). Stateless: the caller persists the resulting
 * dotations as journal entries (6191/6192/6193 → 28xx) via POST /entries.
 */
reportsRoute.post("/amortissements/calculate", async (c) => {
  const parsed = amortBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Payload invalide.", ...zodIssues(parsed.error) }, 400);
  }
  const { exercice, assets, sortiesByNature } = parsed.data;
  const typed = assets as AmortisableAsset[];
  return c.json({
    exercice,
    schedules: typed.map((a) => ({
      code: a.code,
      label: a.label ?? null,
      natureKey: amortissementNatureFor(a.code).key,
      dotationAccountCode: amortissementNatureFor(a.code).dotationAccountCode,
      amortAccountCode: amortissementNatureFor(a.code).amortAccountCode,
      rows: buildAmortizationSchedule(a),
    })),
    tableau8: rollupTableau8(typed, exercice, sortiesByNature ?? {}),
    feuillets16: buildTableau16Feuillets(typed, exercice),
  });
});

const madFr = (centimes: number) => (centimes / 100).toFixed(2).replace(".", ",");
const csvCell = (v: string | number | null): string => {
  if (v === null) return "";
  const s = typeof v === "number" ? madFr(v) : v;
  return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
function sheetsToCsv(sheets: readonly LiasseSheet[]): string {
  const out: string[] = [];
  for (const s of sheets) {
    out.push(s.title);
    out.push(s.headers.map(csvCell).join(";"));
    for (const row of s.rows) out.push(row.map(csvCell).join(";"));
    out.push("");
  }
  return out.join("\n");
}

async function buildLiasse20(c: any) {
  const { exerciceId, exercice, to, prevTo } = await resolveExerciceDates(c);
  const distRaw = c.req.query("distributionsCentimes");
  const org = await getOrgMeta(c);
  const lines = await postedLinesInRange(c, undefined, to);
  const prevLines = await postedLinesInRange(c, undefined, prevTo);
  const movLines = await postedLinesInRange(c, `${exercice}-01-01`, to);
  const prevMovLines = await postedLinesInRange(c, `${exercice - 1}-01-01`, prevTo);
  const balances = aggregateBalances(lines);
  const liasse20 = computeLiasse20({
    balances,
    previousBalances: aggregateBalances(prevLines),
    movements: aggregateMovements(movLines),
    previousMovements: aggregateMovements(prevMovLines),
    exercice,
    options: {
      societe: org.legalName,
      ice: org.ice,
      identifiantFiscal: org.identifiantFiscal,
      distributionsCentimes: distRaw ? Math.max(Math.trunc(Number(distRaw)) || 0, 0) : 0,
    },
  });
  return { exerciceId, exercice, to, prevTo, balances, org, liasse20 };
}

reportsRoute.get("/liasse", async (c) => {
  const to = c.req.query("to");
  const prevTo = c.req.query("prevTo");
  const distRaw = c.req.query("distributionsCentimes");
  const lines = await postedLinesInRange(c, undefined, to);
  const prevLines = prevTo ? await postedLinesInRange(c, undefined, prevTo) : undefined;
  const liasse = computeLiasse(
    aggregateBalances(lines),
    prevLines ? aggregateBalances(prevLines) : undefined,
    { distributionsCentimes: distRaw ? Math.max(Math.trunc(Number(distRaw)) || 0, 0) : 0 },
  );
  return c.json({ closingDate: to ?? null, previousClosingDate: prevTo ?? null, liasse });
});

/** Full liasse — all 20 tableaux (PAGE1 + TAB1→TAB20) wired to the chart of accounts. */
reportsRoute.get("/liasse20", async (c) => {
  const { exercice, to, prevTo, liasse20 } = await buildLiasse20(c);
  return c.json({ ...liasse20, exercice, closingDate: to, previousClosingDate: prevTo });
});

/** Metadata + row counts for all 20 DGI tableaux. */
reportsRoute.get("/tabs", async (c) => {
  const { exerciceId, exercice, to, liasse20 } = await buildLiasse20(c);
  const byName = new Map(liasse20.sheets.map((s) => [s.name, s]));
  const tabs = LIASSE_TAB_DEFS.map((def) => {
    const matched = def.sheetNames.map((name) => byName.get(name)).filter((s): s is LiasseSheet => Boolean(s));
    const count = matched.reduce((sum, s) => sum + s.rows.length, 0);
    return { tabNumber: def.n, tabName: def.label, sheetNames: def.sheetNames, count };
  });
  return c.json({
    exerciceId,
    exercice,
    closingDate: to,
    resultatNetCentimes: liasse20.resultatNetCentimes,
    cafCentimes: liasse20.cafCentimes,
    ecartEquilibreCentimes: liasse20.ecartEquilibreCentimes,
    tabs,
    generatedAt: new Date().toISOString(),
  });
});

/** Single DGI tableau (1..20) built dynamically from @kessef/ma-cgnc computeLiasse20(). */
reportsRoute.get("/tab/:n", async (c) => {
  const n = Number(c.req.param("n"));
  if (!Number.isInteger(n) || n < 1 || n > 20) {
    return c.json({ code: "INVALID_TAB", message: "Numéro de tableau invalide (1 à 20)." }, 400);
  }
  const def = LIASSE_TAB_DEFS.find((d) => d.n === n)!;
  const { exerciceId, exercice, to, liasse20 } = await buildLiasse20(c);
  const byName = new Map(liasse20.sheets.map((s) => [s.name, s]));
  const sections = def.sheetNames
    .map((name) => byName.get(name))
    .filter((s): s is LiasseSheet => Boolean(s));
  const primary = sections[0] ?? { name: `TAB ${n}`, title: `Tableau n°${n} — ${def.label}`, headers: [], rows: [] };
  const totalRows = sections.reduce((sum, s) => sum + s.rows.length, 0);
  return c.json({
    tabNumber: n,
    tabName: def.label,
    exerciceId,
    exercice,
    closingDate: to,
    title: primary.title,
    headers: primary.headers,
    rows: primary.rows,
    sections,
    count: totalRows,
    generatedAt: new Date().toISOString(),
  });
});

async function handleRecalculer(c: any) {
  const { exerciceId, exercice, to, balances, liasse20 } = await buildLiasse20(c);
  const liasse = computeLiasse(balances);
  const checks = validateLiasseCrossChecks({ liasse, liasse20, balances });
  const gate = evaluateClosingGate(checks);
  return c.json({
    ok: true,
    message: "Liasse recalculée depuis la balance générale.",
    exerciceId,
    exercice,
    closingDate: to,
    equilibre: liasse20.ecartEquilibreCentimes === 0,
    ecartCentimes: liasse20.ecartEquilibreCentimes,
    resultatNetCentimes: liasse20.resultatNetCentimes,
    cafCentimes: liasse20.cafCentimes,
    checksPassed: checks.filter((chk) => chk.ok).length,
    checksFailed: gate.blocking.length,
    canClose: gate.canClose,
    generatedAt: new Date().toISOString(),
  });
}

reportsRoute.get("/recalculer", handleRecalculer);
reportsRoute.post("/recalculer", handleRecalculer);
reportsRoute.get("/recalculate", handleRecalculer);
reportsRoute.post("/recalculate", handleRecalculer);

/** Printable HTML report for Bilan or full Liasse 20 (browser Print -> PDF). */
reportsRoute.get("/export-pdf", async (c) => {
  const type = (c.req.query("type") || "bilan").toLowerCase();
  const { exercice, to, balances, org, liasse20 } = await buildLiasse20(c);
  const bilan = computeBilan(balances);
  const liasse = computeLiasse(balances);

  // Override CSP only for this printable HTML document (no scripts allowed, inline CSS only).
  c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");

  const generated = new Date().toISOString().slice(0, 16).replace("T", " ");
  let bodySections = "";

  if (type === "liasse") {
    bodySections = liasse20.sheets.map((s) => `
      <section class="sheet">
        <h2>${escapeHtml(s.title)}</h2>
        <table>
          <thead><tr>${s.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
          <tbody>
            ${s.rows.map((r) => `<tr>${r.map((cell, idx) =>
              typeof cell === "number"
                ? `<td class="num">${fmtMadHtml(cell)}</td>`
                : `<td class="${idx > 0 ? "txt" : ""}">${escapeHtml(cell ?? "")}</td>`,
            ).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </section>
    `).join("\n");
  } else {
    bodySections = `
      <div class="kpis">
        <div class="kpi"><span class="k-label">Total Actif Net</span><span class="k-val">${fmtMadHtml(bilan.totalActifNetCentimes)}</span></div>
        <div class="kpi"><span class="k-label">Total Passif</span><span class="k-val">${fmtMadHtml(bilan.totalPassifCentimes)}</span></div>
        <div class="kpi"><span class="k-label">Résultat Net (CPC)</span><span class="k-val">${fmtMadHtml(liasse.cpc.resultatNetCentimes)}</span></div>
        <div class="kpi"><span class="k-label">Écart d'équilibre</span><span class="k-val ${bilan.ecartEquilibreCentimes === 0 ? "ok" : "err"}">${fmtMadHtml(bilan.ecartEquilibreCentimes)}</span></div>
      </div>
      <section class="sheet">
        <h2>Tableau n°1 — BILAN (ACTIF)</h2>
        <table>
          <thead><tr><th>Rubrique</th><th class="num">Brut</th><th class="num">Amort / Prov</th><th class="num">Net</th></tr></thead>
          <tbody>
            ${bilan.actifRows.filter((r) => r.isTotal || r.netCentimes !== 0 || (r.brutCentimes ?? 0) !== 0).map((r) => `
              <tr class="${r.isTotal ? "total" : ""}">
                <td>${escapeHtml(r.label)}</td>
                <td class="num">${r.brutCentimes === null ? "—" : fmtMadHtml(r.brutCentimes)}</td>
                <td class="num">${r.amortProvCentimes === null ? "—" : fmtMadHtml(r.amortProvCentimes)}</td>
                <td class="num">${fmtMadHtml(r.netCentimes)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </section>
      <section class="sheet">
        <h2>Tableau n°1 — BILAN (PASSIF)</h2>
        <table>
          <thead><tr><th>Rubrique</th><th class="num">Montant Exercice</th></tr></thead>
          <tbody>
            ${bilan.passifRows.filter((r) => r.isTotal || r.netCentimes !== 0).map((r) => `
              <tr class="${r.isTotal ? "total" : ""}">
                <td>${escapeHtml(r.label)}</td>
                <td class="num">${fmtMadHtml(r.netCentimes)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </section>
      <section class="sheet">
        <h2>Tableau n°2 — CPC (Résumé)</h2>
        <table>
          <tbody>
            <tr><td>Total Produits (classe 7)</td><td class="num">${fmtMadHtml(liasse.cpc.totalProduitsCentimes)}</td></tr>
            <tr><td>Total Charges (classe 6)</td><td class="num">${fmtMadHtml(liasse.cpc.totalChargesCentimes)}</td></tr>
            <tr class="total"><td>RÉSULTAT NET</td><td class="num">${fmtMadHtml(liasse.cpc.resultatNetCentimes)}</td></tr>
          </tbody>
        </table>
      </section>`;
  }

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>${type === "liasse" ? "Liasse Fiscale" : "Bilan"} ${exercice} — ${escapeHtml(org.legalName)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 32px; margin: 0; font-size: 12px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; }
  h1 { margin: 0; font-size: 20px; color: #0f172a; }
  .meta { color: #475569; font-size: 11px; margin-top: 4px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
  .k-label { display: block; font-size: 10px; text-transform: uppercase; color: #64748b; }
  .k-val { display: block; font-size: 15px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .ok { color: #059669; } .err { color: #dc2626; }
  .sheet { margin-bottom: 22px; page-break-inside: avoid; }
  h2 { font-size: 13px; color: #059669; margin: 0 0 8px 0; border-left: 3px solid #059669; padding-left: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; color: #334155; }
  td.num, th.num { text-align: right; font-family: ui-monospace, monospace; white-space: nowrap; }
  tr.total { font-weight: 700; background: #ecfdf5; border-top: 2px solid #059669; }
  footer { margin-top: 24px; font-size: 10px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
  @media print { body { padding: 12px; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>${type === "liasse" ? "LIASSE FISCALE (20 TABLEAUX)" : "BILAN COMPTABLE CGNC"} — Exercice ${exercice}</h1>
      <div class="meta">${escapeHtml(org.legalName)}${org.ice ? ` · ICE ${escapeHtml(org.ice)}` : ""}${org.identifiantFiscal ? ` · IF ${escapeHtml(org.identifiantFiscal)}` : ""}</div>
    </div>
    <div class="meta">Clôture : ${escapeHtml(to)}<br />Généré le ${escapeHtml(generated)}</div>
  </header>
  ${bodySections}
  <footer>Kessef — Comptabilité Marocaine CGNC · CGI 2026 · Montants en MAD (calculs en centimes entiers). Valider avec votre fiduciaire avant dépôt.</footer>
</body>
</html>`;
  return c.html(html);
});

/** Synchronous UBL 2.1 / SIMPL-TVA XML summary built from issued invoices (or ledger fallback). */
async function handleExportSimplTva(c: Context<AppEnv>) {
  const period = (c.req.query("period") || `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}`).trim();
  if (!/^\d{4}(-\d{2})?$/.test(period)) {
    return c.json({ code: "INVALID_PERIOD", message: "Format période invalide (YYYY-MM ou YYYY)." }, 400);
  }
  const orgId = c.get("activeOrgId")!;
  const tenantDb = c.get("tenantDb");
  let subtotals: Array<{ category: string; rateBp: number; baseHtCentimes: number; tvaCentimes: number }> = [];

  try {
    const res = await tenantDb
      .prepare(
        `SELECT ii.vat_category_code AS category, ii.vat_rate_bp AS rate_bp,
                SUM(ii.line_total_ht_centimes) AS base_ht_centimes,
                SUM(ii.vat_amount_centimes) AS tva_centimes
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id
         WHERE i.org_id = ? AND i.status IN ('ISSUED', 'SENT', 'PARTIALLY_PAID', 'PAID')
           AND i.issue_date LIKE ?
         GROUP BY ii.vat_category_code, ii.vat_rate_bp
         ORDER BY ii.vat_rate_bp DESC`,
      )
      .bind(orgId, `${period}%`)
      .all<{ category: string; rate_bp: number; base_ht_centimes: number; tva_centimes: number }>();
    subtotals = (res.results ?? []).map((r) => ({
      category: r.category || "S",
      rateBp: Number(r.rate_bp) || 0,
      baseHtCentimes: Number(r.base_ht_centimes) || 0,
      tvaCentimes: Number(r.tva_centimes) || 0,
    }));
  } catch {
    /* invoices table may not be provisioned on minimal tenant DB — fall back to ledger 4455 */
  }

  if (subtotals.length === 0) {
    const from = period.length === 7 ? `${period}-01` : `${period}-01-01`;
    const to = period.length === 7 ? `${period}-31` : `${period}-12-31`;
    const lines = await postedLinesInRange(c, from, to);
    const tvaCollectee = lines
      .filter((l) => l.accountCode.startsWith("4455"))
      .reduce((s, l) => s + l.creditCentimes - l.debitCentimes, 0);
    const baseHt = lines
      .filter((l) => l.accountCode.startsWith("71"))
      .reduce((s, l) => s + l.creditCentimes - l.debitCentimes, 0);
    subtotals = [{ category: "S", rateBp: 2000, baseHtCentimes: Math.max(baseHt, 0), tvaCentimes: Math.max(tvaCollectee, 0) }];
  }

  const totalTva = subtotals.reduce((s, r) => s + r.tvaCentimes, 0);
  const issueDate = new Date().toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>${escapeXml(`SIMPL-TVA-${period}`)}</cbc:ID>
  <cbc:IssueDate>${escapeXml(issueDate)}</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>MAD</cbc:DocumentCurrencyCode>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="MAD">${centimesToDecimal(totalTva)}</cbc:TaxAmount>${subtotals.map((r) => `
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="MAD">${centimesToDecimal(r.baseHtCentimes)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="MAD">${centimesToDecimal(r.tvaCentimes)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${escapeXml(r.category)}</cbc:ID>
        <cbc:Percent>${(r.rateBp / 100).toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`).join("")}
  </cac:TaxTotal>
</Invoice>`;

  return c.text(xml, 200, {
    "Content-Type": "application/xml; charset=utf-8",
    "Content-Disposition": `attachment; filename="SIMPL-TVA-${period}.xml"`,
  });
}

reportsRoute.get("/export-simpl/tva", handleExportSimplTva);
reportsRoute.get("/export-simpl", handleExportSimplTva);

reportsRoute.get("/liasse.csv", async (c) => {
  const { exercice, liasse20 } = await buildLiasse20(c);
  c.header("Content-Disposition", `attachment; filename="liasse-kessef-${exercice}.csv"`);
  return c.text("\ufeff" + sheetsToCsv(liasse20.sheets), 200, { "Content-Type": "text/csv; charset=utf-8" });
});

reportsRoute.get("/liasse20.csv", async (c) => {
  const { exercice, liasse20 } = await buildLiasse20(c);
  c.header("Content-Disposition", `attachment; filename="liasse-kessef-${exercice}.csv"`);
  return c.text("\ufeff" + sheetsToCsv(liasse20.sheets), 200, { "Content-Type": "text/csv; charset=utf-8" });
});

/** Per-tab CSV export (1..20) built dynamically from @kessef/ma-cgnc computeLiasse20(). */
reportsRoute.get("/export-csv", async (c) => {
  const tabRaw = c.req.query("tab");
  const { exercice, liasse20 } = await buildLiasse20(c);
  if (!tabRaw) {
    c.header("Content-Disposition", `attachment; filename="liasse-kessef-${exercice}.csv"`);
    return c.text("\ufeff" + sheetsToCsv(liasse20.sheets), 200, { "Content-Type": "text/csv; charset=utf-8" });
  }
  const n = Number(tabRaw);
  if (!Number.isInteger(n) || n < 1 || n > 20) {
    return c.json({ code: "INVALID_TAB", message: "Numéro de tableau invalide (1 à 20)." }, 400);
  }
  const def = LIASSE_TAB_DEFS.find((d) => d.n === n)!;
  const byName = new Map(liasse20.sheets.map((s) => [s.name, s]));
  const sections = def.sheetNames
    .map((name) => byName.get(name))
    .filter((s): s is LiasseSheet => Boolean(s));
  c.header("Content-Disposition", `attachment; filename="tab-${n}-${exercice}.csv"`);
  return c.text("\ufeff" + sheetsToCsv(sections), 200, { "Content-Type": "text/csv; charset=utf-8" });
});

export async function handleGrandLivre(c: Context<AppEnv>) {
  const accountCode = c.req.query("accountCode");
  const all = await postedLinesInRange(c, c.req.query("from"), c.req.query("to"));
  const items = accountCode ? all.filter((l) => l.accountCode === accountCode) : all;
  let running = 0;
  const withRunning = items.map((l) => { running += l.debitCentimes - l.creditCentimes; return { ...l, runningSoldeCentimes: running }; });
  return c.json({ items: withRunning });
}

reportsRoute.get("/grand-livre", handleGrandLivre);

reportsRoute.get("/journal-general", async (c) => {
  const items = await postedLinesInRange(c, c.req.query("from"), c.req.query("to"));
  return c.json({ items });
});

/** Cross-checks + closing gate for a period (balances up to `to`). */
export async function computeClosingReportForPeriod(c: any, to?: string, exerciceId?: string | null) {
  const lines = await postedLinesInRange(c, undefined, to);
  const balances = aggregateBalances(lines);
  const liasse = computeLiasse(balances);
  const liasse20 = computeLiasse20({ balances, movements: balances });
  const checks = validateLiasseCrossChecks({ liasse, liasse20, balances });

  // Optional D1 checks on État 9421 when rows exist for the fiscal year.
  if (exerciceId) {
    try {
      const db = c.get("tenantDb") as D1Database;
      const col5 = await db
        .prepare(
          `SELECT COUNT(*) AS n FROM etat_9421
           WHERE exercice_id = ?
             AND ABS(col_5_revenu_brut_imposable_centimes - (col_1_montant_brut_centimes + col_2_avantages_nature_centimes + col_3_indemnites_frais_pro_centimes - col_4_elements_exoneres_centimes)) > 1`,
        )
        .bind(exerciceId)
        .first<{ n: number }>();
      const anomalies5 = Number(col5?.n ?? 0);
      checks.push({
        id: "etat9421-col5",
        label: "État 9421 col. 5 = (1) + (2) + (3) − (4)",
        actualCentimes: anomalies5,
        expectedCentimes: 0,
        ecartCentimes: anomalies5,
        ok: anomalies5 === 0,
      });

      const col11 = await db
        .prepare(
          `SELECT COUNT(*) AS n FROM etat_9421
           WHERE exercice_id = ?
             AND ABS(col_11_revenu_net_imposable_centimes - (col_5_revenu_brut_imposable_centimes - col_7_frais_professionnels_centimes - col_8_cotisations_retraite_centimes - col_9_autres_retenues_centimes - col_10_echeances_prelevees_centimes)) > 1`,
        )
        .bind(exerciceId)
        .first<{ n: number }>();
      const anomalies11 = Number(col11?.n ?? 0);
      checks.push({
        id: "etat9421-col11",
        label: "État 9421 col. 11 = (5) − [(7) + (8) + (9) + (10)]",
        actualCentimes: anomalies11,
        expectedCentimes: 0,
        ecartCentimes: anomalies11,
        ok: anomalies11 === 0,
      });
    } catch {
      /* etat_9421 table not populated on tenant DB — skip optional checks */
    }
  }

  return { balances, checks, gate: evaluateClosingGate(checks) };
}

/** GET /closing-report?to=YYYY-MM-DD — validation report without closing. */
reportsRoute.get("/closing-report", async (c) => {
  const { exerciceId, to } = await resolveExerciceDates(c);
  const { checks, gate } = await computeClosingReportForPeriod(c, c.req.query("to") ?? (exerciceId ? to : undefined), exerciceId);
  return c.json({ closingDate: to ?? null, exerciceId, checks, canClose: gate.canClose, blocking: gate.blocking });
});

const closeExerciceSchema = z.object({ fiscalYearId: z.string().min(1) });

/**
 * POST /close-exercice { fiscalYearId } — gatekeeper: the fiscal year is
 * marked closed ONLY when every cross-check passes (bilan équilibré, CPC,
 * TAB4/6/8/9/12/13/14/16/20 vs balance). Otherwise 422 with the blockers.
 */
reportsRoute.post("/close-exercice", requireRole("owner", "accountant", "fiduciaire"), async (c) => {
  const parsed = closeExerciceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "fiscalYearId requis.", ...zodIssues(parsed.error) }, 400);
  }
  const db = drizzle(c.get("tenantDb"));
  const fyRows = await db.select().from(fiscalYears).where(eq(fiscalYears.id, parsed.data.fiscalYearId)).limit(1);
  const fy = fyRows[0];
  if (!fy) return c.json({ code: "NOT_FOUND", message: "Exercice fiscal introuvable." }, 404);
  if (fy.status === "closed") return c.json({ code: "ALREADY_CLOSED", message: "Exercice déjà clôturé." }, 409);

  const { checks, gate } = await computeClosingReportForPeriod(c, fy.endDate, fy.id);
  if (!gate.canClose) {
    return c.json({
      code: "CLOSING_BLOCKED",
      message: `Clôture bloquée : ${gate.blocking.length} contrôle(s) en écart.`,
      checks, blocking: gate.blocking,
    }, 422);
  }
  const closedAt = Date.now();
  await db.update(fiscalYears).set({ status: "closed", closedAt }).where(eq(fiscalYears.id, fy.id));
  return c.json({ ok: true, fiscalYearId: fy.id, code: fy.code, closedAt, checksPassed: checks.length });
});
