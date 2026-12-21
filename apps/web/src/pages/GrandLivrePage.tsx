import { useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import { CircleCheck, Download, Lock, ShoppingBag } from "lucide-react";
import { accountBalances, ACCOUNTS, DEMO_ORG, type DemoEntry } from "../lib/demo-data";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

const labelOf = (code: string) => ACCOUNTS.find((a) => a.code === code)?.labelFr ?? code;

function BarSpark({ values }: { values: number[] }) {
  const max = Math.max(...values.map((v) => Math.abs(v)), 1);
  const w = Math.max(values.length * 7, 28);
  return (
    <svg viewBox={`0 0 ${w} 28`} className="h-7" aria-hidden="true">
      {values.map((v, i) => {
        const h = Math.max(4, (Math.abs(v) / max) * 24);
        return <rect key={i} x={i * 7} y={28 - h} width="3.5" height={h} rx="1.75" fill="#334155" />;
      })}
    </svg>
  );
}

function WaveSpark() {
  let d = "M 1 14";
  for (let i = 0; i < 5; i++) d += " q 6 -13 12 0 q 6 13 12 0";
  return (
    <svg viewBox="0 0 122 28" className="h-6 w-[104px]" aria-hidden="true">
      <path d={d} fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function GrandLivrePage({ entries }: { entries: DemoEntry[] }) {
  const balances = accountBalances(entries);
  const [accountCode, setAccountCode] = useState(balances[0]?.code ?? "3421");

  const rows = useMemo(() => {
    let running = 0;
    return entries
      .filter((e) => e.status === "posted")
      .flatMap((e) => e.lines.filter((l) => l.accountCode === accountCode).map((l) => ({ entry: e, line: l })))
      .sort((a, b) => a.entry.entryDate.localeCompare(b.entry.entryDate))
      .map((r) => {
        running += r.line.debitCentimes - r.line.creditCentimes;
        return { ...r, running };
      });
  }, [entries, accountCode]);

  const label = labelOf(accountCode);
  const totalDebit = rows.reduce((s, r) => s + r.line.debitCentimes, 0);
  const totalCredit = rows.reduce((s, r) => s + r.line.creditCentimes, 0);
  const finalSolde = rows.length ? rows[rows.length - 1]!.running : 0;

  const kpis = [
    {
      icon: Lock, label: `Total Débit (${accountCode})`, value: formatCentimesToMad(totalDebit), meta: "MAD",
      visual: <BarSpark values={rows.map((r) => r.line.debitCentimes)} />,
    },
    {
      icon: Download, label: `Total Crédit (${accountCode})`, value: formatCentimesToMad(totalCredit), meta: "MAD",
      visual: <WaveSpark />,
    },
    {
      icon: CircleCheck, label: "Solde cumulé final", value: formatCentimesToMad(finalSolde),
      meta: finalSolde === 0 ? "Soldé" : finalSolde > 0 ? "Débiteur" : "Créditeur",
      visual: (
        <svg viewBox="0 0 80 28" className="h-6 w-[84px]" aria-hidden="true">
          <path d="M 2 22 Q 20 12 38 16 T 78 8" fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="78" cy="8" r="2.4" fill="#111827" />
        </svg>
      ),
    },
    {
      icon: ShoppingBag, label: "Mouvements affichés", value: `${rows.length}`, meta: `Compte ${accountCode}`,
      visual: (
        <span className="flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={`h-2.5 w-2.5 rounded-full border ${rows.length > 0 && i === 2 ? "border-slate-800 bg-slate-800" : "border-slate-400 bg-transparent"}`} />
          ))}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Grand Livre"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · MAD · Mouvements d'un compte avec solde cumulé`}
        right={
          <>
            <select value={accountCode} onChange={(e) => setAccountCode(e.target.value)} aria-label="Compte"
              className="appearance-none rounded-full border border-slate-200/70 bg-white py-2.5 pl-5 pr-10 text-sm font-medium text-slate-800 shadow-[0_2px_14px_rgba(16,24,60,0.05)]">
              {balances.map((b) => (
                <option key={b.code} value={b.code}>{b.code} — {labelOf(b.code)}</option>
              ))}
            </select>
            <button onClick={() => window.print()} className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95">
              Exporter PDF
            </button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[1fr_300px]">
        <section className="rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-[6px] shadow-[0_10px_36px_rgba(203,160,230,0.30)]">
          <div className="card !rounded-[1.65rem] p-6">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-mono text-lg font-bold text-slate-900">{accountCode} <span className="font-sans text-base font-normal text-slate-600">· {label}</span></h2>
              <code className="no-print rounded-full bg-lime-soft px-3 py-1 font-mono text-[11px] font-medium text-slate-700">
                GET /api/ledger/reports/grand-livre?accountCode={accountCode}
              </code>
            </div>
            <div className="mb-3 mt-4 hidden print:block">
              <p className="text-base font-bold">{DEMO_ORG.legalName} — Grand Livre · Compte {accountCode}</p>
              <p className="text-xs text-slate-500">ICE {DEMO_ORG.ice} · Extrait généré le {new Date().toLocaleDateString("fr-FR")} · Montants en MAD</p>
            </div>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                    <th className="pb-2 pr-3 font-medium">Date</th>
                    <th className="pb-2 pr-3 font-medium">Pièce</th>
                    <th className="pb-2 pr-3 font-medium">Libellé</th>
                    <th className="pb-2 pr-3 text-right font-medium">Débit</th>
                    <th className="pb-2 pr-3 text-right font-medium">Crédit</th>
                    <th className="pb-2 text-right font-medium">Solde cumulé</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {rows.length === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center font-sans text-slate-400">Aucun mouvement validé sur ce compte.</td></tr>
                  )}
                  {rows.map(({ entry, line, running }) => (
                    <tr key={line.id} className="border-t border-slate-100">
                      <td className="py-2.5 pr-3">{entry.entryDate}</td>
                      <td className="py-2.5 pr-3">{entry.pieceNumber}</td>
                      <td className="py-2.5 pr-3 font-sans text-slate-600">{line.label}{line.tiersName ? ` — ${line.tiersName}` : ""}</td>
                      <td className="py-2.5 pr-3 text-right">{line.debitCentimes ? formatCentimesToMad(line.debitCentimes) : "—"}</td>
                      <td className="py-2.5 pr-3 text-right">{line.creditCentimes ? formatCentimesToMad(line.creditCentimes) : "—"}</td>
                      <td className="py-2.5 text-right font-semibold">{formatCentimesToMad(running)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-400">
              <span>Kessef — comptabilité marocaine (CGNC) · montants en centimes, jamais en flottants</span>
              <span>{DEMO_ORG.legalName} · ICE {DEMO_ORG.ice} · {DEMO_ORG.city}</span>
            </div>
          </div>
        </section>

        <aside className="card no-print p-5">
          <h3 className="text-[15px] font-semibold text-slate-900">Comptes CGNC</h3>
          <ul className="mt-2">
            {balances.slice(0, 14).map((b) => (
              <li key={b.code}>
                <button onClick={() => setAccountCode(b.code)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition ${b.code === accountCode ? "bg-lime-soft font-semibold text-slate-900" : "text-slate-600 hover:bg-slate-50"}`}>
                  <span className="truncate"><span className="font-mono font-semibold">{b.code}</span> — {labelOf(b.code)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-400">Seuls les comptes mouvementés apparaissent — le plan complet est dans « Plan comptable ».</p>
        </aside>
      </div>
    </div>
  );
}
