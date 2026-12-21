import { describe, expect, it } from "vitest";
import { computeLiasse, type AccountBalance } from "../src/index";

// Balanced sample (débit = crédit), in centimes.
const balances: AccountBalance[] = [
  { code: "7111", debitCentimes: 0, creditCentimes: 30_000_000 }, // ventes marchandises
  { code: "6111", debitCentimes: 18_000_000, creditCentimes: 0 }, // achats marchandises
  { code: "6114", debitCentimes: 2_000_000, creditCentimes: 0 }, // variation stocks marchandises (déstockage)
  { code: "7124", debitCentimes: 0, creditCentimes: 10_000_000 }, // prestations de services
  { code: "6121", debitCentimes: 3_000_000, creditCentimes: 0 }, // achats consommés
  { code: "6131", debitCentimes: 1_000_000, creditCentimes: 0 }, // locations (charges externes)
  { code: "6171", debitCentimes: 5_000_000, creditCentimes: 0 }, // personnel
  { code: "6161", debitCentimes: 500_000, creditCentimes: 0 }, // impôts et taxes
  { code: "6193", debitCentimes: 2_400_000, creditCentimes: 0 }, // dotations exploitation
  { code: "7381", debitCentimes: 0, creditCentimes: 200_000 }, // intérêts produits
  { code: "6311", debitCentimes: 700_000, creditCentimes: 0 }, // intérêts charges
  { code: "7513", debitCentimes: 0, creditCentimes: 1_000_000 }, // cession immobilisation
  { code: "6713", debitCentimes: 600_000, creditCentimes: 0 }, // VNA immobilisation cédée
  { code: "6701", debitCentimes: 1_500_000, creditCentimes: 0 }, // IS
  { code: "2355", debitCentimes: 10_000_000, creditCentimes: 0 }, // matériel informatique (brut)
  { code: "2835", debitCentimes: 0, creditCentimes: 2_400_000 }, // amortissements cumulés
  { code: "5141", debitCentimes: 20_000_000, creditCentimes: 0 }, // banque
  { code: "1111", debitCentimes: 0, creditCentimes: 21_100_000 }, // capital
];

const previous: AccountBalance[] = [
  { code: "7111", debitCentimes: 0, creditCentimes: 20_000_000 },
  { code: "6111", debitCentimes: 12_000_000, creditCentimes: 0 },
];

describe("liasse complète — Bilan + CPC + ESG/CAF", () => {
  const liasse = computeLiasse(balances, previous);

  it("bilan équilibré et brut/amort/net", () => {
    expect(liasse.bilan.totalActifNetCentimes).toBe(27_600_000);
    expect(liasse.bilan.ecartEquilibreCentimes).toBe(0);
    const mob = liasse.bilan.actifRows.find((r) => r.code === "A3_MOBILIER");
    expect(mob?.brutCentimes).toBe(10_000_000);
    expect(mob?.amortProvCentimes).toBe(2_400_000);
    expect(mob?.netCentimes).toBe(7_600_000);
  });

  it("CPC: achats revendus = achats + variation (6111+6114), résultats en cascade", () => {
    const line = (code: string) => liasse.cpc.lines.find((r) => r.code === code);
    expect(line("C_ACHATS_REVENDUS")?.amountCentimes).toBe(20_000_000);
    expect(line("P_CHIFFRE_AFFAIRES")?.amountCentimes).toBe(40_000_000);
    expect(line("C_ACHATS_REVENDUS")?.previousAmountCentimes).toBe(12_000_000);
    expect(liasse.cpc.produitsExploitationCentimes).toBe(40_000_000);
    expect(liasse.cpc.chargesExploitationCentimes).toBe(31_900_000);
    expect(liasse.cpc.resultatExploitationCentimes).toBe(8_100_000);
    expect(liasse.cpc.resultatFinancierCentimes).toBe(-500_000);
    expect(liasse.cpc.resultatCourantCentimes).toBe(7_600_000);
    expect(liasse.cpc.resultatNonCourantCentimes).toBe(400_000);
    expect(liasse.cpc.resultatAvantImpotsCentimes).toBe(8_000_000);
    expect(liasse.cpc.impotsResultatsCentimes).toBe(1_500_000);
    expect(liasse.cpc.resultatNetCentimes).toBe(6_500_000);
    expect(liasse.cpc.totalProduitsCentimes - liasse.cpc.totalChargesCentimes).toBe(6_500_000);
    expect(liasse.cpc.ecartAvecRollupCentimes).toBe(0);
  });

  it("ESG: marge brute, valeur ajoutée, EBE; CAF = résultat + dotations − reprises − cessions + VNA", () => {
    expect(liasse.esg.margeBruteCentimes).toBe(10_000_000); // 30M − 20M
    expect(liasse.esg.valeurAjouteeCentimes).toBe(16_000_000); // marge + production 10M − consommation 4M
    expect(liasse.esg.ebeCentimes).toBe(10_500_000); // VA − impôts/taxes 0.5M − personnel 5M
    expect(liasse.esg.resultatExploitationCentimes).toBe(liasse.cpc.resultatExploitationCentimes);
    expect(liasse.esg.resultatNetCentimes).toBe(6_500_000);
    // 6.5M + dotations 2.4M − produits de cession 1M + VNA 0.6M = 8.5M
    expect(liasse.esg.cafCentimes).toBe(8_500_000);
    expect(liasse.esg.autofinancementCentimes).toBe(8_500_000);
  });

  it("autofinancement = CAF − distributions", () => {
    const withDist = computeLiasse(balances, previous, { distributionsCentimes: 1_000_000 });
    expect(withDist.esg.autofinancementCentimes).toBe(7_500_000);
  });
});
