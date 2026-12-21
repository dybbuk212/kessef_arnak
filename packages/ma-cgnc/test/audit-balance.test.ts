import { describe, expect, it } from "vitest";
import { computeBilan, computeLiasse, type AccountBalance } from "../src/index";

// Balance of the reference screenshot (Kessef "Balance" page, MAD → centimes ×100).
// Σ débits = Σ crédits = 17 940,00 MAD. All amounts in centimes.
const balances: AccountBalance[] = [
  { code: "3421", debitCentimes: 120_000, creditCentimes: 120_000 },
  { code: "34552", debitCentimes: 170_000, creditCentimes: 0 },
  { code: "4411", debitCentimes: 510_000, creditCentimes: 1_020_000 },
  { code: "4455", debitCentimes: 0, creditCentimes: 24_000 },
  { code: "5141", debitCentimes: 120_000, creditCentimes: 510_000 },
  { code: "5161", debitCentimes: 24_000, creditCentimes: 0 },
  { code: "6111", debitCentimes: 850_000, creditCentimes: 0 },
  { code: "7124", debitCentimes: 0, creditCentimes: 120_000 },
];

describe("audit comptable — balance de référence (capture « Balance »)", () => {
  it("la balance est équilibrée : ΣD = ΣC = 1 794 000 centimes", () => {
    expect(balances.reduce((s, b) => s + b.debitCentimes, 0)).toBe(1_794_000);
    expect(balances.reduce((s, b) => s + b.creditCentimes, 0)).toBe(1_794_000);
  });

  it("bilan : écart d'équilibre 0, Actif net = Passif = 1 940,00 MAD", () => {
    const bilan = computeBilan(balances);
    expect(bilan.ecartEquilibreCentimes).toBe(0);
    expect(bilan.totalActifNetCentimes).toBe(194_000);
    expect(bilan.totalPassifCentimes).toBe(194_000);
    // Créances de l'actif circulant : 3421 net 0 + 34552 1 700,00
    const creances = bilan.actifRows.find((r) => r.label.toLowerCase().includes("créances de l'actif circulant"));
    expect(creances?.netCentimes).toBe(170_000);
    // Caisse : 240,00 (la banque 5141 est créditrice nette → reclassée au passif)
    const caisses = bilan.actifRows.find((r) => r.label.toLowerCase().includes("caisses"));
    expect(caisses?.netCentimes).toBe(24_000);
  });

  it("CPC : produits 1 200,00 − charges 8 500,00 = résultat net −7 300,00 MAD", () => {
    const liasse = computeLiasse(balances);
    expect(liasse.cpc.resultatNetCentimes).toBe(-730_000);
    expect(liasse.bilan.ecartEquilibreCentimes).toBe(0);
    // Cohérence bilan ↔ CPC : le résultat du bilan (119x + classes 6/7) = résultat CPC
    expect(liasse.cpc.ecartAvecRollupCentimes).toBe(0);
  });
});
