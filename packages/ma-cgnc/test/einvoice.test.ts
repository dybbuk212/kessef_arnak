import { describe, expect, it } from "vitest";
import {
  buildInvoiceHashPayload,
  checkCashDeductibility,
  computeStampDutyCentimes,
  hashInvoicePayload,
  sha256Hex,
  UBL_VAT_CATEGORY_CODES,
} from "../src/einvoice";
import { isActiveVatRateBp, isArchivedVatRateBp, isKnownVatRate } from "../src/vat-rates";

describe("TVA 2026 — taux actifs et archivés", () => {
  it("actifs : 20% / 10% / 0% uniquement", () => {
    expect(isActiveVatRateBp(2000)).toBe(true);
    expect(isActiveVatRateBp(1000)).toBe(true);
    expect(isActiveVatRateBp(0)).toBe(true);
    expect(isActiveVatRateBp(1400)).toBe(false);
    expect(isActiveVatRateBp(700)).toBe(false);
  });

  it("archivés mais reconnus (documents historiques)", () => {
    expect(isArchivedVatRateBp(1400)).toBe(true);
    expect(isArchivedVatRateBp(700)).toBe(true);
    expect(isKnownVatRate(1400)).toBe(true);
    expect(isKnownVatRate(700)).toBe(true);
    expect(isKnownVatRate(550)).toBe(false);
    expect(isKnownVatRate(null)).toBe(false);
  });
});

describe("droit de timbre espèces (Art. 252 CGI)", () => {
  it("0,25 % avec minimum 10 MAD et maximum 500 MAD", () => {
    expect(computeStampDutyCentimes("ESPECES", 100_000)).toBe(1_000); // 1 000 MAD TTC -> sous le min
    expect(computeStampDutyCentimes("ESPECES", 1_000_000)).toBe(2_500); // 10 000 MAD -> 25 MAD
    expect(computeStampDutyCentimes("ESPECES", 100_000_000)).toBe(50_000); // 1 000 000 MAD -> plafond 500 MAD
  });

  it("aucun timbre hors espèces", () => {
    expect(computeStampDutyCentimes("VIREMENT", 1_000_000)).toBe(0);
    expect(computeStampDutyCentimes("ESPECES", 0)).toBe(0);
  });
});

describe("déductibilité espèces (Art. 230 CGI)", () => {
  it("seuil 5 000 MAD strict", () => {
    expect(checkCashDeductibility(500_000).warning).toBe(false);
    const r = checkCashDeductibility(500_001);
    expect(r.warning).toBe(true);
    expect(r.message).toContain("Art. 230");
  });
});

describe("chaîne de hachage e-invoicing", () => {
  const inv = {
    id: 42,
    invoiceNumber: "F-2026-0001",
    issueDate: "2026-12-21",
    totalHtCentimes: 100_000,
    totalTvaCentimes: 20_000,
    totalTtcCentimes: 120_000,
    grandTotalCentimes: 120_000,
    previousHash: "GENESIS",
  };

  it("payload canonique stable", () => {
    expect(buildInvoiceHashPayload(inv)).toBe("42|F-2026-0001|2026-12-21|100000|20000|120000|120000|GENESIS");
  });

  it("SHA-256 : vecteur vide connu + sensibilité au hash précédent", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    const h1 = await hashInvoicePayload(inv);
    const h2 = await hashInvoicePayload({ ...inv, previousHash: h1 });
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h2).not.toBe(h1);
  });

  it("catégories TVA UBL", () => {
    expect(UBL_VAT_CATEGORY_CODES).toContain("S");
    expect(UBL_VAT_CATEGORY_CODES).toContain("Z");
    expect(UBL_VAT_CATEGORY_CODES).toHaveLength(8);
  });
});
