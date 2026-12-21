/**
 * Bank reconciliation matching (rapprochement bancaire).
 * Pure suggestion engine — the same code runs in the web demo, the API
 * (POST /ledger/bank/auto-match) and tests. A human confirms every match;
 * confirming stamps a lettrage code on the ledger line (see lettrage.ts).
 *
 * Sign convention (bank perspective):
 *   bank line  amountCentimes > 0  = money in,  < 0 = money out
 *   ledger GL bank line (5141/5161 asset accounts): debit = money in (+),
 *   credit = money out (−)  — e.g. paying a supplier credits 5141.
 * A candidate pair must have the exact same signed amount.
 */

export type BankLineInput = {
  id: string;
  valueDate: string; // ISO YYYY-MM-DD
  label: string;
  amountCentimes: number; // signed, bank perspective
  reference?: string | null;
  matchedLedgerLineId?: string | null;
};

export type LedgerBankLineInput = {
  id: string; // entry_lines.id on a class-5 bank/cash account
  entryId: string;
  pieceNumber: string;
  entryDate: string; // ISO
  label: string;
  debitCentimes: number;
  creditCentimes: number;
  tiersName?: string | null;
  lettrageCode?: string | null;
};

export type BankMatchSuggestion = {
  bankLineId: string;
  ledgerLineId: string;
  entryId: string;
  pieceNumber: string;
  amountCentimes: number; // absolute value, centimes
  dateDiffDays: number;
  score: number; // 0..100
  reasons: string[];
};

export function ledgerSignedAmount(line: Pick<LedgerBankLineInput, "debitCentimes" | "creditCentimes">): number {
  return line.debitCentimes - line.creditCentimes;
}

function daysBetween(aIso: string, bIso: string): number {
  const a = Date.parse(`${aIso}T00:00:00Z`);
  const b = Date.parse(`${bIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.round((a - b) / 86_400_000));
}

function tokenize(text: string): Set<string> {
  // Manual scan instead of regexes over uncontrolled labels (CodeQL-safe):
  // lowercase, strip diacritics, split on anything that is not [a-z0-9].
  const tokens = new Set<string>();
  let current = "";
  const flush = () => { if (current.length >= 3) tokens.add(current); current = ""; };
  for (const ch of text.toLowerCase()) {
    for (const part of ch.normalize("NFD")) {
      const cp = part.codePointAt(0) ?? 0;
      if (cp >= 0x300 && cp <= 0x36f) continue;
      if ((cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57)) current += part;
      else flush();
    }
  }
  flush();
  return tokens;
}

function labelOverlap(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / Math.max(ta.size, tb.size); // 0..1
}

/**
 * Suggest 1-to-1 ledger candidates for each unmatched bank line.
 * Exact signed amount is mandatory; score ranks date proximity, label
 * similarity, reference and tiers-name hits. Already-lettered ledger
 * lines and already-matched bank lines are excluded.
 */
export function suggestBankMatches(
  bankLines: readonly BankLineInput[],
  ledgerLines: readonly LedgerBankLineInput[],
  opts: { maxDateDiffDays?: number } = {},
): BankMatchSuggestion[] {
  const maxDateDiff = opts.maxDateDiffDays ?? 31;
  const openLedger = ledgerLines.filter((l) => !l.lettrageCode);

  const suggestions: BankMatchSuggestion[] = [];
  for (const bank of bankLines) {
    if (bank.matchedLedgerLineId) continue;
    if (!Number.isSafeInteger(bank.amountCentimes) || bank.amountCentimes === 0) continue;

    for (const ledger of openLedger) {
      if (ledgerSignedAmount(ledger) !== bank.amountCentimes) continue;
      const dateDiffDays = daysBetween(bank.valueDate, ledger.entryDate);
      if (dateDiffDays > maxDateDiff) continue;

      const reasons: string[] = ["Montant exact"];
      let score = 50;
      if (dateDiffDays === 0) { score += 20; reasons.push("Même date"); }
      else if (dateDiffDays <= 2) { score += 15; reasons.push(`Écart de date : ${dateDiffDays} j`); }
      else if (dateDiffDays <= 7) { score += 10; reasons.push(`Écart de date : ${dateDiffDays} j`); }
      else { score += 5; reasons.push(`Écart de date : ${dateDiffDays} j`); }

      const overlap = Math.max(
        labelOverlap(bank.label, ledger.label),
        ledger.tiersName ? labelOverlap(bank.label, ledger.tiersName) : 0,
      );
      if (overlap > 0) {
        const points = Math.round(overlap * 20);
        score += points;
        reasons.push(overlap >= 0.5 ? "Libellé / tiers concordant" : "Libellé partiellement concordant");
      }

      if (bank.reference && ledger.pieceNumber.toLowerCase().includes(bank.reference.trim().toLowerCase()) && bank.reference.trim() !== "") {
        score += 10;
        reasons.push("Référence pièce concordante");
      }

      suggestions.push({
        bankLineId: bank.id,
        ledgerLineId: ledger.id,
        entryId: ledger.entryId,
        pieceNumber: ledger.pieceNumber,
        amountCentimes: Math.abs(bank.amountCentimes),
        dateDiffDays,
        score: Math.min(100, score),
        reasons,
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score || a.dateDiffDays - b.dateDiffDays);
}

/** Greedy 1-to-1 assignment: take the best suggestion, drop its rivals, repeat. */
export function autoMatch(bankLines: readonly BankLineInput[], ledgerLines: readonly LedgerBankLineInput[]): BankMatchSuggestion[] {
  const pool = suggestBankMatches(bankLines, ledgerLines);
  const usedBank = new Set<string>();
  const usedLedger = new Set<string>();
  const chosen: BankMatchSuggestion[] = [];
  for (const s of pool) {
    if (usedBank.has(s.bankLineId) || usedLedger.has(s.ledgerLineId)) continue;
    usedBank.add(s.bankLineId);
    usedLedger.add(s.ledgerLineId);
    chosen.push(s);
  }
  return chosen;
}

export type ReconciliationSummary = {
  bankLineCount: number;
  matchedCount: number;
  unmatchedCount: number;
  matchedPercent: number;
  unmatchedAmountCentimes: number; // signed sum of unmatched bank lines
  netAmountCentimes: number;
};

export function summarizeReconciliation(bankLines: readonly BankLineInput[]): ReconciliationSummary {
  const matched = bankLines.filter((l) => l.matchedLedgerLineId);
  const unmatched = bankLines.filter((l) => !l.matchedLedgerLineId);
  return {
    bankLineCount: bankLines.length,
    matchedCount: matched.length,
    unmatchedCount: unmatched.length,
    matchedPercent: bankLines.length ? Math.round((matched.length / bankLines.length) * 100) : 0,
    unmatchedAmountCentimes: unmatched.reduce((s, l) => s + l.amountCentimes, 0),
    netAmountCentimes: bankLines.reduce((s, l) => s + l.amountCentimes, 0),
  };
}
