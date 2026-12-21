import { useMemo, useState } from "react";
import { ACCOUNTS, DEMO_ORG } from "../lib/demo-data";
import { Search } from "lucide-react";
import { bilanLineFor } from "@kessef/ma-cgnc";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

const CLASS_LABELS: Record<number, string> = {
  1: "Financement permanent", 2: "Actif immobilisé", 3: "Actif circulant (hors trésorerie)",
  4: "Passif circulant (hors trésorerie)", 5: "Trésorerie", 6: "Charges", 7: "Produits", 8: "Résultats (résumé)",
};

export function ChartOfAccountsPage() {
  const [query, setQuery] = useState("");
  const [cls, setCls] = useState<number | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ACCOUNTS.filter((a) =>
      (cls === null || a.cgncClass === cls) &&
      (!q || a.code.includes(q) || a.labelFr.toLowerCase().includes(q)),
    );
  }, [query, cls]);

  function exportCsv() {
    const head = ["Code", "Libellé", "Libellé AR", "Classe", "Sens normal", "TVA", "Lettable", "États financiers"];
    const lines = rows.map((a) => [
      a.code, a.labelFr, a.labelAr ?? "", String(a.cgncClass), a.normalSide === "debit" ? "Débit" : "Crédit",
      a.vatRateBp != null ? `${a.vatRateBp / 100}%` : "—", a.isReconcilable ? "Oui" : "Non",
      a.allowDirectPosting ? (bilanLineFor(a.code) ?? "CPC") : "Saisie bloquée",
    ].map((v) => (/[";\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(";"));
    const blob = new Blob(["\ufeff" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "plan-comptable-cgnc.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader
        title="Plan comptable CGNC"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · Référentiel marocain (packages/ma-cgnc) · Classe 8 en résumé`}
        right={
          <>
            <div className="relative">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher (3421, TVA, clients…)" aria-label="Rechercher un compte"
                className="w-72 rounded-full border border-slate-200/70 bg-white py-2.5 pl-4 pr-10 text-sm shadow-[0_2px_14px_rgba(16,24,60,0.05)]" />
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
            <button onClick={exportCsv} className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95">
              Exporter CSV
            </button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <button onClick={() => setCls(null)} className={`rounded-full px-4 py-2 text-[13px] ${cls === null ? "bg-[#8fe14a] font-semibold text-slate-900" : "bg-white font-medium text-slate-600 shadow-sm"}`}>
          Toutes les classes ({ACCOUNTS.length})
        </button>
        {[1, 2, 3, 4, 5, 6, 7, 8].map((c) => (
          <button key={c} onClick={() => setCls(c)} className={`rounded-full px-4 py-2 text-[13px] ${cls === c ? "bg-[#8fe14a] font-semibold text-slate-900" : "bg-white font-medium text-slate-600 shadow-sm"}`}>
            {c} · {CLASS_LABELS[c]}
          </button>
        ))}
      </div>

      <div className="rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-[6px] shadow-[0_10px_36px_rgba(203,160,230,0.30)]">
      <div className="card !rounded-[1.65rem] p-5">
        <div className="scroll-thin max-h-[560px] overflow-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="sticky top-0 bg-white">
              <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-2 pr-3 font-medium">Code</th>
                <th className="pb-2 pr-3 font-medium">Libellé</th>
                <th className="pb-2 pr-3 font-medium">Classe</th>
                <th className="pb-2 pr-3 font-medium">Sens normal</th>
                <th className="pb-2 pr-3 font-medium">TVA</th>
                <th className="pb-2 pr-3 font-medium">Lettrable</th>
                <th className="pb-2 font-medium">États financiers</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.code} className="border-t border-slate-100">
                  <td className="py-2 pr-3 font-mono font-semibold">{a.code}</td>
                  <td className="py-2 pr-3">{a.labelFr}{a.labelAr ? <span className="text-slate-400"> · {a.labelAr}</span> : null}</td>
                  <td className="py-2 pr-3"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium">{a.cgncClass}</span></td>
                  <td className="py-2 pr-3 text-slate-500">{a.normalSide === "debit" ? "Débit" : "Crédit"}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">{a.vatRateBp != null ? `${a.vatRateBp / 100}%` : "—"}</td>
                  <td className="py-2 pr-3">{a.isReconcilable ? <span className="rounded-full bg-lime-soft px-2 py-0.5 text-[11px] font-semibold text-slate-700">Oui</span> : <span className="text-slate-300">—</span>}</td>
                  <td className="py-2">
                    {a.allowDirectPosting
                      ? <span className="font-mono text-[11px] text-slate-500">{bilanLineFor(a.code) ?? "CPC"}</span>
                      : <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">Saisie bloquée</span>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-400">Aucun compte ne correspond à la recherche.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      </div>
    </div>
  );
}
