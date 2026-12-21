import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { classifyInvoice } from "@kessef/ma-cgnc";
import {
  completeJjmmDate,
  formatCentimesToMad,
  formatPieceNumber,
  parseMadToCentimes,
  parsePieceNumber,
  repeatedLabel,
  shouldAutoPieceNumber,
  validateEntry,
} from "@kessef/ledger-engine";
import type { CgncAccountSeed } from "@kessef/ma-cgnc";
import type { DemoEntry, DemoLine } from "../../lib/demo-data";
import { AccountPicker } from "./AccountPicker";
import { BalanceFooter } from "./BalanceFooter";

type DraftLine = { id: string; accountCode: string; label: string; debitInput: string; creditInput: string };

type Props = {
  accounts: readonly CgncAccountSeed[];
  journals: readonly { id: string; code: string; label: string }[];
  fiscalYear: number;
  existingEntries: DemoEntry[];
  onPosted: (entry: DemoEntry) => void;
};

const emptyLine = (): DraftLine => ({
  id: crypto.randomUUID(), accountCode: "", label: "", debitInput: "", creditInput: "",
});

function nextSeqFor(entries: DemoEntry[], journalCode: string, fiscalYear: number): number {
  let max = 0;
  for (const e of entries) {
    if (e.journalCode !== journalCode) continue;
    const p = parsePieceNumber(e.pieceNumber);
    if (p && Number(p.yearCode) === fiscalYear) max = Math.max(max, p.seq);
  }
  return max + 1;
}

/**
 * Libremen-style keyboard-first journal grid:
 *  - Date JJMM + Tab/Enter  -> YYYY-MM-DD (fiscal year)
 *  - Space on N° Pièce      -> auto number (server assigns atomically in prod)
 *  - Space on empty Libellé -> repeat previous line's label
 *  - "=" in empty Débit/Crédit -> fills the exact balancing amount (centimes)
 *  - Ctrl+Enter             -> validate/post (blocked while unbalanced)
 * Validation mirrors packages/ledger-engine + the D1 trigger trg_block_unbalanced_post.
 */
export function JournalGrid({ accounts, journals, fiscalYear, existingEntries, onPosted }: Props) {
  const [journalCode, setJournalCode] = useState("VT");
  const [dateInput, setDateInput] = useState(`${fiscalYear}-12-21`);
  const [pieceInput, setPieceInput] = useState("");
  const [autoPiece, setAutoPiece] = useState(false);
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine(), emptyLine(), emptyLine()]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const accountRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const nextSeq = nextSeqFor(existingEntries, journalCode, fiscalYear);
  const nextPiecePreview = formatPieceNumber(journalCode, fiscalYear, nextSeq);

  const computed = useMemo(() => {
    const parsed = lines.map((l) => {
      const debit = parseMadToCentimes(l.debitInput);
      const credit = parseMadToCentimes(l.creditInput);
      return {
        ...l,
        debitCentimes: Number.isNaN(debit) ? 0 : debit,
        creditCentimes: Number.isNaN(credit) ? 0 : credit,
        invalid: Number.isNaN(debit) || Number.isNaN(credit),
      };
    });
    const totalDebit = parsed.reduce((s, l) => s + l.debitCentimes, 0);
    const totalCredit = parsed.reduce((s, l) => s + l.creditCentimes, 0);
    const active = parsed.filter((l) => l.accountCode.trim() && (l.debitCentimes > 0 || l.creditCentimes > 0));
    const hasInvalid = parsed.some((l) => l.invalid);
    const isBalanced = !hasInvalid && active.length >= 2 && totalDebit > 0 && totalDebit === totalCredit;
    return { parsed, totalDebit, totalCredit, diff: totalDebit - totalCredit, active, hasInvalid, isBalanced };
  }, [lines]);

  function updateLine(id: string, patch: Partial<DraftLine>) {
    setError(null);
    setLines((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function addLine() {
    const n = emptyLine();
    setLines((p) => [...p, n]);
    requestAnimationFrame(() => accountRefs.current[n.id]?.focus());
  }
  function removeLine(id: string) {
    setLines((p) => (p.length <= 2 ? p : p.filter((r) => r.id !== id)));
  }

  function completeDate() {
    const done = completeJjmmDate(dateInput, fiscalYear);
    if (done) setDateInput(done);
  }

  function onLabelKeyDown(e: KeyboardEvent<HTMLInputElement>, idx: number) {
    const rep = repeatedLabel(e.key, lines[idx]!.label, lines[idx - 1]?.label);
    if (rep) {
      e.preventDefault();
      updateLine(lines[idx]!.id, { label: rep });
    }
  }

  function onAmountKeyDown(e: KeyboardEvent<HTMLInputElement>, idx: number, side: "debit" | "credit") {
    const row = lines[idx]!;
    const current = side === "debit" ? row.debitInput : row.creditInput;
    if (e.key === "=" && current.trim() === "" && computed.diff !== 0) {
      e.preventDefault();
      const needed = side === "debit" && computed.diff < 0 ? -computed.diff : side === "credit" && computed.diff > 0 ? computed.diff : 0;
      if (needed > 0) {
        const formatted = formatCentimesToMad(needed);
        updateLine(row.id, side === "debit" ? { debitInput: formatted, creditInput: "" } : { creditInput: formatted, debitInput: "" });
      }
    }
    if (e.key === "Tab" && !e.shiftKey && idx === lines.length - 1) {
      // last cell of the grid: Tab on an empty last row adds a fresh line
      if (!row.accountCode && !row.debitInput && !row.creditInput) return;
    }
  }

  function submit(postImmediately: boolean) {
    setError(null); setNotice(null);
    const isoDate = completeJjmmDate(dateInput, fiscalYear) ?? dateInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      setError("INVALID_DATE — Saisissez une date JJMM (ex. 2112) ou AAAA-MM-JJ."); return;
    }
    const checkLines = computed.active.map((l) => ({
      accountCode: l.accountCode.trim(),
      label: l.label.trim() || `Écriture ${journalCode}`,
      debitCentimes: l.debitCentimes, creditCentimes: l.creditCentimes,
    }));
    const result = validateEntry(checkLines);
    if (postImmediately && !result.ok) {
      setError(`ENTRY_UNBALANCED — Débit ${formatCentimesToMad(result.totalDebitCentimes)} ≠ Crédit ${formatCentimesToMad(result.totalCreditCentimes)} MAD. Validation bloquée (comme le trigger D1).`);
      return;
    }
    if (computed.active.length < 2) { setError("ENTRY_REQUIRES_AT_LEAST_TWO_LINES — Ajoutez au moins deux lignes."); return; }

    const useAuto = autoPiece || pieceInput.trim() === "";
    const pieceNumber = useAuto ? nextPiecePreview : pieceInput.trim();
    const entry: DemoEntry = {
      id: crypto.randomUUID(), journalCode, pieceNumber, entryDate: isoDate,
      reference: reference.trim() || undefined,
      status: postImmediately ? "posted" : "draft",
      lines: checkLines.map((l): DemoLine => ({
        id: crypto.randomUUID(), accountCode: l.accountCode, label: l.label,
        debitCentimes: l.debitCentimes, creditCentimes: l.creditCentimes, lettrageCode: null,
      })),
    };
    onPosted(entry);
    setNotice(`Pièce ${pieceNumber} enregistrée (${postImmediately ? "validée" : "brouillon"}) — ${formatCentimesToMad(entry.lines.reduce((s, l) => s + l.debitCentimes, 0))} MAD.`);
    setPieceInput(""); setAutoPiece(false); setReference("");
    setLines([emptyLine(), emptyLine(), emptyLine()]);
  }

  return (
    <div className="card p-5" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); submit(true); } }}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Saisie rapide — clavier d'abord</h2>
        <span className="rounded-full bg-[#eef9b8] px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">Mode démo local</span>
        <span className="ml-auto hidden text-xs text-slate-500 lg:block">
          <kbd className="rounded bg-slate-100 px-1">2112</kbd>+Tab date · <kbd className="rounded bg-slate-100 px-1">Espace</kbd> n° pièce / libellé · <kbd className="rounded bg-slate-100 px-1">=</kbd> équilibrer · <kbd className="rounded bg-slate-100 px-1">Ctrl+Entrée</kbd> valider
        </span>
      </div>
      <p className="mb-4 text-[13px] text-slate-500">
        Hérité du workflow Libremen : aucune souris nécessaire. Le worker (prod) ré-applique les mêmes règles et le trigger SQLite bloque toute écriture déséquilibrée.
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Journal
          <select value={journalCode} onChange={(e) => { setJournalCode(e.target.value); setPieceInput(""); setAutoPiece(false); }}
            className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm">
            {journals.map((j) => <option key={j.id} value={j.code}>{j.code} — {j.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Date (JJMM + Tab)
          <input value={dateInput} onChange={(e) => setDateInput(e.target.value)} onBlur={completeDate}
            onKeyDown={(e) => { if (e.key === "Tab" || e.key === "Enter") completeDate(); }}
            placeholder="2112" className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          N° Pièce (Espace = auto)
          <input value={pieceInput}
            onChange={(e) => { setPieceInput(e.target.value); setAutoPiece(false); }}
            onKeyDown={(e) => { if (shouldAutoPieceNumber(pieceInput, e.key)) { e.preventDefault(); setPieceInput(nextPiecePreview); setAutoPiece(true); } }}
            placeholder={nextPiecePreview} className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Référence facture
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="FA-2026-014"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </label>
      </div>

      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="pb-2 pr-2 font-medium">Compte CGNC</th>
              <th className="pb-2 pr-2 font-medium">Libellé (Espace = copier)</th>
              <th className="w-36 pb-2 pr-2 font-medium">Débit MAD (=)</th>
              <th className="w-36 pb-2 pr-2 font-medium">Crédit MAD (=)</th>
              <th className="w-10 pb-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((row, idx) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="py-1.5 pr-2 align-top">
                  <AccountPicker accounts={accounts} value={row.accountCode}
                    onChange={(code) => updateLine(row.id, { accountCode: code })}
                    inputRef={(el) => { accountRefs.current[row.id] = el; }} />
                </td>
                <td className="py-1.5 pr-2 align-top">
                  <input value={row.label} onChange={(e) => updateLine(row.id, { label: e.target.value })}
                    onKeyDown={(e) => onLabelKeyDown(e, idx)}
                    placeholder={idx > 0 ? "Espace = répéter le libellé précédent" : "Libellé de l'écriture"}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  {(() => {
                    const s = classifyInvoice({ label: row.label, journalCode });
                    return s && row.label.trim().length >= 4 && row.accountCode !== s.mainAccountCode ? (
                      <button type="button" title={s.reason}
                        onClick={() => updateLine(row.id, { accountCode: s.mainAccountCode })}
                        className="no-print mt-1.5 rounded-full bg-lime-soft px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:brightness-95">
                        Compte suggéré : {s.mainAccountCode} — {s.mainAccountLabel}
                        {s.tiersAccountCode ? ` · tiers ${s.tiersAccountCode}` : ""}{s.vatAccountCode ? ` · TVA ${s.vatAccountCode}` : ""}
                      </button>
                    ) : null;
                  })()}
                </td>
                <td className="py-1.5 pr-2 align-top">
                  <input value={row.debitInput} inputMode="decimal"
                    onChange={(e) => updateLine(row.id, { debitInput: e.target.value, creditInput: e.target.value ? "" : row.creditInput })}
                    onKeyDown={(e) => onAmountKeyDown(e, idx, "debit")}
                    placeholder="0,00" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-right font-mono text-sm" />
                </td>
                <td className="py-1.5 pr-2 align-top">
                  <input value={row.creditInput} inputMode="decimal"
                    onChange={(e) => updateLine(row.id, { creditInput: e.target.value, debitInput: e.target.value ? "" : row.debitInput })}
                    onKeyDown={(e) => onAmountKeyDown(e, idx, "credit")}
                    placeholder="0,00" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-right font-mono text-sm" />
                </td>
                <td className="py-1.5 align-top">
                  <button type="button" onClick={() => removeLine(row.id)} title="Supprimer la ligne"
                    className="rounded-lg px-2 py-2 text-slate-400 hover:bg-red-50 hover:text-red-600">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3">
        <button type="button" onClick={addLine} className="text-[13px] font-medium text-slate-600 underline-offset-2 hover:underline">
          + Ajouter une ligne
        </button>
      </div>

      <div className="mt-4">
        <BalanceFooter totalDebitCentimes={computed.totalDebit} totalCreditCentimes={computed.totalCredit}
          isBalanced={computed.isBalanced} activeLineCount={computed.active.length}
          hasInvalidAmount={computed.hasInvalid && lines.some((l) => l.debitInput || l.creditInput)} />
      </div>

      {error && <div className="mt-3 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>}
      {notice && <div className="mt-3 rounded-2xl bg-[#eef9b8] px-4 py-3 text-sm font-medium text-slate-800">✓ {notice}</div>}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={computed.active.length < 2} onClick={() => submit(false)}
          className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">
          Enregistrer brouillon
        </button>
        <button type="button" disabled={!computed.isBalanced} onClick={() => submit(true)}
          className="rounded-full bg-[#141414] px-6 py-2.5 text-sm font-semibold text-white hover:bg-black disabled:cursor-not-allowed disabled:bg-slate-300">
          Valider l'écriture {"(Ctrl+Entrée)"}
        </button>
      </div>
    </div>
  );
}
