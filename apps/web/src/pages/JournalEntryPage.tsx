import { formatCentimesToMad } from "@kessef/ledger-engine";
import { FISCAL_YEAR, JOURNALS, entryTotals, type DemoEntry } from "../lib/demo-data";
import { ACCOUNTS } from "../lib/demo-data";
import { JournalGrid } from "../components/journal-grid/JournalGrid";
import { Printer } from "lucide-react";
import { DEMO_ORG } from "../lib/demo-data";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

type Props = {
  entries: DemoEntry[];
  onPosted: (e: DemoEntry) => void;
  onReverse: (id: string) => void;
};

export function JournalEntryPage({ entries, onPosted, onReverse }: Props) {
  return (
    <div>
      <PageHeader
        title="Journal de saisie"
        subtitle={`${frDateLabel()} · Date JJMM · Espace n° de pièce / libellé · « = » pour équilibrer`}
        right={
          <>
            <button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
              <Printer className="h-4 w-4" /> Exporter PDF
            </button>
            <button onClick={() => { const g = document.getElementById("journal-saisie"); g?.scrollIntoView({ behavior: "smooth", block: "center" }); window.setTimeout(() => g?.querySelector<HTMLInputElement>("input")?.focus(), 350); }}
              className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95">
              Nouvelle pièce
            </button>
          </>
        }
      />
      <div className="no-print" id="journal-saisie">
        <JournalGrid accounts={ACCOUNTS} journals={JOURNALS} fiscalYear={FISCAL_YEAR} existingEntries={entries} onPosted={onPosted} />
      </div>

      <section className="card mt-5 p-5">
        <div className="mb-3 hidden print:block">
          <p className="text-base font-bold">{DEMO_ORG.legalName} — Journal des écritures</p>
          <p className="text-xs text-slate-500">ICE {DEMO_ORG.ice} · Extrait généré le {new Date().toLocaleDateString("fr-FR")} · Montants en MAD</p>
        </div>
        <h2 className="no-print mb-3 text-lg font-semibold">Écritures récentes</h2>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-[13px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-2 pr-3 font-medium">Pièce</th>
                <th className="pb-2 pr-3 font-medium">Date</th>
                <th className="pb-2 pr-3 font-medium">Réf.</th>
                <th className="pb-2 pr-3 font-medium">Libellés</th>
                <th className="pb-2 pr-3 text-right font-medium">Débit MAD</th>
                <th className="pb-2 pr-3 font-medium">Statut</th>
                <th className="no-print pb-2" />
              </tr>
            </thead>
            <tbody>
              {[...entries].reverse().map((e) => {
                const t = entryTotals(e);
                return (
                  <tr key={e.id} className="border-t border-slate-100">
                    <td className="py-2.5 pr-3 font-mono font-medium">{e.pieceNumber}</td>
                    <td className="py-2.5 pr-3 font-mono">{e.entryDate}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{e.reference ?? "—"}</td>
                    <td className="max-w-[280px] truncate py-2.5 pr-3 text-slate-600">
                      {e.lines.map((l) => `${l.accountCode} ${l.label}`).join(" · ")}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatCentimesToMad(t.debit)}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${e.status === "posted" ? "bg-[#d9ff3f] text-[#141414]" : "bg-amber-100 text-amber-800"}`}>
                        {e.status === "posted" ? "Validée" : "Brouillon"}
                      </span>
                    </td>
                    <td className="no-print py-2.5">
                      {e.status === "posted" && (
                        <button onClick={() => onReverse(e.id)} className="text-xs font-medium text-slate-500 underline-offset-2 hover:underline" title="Contrepassation">
                          Contrepasser
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Une écriture validée est immuable : on la contrepasse (POST /entries/:id/reverse), on ne la modifie jamais.
        </p>
      </section>
    </div>
  );
}
