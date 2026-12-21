import { describe, expect, it } from "vitest";
import {
  PRIMES_CATALOG, buildPayrollJournalLines, computePayroll, irAnnuelCentimes,
} from "../src/index";

describe("paie marocaine 2026 — moteur en centimes", () => {
  it("cas de référence : 8 000 MAD, embauche 2021-03-01, 2 enfants", () => {
    const r = computePayroll({
      salaireBaseCentimes: 800_000, // 8 000,00 MAD
      nbEnfants: 2,
      dateEmbauche: "2021-03-01",
      referenceDate: "2026-12-21",
    });
    expect(r.ancienneteAns).toBe(5);
    expect(r.ancienneteBp).toBe(1000); // 10 %
    expect(r.primeAncienneteCentimes).toBe(80_000);
    expect(r.brutGlobalCentimes).toBe(880_000);
    expect(r.baseCnssCentimes).toBe(600_000); // plafond 6 000 MAD
    expect(r.cnssSalarieCentimes).toBe(26_880); // 4,48 % × 6 000
    expect(r.amoSalarieCentimes).toBe(19_888); // 2,26 % × 8 800
    expect(r.fraisProCentimes).toBe(176_000); // 20 % du brut imposable
    expect(r.deductionFamilialeCentimes).toBe(10_000); // 2 × 50 MAD
    expect(r.rniMensuelCentimes).toBe(647_232);
    expect(r.irMensuelCentimes).toBe(46_113);
    expect(r.netPayerCentimes).toBe(787_119);
    expect(r.cotisationsPatronalesCentimes).toBe(107_736);
    expect(r.coutTotalCentimes).toBe(987_736);
  });

  it("prime exonérée CNSS+IR : hors cotisable et hors imposable", () => {
    const r = computePayroll({
      salaireBaseCentimes: 560_000,
      nbEnfants: 0,
      primes: [{ name: "Prime d'outillage", amountCentimes: 10_000, exonereeCNSS: true, exonereeIR: true }],
    });
    expect(r.brutGlobalCentimes).toBe(570_000);
    expect(r.brutCotisableCentimes).toBe(560_000);
    expect(r.brutImposableCentimes).toBe(560_000);
    expect(r.cnssSalarieCentimes).toBe(25_088); // 4,48 % × 5 600
    expect(r.amoSalarieCentimes).toBe(12_882); // 2,26 % × 5 700 (brut global)
  });

  it("barème IR 2026 : exonération ≤ 40 000 MAD annuels, puis tranches", () => {
    expect(irAnnuelCentimes(4_000_000)).toBe(0);
    expect(irAnnuelCentimes(6_000_000)).toBe(200_000); // 10 % − 4 000 MAD
    expect(irAnnuelCentimes(18_000_000)).toBe(3_920_000); // 34 % − 22 000 MAD
    expect(irAnnuelCentimes(20_000_000)).toBe(4_660_000); // 37 % − 27 400 MAD
  });

  it("l'écriture de paie générée est équilibrée (débit = crédit)", () => {
    const r = computePayroll({ salaireBaseCentimes: 800_000, nbEnfants: 2, dateEmbauche: "2021-03-01", referenceDate: "2026-12-21" });
    const lines = buildPayrollJournalLines(r, "EL AOUINA Haytam");
    const debit = lines.reduce((s, l) => s + l.debitCentimes, 0);
    const credit = lines.reduce((s, l) => s + l.creditCentimes, 0);
    expect(debit).toBe(credit);
    expect(lines.map((l) => l.accountCode)).toContain("4211");
    expect(lines.map((l) => l.accountCode)).toContain("44525");
  });

  it("catalogue de primes : 95 entrées extraites du programme source", () => {
    expect(PRIMES_CATALOG.length).toBe(95);
    const outillage = PRIMES_CATALOG.find((p) => p.name.includes("outillage"));
    expect(outillage?.exonereeCNSS).toBe(true);
    expect(outillage?.exonereeIR).toBe(true);
    const anciennete = PRIMES_CATALOG.find((p) => p.name.includes("ancienneté"));
    expect(anciennete?.exonereeCNSS).toBe(false);
  });
});
