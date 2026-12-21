import { useCallback, useEffect, useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import {
  computeLiasse,
  computeLiasse20,
  evaluateClosingGate,
  validateLiasseCrossChecks,
  type AccountMovement,
  type Liasse20,
  type LiasseSheet,
} from "@kessef/ma-cgnc";
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Briefcase,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Factory,
  FileCode,
  FileSpreadsheet,
  FileText,
  Handshake,
  Lock,
  Percent,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  Shuffle,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { accountBalances, DEMO_ORG, FISCAL_YEAR, type DemoEntry } from "../lib/demo-data";
import { getActiveOrgId, hasRealApi, ledgerApi, openAuthenticatedDocument, readApiError } from "../lib/api-client";
import type { ClosingReportDto, FiscalYearDto, LiasseTabResponse } from "../lib/api-types";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

const TAB_DEFS = [
  { n: 1, name: "Bilan Actif / Passif", sheetNames: ["ACTIF", "PASSIF"], icon: Scale },
  { n: 2, name: "CPC", sheetNames: ["CPC"], icon: TrendingUp },
  { n: 3, name: "Résultat Fiscal", sheetNames: ["TAB 3"], icon: Calculator },
  { n: 4, name: "Immobilisations", sheetNames: ["TAB 4"], icon: Factory },
  { n: 5, name: "ESG / CAF", sheetNames: ["ESG"], icon: BarChart3 },
  { n: 6, name: "Détail CPC", sheetNames: ["TAB 6"], icon: Search },
  { n: 7, name: "Crédit-Bail", sheetNames: ["TAB 7"], icon: FileText },
  { n: 8, name: "Amortissements", sheetNames: ["TAB 8"], icon: TrendingDown },
  { n: 9, name: "Provisions", sheetNames: ["TAB 9"], icon: ShieldCheck },
  { n: 10, name: "Plus / Moins Values", sheetNames: ["TAB 10"], icon: Percent },
  { n: 11, name: "Titres Participation", sheetNames: ["TAB 11"], icon: Handshake },
  { n: 12, name: "TVA", sheetNames: ["TAB 12"], icon: Receipt },
  { n: 13, name: "Capital Social", sheetNames: ["TAB 13"], icon: Briefcase },
  { n: 14, name: "Affectation Résultats", sheetNames: ["TAB 14"], icon: CheckCircle2 },
  { n: 15, name: "Encourag. Invest.", sheetNames: ["TAB 15"], icon: TrendingUp },
  { n: 16, name: "Dotations Amort.", sheetNames: ["TAB 16"], icon: Settings2 },
  { n: 17, name: "Fusion Plus-Values", sheetNames: ["TAB 17"], icon: Shuffle },
  { n: 18, name: "Intérêts Emprunts", sheetNames: ["TAB 18"], icon: CreditCard },
  { n: 19, name: "Locations & Baux", sheetNames: ["TAB 19"], icon: Building2 },
  { n: 20, name: "Stocks", sheetNames: ["TAB 20"], icon: Archive },
] as const;

const fmt = (c: number) => formatCentimesToMad(c);

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function buildCsv(liasse20: Liasse20): string {
  const madFr = (centimes: number) => (centimes / 100).toFixed(2).replace(".", ",");
  const cell = (v: string | number | null): string => {
    if (v === null) return "";
    const s = typeof v === "number" ? madFr(v) : v;
    return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const out: string[] = [];
  for (const s of liasse20.sheets) {
    out.push(s.title);
    out.push(s.headers.map(cell).join(";"));
    for (const row of s.rows) out.push(row.map(cell).join(";"));
    out.push("");
  }
  return out.join("\n");
}

async function downloadExcel(liasse20: Liasse20) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kessef";
  for (const s of liasse20.sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow([s.title]);
    ws.addRow(s.headers);
    for (const row of s.rows) ws.addRow(row.map((c) => (typeof c === "number" ? c / 100 : c)));
    ws.getColumn(1).width = 64;
    for (let i = 2; i <= s.headers.length; i++) ws.getColumn(i).width = 20;
    ws.getRow(1).font = { bold: true, size: 13 };
    ws.getRow(2).font = { bold: true };
  }
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `liasse-kessef-${liasse20.exercice}.xlsx`,
  );
}

const FALLBACK_FY: FiscalYearDto = {
  id: "fy_2026",
  code: String(FISCAL_YEAR),
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  status: "open",
  closedAt: null,
};

function SheetTable({ sheet }: { sheet: LiasseSheet }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-slate-900">{sheet.title}</h2>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          {sheet.rows.length} ligne{sheet.rows.length > 1 ? "s" : ""}
        </span>
      </div>
      {sheet.rows.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-400">Aucune donnée pour ce tableau.</div>
      ) : (
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-[13px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                {sheet.headers.map((h, i) => (
                  <th key={`${h}-${i}`} className={`px-4 py-2.5 font-semibold ${i > 0 ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, rIdx) => {
                const isTotal = typeof row[0] === "string" && /TOTAL|RÉSULTAT/i.test(row[0]);
                return (
                  <tr
                    key={rIdx}
                    className={
                      isTotal
                        ? "border-t-2 border-slate-200 bg-emerald-50/50 font-semibold text-slate-900"
                        : "border-t border-slate-100 hover:bg-slate-50/60"
                    }
                  >
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-4 py-2 ${typeof cell === "number" ? "text-right font-mono whitespace-nowrap" : cIdx > 0 ? "text-right text-slate-500" : "text-slate-700"}`}
                      >
                        {cell === null ? "—" : typeof cell === "number" ? fmt(cell) : cell}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function LiassePage({
  entries,
  activeOrgId,
  activeOrgName,
}: {
  entries: DemoEntry[];
  activeOrgId?: string | null;
  activeOrgName?: string | null;
}) {
  const resolvedOrgId = activeOrgId ?? getActiveOrgId();
  const [exercices, setExercices] = useState<FiscalYearDto[]>([FALLBACK_FY]);
  const [exerciceId, setExerciceId] = useState<string>(FALLBACK_FY.id);
  const [activeTab, setActiveTab] = useState<number>(1);
  const [countsByTab, setCountsByTab] = useState<Record<number, number>>({});
  const [apiTab, setApiTab] = useState<LiasseTabResponse | null>(null);
  const [apiReport, setApiReport] = useState<ClosingReportDto | null>(null);
  const [loading, setLoading] = useState(hasRealApi && Boolean(resolvedOrgId));
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const localLiasse20 = useMemo(() => {
    const balances = accountBalances(entries);
    const movementsForYear = (y: number): AccountMovement[] => {
      const map = new Map<string, AccountMovement>();
      for (const e of entries.filter((x) => x.status === "posted" && x.entryDate.startsWith(String(y)))) {
        for (const l of e.lines) {
          const cur = map.get(l.accountCode) ?? { code: l.accountCode, debitCentimes: 0, creditCentimes: 0 };
          cur.debitCentimes += l.debitCentimes;
          cur.creditCentimes += l.creditCentimes;
          map.set(l.accountCode, cur);
        }
      }
      return [...map.values()];
    };
    return computeLiasse20({
      balances,
      previousBalances: accountBalances(entries.filter((e) => e.entryDate < "2026-01-01")),
      movements: movementsForYear(FISCAL_YEAR),
      previousMovements: movementsForYear(FISCAL_YEAR - 1),
      exercice: FISCAL_YEAR,
      options: { societe: DEMO_ORG.legalName, ice: DEMO_ORG.ice, identifiantFiscal: DEMO_ORG.identifiantFiscal },
    });
  }, [entries]);

  const localReport = useMemo<ClosingReportDto>(() => {
    const balances = accountBalances(entries);
    const liasse = computeLiasse(balances);
    const checks = validateLiasseCrossChecks({ liasse, liasse20: localLiasse20, balances });
    const gate = evaluateClosingGate(checks);
    return {
      exerciceId: "fy_2026",
      code: String(FISCAL_YEAR),
      status: "open",
      endDate: "2026-12-31",
      checks,
      passed: checks.filter((c) => c.ok).length,
      failed: gate.blocking.length,
      total: checks.length,
      readyToClose: gate.canClose,
      blocking: gate.blocking,
    };
  }, [entries, localLiasse20]);

  const loadTab = useCallback(async (tabNum: number, exId: string) => {
    setActiveTab(tabNum);
    if (!hasRealApi) return;
    setLoading(true);
    setError(null);
    try {
      const qs = exId ? `?exercice_id=${encodeURIComponent(exId)}` : "";
      const res = await ledgerApi.liasseTab(tabNum, qs);
      if (!res.ok) {
        const err = await readApiError(res);
        throw new Error(err.message);
      }
      const data = (await res.json()) as LiasseTabResponse;
      setApiTab(data);
      setCountsByTab((prev) => ({ ...prev, [tabNum]: data.count }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement du tableau.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMetaAndReport = useCallback(async (exId: string) => {
    if (!hasRealApi) return;
    try {
      const qs = exId ? `?exercice_id=${encodeURIComponent(exId)}` : "";
      const [tabsRes, repRes] = await Promise.all([
        ledgerApi.liasseTabs(qs),
        exId ? ledgerApi.validationReport(exId) : Promise.resolve(null),
      ]);
      if (tabsRes.ok) {
        const data = (await tabsRes.json()) as { tabs: Array<{ tabNumber: number; count: number }> };
        const map: Record<number, number> = {};
        for (const t of data.tabs) map[t.tabNumber] = t.count;
        setCountsByTab(map);
      }
      if (repRes && repRes.ok) {
        setApiReport((await repRes.json()) as ClosingReportDto);
      }
    } catch {
      /* ignore metadata errors */
    }
  }, []);

  useEffect(() => {
    if (!hasRealApi) return;
    if (!resolvedOrgId) {
      setLoading(false);
      setError("Aucune organisation active — sélectionnez une organisation dans la barre supérieure.");
      return;
    }
    let cancelled = false;
    setError(null);
    (async () => {
      let chosenId = "";
      try {
        const res = await ledgerApi.exercices();
        if (res.ok) {
          const data = (await res.json()) as { items?: FiscalYearDto[] };
          if (!cancelled && data.items && data.items.length > 0) {
            setExercices(data.items);
            chosenId = data.items[0]!.id;
            setExerciceId(chosenId);
          }
        }
      } catch {
        /* fallback */
      }
      if (!cancelled) {
        await Promise.all([loadMetaAndReport(chosenId), loadTab(1, chosenId)]);
      }
    })();
    return () => { cancelled = true; };
  }, [loadMetaAndReport, loadTab, resolvedOrgId]);

  const localCounts = useMemo(() => {
    const map: Record<number, number> = {};
    const byName = new Map(localLiasse20.sheets.map((s) => [s.name, s]));
    for (const def of TAB_DEFS) {
      map[def.n] = def.sheetNames.reduce((acc, name) => acc + (byName.get(name)?.rows.length ?? 0), 0);
    }
    return map;
  }, [localLiasse20]);

  const activeSections: LiasseSheet[] = useMemo(() => {
    if (hasRealApi) return apiTab?.sections ?? [];
    const def = TAB_DEFS.find((t) => t.n === activeTab) ?? TAB_DEFS[0]!;
    const byName = new Map(localLiasse20.sheets.map((s) => [s.name, s]));
    return def.sheetNames.map((n) => byName.get(n)).filter((s): s is LiasseSheet => Boolean(s));
  }, [activeTab, apiTab, localLiasse20]);

  const report = hasRealApi ? apiReport : localReport;
  const counts = hasRealApi ? countsByTab : localCounts;

  async function handleRecalculer() {
    setError(null);
    setNotice(null);
    if (!hasRealApi) {
      setNotice("Liasse recalculée localement à partir des écritures validées.");
      return;
    }
    setLoading(true);
    try {
      const qs = exerciceId ? `?exercice_id=${encodeURIComponent(exerciceId)}` : "";
      const res = await ledgerApi.recalculerLiasse(qs);
      if (!res.ok) throw new Error((await readApiError(res)).message);
      const data = (await res.json()) as { checksPassed: number; checksFailed: number };
      setNotice(`✓ Liasse recalculée (${data.checksPassed} contrôles OK, ${data.checksFailed} bloquant(s)).`);
      await Promise.all([loadMetaAndReport(exerciceId), loadTab(activeTab, exerciceId)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Recalcul impossible.");
    } finally {
      setLoading(false);
    }
  }

  async function handleExportSimpl() {
    const period = `${FISCAL_YEAR}-12`;
    if (!hasRealApi) {
      setNotice("Connectez l'API de production pour générer le fichier SIMPL-TVA XML depuis D1 (ou utilisez Exports EDI).");
      return;
    }
    try {
      await openAuthenticatedDocument(`/api/liasse/export-simpl/tva?period=${encodeURIComponent(period)}`, `SIMPL-TVA-${period}.xml`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export SIMPL-TVA impossible.");
    }
  }

  async function handleExportCsv() {
    if (!hasRealApi) {
      downloadBlob(new Blob(["\ufeff" + buildCsv(localLiasse20)], { type: "text/csv;charset=utf-8" }), `liasse-kessef-${FISCAL_YEAR}.csv`);
      return;
    }
    try {
      const qs = exerciceId ? `?exercice_id=${encodeURIComponent(exerciceId)}` : "";
      await openAuthenticatedDocument(`/api/liasse/liasse20.csv${qs}`, `liasse-kessef-${FISCAL_YEAR}.csv`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export CSV impossible.");
    }
  }

  async function handleExportTabCsv() {
    const def = TAB_DEFS.find((t) => t.n === activeTab) ?? TAB_DEFS[0]!;
    if (!hasRealApi) {
      const byName = new Map(localLiasse20.sheets.map((s) => [s.name, s]));
      const subset: Liasse20 = {
        ...localLiasse20,
        sheets: def.sheetNames.map((n) => byName.get(n)).filter((s): s is LiasseSheet => Boolean(s)),
      };
      downloadBlob(
        new Blob(["\ufeff" + buildCsv(subset)], { type: "text/csv;charset=utf-8" }),
        `tab-${activeTab}-${FISCAL_YEAR}.csv`,
      );
      return;
    }
    try {
      await openAuthenticatedDocument(
        ledgerApi.exportLiasseTabCsv(activeTab, exerciceId || undefined),
        `tab-${activeTab}-${FISCAL_YEAR}.csv`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export CSV du tableau impossible.");
    }
  }

  async function handleExportPdf() {
    if (!hasRealApi) {
      window.print();
      return;
    }
    try {
      const qs = new URLSearchParams({ type: "liasse" });
      if (exerciceId) qs.set("exercice_id", exerciceId);
      await openAuthenticatedDocument(`/api/liasse/export-pdf?${qs.toString()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export PDF impossible.");
    }
  }

  async function handleCloseExercice() {
    if (!hasRealApi) {
      setNotice(
        report?.readyToClose
          ? "Mode démo : tous les contrôles passent, l'exercice pourrait être clôturé en production."
          : `Mode démo : clôture bloquée (${report?.failed ?? 0} contrôle(s) en écart).`,
      );
      return;
    }
    if (!window.confirm("Clôturer définitivement cet exercice fiscal ? Cette action est irréversible.")) return;
    setClosing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await ledgerApi.closeExercice(exerciceId);
      if (res.status === 422) {
        const body = (await res.json()) as { message?: string; blocking?: ClosingReportDto["blocking"] };
        setError(body.message || "Clôture bloquée par le gatekeeper.");
        await loadMetaAndReport(exerciceId);
        return;
      }
      if (!res.ok) throw new Error((await readApiError(res)).message);
      setNotice("✓ Exercice clôturé avec succès.");
      await loadMetaAndReport(exerciceId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Clôture impossible.");
    } finally {
      setClosing(false);
    }
  }

  const displayOrgName = hasRealApi ? (activeOrgName || resolvedOrgId || "Non sélectionnée") : DEMO_ORG.legalName;

  return (
    <div>
      <PageHeader
        title="Liasse Fiscale (20 tableaux)"
        subtitle={`${frDateLabel()} · ${displayOrgName} · Modèle DGI · CGI 2026`}
        right={
          <>
            <select
              value={exerciceId}
              onChange={(e) => {
                setExerciceId(e.target.value);
                void Promise.all([loadMetaAndReport(e.target.value), loadTab(activeTab, e.target.value)]);
              }}
              aria-label="Exercice fiscal"
              className="rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm"
            >
              {exercices.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  Exercice {ex.code} ({ex.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleRecalculer()}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Recalculer
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => void (hasRealApi ? handleExportSimpl() : downloadExcel(localLiasse20))}
              className="flex items-center gap-1.5 rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95"
            >
              <FileCode className="h-4 w-4" />
              {hasRealApi ? "Export SIMPL/XML" : "Export Excel (.xlsx)"}
            </button>
          </>
        }
      />

      {hasRealApi && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          {resolvedOrgId ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700 ring-1 ring-emerald-200/80">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Organisation active : {activeOrgName ?? resolvedOrgId} ({resolvedOrgId})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800 ring-1 ring-amber-200/80">
              <AlertTriangle className="h-3.5 w-3.5" />
              Aucune organisation sélectionnée
            </span>
          )}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-2xl bg-lime-soft px-5 py-3 text-sm font-medium text-slate-800">{notice}</div>
      )}
      {error && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800" role="alert">
          <div>
            <p className="font-semibold">Erreur de chargement</p>
            <p className="text-xs text-red-700">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void Promise.all([loadMetaAndReport(exerciceId), loadTab(activeTab, exerciceId)])}
            className="shrink-0 rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* 5×4 interactive grid of the 20 DGI tableaux */}
      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-5">
        {TAB_DEFS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.n;
          const count = counts[tab.n];
          return (
            <button
              key={tab.n}
              type="button"
              onClick={() => void loadTab(tab.n, exerciceId)}
              className={`rounded-2xl border p-3 text-left transition ${
                active
                  ? "border-emerald-400 bg-emerald-50 shadow-sm"
                  : "border-slate-200/80 bg-white hover:border-slate-300"
              }`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-slate-500">Tab {tab.n}</span>
                <Icon className={`h-4 w-4 ${active ? "text-emerald-600" : "text-slate-400"}`} />
              </div>
              <p className="text-[13px] font-semibold text-slate-900">{tab.name}</p>
              {count !== undefined && (
                <p className={`mt-0.5 text-[11px] ${active ? "text-emerald-700" : "text-slate-400"}`}>
                  {count} ligne{count > 1 ? "s" : ""}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {/* Active tableau navigation bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={activeTab <= 1}
            onClick={() => void loadTab(activeTab - 1, exerciceId)}
            className="flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Précédent
          </button>
          <span className="text-xs font-semibold text-slate-600">
            Tableau {activeTab} / {TAB_DEFS.length} — {TAB_DEFS[activeTab - 1]?.name}
          </span>
          <button
            type="button"
            disabled={activeTab >= TAB_DEFS.length}
            onClick={() => void loadTab(activeTab + 1, exerciceId)}
            className="flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-40"
          >
            Suivant
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void handleExportTabCsv()}
          className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          CSV Tableau {activeTab}
        </button>
      </div>

      {/* Active tableau content */}
      {loading && activeSections.length === 0 ? (
        <div className="card p-10 text-center text-sm text-slate-500">Chargement du tableau {activeTab}…</div>
      ) : (
        <div className="space-y-4">
          {activeSections.map((sheet) => (
            <SheetTable key={sheet.name} sheet={sheet} />
          ))}
        </div>
      )}

      {/* Closing Gatekeeper section */}
      {report && (
        <section className="mt-6 rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-6 shadow-[0_10px_36px_rgba(203,160,230,0.28)]">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h2 className="text-[17px] font-semibold text-slate-900">
                Gatekeeper — Contrôles croisés &amp; Clôture d'exercice
              </h2>
              <p className="text-xs text-slate-600">
                {report.passed} / {report.total} contrôle(s) validé(s) · Exercice {report.code} ({report.status})
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCloseExercice()}
              disabled={closing || report.status === "closed" || (!report.readyToClose && hasRealApi)}
              className="ml-auto flex items-center gap-1.5 rounded-full bg-[#141414] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-45"
            >
              <Lock className="h-4 w-4" />
              {report.status === "closed" ? "Exercice clôturé" : closing ? "Clôture…" : "Clôturer l'exercice"}
            </button>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {report.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start justify-between gap-3 rounded-2xl bg-white/80 px-4 py-2.5 text-[12px]"
              >
                <div className="flex items-start gap-2">
                  {chk.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <span className="font-medium text-slate-800">{chk.label}</span>
                </div>
                <span className={`font-mono shrink-0 ${chk.ok ? "text-emerald-700" : "text-red-700"}`}>
                  {chk.ok ? "OK" : `Écart ${fmt(chk.ecartCentimes)}`}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
