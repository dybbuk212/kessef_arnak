import { useCallback, useEffect, useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import { computeBilan, computeLiasse } from "@kessef/ma-cgnc";
import {
  AlertTriangle, CheckCircle2, FileDown, RefreshCw, Scale, TrendingDown, TrendingUp,
} from "lucide-react";
import { accountBalances, DEMO_ORG, FISCAL_YEAR, type DemoEntry } from "../lib/demo-data";
import { hasRealApi, ledgerApi, openAuthenticatedDocument, readApiError } from "../lib/api-client";
import type { BilanApiResponse, FiscalYearDto } from "../lib/api-types";
import { frDateLabel, PageHeader, type PageKey } from "../components/layout/AppShell";

const fmt = (c: number) => formatCentimesToMad(c);

const FALLBACK_FY: FiscalYearDto = {
  id: "fy_2026",
  code: String(FISCAL_YEAR),
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  status: "open",
  closedAt: null,
};

type Props = {
  entries: DemoEntry[];
  activeOrgName?: string | null;
  onNavigate?: (p: PageKey) => void;
};

export function BilanPage({ entries, activeOrgName, onNavigate }: Props) {
  const [exercices, setExercices] = useState<FiscalYearDto[]>([FALLBACK_FY]);
  const [exerciceId, setExerciceId] = useState<string>(FALLBACK_FY.id);
  const [apiBilan, setApiBilan] = useState<BilanApiResponse | null>(null);
  const [loading, setLoading] = useState(hasRealApi);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"actif" | "passif" | "cpc">("actif");

  const localComputed = useMemo(() => {
    const balances = accountBalances(entries);
    const bilan = computeBilan(balances);
    const liasse = computeLiasse(balances);
    return {
      exerciceId: "fy_2026",
      exercice: FISCAL_YEAR,
      closingDate: "2026-12-31",
      previousClosingDate: null,
      bilan,
      cpc: {
        produitsCentimes: liasse.cpc.totalProduitsCentimes,
        chargesCentimes: liasse.cpc.totalChargesCentimes,
        resultatNetCentimes: liasse.cpc.resultatNetCentimes,
      },
      equilibre: bilan.ecartEquilibreCentimes === 0,
      generatedAt: new Date().toISOString(),
    } satisfies BilanApiResponse;
  }, [entries]);

  const loadBilan = useCallback(async (targetExId: string) => {
    if (!hasRealApi) return;
    setLoading(true);
    setError(null);
    try {
      const qs = targetExId ? `?exercice_id=${encodeURIComponent(targetExId)}` : "";
      const res = await ledgerApi.bilan(qs);
      if (!res.ok) {
        const err = await readApiError(res);
        throw new Error(err.message);
      }
      setApiBilan((await res.json()) as BilanApiResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur lors du chargement du bilan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hasRealApi) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await ledgerApi.exercices();
        if (res.ok) {
          const data = (await res.json()) as { items?: FiscalYearDto[] };
          if (!cancelled && data.items && data.items.length > 0) {
            setExercices(data.items);
            const firstId = data.items[0]!.id;
            setExerciceId(firstId);
            await loadBilan(firstId);
            return;
          }
        }
      } catch {
        /* fall back to default query */
      }
      if (!cancelled) await loadBilan("");
    })();
    return () => { cancelled = true; };
  }, [loadBilan]);

  const data = hasRealApi ? apiBilan : localComputed;

  async function handleExportPdf() {
    if (!hasRealApi) {
      window.print();
      return;
    }
    try {
      const qs = new URLSearchParams({ type: "bilan" });
      if (exerciceId) qs.set("exercice_id", exerciceId);
      await openAuthenticatedDocument(`/api/liasse/export-pdf?${qs.toString()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export PDF impossible.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Bilan"
        subtitle={`${frDateLabel()} · ${activeOrgName || DEMO_ORG.legalName} · PCM / CGNC Maroc · Tableau n°1 Actif, Passif & CPC`}
        right={
          <>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate("liasse")}
                className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
              >
                <Scale className="h-4 w-4 text-emerald-600" />
                Liasse (20 tableaux) →
              </button>
            )}
            <select
              value={exerciceId}
              onChange={(e) => {
                setExerciceId(e.target.value);
                void loadBilan(e.target.value);
              }}
              aria-label="Exercice fiscal"
              className="rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm"
            >
              {exercices.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  Exercice {ex.code} ({ex.startDate} → {ex.endDate})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadBilan(exerciceId)}
              disabled={loading || !hasRealApi}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Recalculer
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              className="flex items-center gap-1.5 rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95"
            >
              <FileDown className="h-4 w-4" />
              Export PDF
            </button>
          </>
        }
      />

      {error && (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="card p-12 text-center text-sm text-slate-500">Chargement du bilan…</div>
      ) : data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-slate-600">Total Actif Net</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
                  <TrendingUp className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 font-mono text-[26px] font-medium tracking-tight text-slate-900">
                {fmt(data.bilan.totalActifNetCentimes)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Brut {fmt(data.bilan.totalActifBrutCentimes)} MAD</p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-slate-600">Total Passif</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
                  <TrendingDown className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 font-mono text-[26px] font-medium tracking-tight text-slate-900">
                {fmt(data.bilan.totalPassifCentimes)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Capitaux &amp; dettes</p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-slate-600">Résultat Net (CPC)</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
                  <Scale className="h-4 w-4" />
                </span>
              </div>
              <p className={`mt-2 font-mono text-[26px] font-medium tracking-tight ${data.cpc.resultatNetCentimes >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                {fmt(data.cpc.resultatNetCentimes)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Produits − Charges</p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-slate-600">Statut</span>
                <span className={`flex h-9 w-9 items-center justify-center rounded-full ${data.equilibre ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-600"}`}>
                  {data.equilibre ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                </span>
              </div>
              <p className={`mt-2 text-[24px] font-semibold tracking-tight ${data.equilibre ? "text-emerald-600" : "text-red-600"}`}>
                {data.equilibre ? "Équilibré" : "Déséquilibré"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Écart : {fmt(data.bilan.ecartEquilibreCentimes)} MAD
              </p>
            </div>
          </div>

          {data.equilibre ? (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Bilan équilibré — Actif Net = Passif = {fmt(data.bilan.totalActifNetCentimes)} MAD
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-medium text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Bilan déséquilibré — Écart : {fmt(Math.abs(data.bilan.ecartEquilibreCentimes))} MAD. Vérifiez les comptes hors mapping (classe 8).
            </div>
          )}

          <div className="flex gap-1.5 rounded-full bg-white p-1.5 shadow-sm w-fit border border-slate-200/80">
            {(
              [
                ["actif", "ACTIF"],
                ["passif", "PASSIF"],
                ["cpc", "CPC (Résumé)"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                  activeTab === key
                    ? "bg-[#141414] text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === "actif" && (
            <section className="card overflow-hidden">
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Rubrique</th>
                      <th className="px-5 py-3 text-right font-semibold">Brut (MAD)</th>
                      <th className="px-5 py-3 text-right font-semibold">Amort. / Prov.</th>
                      <th className="px-5 py-3 text-right font-semibold">Net (MAD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bilan.actifRows
                      .filter((r) => r.isTotal || r.netCentimes !== 0 || (r.brutCentimes ?? 0) !== 0)
                      .map((row) => (
                        <tr
                          key={row.code}
                          className={
                            row.isTotal
                              ? "border-t-2 border-slate-200 bg-emerald-50/50 font-bold text-slate-900"
                              : "border-t border-slate-100 hover:bg-slate-50/70"
                          }
                        >
                          <td className="px-5 py-2.5">{row.label}</td>
                          <td className="px-5 py-2.5 text-right font-mono text-slate-600">
                            {row.brutCentimes === null ? "—" : fmt(row.brutCentimes)}
                          </td>
                          <td className="px-5 py-2.5 text-right font-mono text-red-600">
                            {row.amortProvCentimes === null ? "—" : fmt(row.amortProvCentimes)}
                          </td>
                          <td className="px-5 py-2.5 text-right font-mono font-semibold text-slate-900">
                            {fmt(row.netCentimes)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                    <tr>
                      <td className="px-5 py-3">TOTAL ACTIF</td>
                      <td className="px-5 py-3 text-right font-mono">{fmt(data.bilan.totalActifBrutCentimes)}</td>
                      <td className="px-5 py-3 text-right font-mono text-red-600">{fmt(data.bilan.totalAmortProvCentimes)}</td>
                      <td className="px-5 py-3 text-right font-mono text-emerald-700">{fmt(data.bilan.totalActifNetCentimes)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}

          {activeTab === "passif" && (
            <section className="card overflow-hidden">
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Rubrique</th>
                      <th className="px-5 py-3 text-right font-semibold">Montant Exercice (MAD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bilan.passifRows
                      .filter((r) => r.isTotal || r.netCentimes !== 0)
                      .map((row) => (
                        <tr
                          key={row.code}
                          className={
                            row.isTotal
                              ? "border-t-2 border-slate-200 bg-emerald-50/50 font-bold text-slate-900"
                              : "border-t border-slate-100 hover:bg-slate-50/70"
                          }
                        >
                          <td className="px-5 py-2.5">{row.label}</td>
                          <td className="px-5 py-2.5 text-right font-mono font-semibold">{fmt(row.netCentimes)}</td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                    <tr>
                      <td className="px-5 py-3">TOTAL PASSIF</td>
                      <td className="px-5 py-3 text-right font-mono text-emerald-700">{fmt(data.bilan.totalPassifCentimes)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}

          {activeTab === "cpc" && (
            <section className="card p-6 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 py-2.5 text-sm">
                <span className="text-slate-700">Total Produits (classe 7)</span>
                <span className="font-mono font-semibold text-emerald-600">{fmt(data.cpc.produitsCentimes)} MAD</span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 py-2.5 text-sm">
                <span className="text-slate-700">Total Charges (classe 6)</span>
                <span className="font-mono font-semibold text-red-600">{fmt(data.cpc.chargesCentimes)} MAD</span>
              </div>
              <div className="flex items-center justify-between border-t-2 border-slate-300 pt-4 text-lg font-bold">
                <span>RÉSULTAT NET</span>
                <span className={`font-mono ${data.cpc.resultatNetCentimes >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                  {fmt(data.cpc.resultatNetCentimes)} MAD
                </span>
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="card p-12 text-center text-sm text-slate-500">
          Aucune donnée disponible. Créez des écritures comptables validées pour afficher le bilan.
        </div>
      )}
    </div>
  );
}
