import { describe, expect, it } from "vitest";
import { computeLiasse20, type AccountBalance, type AccountMovement } from "../src/index";

// Exercice movements (centimes) — mirrors the liasse.test.ts sample.
const movements: AccountMovement[] = [
  { code: "7111", debitCentimes: 0, creditCentimes: 30_000_000 },
  { code: "6111", debitCentimes: 18_000_000, creditCentimes: 0 },
  { code: "6114", debitCentimes: 2_000_000, creditCentimes: 0 },
  { code: "7124", debitCentimes: 0, creditCentimes: 10_000_000 },
  { code: "6121", debitCentimes: 3_000_000, creditCentimes: 0 },
  { code: "6131", debitCentimes: 1_000_000, creditCentimes: 0 },
  { code: "6171", debitCentimes: 5_000_000, creditCentimes: 0 },
  { code: "6161", debitCentimes: 500_000, creditCentimes: 0 },
  { code: "6193", debitCentimes: 2_400_000, creditCentimes: 0 },
  { code: "2835", debitCentimes: 0, creditCentimes: 2_400_000 },
  { code: "7381", debitCentimes: 0, creditCentimes: 200_000 },
  { code: "6311", debitCentimes: 700_000, creditCentimes: 0 },
  { code: "7513", debitCentimes: 0, creditCentimes: 1_000_000 },
  { code: "6713", debitCentimes: 600_000, creditCentimes: 0 },
  { code: "6701", debitCentimes: 1_500_000, creditCentimes: 0 },
  { code: "4455", debitCentimes: 0, creditCentimes: 200_000 },
  { code: "34552", debitCentimes: 170_000, creditCentimes: 0 },
];

const cleanBalances: AccountBalance[] = [
  { code: "7111", debitCentimes: 0, creditCentimes: 30_000_000 },
  { code: "6111", debitCentimes: 18_000_000, creditCentimes: 0 },
  { code: "6114", debitCentimes: 2_000_000, creditCentimes: 0 },
  { code: "7124", debitCentimes: 0, creditCentimes: 10_000_000 },
  { code: "6121", debitCentimes: 3_000_000, creditCentimes: 0 },
  { code: "6131", debitCentimes: 1_000_000, creditCentimes: 0 },
  { code: "6171", debitCentimes: 5_000_000, creditCentimes: 0 },
  { code: "6161", debitCentimes: 500_000, creditCentimes: 0 },
  { code: "6193", debitCentimes: 2_400_000, creditCentimes: 0 },
  { code: "7381", debitCentimes: 0, creditCentimes: 200_000 },
  { code: "6311", debitCentimes: 700_000, creditCentimes: 0 },
  { code: "7513", debitCentimes: 0, creditCentimes: 1_000_000 },
  { code: "6713", debitCentimes: 600_000, creditCentimes: 0 },
  { code: "6701", debitCentimes: 1_500_000, creditCentimes: 0 },
];

const balances: AccountBalance[] = [
  ...cleanBalances,
  { code: "2355", debitCentimes: 10_000_000, creditCentimes: 0 },
  { code: "2835", debitCentimes: 0, creditCentimes: 2_400_000 },
  { code: "3111", debitCentimes: 7_000_000, creditCentimes: 0 },
  { code: "4455", debitCentimes: 0, creditCentimes: 200_000 },
  { code: "34552", debitCentimes: 170_000, creditCentimes: 0 },
];

const previousBalances: AccountBalance[] = [
  { code: "2355", debitCentimes: 10_000_000, creditCentimes: 0 },
  { code: "3111", debitCentimes: 5_000_000, creditCentimes: 0 },
];

const rowOf = (sheet: { rows: unknown[][] }, match: (r: unknown[]) => boolean) =>
  sheet.rows.find((r) => match(r as unknown[]));

describe("liasse 20 tableaux — wired to the chart of accounts", () => {
  const liasse = computeLiasse20({
    balances, previousBalances, movements, exercice: 2026,
    options: { societe: "Atlas Négoce SARL", reintegrationsCourantesCentimes: 1_000_000, deductionsCourantesCentimes: 500_000, reportsDeficitairesCentimes: [400_000, 0, 0, 0] },
  });
  const byName = new Map(liasse.sheets.map((s) => [s.name, s]));

  it("generates PAGE1 + TAB 1…20 (21 sheets with ACTIF/PASSIF split)", () => {
    expect(liasse.sheets).toHaveLength(22); // PAGE1 + ACTIF/PASSIF (TAB 1) + TAB 2…20, comme le modèle
    for (const n of ["PAGE1", "ACTIF", "PASSIF", "CPC", "TAB 3", "TAB 4", "ESG", "TAB 6", "TAB 7", "TAB 8", "TAB 9", "TAB 10", "TAB 11", "TAB 12", "TAB 13", "TAB 14", "TAB 15", "TAB 16", "TAB 17", "TAB 18", "TAB 19", "TAB 20"]) {
      expect(byName.has(n), n).toBe(true);
    }
  });

  it("TAB 8: dotation derived from 28xx balances (fin − début + sorties)", () => {
    const row = rowOf(byName.get("TAB 8")!, (r) => String(r[0]).includes("Mobilier"));
    // [nature, début, dotation, sorties, fin]
    expect(row?.slice(1)).toEqual([0, 2_400_000, 0, 2_400_000]);
  });

  it("TAB 4: brut fin = début + acquisitions − cessions (mouvements 235x)", () => {
    const row = rowOf(byName.get("TAB 4")!, (r) => String(r[0]).includes("Mobilier"));
    expect(row?.[1]).toBe(10_000_000); // début (N−1)
    expect(row?.[2]).toBe(0); // acquisitions (aucun débit 2355 en N)
    expect(row?.[8]).toBe(10_000_000); // fin
  });

  it("TAB 3: bénéfice net fiscal = (résultat + réintégrations − déductions) − reports imputés", () => {
    const row = rowOf(byName.get("TAB 3")!, (r) => String(r[0]).includes("BÉNÉFICE NET FISCAL"));
    // résultat net from balances incl. TVA accounts: clean 6.5M + 4455 0.2M... charges 34552 is class 3 (not CPC) ⇒ +200k produits? 4455 is TVA facturée (class 4, not CPC) ⇒ résultat = 6.5M
    expect(row?.[1]).toBe(6_600_000); // (6.5M + 1M − 0.5M) − 0.4M imputé
  });

  it("TAB 12: TVA facturée / récupérable from movements 4455 / 34552", () => {
    const tab12 = byName.get("TAB 12")!;
    expect(rowOf(tab12, (r) => String(r[0]).includes("TVA facturée"))?.[1]).toBe(200_000);
    expect(rowOf(tab12, (r) => String(r[0]).includes("récupérable sur charges"))?.[1]).toBe(170_000);
  });

  it("TAB 20: variation = net initial − net final (formule du modèle 7 = 6 − 3)", () => {
    const row = rowOf(byName.get("TAB 20")!, (r) => r[0] === "Marchandises");
    // [label, brutF, provF, netF, brutI, provI, netI, variation]
    expect(row?.slice(1)).toEqual([7_000_000, 0, 7_000_000, 5_000_000, 0, 5_000_000, -2_000_000]);
  });
});
