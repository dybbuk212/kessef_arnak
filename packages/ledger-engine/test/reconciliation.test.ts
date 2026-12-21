import { describe, expect, it } from "vitest";
import { suggestBankMatches, autoMatch, summarizeReconciliation, ledgerSignedAmount } from "../src/reconciliation";

// Bank statement lines from the bank (signed: + in / - out)
const bankLines = [
  { id: "b1", valueDate: "2026-12-05", label: "Virement Souss Négoce FF-8841", amountCentimes: -510000, reference: "FF-8841" },
  { id: "b2", valueDate: "2026-12-02", label: "Remise chèque Al Manar", amountCentimes: 120000 },
  { id: "b3", valueDate: "2026-12-20", label: "Frais bancaire décembre", amountCentimes: -15000 },
  { id: "b4", valueDate: "2026-11-01", label: "Virement ancien", amountCentimes: -510000 },
];

// Ledger lines ON the bank GL account 5141 (asset: debit = in, credit = out)
const ledgerLines = [
  {
    id: "l1", entryId: "e3", pieceNumber: "BQ-2026-00001", entryDate: "2026-12-05",
    label: "Virement bancaire — règlement FF-8841 (50%)", debitCentimes: 0, creditCentimes: 510000,
    tiersName: "Souss Négoce", lettrageCode: null,
  },
  {
    id: "l2", entryId: "e6", pieceNumber: "BQ-2026-00002", entryDate: "2026-12-02",
    label: "Encaissement chèque Al Manar", debitCentimes: 120000, creditCentimes: 0,
    tiersName: "Al Manar Distribution", lettrageCode: null,
  },
  {
    id: "l3", entryId: "e7", pieceNumber: "BQ-2026-00003", entryDate: "2026-12-06",
    label: "Règlement autre fournisseur", debitCentimes: 0, creditCentimes: 510000,
    tiersName: "Autre fournisseur", lettrageCode: null,
  },
];

describe("bank reconciliation matching", () => {
  it("signed amount on 5141: debit = in, credit = out", () => {
    expect(ledgerSignedAmount({ debitCentimes: 120000, creditCentimes: 0 })).toBe(120000);
    expect(ledgerSignedAmount({ debitCentimes: 0, creditCentimes: 510000 })).toBe(-510000);
  });

  it("suggests exact signed-amount candidates, best first", () => {
    const s = suggestBankMatches(bankLines, ledgerLines);
    const b1 = s.filter((x) => x.bankLineId === "b1");
    expect(b1.map((x) => x.ledgerLineId)).toContain("l1");
    expect(b1[0]!.ledgerLineId).toBe("l1"); // label/tiers/date beat l3
    expect(b1[0]!.score).toBeGreaterThanOrEqual(80);
    expect(s.filter((x) => x.bankLineId === "b2").map((x) => x.ledgerLineId)).toEqual(["l2"]);
    expect(s.filter((x) => x.bankLineId === "b3")).toEqual([]); // no counterpart
    expect(s.filter((x) => x.bankLineId === "b4")).toEqual([]); // >31 days from any candidate
  });

  it("already-lettered ledger lines are excluded", () => {
    const lettered = ledgerLines.map((l) => (l.id === "l1" ? { ...l, lettrageCode: "L2026-0001" } : l));
    const s = suggestBankMatches(bankLines, lettered);
    expect(s.filter((x) => x.ledgerLineId === "l1")).toEqual([]);
  });

  it("autoMatch is 1-to-1 (greedy best-first)", () => {
    const chosen = autoMatch(bankLines, ledgerLines);
    expect(chosen.map((c) => c.bankLineId).sort()).toEqual(["b1", "b2"]);
    expect(new Set(chosen.map((c) => c.ledgerLineId)).size).toBe(chosen.length);
  });

  it("summarizes matched % and unmatched signed amount", () => {
    const summary = summarizeReconciliation([
      { id: "x1", valueDate: "2026-12-01", label: "a", amountCentimes: 10000, matchedLedgerLineId: "l1" },
      { id: "x2", valueDate: "2026-12-01", label: "b", amountCentimes: -4000 },
      { id: "x3", valueDate: "2026-12-01", label: "c", amountCentimes: 6000 },
    ]);
    expect(summary.matchedPercent).toBe(33);
    expect(summary.unmatchedAmountCentimes).toBe(2000);
    expect(summary.netAmountCentimes).toBe(12000);
  });
});
