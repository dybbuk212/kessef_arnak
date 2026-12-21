// Paramètres fiscaux 2026 (paie) — source UNIQUE de vérité, en centimes
// entiers et basis points, alignés sur le moteur `computePayroll`
// (programme source morocco-payroll-wizard). Les valeurs miroirs de la
// table SQL `parametres_fiscaux` (sql/console/08) DOIVENT rester égales
// à celles-ci — test `parametres.test.ts` le verrouille.
//
// Écarts assumés vs le document de référence 2026 fourni : plafond des
// frais professionnels 2 916,67 MAD/mois (et non 2 500) et AMO patronale
// 4,52 % (et non 4,11 %) — valeurs du programme source et du bulletin de
// référence. À reconfirmer avec la fiduciaire avant dépôt DGI.

import {
  DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES,
  PLAFOND_CNSS_CENTIMES,
  PLAFOND_DEDUCTION_FAMILIALE_CENTIMES,
  PLAFOND_FRAIS_PRO_CENTIMES,
  SMIG_CENTIMES,
  TAUX_AMO_PATRON_BP,
  TAUX_AMO_SALARIE_BP,
  TAUX_CNSS_PATRON_BP,
  TAUX_CNSS_SALARIE_BP,
  TAUX_FORMATION_PATRON_BP,
  TAUX_FRAIS_PRO_BP,
} from "./payroll";

export interface ParametresFiscaux2026 {
  smigMensuelCentimes: number;
  cnssPlafondMensuelCentimes: number;
  tauxCnssSalarieBp: number;
  tauxCnssPatronalBp: number;
  tauxAmoSalarieBp: number;
  tauxAmoPatronalBp: number;
  tauxFormationProfessionnelleBp: number;
  tauxFraisProfessionnelsBp: number;
  fraisProPlafondMensuelCentimes: number;
  deductionFamilialeParEnfantCentimes: number;
  deductionFamilialePlafondMensuelCentimes: number;
  /** Droit de timbre espèces : 0,25 % (min 10 MAD, max 500 MAD). */
  timbreEspecesBp: number;
  timbreEspecesMinCentimes: number;
  timbreEspecesMaxCentimes: number;
  /** Seuil Art. 230 CGI : espèces au-delà de 5 000 MAD non déductibles. */
  seuilEspecesNonDeductibleCentimes: number;
}

export const PARAMETRES_FISCAUX_2026: ParametresFiscaux2026 = {
  smigMensuelCentimes: SMIG_CENTIMES,
  cnssPlafondMensuelCentimes: PLAFOND_CNSS_CENTIMES,
  tauxCnssSalarieBp: TAUX_CNSS_SALARIE_BP,
  tauxCnssPatronalBp: TAUX_CNSS_PATRON_BP,
  tauxAmoSalarieBp: TAUX_AMO_SALARIE_BP,
  tauxAmoPatronalBp: TAUX_AMO_PATRON_BP,
  tauxFormationProfessionnelleBp: TAUX_FORMATION_PATRON_BP,
  tauxFraisProfessionnelsBp: TAUX_FRAIS_PRO_BP,
  fraisProPlafondMensuelCentimes: PLAFOND_FRAIS_PRO_CENTIMES,
  deductionFamilialeParEnfantCentimes: DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES,
  deductionFamilialePlafondMensuelCentimes: PLAFOND_DEDUCTION_FAMILIALE_CENTIMES,
  timbreEspecesBp: 25,
  timbreEspecesMinCentimes: 1_000,
  timbreEspecesMaxCentimes: 50_000,
  seuilEspecesNonDeductibleCentimes: 500_000,
};
