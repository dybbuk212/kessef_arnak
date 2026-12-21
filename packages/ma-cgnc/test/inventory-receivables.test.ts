import { describe, expect, it } from "vitest";
import { applyStockMovement, cumpAfterEntry, stockValueCentimes } from "../src/inventory";
import { agingReport, remainingCentimes } from "../src/receivables";

describe("stocks — valorisation CUMP", () => {
  it("CUMP après entrée : moyenne pondérée arrondie au centime", () => {
    // 100 unités à 10,00 MAD + 50 unités à 13,00 MAD -> (1000×100 + 1300×50)/150 = 11,00 MAD
    expect(cumpAfterEntry({ stockMilli: 100_000, cumpCentimesPerUnit: 1_000 }, 50_000, 1_300)).toBe(1_100);
    // premier stock : le coût d'entrée devient le CUMP
    expect(cumpAfterEntry({ stockMilli: 0, cumpCentimesPerUnit: 0 }, 10_000, 2_500)).toBe(2_500);
  });

  it("entrée puis sortie : le CUMP ne bouge pas en sortie, valeur au CUMP", () => {
    const afterIn = applyStockMovement({ stockMilli: 0, cumpCentimesPerUnit: 0 }, 100_000, 1_000);
    expect(afterIn.state).toEqual({ stockMilli: 100_000, cumpCentimesPerUnit: 1_000 });
    expect(afterIn.valueCentimes).toBe(100_000); // 100 unités × 10,00 MAD

    const afterOut = applyStockMovement(afterIn.state, -40_000);
    expect(afterOut.state.stockMilli).toBe(60_000);
    expect(afterOut.state.cumpCentimesPerUnit).toBe(1_000);
    expect(afterOut.valueCentimes).toBe(-40_000);
    expect(stockValueCentimes(afterOut.state)).toBe(60_000);
  });

  it("sortie supérieure au stock : erreur explicite", () => {
    expect(() => applyStockMovement({ stockMilli: 5_000, cumpCentimesPerUnit: 100 }, -6_000)).toThrow("Stock insuffisant");
    expect(() => applyStockMovement({ stockMilli: 0, cumpCentimesPerUnit: 0 }, 1_000)).toThrow("unitCostCentimes");
  });
});

describe("balance âgée clients", () => {
  const inv = (dueDate: string, total: number, paid = 0) => ({
    invoiceNumber: "F-1", dueDate, grandTotalCentimes: total, paidCentimes: paid,
  });

  it("reste à recouvrer = total − payé, jamais négatif", () => {
    expect(remainingCentimes(inv("2026-12-01", 54_000_00, 14_000_00))).toBe(40_000_00);
    expect(remainingCentimes(inv("2026-12-01", 100, 250))).toBe(0);
  });

  it("répartition 0 / 1-30 / 31-60 / 61-90 / >90 jours (réf. 21/12/2026)", () => {
    const r = agingReport([
      inv("2026-12-25", 10_000), // à venir -> current
      inv("2026-12-01", 20_000), // 20 j -> 1-30
      inv("2026-10-26", 30_000), // 56 j -> 31-60
      inv("2026-09-30", 40_000), // 82 j -> 61-90
      inv("2026-08-10", 50_000), // 133 j -> >90
      inv("2026-08-10", 99_999, 99_999), // soldée -> ignorée
    ], "2026-12-21");
    expect(r.currentCentimes).toBe(10_000);
    expect(r.days1to30Centimes).toBe(20_000);
    expect(r.days31to60Centimes).toBe(30_000);
    expect(r.days61to90Centimes).toBe(40_000);
    expect(r.over90Centimes).toBe(50_000);
    expect(r.totalOutstandingCentimes).toBe(150_000);
    expect(r.openInvoiceCount).toBe(5);
  });
});
