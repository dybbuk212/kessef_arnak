// État 9421 (déclaration des salaires — DGI Maroc) — colonnes officielles
// calculées depuis le bulletin de paie du moteur `computePayroll`
// (mêmes règles que le programme source morocco-payroll-wizard).
// Montants en centimes entiers. Les identités comptables du 9421 sont
// vérifiées par construction et testées :
//   col.5  = col.1 + col.2 + col.3 − col.4
//   col.11 = col.5 − (col.7 + col.8 + col.9 + col.10)
//
// Mapping retenu (cohérent avec le moteur paie, source de vérité) :
//   col.4  = primes exonérées CNSS **et** IR (panier, outillage, salissure…)
//            → avec col.2 = col.3 = 0, col.5 = brut imposable du moteur.
//   col.7  = frais professionnels du moteur (20 % plafonné 2 916,67 MAD).
//   col.8  = CNSS + AMO salarié + retraite complémentaire (« cotisations retraite »).
//   col.9  = déduction charges de famille imputée au RNI par le moteur.
//   col.10 = part mensuelle déductible du crédit logement (« échéances prélevées »).
//   IR prélevé = IR du bulletin (barème 2026 sur RNI annualisé).

import { computePayroll, TAUX_FRAIS_PRO_BP, type PayrollInput, type PayrollResult } from "./payroll";

export interface Etat9421Input extends PayrollInput {
  /** Avantages en nature imposables (logement, véhicule…) — défaut 0. */
  avantagesNatureCentimes?: number;
  /** Indemnités de frais professionnels réelles (déplacement…) — défaut 0. */
  indemnitesFraisProCentimes?: number;
}

export interface Etat9421 {
  col1MontantBrutCentimes: number;
  col2AvantagesNatureCentimes: number;
  col3IndemnitesFraisProCentimes: number;
  col4ElementsExoneresCentimes: number;
  col5RevenuBrutImposableCentimes: number;
  /** Taux forfaitaire des frais professionnels (20 %). */
  col6TauxFraisProBp: number;
  col7FraisProfessionnelsCentimes: number;
  col8CotisationsRetraiteCentimes: number;
  col9AutresRetenuesCentimes: number;
  col10EcheancesPreleveesCentimes: number;
  col11RevenuNetImposableCentimes: number;
  nbReductionsChargesFamille: number;
  irPreleveCentimes: number;
  /** Bulletin source (cohérence paie ↔ 9421). */
  payroll: PayrollResult;
}

const nonNeg = (v: number | undefined) => Math.max(0, Math.trunc(v ?? 0));

export function computeEtat9421(input: Etat9421Input): Etat9421 {
  const payroll = computePayroll(input);
  const col2 = nonNeg(input.avantagesNatureCentimes);
  const col3 = nonNeg(input.indemnitesFraisProCentimes);
  const col4 = (input.primes ?? [])
    .filter((p) => p.exonereeCNSS && p.exonereeIR)
    .reduce((s, p) => s + nonNeg(p.amountCentimes), 0);
  const col1 = payroll.brutGlobalCentimes;
  const col5 = col1 + col2 + col3 - col4;
  const col7 = payroll.fraisProCentimes;
  const col8 = payroll.totalCotisationsSalarieCentimes + nonNeg(input.retraiteComplementaireCentimes);
  const col9 = payroll.deductionFamilialeCentimes;
  const col10 = nonNeg(input.creditLogementMensuelCentimes);
  const col11 = col5 - (col7 + col8 + col9 + col10);
  return {
    col1MontantBrutCentimes: col1,
    col2AvantagesNatureCentimes: col2,
    col3IndemnitesFraisProCentimes: col3,
    col4ElementsExoneresCentimes: col4,
    col5RevenuBrutImposableCentimes: col5,
    col6TauxFraisProBp: TAUX_FRAIS_PRO_BP,
    col7FraisProfessionnelsCentimes: col7,
    col8CotisationsRetraiteCentimes: col8,
    col9AutresRetenuesCentimes: col9,
    col10EcheancesPreleveesCentimes: col10,
    col11RevenuNetImposableCentimes: col11,
    nbReductionsChargesFamille: Math.max(0, Math.trunc(input.nbEnfants)),
    irPreleveCentimes: payroll.irMensuelCentimes,
    payroll,
  };
}
