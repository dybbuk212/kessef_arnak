import { useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import {
  autoMatch, suggestBankMatches, summarizeReconciliation,
  type LedgerBankLineInput,
} from "@kessef/reconciliation";
import { CircleCheck, Download, Lock, ShoppingBag } from "lucide-react";
import { DEMO_BANK_ACCOUNT, DEMO_ORG, type DemoBankLine, type DemoEntry } from "../lib/demo-data";
import { frDateLabel, PageHeader, type PageKey } from "../components/layout/AppShell";
import { BulkImportPage } from "./BulkImportPage";

type Props = {
  entries: DemoEntry[];
  bankLines: DemoBankLine[];
  onConfirmMatch: (bankLineId: string, ledgerLineId: string) => string;
  onUnmatch: (bankLineId: string) => void;
  onAddBankLines: (lines: DemoBankLine[]) => void;
  existingEntries: DemoEntry[];
  onImportEntries: (entries: DemoEntry[]) => void;
  onNavigate: (p: PageKey) => void;
};

export function ledgerBankLines(entries: DemoEntry[], glAccountCode = "5141"): LedgerBankLineInput[] {
  return entries
    .filter((e) => e.status === "posted")
    .flatMap((e) =>
      e.lines
        .filter((l) => l.accountCode === glAccountCode)
        .map((l) => ({
          id: l.id, entryId: e.id, pieceNumber: e.pieceNumber, entryDate: e.entryDate,
          label: l.label, debitCentimes: l.debitCentimes, creditCentimes: l.creditCentimes,
          tiersName: l.tiersName ?? null, lettrageCode: l.lettrageCode ?? null,
        })),
    );
}

/** Mini bar sparkline (KPI card 1). */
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

/** Sine-loop sparkline (KPI card 2). */
function WaveSpark() {
  let d = "M 1 14";
  for (let i = 0; i < 5; i++) d += " q 6 -13 12 0 q 6 13 12 0";
  return (
    <svg viewBox="0 0 122 28" className="h-6 w-[104px]" aria-hidden="true">
      <path d={d} fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function DotsSpark({ filledFromLeft = 4 }: { filledFromLeft?: number }) {
  return (
    <span className="flex items-center gap-1.5" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={`h-2.5 w-2.5 rounded-full border ${i === filledFromLeft ? "border-slate-800 bg-slate-800" : "border-slate-400 bg-transparent"}`} />
      ))}
    </span>
  );
}

export function BankReconciliationPage({ entries, bankLines, onConfirmMatch, onUnmatch, onAddBankLines, existingEntries, onImportEntries, onNavigate }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  const [csvText, setCsvText] = useState("");
  const [manual, setManual] = useState({ date: "2026-12-21", label: "", amount: "" });
  const [month, setMonth] = useState("2026-12");

  const ledgerLines = useMemo(() => ledgerBankLines(entries, DEMO_BANK_ACCOUNT.glAccountCode), [entries]);
  const summary = useMemo(() => summarizeReconciliation(bankLines), [bankLines]);
  const suggestions = useMemo(() => suggestBankMatches(bankLines, ledgerLines), [bankLines, ledgerLines]);
  const openLedgerCount = ledgerLines.filter((l) => !l.lettrageCode).length;
  const bestByBank = useMemo(() => {
    const map = new Map<string, (typeof suggestions)[number]>();
    for (const s of suggestions) if (!map.has(s.bankLineId)) map.set(s.bankLineId, s);
    return map;
  }, [suggestions]);
  const candidateCount = new Set(suggestions.map((s) => s.bankLineId)).size;
  const ledgerById = new Map(ledgerLines.map((l) => [l.id, l]));

  function runAutoMatch() {
    const chosen = autoMatch(bankLines, ledgerLines);
    if (chosen.length === 0) { setNotice("Aucun rapprochement automatique proposé — montants/dates à vérifier manuellement."); return; }
    const codes: string[] = [];
    for (const m of chosen) codes.push(onConfirmMatch(m.bankLineId, m.ledgerLineId));
    setNotice(`✓ ${chosen.length} ligne(s) rapprochée(s) automatiquement — lettrage : ${codes.join(", ")}.`);
  }

  function confirmSuggestion(bankLineId: string, ledgerLineId: string) {
    const code = onConfirmMatch(bankLineId, ledgerLineId);
    setNotice(`✓ Ligne rapprochée et lettrée (${code}).`);
  }

  function importCsv() {
    const parsed: DemoBankLine[] = [];
    const errors: string[] = [];
    csvText.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line || /^date[;\t,]/i.test(line)) return;
      const parts = line.split(/[;\t]/).map((s) => s.trim());
      if (parts.length < 3) { errors.push(`Ligne ${i + 1} : format attendu date;libellé;montant.`); return; }
      const [date, label, amountRaw, reference] = parts as [string, string, string, string?];
      const amount = Number(amountRaw.replace(/\s/g, "").replace(",", "."));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !label || !Number.isFinite(amount) || amount === 0) {
        errors.push(`Ligne ${i + 1} : date AAAA-MM-JJ, libellé et montant non nul requis.`); return;
      }
      parsed.push({ id: crypto.randomUUID(), valueDate: date, label, amountCentimes: Math.round(amount * 100), reference: reference || undefined });
    });
    if (parsed.length) onAddBankLines(parsed);
    setNotice(errors.length ? `⚠ ${errors.join(" ")}` : parsed.length ? `✓ ${parsed.length} ligne(s) de relevé importée(s) — lancez le rapprochement automatique.` : "Aucune ligne valide dans le texte collé.");
    if (parsed.length) setCsvText("");
  }

  function addManual() {
    const amount = Number(manual.amount.replace(/\s/g, "").replace(",", "."));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(manual.date) || !manual.label.trim() || !Number.isFinite(amount) || amount === 0) {
      setNotice("⚠ Date, libellé et montant non nul requis pour l'ajout manuel."); return;
    }
    onAddBankLines([{ id: crypto.randomUUID(), valueDate: manual.date, label: manual.label.trim(), amountCentimes: Math.round(amount * 100) }]);
    setManual({ date: "2026-12-21", label: "", amount: "" });
    setNotice("✓ Ligne de relevé ajoutée.");
  }

  const kpis = [
    {
      icon: Lock, label: "Montant net non rapproché", value: formatCentimesToMad(summary.unmatchedAmountCentimes), meta: "MAD",
      visual: <BarSpark values={bankLines.map((b) => b.amountCentimes)} />,
    },
    {
      icon: Download, label: "Lignes de relevé importées", value: `${summary.bankLineCount}`, meta: `${summary.unmatchedCount} non rapprochées`,
      visual: <WaveSpark />,
    },
    {
      icon: CircleCheck, label: "Rapprochées avec les livres", value: `${summary.matchedPercent}%`, meta: `${summary.matchedCount} / ${summary.bankLineCount}`,
      visual: (
        <svg viewBox="0 0 80 28" className="h-6 w-[84px]" aria-hidden="true">
          <path d="M 2 22 Q 18 6 34 16 T 78 10" fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="34" cy="14" r="2.4" fill="#111827" />
          <circle cx="78" cy="10" r="2.4" fill="#111827" />
        </svg>
      ),
    },
    {
      icon: ShoppingBag, label: "Écritures 5141 non lettrées", value: `${openLedgerCount}`, meta: "à rapprocher",
      visual: <DotsSpark filledFromLeft={4} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Banque"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · MAD · ${DEMO_ORG.rcCity}`}
        right={
          <>
            <div className="relative">
              <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Période"
                className="appearance-none rounded-full border border-slate-200/70 bg-white py-2.5 pl-5 pr-10 text-sm font-medium text-slate-800 shadow-[0_2px_14px_rgba(16,24,60,0.05)]">
                <option value="2026-10">Octobre 2026</option>
                <option value="2026-11">Novembre 2026</option>
                <option value="2026-12">Décembre 2026</option>
              </select>
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500">▾</span>
            </div>
            <button onClick={runAutoMatch} className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95">
              Rapprochement automatique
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

      {notice && (
        <div className="mt-4 rounded-full bg-lime-soft px-5 py-3 text-sm font-medium text-slate-800">{notice}</div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        {/* Correspondances proposées (carte pastel) */}
        <section className="relative overflow-hidden rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-6 text-slate-900 shadow-[0_10px_36px_rgba(203,160,230,0.30)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[17px] font-semibold">Correspondances proposées</h2>
            <span className="rounded-full bg-[#d9f99d] px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">Trouvées par Kessef</span>
            <span className="ml-auto text-xs text-slate-500">{candidateCount} ligne{candidateCount > 1 ? "s" : ""} avec candidat</span>
          </div>
          <div className="scroll-thin mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-3 font-medium">Relevé banque</th>
                  <th className="pb-2 pr-3 text-right font-medium">Montant MAD</th>
                  <th className="pb-2 pr-3 font-medium">Score</th>
                  <th className="pb-2 pr-3 font-medium">Pourquoi</th>
                  <th className="pb-2" />
                </tr>
              </thead>
              <tbody>
                {bankLines.filter((b) => !b.matchedLedgerLineId).map((bank) => {
                  const best = bestByBank.get(bank.id);
                  const ledger = best ? ledgerById.get(best.ledgerLineId) : undefined;
                  return (
                    <tr key={bank.id} className="border-t border-white/60">
                      <td className="py-3 pr-3">
                        <span className="font-semibold">{bank.label}</span>
                        <span className="block text-xs text-slate-500">{bank.valueDate}{bank.reference ? ` · réf. ${bank.reference}` : ""}</span>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-medium">{formatCentimesToMad(bank.amountCentimes)} MAD</td>
                      <td className="py-3 pr-3">
                        {best && ledger ? (
                          <span>
                            <span className="block font-mono text-xs font-semibold">{ledger.pieceNumber}</span>
                            <span className="mt-1 flex items-center gap-2">
                              <svg viewBox="0 0 64 8" className="h-2 w-16" aria-hidden="true"><rect width="64" height="8" rx="4" fill="#0f172a" opacity="0.15" /><rect width={Math.round(best.score * 0.64)} height="8" rx="4" fill="#0f172a" /></svg>
                              <span className="font-mono text-xs font-semibold">{best.score}%</span>
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">Aucun candidat</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-600">{best ? best.reasons.join(" · ") : "—"}</td>
                      <td className="py-3">
                        {best ? (
                          <button onClick={() => confirmSuggestion(bank.id, best.ledgerLineId)}
                            className="rounded-full bg-[#8fe14a] px-3.5 py-1.5 text-xs font-bold text-slate-900 shadow-sm transition hover:brightness-95">
                            ✓ Approuver
                          </button>
                        ) : (
                          <button onClick={() => onNavigate("journal")}
                            className="rounded-full border border-slate-900/30 bg-white/60 px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-white">
                            Associer
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {summary.unmatchedCount === 0 && (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-600">Relevé entièrement rapproché.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Importer un relevé */}
        <section className="card p-6">
          <h2 className="text-[17px] font-semibold text-slate-900">Importer un relevé (CSV collé)</h2>
          <p className="mt-1 text-[13px] text-slate-500">
            Format : <span className="font-mono">date;libellé;montant</span> — montant signé (+ encaissement / − paiement), virgule décimale acceptée.
          </p>
          <textarea value={csvText} onChange={(e) => setCsvText(e.target.value)} rows={4}
            placeholder={"2026-12-22;Virement client Omar;2 450,00\n2026-12-22;Frais bancaires;-15,00"}
            className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-[13px]" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={importCsv} className="rounded-full bg-[#141414] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-black">
              Importer les lignes
            </button>
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <input type="date" value={manual.date} onChange={(e) => setManual({ ...manual, date: e.target.value })} aria-label="Date de la ligne"
                className="rounded-full border border-slate-300 px-3 py-2 font-mono text-[13px]" />
              <input value={manual.label} onChange={(e) => setManual({ ...manual, label: e.target.value })} placeholder="Libellé" aria-label="Libellé de la ligne"
                className="w-36 rounded-full border border-slate-300 px-3 py-2 text-[13px]" />
              <input value={manual.amount} onChange={(e) => setManual({ ...manual, amount: e.target.value })} placeholder="-5100,00" aria-label="Montant de la ligne"
                className="w-28 rounded-full border border-slate-300 px-3 py-2 text-right font-mono text-[13px]" />
              <button onClick={addManual} className="rounded-full border border-slate-300 px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50">
                Ajouter
              </button>
            </span>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Compte suivi : <span className="font-mono font-semibold">{DEMO_BANK_ACCOUNT.code} · 5141</span> — en production : POST /api/ledger/bank/accounts/:id/lines (batch D1, dédup par external_id), puis .../reconciliation/auto-match.
          </p>
        </section>
      </div>

      {/* Relevé complet */}
      <section className="card mt-4 p-6">
        <h2 className="text-[17px] font-semibold text-slate-900">Relevé complet</h2>
        <div className="scroll-thin mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[13px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-2 pr-3 font-medium">Date</th><th className="pb-2 pr-3 font-medium">Libellé</th>
                <th className="pb-2 pr-3 text-right font-medium">Montant MAD</th><th className="pb-2 pr-3 font-medium">Statut</th><th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {bankLines.map((b) => {
                const ledger = b.matchedLedgerLineId ? ledgerById.get(b.matchedLedgerLineId) : undefined;
                return (
                  <tr key={b.id} className="border-t border-slate-100">
                    <td className="py-2.5 pr-3 font-mono">{b.valueDate}</td>
                    <td className="py-2.5 pr-3">{b.label}{b.reference ? <span className="text-slate-400"> · {b.reference}</span> : null}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-medium">{formatCentimesToMad(b.amountCentimes)}</td>
                    <td className="py-2.5 pr-3">
                      {b.matchedLedgerLineId
                        ? <span className="rounded-full bg-lime-soft px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">{ledger?.pieceNumber ?? "Lettrée"}{b.lettrageCode ? ` · ${b.lettrageCode}` : ""}</span>
                        : <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">Non rapprochée</span>}
                    </td>
                    <td className="py-2.5">{b.matchedLedgerLineId && <button onClick={() => onUnmatch(b.id)} className="text-xs text-slate-500 underline-offset-2 hover:underline">Détacher</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Import en masse Excel — intégré à la Banque */}
      <section className="card mt-4 p-6" id="import-excel">
        <h2 className="text-[17px] font-semibold text-slate-900">Import en masse Excel</h2>
        <p className="mt-1 text-[13px] text-slate-500">
          Modèle téléchargeable, aperçu contrôlé, écritures vérifiées débit = crédit par <span className="font-mono">packages/import-engine</span> — importées en brouillons dans le journal.
        </p>
        <div className="mt-4">
          <BulkImportPage embedded existingEntries={existingEntries} onImportEntries={onImportEntries} />
        </div>
      </section>
    </div>
  );
}
