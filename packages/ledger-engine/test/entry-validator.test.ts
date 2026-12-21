import { describe, expect, it } from "vitest";
import {
  completeJjmmDate,
  formatCentimesToMad,
  formatPieceNumber,
  parseMadToCentimes,
  parsePieceNumber,
  validateEntry,
  isBalanced,
  neededToBalance,
  findLettragePairs,
} from "../src/index";

const sale = [
  { accountCode: "3421", label: "Facture client 001", debitCentimes: 120000, creditCentimes: 0 },
  { accountCode: "7124", label: "Facture client 001", debitCentimes: 0, creditCentimes: 100000 },
  { accountCode: "4455", label: "TVA facturée 20%", debitCentimes: 0, creditCentimes: 20000 },
];

describe("validateEntry", () => {
  it("accepts a balanced sale", () => {
    expect(validateEntry(sale).ok).toBe(true);
    expect(isBalanced(sale)).toBe(true);
  });
  it("rejects unbalanced entries with totals", () => {
    const r = validateEntry(sale.slice(0, 2));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.code)).toContain("UNBALANCED");
      expect(r.totalDebitCentimes).toBe(120000);
      expect(r.totalCreditCentimes).toBe(100000);
    }
  });
  it("rejects one-sided violations and <2 lines", () => {
    const r = validateEntry([{ accountCode: "5141", label: "x", debitCentimes: 100, creditCentimes: 100 }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["TOO_FEW_LINES", "BOTH_SIDES"]));
  });
  it("neededToBalance gives the '=' shortcut amount", () => {
    expect(neededToBalance(sale.slice(0, 2), "credit")).toBe(20000);
    expect(neededToBalance(sale.slice(0, 2), "debit")).toBe(0);
  });
});

describe("JJMM shortcuts (Libremen)", () => {
  it("completes 2112 -> 2026-12-21", () => expect(completeJjmmDate("2112", 2026)).toBe("2026-12-21"));
  it("rejects 31 Feb and incomplete input", () => {
    expect(completeJjmmDate("3102", 2026)).toBeNull();
    expect(completeJjmmDate("211", 2026)).toBeNull();
    expect(completeJjmmDate("2026-12-21", 2026)).toBeNull(); // 8 digits, already ISO
  });
});

describe("money parsing (centimes, no floats)", () => {
  it("parses French formats", () => {
    expect(parseMadToCentimes("1 200,50")).toBe(120050);
    expect(parseMadToCentimes("1200.5")).toBe(120050);
    expect(parseMadToCentimes("1200")).toBe(120000);
    expect(parseMadToCentimes("abc")).toBeNaN();
    expect(parseMadToCentimes("1.234")).toBeNaN();
  });
  it("formats with grouping and comma", () => {
    expect(formatCentimesToMad(120050)).toBe("1 200,50");
    expect(formatCentimesToMad(-45900)).toBe("-459,00");
  });
});

describe("piece numbering", () => {
  it("formats and parses", () => {
    expect(formatPieceNumber("VT", 2026, 42)).toBe("VT-2026-00042");
    expect(parsePieceNumber("VT-2026-00042")).toEqual({ journalCode: "VT", yearCode: "2026", seq: 42 });
  });
});

describe("lettrage", () => {
  it("pairs equal client debit/credit", () => {
    const pairs = findLettragePairs([
      { id: "1", accountCode: "3421", tiersId: "t1", debitCentimes: 50000, creditCentimes: 0 },
      { id: "2", accountCode: "3421", tiersId: "t1", debitCentimes: 0, creditCentimes: 50000 },
      { id: "3", accountCode: "3421", tiersId: "t2", debitCentimes: 0, creditCentimes: 50000 },
    ]);
    expect(pairs).toEqual([{ debitId: "1", creditId: "2", amountCentimes: 50000 }]);
  });
});
