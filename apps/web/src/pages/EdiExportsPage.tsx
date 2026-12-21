import { useMemo, useState } from "react";
import { buildSimplIsXml, buildSimplTvaXml, resolvePeriodRange } from "@kessef/ma-edi";
import { DEMO_ORG, type DemoEntry } from "../lib/demo-data";
import { PageHeader } from "../components/layout/AppShell";

type Kind = "SIMPL_IS" | "SIMPL_TVA";

export function EdiExportsPage({ entries }: { entries: DemoEntry[] }) {
  const [kind, setKind] = useState<Kind>("SIMPL_TVA");
  const [periodCode, setPeriodCode] = useState("2026-12");

  const xml = useMemo(() => {
    try {
      const period = resolvePeriodRange(periodCode);
      const lines = entries
        .filter((e) => e.status === "posted" && e.entryDate >= period.startDate && e.entryDate <= period.endDate)
        .flatMap((e) => e.lines.map((l) => ({
          accountCode: l.accountCode, label: l.label,
          debitCentimes: l.debitCentimes, creditCentimes: l.creditCentimes,
          vatCode: null, entryDate: e.entryDate, pieceNumber: e.pieceNumber, reference: e.reference ?? null,
        })));
      const org = { ice: DEMO_ORG.ice, identifiantFiscal: DEMO_ORG.identifiantFiscal, legalName: DEMO_ORG.legalName };
      return kind === "SIMPL_IS" ? buildSimplIsXml(org, period, lines) : buildSimplTvaXml(org, period, lines);
    } catch (err) {
      return `Erreur de période : ${err instanceof Error ? err.message : String(err)}`;
    }
  }, [kind, periodCode, entries]);

  function download() {
    const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${kind === "SIMPL_IS" ? "SIMPL-IS" : "SIMPL-TVA"}-${periodCode}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader
        title="Exports EDI — DGI"
        subtitle="Générés localement par packages/ma-edi à partir des écritures validées (centimes entiers → décimales XML, échappement XML). En production, ce travail part dans la queue kessef-edi-jobs et le fichier est stocké dans R2."
        right={
          <button onClick={download} className="rounded-full bg-[#141414] px-5 py-2.5 text-sm font-semibold text-white">
            ⬇ Télécharger le XML
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["SIMPL_TVA", "SIMPL_IS"] as Kind[]).map((k) => (
          <button key={k} onClick={() => setKind(k)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === k ? "bg-[#d9ff3f] text-[#141414]" : "bg-white text-slate-600 shadow-sm"}`}>
            {k === "SIMPL_TVA" ? "SIMPL-TVA (mensuel / trimestriel)" : "SIMPL-IS (liasse annuelle)"}
          </button>
        ))}
        <select value={periodCode} onChange={(e) => setPeriodCode(e.target.value)}
          className="rounded-full border border-slate-300 bg-white px-4 py-2 font-mono text-sm shadow-sm">
          <option value="2026-12">2026-12 (décembre)</option>
          <option value="2026-Q4">2026-Q4 (trimestre)</option>
          <option value="2026">2026 (exercice annuel)</option>
        </select>
        <span className="ml-auto text-xs text-slate-400">{DEMO_ORG.legalName} · IF {DEMO_ORG.identifiantFiscal} · ICE {DEMO_ORG.ice}</span>
      </div>

      <div className="overflow-hidden rounded-[26px] bg-[#141414] shadow-xl">
        <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#d9ff3f]" />
          <span className="font-mono text-xs text-slate-300">{kind === "SIMPL_IS" ? "SIMPL-IS" : "SIMPL-TVA"}-{periodCode}.xml — aperçu en direct</span>
          <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-300">packages/ma-edi</span>
        </div>
        <pre className="scroll-thin max-h-[520px] overflow-auto p-5 font-mono text-[12.5px] leading-relaxed text-lime-100">{xml}</pre>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        ⚠ Vérifiez les noms d'éléments XML contre le cahier des charges DGI EDI en vigueur avant dépôt sur le portail SIMPL — la structure est fidèle à winner-compta-maroc, nettoyée en TypeScript.
      </p>
    </div>
  );
}
