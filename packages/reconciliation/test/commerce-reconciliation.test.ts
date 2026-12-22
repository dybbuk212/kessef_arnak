import { describe, expect, it } from "vitest";
import { reviewCashDeposit } from "../src/cash";
import { reviewCardSettlement } from "../src/settlement";
import { reviewThreeWayPurchase } from "../src/three-way";
import { reconcileStockToBooks } from "../src/stock";

describe("commercial reconciliation", () => {
  it("prepares a card settlement review with documented fees and VAT", () => {
    const result = reviewCardSettlement({
      ticketAmountsCentimes: [100_000, 250_000],
      commissionCentimes: 5_000,
      commissionVatCentimes: 1_000,
      bankAmountCentimes: 344_000,
    });
    expect(result.expectedNetCentimes).toBe(344_000);
    expect(result.status).toBe("ready_for_review");
    expect(result.reasons).toContain("Human confirmation required");
  });

  it("reports cash shortage and deposit mismatch", () => {
    const result = reviewCashDeposit({
      registerClosingCentimes: 50_000,
      countedCashCentimes: 48_000,
      depositCentimes: 47_000,
      toleranceCentimes: 100,
    });
    expect(result.status).toBe("exception");
    expect(result.registerVarianceCentimes).toBe(-2_000);
    expect(result.depositVarianceCentimes).toBe(-1_000);
  });

  it("finds order, receipt and invoice mismatch outside configured tolerances", () => {
    const result = reviewThreeWayPurchase({
      order: { quantityMilli: 10_000, amountHtCentimes: 100_000 },
      receipt: { quantityMilli: 9_000, amountHtCentimes: 90_000 },
      invoice: { quantityMilli: 10_000, amountHtCentimes: 102_000 },
      quantityToleranceMilli: 100,
      amountToleranceCentimes: 500,
    });
    expect(result.status).toBe("exception");
    expect(result.orderToReceiptQuantityMilli).toBe(-1_000);
  });

  it("reconciles physical stock and book value, exposing missing journal links", () => {
    const result = reconcileStockToBooks({
      opening: [{ productId: "p1", warehouseId: "w1", quantityMilli: 2_000, cumpCentimesPerUnit: 1_000, ledgerValueCentimes: 2_000 }],
      movements: [{ productId: "p1", warehouseId: "w1", quantityMilli: -500, valueCentimes: -500, ledgerDeltaCentimes: -400, sourceId: "sale-1" }],
      counts: [{ productId: "p1", warehouseId: "w1", quantityMilli: 1_400 }],
    });
    expect(result[0].theoreticalQuantityMilli).toBe(1_500);
    expect(result[0].quantityDifferenceMilli).toBe(-100);
    expect(result[0].valueDifferenceCentimes).toBe(100);
    expect(result[0].missingJournalSourceIds).toEqual(["sale-1"]);
  });
});
