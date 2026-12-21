import { describe, expect, it } from "vitest";
import {
  amortissementNatureFor,
  buildAmortizationSchedule,
  buildTableau16Feuillets,
  computeBilan,
  cumulAtYearEnd,
  dotationAccountFor,
  dotationForYear,
  rollupTableau8,
  tauxLineaireBp,
  type AmortisableAsset,
} from "../src/index";

const asset: AmortisableAsset = {
  code: "2355", // matériel informatique (mobilier/matériel de bureau, 2835 / 6193)
  prixAcquisitionCentimes: 12_000_000, // 120 000,00 MAD HT (TVA déductible exclue)
  dateEntree: "2024-04-15",
  dureeAnnees: 5,
  methode: "lineaire",
};

describe("amortissement — linéaire avec prorata (TAB 16)", () => {
  const sched = buildAmortizationSchedule(asset);

  it("maps the CGNC code to its TAB 8 nature + 6193/2835 accounts", () => {
    expect(amortissementNatureFor("2355").key).toBe("CORP_MOBILIER");
    expect(amortissementNatureFor("2355").amortAccountCode).toBe("2835");
    expect(dotationAccountFor("2355")).toBe("6193");
    expect(amortissementNatureFor("2331").amortAccountCode).toBe("2833");
    expect(dotationAccountFor("2111")).toBe("6191");
    expect(dotationAccountFor("2220")).toBe("6192");
  });

  it("taux linéaire = 100 / durée", () => {
    expect(tauxLineaireBp(5)).toBe(2000); // 20 %
    expect(tauxLineaireBp(10)).toBe(1000); // 10 %
  });

  it("prorata first year (Apr→Dec = 9/12), full years, remainder last year; sums exactly to base", () => {
    expect(sched.map((r) => r.annee)).toEqual([2024, 2025, 2026, 2027, 2028, 2029]);
    expect(sched[0]?.dotationCentimes).toBe(1_800_000); // 9/12 × 2,400,000
    expect(sched[1]?.dotationCentimes).toBe(2_400_000);
    expect(sched[5]?.dotationCentimes).toBe(600_000); // Jan→Mar remainder
    expect(sched.reduce((s, r) => s + r.dotationCentimes, 0)).toBe(12_000_000);
    expect(sched[0]?.vncCentimes).toBe(10_200_000);
    expect(sched[sched.length - 1]?.vncCentimes).toBe(0);
  });

  it("TAB 16 col.7/col.8: dotation exercice + cumul (antérieurs + exercice)", () => {
    expect(dotationForYear(sched, 2025)).toBe(2_400_000);
    expect(cumulAtYearEnd(sched, 2024)).toBe(1_800_000);
    const [feuillet] = buildTableau16Feuillets([asset], 2025);
    expect(feuillet?.lignes[0]?.amortAnterieursCentimes).toBe(1_800_000);
    expect(feuillet?.lignes[0]?.dotationExerciceCentimes).toBe(2_400_000);
    expect(feuillet?.lignes[0]?.totalAmortFinCentimes).toBe(4_200_000); // col.8 = col.4 + col.7
    expect(feuillet?.lignes[0]?.tauxBp).toBe(2000);
  });

  it("terrains are not amortized", () => {
    expect(buildAmortizationSchedule({ ...asset, code: "2313" })).toEqual([]);
  });
});

describe("amortissement — progressif + TAB 8 roll-forward (4 = 1 + 2 − 3)", () => {
  it("progressif annuities 1:2:3:4 over 4 years sum to the base", () => {
    const sched = buildAmortizationSchedule({
      code: "2321", prixAcquisitionCentimes: 12_000_000, dateEntree: "2024-01-10",
      dureeAnnees: 4, methode: "progressif",
    });
    expect(sched.map((r) => r.dotationCentimes)).toEqual([1_200_000, 2_400_000, 3_600_000, 4_800_000]);
    expect(sched.reduce((s, r) => s + r.dotationCentimes, 0)).toBe(12_000_000);
  });

  it("TAB 8: cumul fin = cumul début + dotation − sorties", () => {
    const tab8 = rollupTableau8([asset], 2025, { CORP_MOBILIER: 300_000 });
    const row = tab8.rows.find((r) => r.natureKey === "CORP_MOBILIER");
    expect(row?.cumulDebutCentimes).toBe(1_800_000);
    expect(row?.dotationExerciceCentimes).toBe(2_400_000);
    expect(row?.amortSurSortiesCentimes).toBe(300_000);
    expect(row?.cumulFinCentimes).toBe(1_800_000 + 2_400_000 - 300_000);
    expect(tab8.total.cumulFinCentimes).toBe(row?.cumulFinCentimes);
  });
});

describe("bilan liasse (Tableau n°1) — Brut − Amortissements = Net, Actif = Passif", () => {
  const balances = [
    { code: "2355", debitCentimes: 10_000_000, creditCentimes: 0 }, // matériel informatique
    { code: "2835", debitCentimes: 0, creditCentimes: 4_000_000 }, // amortissements cumulés
    { code: "5141", debitCentimes: 5_000_000, creditCentimes: 0 }, // banque
    { code: "1111", debitCentimes: 0, creditCentimes: 8_000_000 }, // capital
    { code: "4411", debitCentimes: 0, creditCentimes: 2_000_000 }, // fournisseur
    { code: "7111", debitCentimes: 0, creditCentimes: 3_000_000 }, // ventes
    { code: "6111", debitCentimes: 2_000_000, creditCentimes: 0 }, // achats
  ];
  const bilan = computeBilan(balances, [
    { code: "2355", debitCentimes: 10_000_000, creditCentimes: 0 },
    { code: "2835", debitCentimes: 0, creditCentimes: 2_000_000 },
  ]);

  it("actif: mobilier brut 10M, amort 4M, net 6M", () => {
    const row = bilan.actifRows.find((r) => r.code === "A3_MOBILIER");
    expect(row?.brutCentimes).toBe(10_000_000);
    expect(row?.amortProvCentimes).toBe(4_000_000);
    expect(row?.netCentimes).toBe(6_000_000);
    expect(row?.previousNetCentimes).toBe(8_000_000); // exercice précédent: 10M − 2M
  });

  it("mass totals I/II/III and perfect equilibrium with résultat net", () => {
    expect(bilan.resultatNetCentimes).toBe(1_000_000); // 3M produits − 2M charges
    expect(bilan.totalActifNetCentimes).toBe(11_000_000); // 6M immo net + 5M banque
    expect(bilan.totalPassifCentimes).toBe(11_000_000); // capital 8M + fournisseur 2M + résultat 1M
    expect(bilan.ecartEquilibreCentimes).toBe(0);
    const resultatRow = bilan.passifRows.find((r) => r.code === "P_RESULTAT_EXERCICE");
    expect(resultatRow?.netCentimes).toBe(1_000_000);
  });

  it("credit bank balance is reclassified to trésorerie-passif", () => {
    const b2 = computeBilan([
      { code: "5141", debitCentimes: 0, creditCentimes: 2_000_000 }, // découvert (solde créditeur sur 5141)
      { code: "7111", debitCentimes: 0, creditCentimes: 2_000_000 }, // ventes
      { code: "6111", debitCentimes: 4_000_000, creditCentimes: 0 }, // charges (bilan équilibré D=C)
    ]);
    expect(b2.actifRows.find((r) => r.code === "A7_BANQUES")?.netCentimes).toBe(0);
    expect(b2.passifRows.find((r) => r.code === "P_BANQUES_CREDIT")?.netCentimes).toBe(2_000_000);
    expect(b2.ecartEquilibreCentimes).toBe(0);
  });
});
