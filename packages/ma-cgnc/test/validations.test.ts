import { describe, expect, it } from "vitest";
import { computeLiasse, computeLiasse20, evaluateClosingGate, validateLiasseCrossChecks, type AccountBalance } from "../src/index";

// Same reference balance as audit-balance.test.ts (ΣD = ΣC = 1 794 000 centimes).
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

describe("validations croisées liasse — balance de référence", () => {
  const checks = validateLiasseCrossChecks({
    liasse: computeLiasse(balances),
    liasse20: computeLiasse20({ balances }),
    balances,
  });

  it("tous les contrôles inter-tableaux passent (écart 0)", () => {
    expect(checks.length).toBeGreaterThan(15);
    for (const c of checks) {
      expect(c.ok, `${c.id}: ${c.label} (écart ${c.ecartCentimes})`).toBe(true);
      expect(c.ecartCentimes).toBe(0);
    }
  });

  it("couvre les identités clés demandées", () => {
    const ids = checks.map((c) => c.id);
    for (const id of [
      "bilan-equilibre", "cpc-resultat-bilan", "tab6-charges", "tab6-produits",
      "esg-personnel-cpc", "cpc-personnel-balance", "tab4-tab1", "tab8-tab1",
      "tab8-tab16", "tab9-durables", "tab9-depreciations", "tab10-vnc",
      "tab12-tva-due", "tab12-credit", "tab12-solde", "tab13-capital",
      "tab14-affectation", "tab20-tab1", "tab20-variation",
    ]) {
      expect(ids, id).toContain(id);
    }
  });
});

describe("validations paie / 9421 ↔ balance", () => {
  // Montants du cas de référence paie (base 8 000 MAD, 2 enfants) :
  // brut 880 000, patronal 107 736, salarial 46 768, IR 46 113, net 787 119.
  const payrollBal = (withIr: boolean): AccountBalance[] => [
    { code: "6171", debitCentimes: 987_736, creditCentimes: 0 },
    { code: "4211", debitCentimes: 0, creditCentimes: 787_119 },
    { code: "4441", debitCentimes: 0, creditCentimes: 154_504 },
    ...(withIr ? [{ code: "44525", debitCentimes: 0, creditCentimes: 46_113 }] : []),
  ];
  const totals = {
    brutGlobalCentimes: 880_000,
    irPreleveCentimes: 46_113,
    cotisationsSalarieCentimes: 46_768,
    cotisationsPatronalesCentimes: 107_736,
  };

  it("617 / 4441 / 44525 concordent avec le bulletin", () => {
    const b = payrollBal(true);
    const checks = validateLiasseCrossChecks({
      liasse: computeLiasse(b),
      liasse20: computeLiasse20({ balances: b }),
      balances: b,
      payroll9421: totals,
    });
    for (const id of ["paie-617", "paie-4441", "paie-ir-44525"]) {
      const c = checks.find((x) => x.id === id);
      expect(c?.ok, id).toBe(true);
    }
  });

  it("détecte un IR non comptabilisé (44525 absent)", () => {
    const b = payrollBal(false);
    const checks = validateLiasseCrossChecks({
      liasse: computeLiasse(b),
      liasse20: computeLiasse20({ balances: b }),
      balances: b,
      payroll9421: totals,
    });
    const ir = checks.find((x) => x.id === "paie-ir-44525");
    expect(ir?.ok).toBe(false);
    expect(ir?.ecartCentimes).toBe(46_113);
  });
});

describe("gatekeeper de clôture d'exercice", () => {
  it("clôture autorisée quand tous les contrôles passent", () => {
    const checks = validateLiasseCrossChecks({
      liasse: computeLiasse(balances),
      liasse20: computeLiasse20({ balances }),
      balances,
    });
    const gate = evaluateClosingGate(checks);
    expect(gate.canClose).toBe(true);
    expect(gate.blocking).toHaveLength(0);
  });

  it("clôture bloquée dès qu'un contrôle est en écart", () => {
    const tampered: AccountBalance[] = balances.map((b) =>
      b.code === "4455" ? { ...b, creditCentimes: 0 } : b,
    );
    const checks = validateLiasseCrossChecks({
      liasse: computeLiasse(tampered),
      liasse20: computeLiasse20({ balances: tampered }),
      balances: tampered,
    });
    const gate = evaluateClosingGate(checks);
    expect(gate.canClose).toBe(false);
    expect(gate.blocking.map((c) => c.id)).toContain("bilan-equilibre");
  });
});
