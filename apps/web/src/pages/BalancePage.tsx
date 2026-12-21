import { useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import {
  AMORT_NATURES, buildAmortizationSchedule, computeBilan, computeLiasse, computeLiasse20, rollupStatements,
  tauxLineaireBp, type AccountMovement, type AmortisableAsset, type Liasse20, type LiasseRow,
} from "@kessef/ma-cgnc";
import { accountBalances, ACCOUNTS, DEMO_ORG, type DemoEntry } from "../lib/demo-data";
import { CircleCheck, Download, Lock, ShoppingBag } from "lucide-react";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

const labelOf = (code: string) => ACCOUNTS.find((a) => a.code === code)?.labelFr ?? code;
const fmt = (n: number) => formatCentimesToMad(n);


function LiasseLinesTable({ rows }: { rows: LiasseRow[] }) {
  const visible = rows.filter((r) => r.isTotal || r.amountCentimes !== 0);
  return (
    <table className="w-full text-left text-[13px]">
      <thead>
        <tr className="text-[11px] uppercase tracking-wide text-slate-400">
          <th className="pb-2 pr-2 font-medium">Poste</th>
          <th className="pb-2 pr-2 text-right font-medium">Exercice</th>
          <th className="pb-2 text-right font-medium">Précédent</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {visible.map((r) => (
          <tr key={r.code} className={r.isTotal ? "border-t-2 border-slate-200 font-bold" : "border-t border-slate-100"}>
            <td className="py-1.5 pr-2 font-sans text-slate-600">{r.label}</td>
            <td className="py-1.5 pr-2 text-right">{fmt(r.amountCentimes)}</td>
            <td className="py-1.5 text-right text-slate-500">{r.previousAmountCentimes === null ? "—" : fmt(r.previousAmountCentimes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const madFr = (centimes: number) => (centimes / 100).toFixed(2).replace(".", ",");

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function downloadLiasseCsv(liasse20: Liasse20) {
  const csvCell = (v: string | number | null): string => {
    if (v === null) return "";
    const s = typeof v === "number" ? madFr(v) : v;
    return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const out: string[] = [];
  for (const s of liasse20.sheets) {
    out.push(s.title);
    out.push(s.headers.map(csvCell).join(";"));
    for (const row of s.rows) out.push(row.map(csvCell).join(";"));
    out.push("");
  }
  downloadBlob(new Blob(["\ufeff" + out.join("\n")], { type: "text/csv;charset=utf-8" }), `liasse-kessef-${liasse20.exercice}.csv`);
}

async function downloadLiasseExcel(liasse20: Liasse20) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kessef";
  for (const s of liasse20.sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow([s.title]);
    ws.addRow(s.headers);
    for (const row of s.rows) ws.addRow(row.map((c) => (typeof c === "number" ? c / 100 : c)));
    ws.getColumn(1).width = 68;
    for (let i = 2; i <= s.headers.length; i++) ws.getColumn(i).width = 20;
    ws.getRow(1).font = { bold: true, size: 13 };
    ws.getRow(2).font = { bold: true };
  }
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `liasse-kessef-${liasse20.exercice}.xlsx`);
}

function AmortissementCalculator() {
  const [natureKey, setNatureKey] = useState("CORP_MOBILIER");
  const [prixMad, setPrixMad] = useState("120000");
  const [dateEntree, setDateEntree] = useState("2024-04-15");
  const [duree, setDuree] = useState(5);
  const [methode, setMethode] = useState<"lineaire" | "progressif">("lineaire");

  const nature = AMORT_NATURES.find((n) => n.key === natureKey) ?? AMORT_NATURES[0]!;
  const asset: AmortisableAsset = useMemo(() => ({
    code: `${nature.immoPrefix}5`,
    prixAcquisitionCentimes: Math.max(Math.round((Number(prixMad) || 0) * 100), 0),
    dateEntree, dureeAnnees: Math.max(Math.trunc(duree) || 1, 1), methode,
  }), [nature, prixMad, dateEntree, duree, methode]);
  const schedule = useMemo(() => buildAmortizationSchedule(asset), [asset]);

  const inputCls = "rounded-xl border border-slate-300 px-3 py-2 text-sm";
  return (
    <div className="card p-5">
      <h3 className="text-lg font-bold">Amortissements — calculateur (TAB 8 &amp; TAB 16)</h3>
      <p className="mt-1 text-sm text-slate-500">
        Linéaire = valeur à amortir ÷ durée, prorata du mois d'entrée la 1<sup>re</sup> année.
        Progressif = annuités croissantes 1·2·3…n. Dotation comptable : débit {nature.dotationAccountCode} / crédit {nature.amortAccountCode}.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-5">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">Nature (TAB 8)
          <select className={inputCls} value={natureKey} onChange={(e) => setNatureKey(e.target.value)}>
            {AMORT_NATURES.map((n) => <option key={n.key} value={n.key}>{n.label} ({n.dotationAccountCode}/{n.amortAccountCode})</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">Prix d'acquisition HT (MAD)
          <input className={inputCls} type="number" min="0" step="0.01" value={prixMad} onChange={(e) => setPrixMad(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">Date d'entrée
          <input className={inputCls} type="date" value={dateEntree} onChange={(e) => setDateEntree(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">Durée (années)
          <input className={inputCls} type="number" min="1" max="50" value={duree} onChange={(e) => setDuree(Number(e.target.value))} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">Méthode
          <select className={inputCls} value={methode} onChange={(e) => setMethode(e.target.value as "lineaire" | "progressif")}>
            <option value="lineaire">Linéaire</option>
            <option value="progressif">Progressif</option>
          </select>
        </label>
      </div>
      {methode === "lineaire" && (
        <p className="mt-2 text-xs text-slate-400">
          Taux linéaire : {(tauxLineaireBp(asset.dureeAnnees) / 100).toFixed(2).replace(".", ",")} % {nature.amortissable ? "" : "— nature non amortissable (dotation 0)"}
        </p>
      )}
      {schedule.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-[#eef9b8] px-4 py-3 text-sm text-slate-700">
          Aucun amortissement : cette nature n'est pas amortissable (terrains, immobilisations en cours) ou la valeur est nulle.
        </p>
      ) : (
        <div className="scroll-thin mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-2 pr-3 font-medium">Exercice</th>
                <th className="pb-2 pr-3 text-right font-medium">Dotation (TAB 16 col.7)</th>
                <th className="pb-2 pr-3 text-right font-medium">Cumul amortissements</th>
                <th className="pb-2 text-right font-medium">Valeur nette comptable</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {schedule.map((r) => (
                <tr key={r.annee} className="border-t border-slate-100">
                  <td className="py-2 pr-3 font-semibold">{r.annee}</td>
                  <td className="py-2 pr-3 text-right">{fmt(r.dotationCentimes)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(r.cumulCentimes)}</td>
                  <td className="py-2 text-right">{fmt(r.vncCentimes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BalancePage({ entries }: { entries: DemoEntry[] }) {
  const balances = useMemo(() => accountBalances(entries), [entries]);
  const rollup = useMemo(() => rollupStatements(balances), [balances]);
  const bilan = useMemo(() => computeBilan(balances), [balances]);
  const liasse = useMemo(() => computeLiasse(balances), [balances]);
  const liasse20 = useMemo(() => {
    const movementsForYear = (y: number): AccountMovement[] => {
      const map = new Map<string, AccountMovement>();
      for (const e of entries.filter((x) => x.status === "posted" && x.entryDate.startsWith(String(y)))) {
        for (const l of e.lines) {
          const cur = map.get(l.accountCode) ?? { code: l.accountCode, debitCentimes: 0, creditCentimes: 0 };
          cur.debitCentimes += l.debitCentimes; cur.creditCentimes += l.creditCentimes;
          map.set(l.accountCode, cur);
        }
      }
      return [...map.values()];
    };
    return computeLiasse20({
      balances,
      previousBalances: accountBalances(entries.filter((e) => e.entryDate < "2026-01-01")),
      movements: movementsForYear(2026),
      previousMovements: movementsForYear(2025),
      exercice: 2026,
      options: { societe: DEMO_ORG.legalName, ice: DEMO_ORG.ice, identifiantFiscal: DEMO_ORG.identifiantFiscal },
    });
  }, [balances, entries]);
  const td = balances.reduce((s, b) => s + b.debitCentimes, 0);
  const tc = balances.reduce((s, b) => s + b.creditCentimes, 0);
  const soldeClasse = (classes: number[]) =>
    balances.filter((b) => classes.includes(Number(b.code[0]))).reduce((s, b) => s + b.debitCentimes - b.creditCentimes, 0);
  const wavePath = "M 1 14 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0";
  const kpis = [
    {
      icon: Lock, label: "Totaux Débit / Crédit", value: fmt(td), meta: "MAD",
      visual: (
        <svg viewBox={`0 0 ${Math.max(balances.length * 7, 28)} 28`} className="h-7" aria-hidden="true">
          {balances.map((b, i) => {
            const h = Math.max(4, Math.min(24, (b.debitCentimes / Math.max(td, 1)) * 170));
            return <rect key={b.code} x={i * 7} y={28 - h} width="3.5" height={h} rx="1.75" fill="#334155" />;
          })}
        </svg>
      ),
    },
    {
      icon: Download, label: "Actif (2 + 3 + 5 débiteurs)", value: fmt(soldeClasse([2, 3, 5])), meta: "MAD",
      visual: (<svg viewBox="0 0 122 28" className="h-6 w-[104px]" aria-hidden="true"><path d={wavePath} fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" /></svg>),
    },
    {
      icon: CircleCheck, label: "Passif + Résultat net", value: fmt(-soldeClasse([1, 4]) + liasse.cpc.resultatNetCentimes), meta: `Écart ${fmt(bilan.ecartEquilibreCentimes)}`,
      visual: (
        <svg viewBox="0 0 80 28" className="h-6 w-[84px]" aria-hidden="true">
          <path d="M 2 20 Q 16 8 30 15 T 58 10 T 78 14" fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="30" cy="13" r="2.4" fill="#111827" /><circle cx="58" cy="10" r="2.4" fill="#111827" />
        </svg>
      ),
    },
    {
      icon: ShoppingBag, label: "Résultat net (CPC)", value: fmt(liasse.cpc.resultatNetCentimes), meta: "Exploitation",
      visual: (
        <span className="flex items-center gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={`h-2.5 w-2.5 rounded-full border ${i === 4 ? "border-slate-800 bg-slate-800" : "border-slate-400 bg-transparent"}`} />
          ))}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Balance"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · MAD · Balance générale & Liasse fiscale CGNC`}
        right={
          <>
            <button onClick={() => downloadLiasseCsv(liasse20)} className="rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
              Extraction CSV
            </button>
            <button onClick={() => window.print()} className="rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
              Imprimer / PDF
            </button>
            <button onClick={() => void downloadLiasseExcel(liasse20)} className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95">
              Liasse Excel (.xlsx)
            </button>
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] font-normal text-slate-600">{kpi.label}</p>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
                  <Icon className="h-4 w-4" strokeWidth={2} />
                </span>
              </div>
              <p className="mt-1 text-[27px] font-medium leading-tight tracking-tight text-slate-900">{kpi.value}</p>
              <div className="mt-4 flex items-end justify-between gap-2">
                <div className="flex h-7 items-end">{kpi.visual}</div>
                <p className="text-[12px] font-normal text-slate-500">{kpi.meta}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-2">
      <section className="card p-5">
        <h2 className="mb-3 text-[17px] font-semibold text-slate-900">Balance générale des comptes mouvementés</h2>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-2 pr-3 font-medium">Compte</th>
                <th className="pb-2 pr-3 font-medium">Libellé CGNC</th>
                <th className="pb-2 text-right font-medium">Débit</th>
                <th className="pb-2 text-right font-medium">Crédit</th>
                <th className="pb-2 text-right font-medium">Solde (D−C)</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {balances.map((b) => (
                <tr key={b.code} className="border-t border-slate-100">
                  <td className="py-2 pr-3 font-semibold">{b.code}</td>
                  <td className="py-2 pr-3 font-sans text-slate-600">{labelOf(b.code)}</td>
                  <td className="py-2 pr-3 text-right">{b.debitCentimes ? formatCentimesToMad(b.debitCentimes) : "—"}</td>
                  <td className="py-2 pr-3 text-right">{b.creditCentimes ? formatCentimesToMad(b.creditCentimes) : "—"}</td>
                  <td className={`py-2 text-right font-semibold ${(b.debitCentimes - b.creditCentimes) < 0 ? "text-slate-500" : ""}`}>
                    {formatCentimesToMad(b.debitCentimes - b.creditCentimes)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 font-mono font-semibold">
                <td className="py-2.5" colSpan={2}>Totaux</td>
                <td className="py-2.5 pr-3 text-right">{formatCentimesToMad(td)}</td>
                <td className="py-2.5 pr-3 text-right">{formatCentimesToMad(tc)}</td>
                <td className="py-2.5 text-right">{formatCentimesToMad(td - tc)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-[6px] shadow-[0_10px_36px_rgba(203,160,230,0.30)]">
        <div className="card !rounded-[1.65rem] p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-semibold text-slate-900">Bilan — Liasse fiscale (Tableau n°1)</h2>
            <span className={`ml-auto rounded-full px-3 py-1 text-[12px] font-semibold ${bilan.ecartEquilibreCentimes === 0 ? "bg-lime-soft text-slate-800" : "bg-red-100 text-red-700"}`}>
              Écart d'équilibre : {fmt(bilan.ecartEquilibreCentimes)} ✓
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Actif</p>
              {bilan.actifRows.filter((r) => !r.isTotal && r.netCentimes !== 0).map((r) => (
                <div key={r.code} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-2 text-[13px]">
                  <span className="text-slate-600">{r.label}</span>
                  <span className="font-mono font-medium text-slate-900">{fmt(r.netCentimes)}</span>
                </div>
              ))}
              <div className="flex items-baseline justify-between pt-3 text-[13px] font-bold text-slate-900">
                <span>TOTAL ACTIF NET</span><span className="font-mono">{fmt(bilan.totalActifNetCentimes)}</span>
              </div>
            </div>
            <div className="border-l border-slate-200 pl-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Passif</p>
              {bilan.passifRows.filter((r) => !r.isTotal && r.netCentimes !== 0).map((r) => (
                <div key={r.code} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-2 text-[13px]">
                  <span className="text-slate-600">{r.label}</span>
                  <span className="font-mono font-medium text-slate-900">{fmt(r.netCentimes)}</span>
                </div>
              ))}
              <div className="flex items-baseline justify-between pt-3 text-[13px] font-bold text-slate-900">
                <span>TOTAL PASSIF</span><span className="font-mono">{fmt(bilan.totalPassifCentimes)}</span>
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Actif en Brut / Amortissements &amp; provisions / Net par nature (I + II + III), Passif par masses — détail complet dans l'extraction Excel (TAB 1, 20 tableaux).
          </p>
        </div>
      </section>
      </div>

      <p className="mt-3 text-xs text-slate-400">
        Équilibre vérifié : Actif − (Passif + Résultat) = {formatCentimesToMad(rollup.totalActifCentimes - rollup.totalPassifCentimes)} MAD
        {rollup.totalActifCentimes - rollup.totalPassifCentimes === 0 ? " ✓" : " — écart dû aux comptes hors mapping (classes 8)"}
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h3 className="mb-3 text-base font-bold">CPC — Compte de produits et charges (Tableau n°2)</h3>
          <LiasseLinesTable rows={liasse.cpc.lines} />
        </div>
        <div className="card p-5">
          <h3 className="mb-3 text-base font-bold">E.S.G / Capacité d'autofinancement (Tableau n°5)</h3>
          <LiasseLinesTable rows={liasse.esg.lines} />
          <p className="mt-3 text-xs text-slate-400">
            Marge brute {fmt(liasse.esg.margeBruteCentimes)} · Valeur ajoutée {fmt(liasse.esg.valeurAjouteeCentimes)} · EBE {fmt(liasse.esg.ebeCentimes)} · CAF {fmt(liasse.esg.cafCentimes)}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <AmortissementCalculator />
      </div>
    </div>
  );
}
