import { describe, expect, it } from "vitest";
import { computeEtat9421 } from "../src/etat9421";
import { computePayroll } from "../src/payroll";

describe("État 9421 — colonnes officielles et identités", () => {
  const base = {
    salaireBaseCentimes: 800_000,
    nbEnfants: 2,
    dateEmbauche: "2021-03-01",
    referenceDate: "2026-12-21",
  };

  it("identités : col.5 = 1+2+3−4 et col.11 = col.5 − (7+8+9+10)", () => {
    const e = computeEtat9421(base);
    expect(e.col5RevenuBrutImposableCentimes).toBe(
      e.col1MontantBrutCentimes + e.col2AvantagesNatureCentimes + e.col3IndemnitesFraisProCentimes - e.col4ElementsExoneresCentimes,
    );
    expect(e.col11RevenuNetImposableCentimes).toBe(
      e.col5RevenuBrutImposableCentimes - (e.col7FraisProfessionnelsCentimes + e.col8CotisationsRetraiteCentimes + e.col9AutresRetenuesCentimes + e.col10EcheancesPreleveesCentimes),
    );
  });

  it("cohérence paie ↔ 9421 (sans avantages ni indemnités)", () => {
    const e = computeEtat9421(base);
    const p = computePayroll(base);
    expect(e.col1MontantBrutCentimes).toBe(p.brutGlobalCentimes);
    expect(e.col5RevenuBrutImposableCentimes).toBe(p.brutImposableCentimes);
    expect(e.col11RevenuNetImposableCentimes).toBe(p.rniMensuelCentimes);
    expect(e.irPreleveCentimes).toBe(p.irMensuelCentimes);
    expect(e.nbReductionsChargesFamille).toBe(2);
  });

  it("prime exonérée CNSS+IR (outillage) → col.4, hors revenu brut imposable", () => {
    const e = computeEtat9421({
      ...base,
      primes: [{ name: "Prime d'outillage", amountCentimes: 10_000, exonereeCNSS: true, exonereeIR: true }],
    });
    expect(e.col4ElementsExoneresCentimes).toBe(10_000);
    // col.1 inclut la prime ; col.5 l'exclut (moteur : brut imposable inchangé)
    expect(e.col1MontantBrutCentimes).toBe(890_000);
    expect(e.col5RevenuBrutImposableCentimes).toBe(e.payroll.brutImposableCentimes);
  });

  it("avantages en nature / échéances logement : identités toujours vérifiées", () => {
    const e = computeEtat9421({
      ...base, avantagesNatureCentimes: 50_000, creditLogementMensuelCentimes: 20_000,
    });
    expect(e.col2AvantagesNatureCentimes).toBe(50_000);
    expect(e.col10EcheancesPreleveesCentimes).toBe(20_000);
    expect(e.col11RevenuNetImposableCentimes).toBe(
      e.col5RevenuBrutImposableCentimes - (e.col7FraisProfessionnelsCentimes + e.col8CotisationsRetraiteCentimes + e.col9AutresRetenuesCentimes + e.col10EcheancesPreleveesCentimes),
    );
  });
});
