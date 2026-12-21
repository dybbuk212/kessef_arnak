import { describe, expect, it } from "vitest";
import { PARAMETRES_FISCAUX_2026 } from "../src/parametres";
import {
  DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES,
  PLAFOND_CNSS_CENTIMES,
  PLAFOND_FRAIS_PRO_CENTIMES,
  TAUX_AMO_PATRON_BP,
  TAUX_CNSS_SALARIE_BP,
  TAUX_FRAIS_PRO_BP,
} from "../src/payroll";

describe("paramètres fiscaux 2026 — miroir du moteur paie", () => {
  it("chaque paramètre égale la constante du moteur (source unique)", () => {
    expect(PARAMETRES_FISCAUX_2026.cnssPlafondMensuelCentimes).toBe(PLAFOND_CNSS_CENTIMES);
    expect(PARAMETRES_FISCAUX_2026.tauxCnssSalarieBp).toBe(TAUX_CNSS_SALARIE_BP);
    expect(PARAMETRES_FISCAUX_2026.tauxAmoPatronalBp).toBe(TAUX_AMO_PATRON_BP);
    expect(PARAMETRES_FISCAUX_2026.tauxFraisProfessionnelsBp).toBe(TAUX_FRAIS_PRO_BP);
    expect(PARAMETRES_FISCAUX_2026.fraisProPlafondMensuelCentimes).toBe(PLAFOND_FRAIS_PRO_CENTIMES);
    expect(PARAMETRES_FISCAUX_2026.deductionFamilialeParEnfantCentimes).toBe(DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES);
  });

  it("valeurs 2026 verrouillées (programme source)", () => {
    expect(PARAMETRES_FISCAUX_2026.cnssPlafondMensuelCentimes).toBe(600_000); // 6 000 MAD
    expect(PARAMETRES_FISCAUX_2026.tauxCnssSalarieBp).toBe(448); // 4,48 %
    expect(PARAMETRES_FISCAUX_2026.tauxCnssPatronalBp).toBe(898); // 8,98 %
    expect(PARAMETRES_FISCAUX_2026.tauxAmoSalarieBp).toBe(226); // 2,26 %
    expect(PARAMETRES_FISCAUX_2026.tauxAmoPatronalBp).toBe(452); // 4,52 % (programme source)
    expect(PARAMETRES_FISCAUX_2026.tauxFormationProfessionnelleBp).toBe(160);
    expect(PARAMETRES_FISCAUX_2026.fraisProPlafondMensuelCentimes).toBe(291_667); // 2 916,67 MAD
    expect(PARAMETRES_FISCAUX_2026.timbreEspecesBp).toBe(25);
    expect(PARAMETRES_FISCAUX_2026.seuilEspecesNonDeductibleCentimes).toBe(500_000);
  });
});
