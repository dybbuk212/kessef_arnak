// Moroccan payroll engine (2026) — clean port of the `morocco-payroll-wizard`
// program's rules (src/lib/payroll.ts), converted to integer centimes:
// every rate is basis points, every amount is centimes (100 = 1 MAD),
// rounding is half-up at each step. No floating MAD math anywhere.

/** SMIG mensuel de référence (MAD) — catalogue primes. */
export const SMIG_CENTIMES = 342_300; // 3 423,00 MAD
/** Plafond mensuel CNSS (MAD). */
export const PLAFOND_CNSS_CENTIMES = 600_000; // 6 000,00 MAD
export const TAUX_CNSS_SALARIE_BP = 448; // 4,48 %
export const TAUX_AMO_SALARIE_BP = 226; // 2,26 % (sur le brut global, règle du programme source)
export const TAUX_CNSS_PATRON_BP = 898; // 8,98 %
export const TAUX_AMO_PATRON_BP = 452; // 4,52 % (programme source)
export const TAUX_FORMATION_PATRON_BP = 160; // 1,60 %
export const TAUX_FRAIS_PRO_BP = 2000; // 20 %
export const PLAFOND_FRAIS_PRO_CENTIMES = 291_667; // 2 916,67 MAD
export const DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES = 5_000; // 50,00 MAD
export const PLAFOND_DEDUCTION_FAMILIALE_CENTIMES = 30_000; // 300,00 MAD

const pctOf = (amountCentimes: number, bp: number): number =>
  Math.round((amountCentimes * bp) / 10_000);

export interface PayrollPrimeInput {
  name: string;
  amountCentimes: number;
  exonereeCNSS: boolean;
  exonereeIR: boolean;
}

export interface PayrollInput {
  salaireBaseCentimes: number;
  primes?: readonly PayrollPrimeInput[];
  nbEnfants: number;
  /** Date d'embauche ISO (YYYY-MM-DD) — pilote la prime d'ancienneté automatique. */
  dateEmbauche?: string;
  /** Date de référence ISO pour l'ancienneté (défaut : aujourd'hui). */
  referenceDate?: string;
  creditLogementMensuelCentimes?: number;
  retraiteComplementaireCentimes?: number;
}

export interface PayrollResult {
  /** Prime d'ancienneté automatique (centimes), incluse dans le brut. */
  primeAncienneteCentimes: number;
  ancienneteAns: number;
  /** Taux d'ancienneté en basis points (500 = 5 %). */
  ancienneteBp: number;
  brutGlobalCentimes: number;
  brutCotisableCentimes: number;
  brutImposableCentimes: number;
  baseCnssCentimes: number;
  cnssSalarieCentimes: number;
  amoSalarieCentimes: number;
  totalCotisationsSalarieCentimes: number;
  fraisProCentimes: number;
  deductionFamilialeCentimes: number;
  rniMensuelCentimes: number;
  rniAnnuelCentimes: number;
  irMensuelCentimes: number;
  netPayerCentimes: number;
  cotisationsPatronalesCentimes: number;
  coutTotalCentimes: number;
}

/** Barème prime d'ancienneté (règle du programme source). */
export function ancienneteRate(dateEmbauche: string | undefined, referenceDate: string | undefined): { ans: number; bp: number } {
  if (!dateEmbauche) return { ans: 0, bp: 0 };
  const start = new Date(`${dateEmbauche}T00:00:00Z`).getTime();
  const ref = referenceDate ? new Date(`${referenceDate}T00:00:00Z`).getTime() : Date.now();
  const years = (ref - start) / (1000 * 60 * 60 * 24 * 365.25);
  let bp = 0;
  if (years >= 25) bp = 2500;
  else if (years >= 20) bp = 2000;
  else if (years >= 12) bp = 1500;
  else if (years >= 5) bp = 1000;
  else if (years >= 2) bp = 500;
  return { ans: years > 0 ? Math.floor(years) : 0, bp };
}

/** Barème IR 2026 (annuel, centimes) — tranches du programme source. */
export function irAnnuelCentimes(rniAnnuelCentimes: number): number {
  const r = rniAnnuelCentimes;
  if (r <= 0) return 0;
  if (r <= 4_000_000) return 0; // ≤ 40 000 MAD exonéré
  if (r <= 6_000_000) return pctOf(r, 1000) - 400_000; // 10 % − 4 000
  if (r <= 8_000_000) return pctOf(r, 2000) - 1_000_000; // 20 % − 10 000
  if (r <= 10_000_000) return pctOf(r, 3000) - 1_800_000; // 30 % − 18 000
  if (r <= 18_000_000) return pctOf(r, 3400) - 2_200_000; // 34 % − 22 000
  return pctOf(r, 3700) - 2_740_000; // 37 % − 27 400
}

export function computePayroll(input: PayrollInput): PayrollResult {
  const salaireBase = Math.max(0, Math.trunc(input.salaireBaseCentimes));
  const primes = input.primes ?? [];
  const creditLogement = Math.max(0, Math.trunc(input.creditLogementMensuelCentimes ?? 0));
  const retraite = Math.max(0, Math.trunc(input.retraiteComplementaireCentimes ?? 0));

  // Prime d'ancienneté automatique (cotisable + imposable, comme une prime classique).
  const { ans, bp } = ancienneteRate(input.dateEmbauche, input.referenceDate);
  const primeAnciennete = pctOf(salaireBase, bp);
  const allPrimes: PayrollPrimeInput[] = [
    ...primes.map((p) => ({ ...p, amountCentimes: Math.max(0, Math.trunc(p.amountCentimes)) })),
    ...(primeAnciennete > 0 ? [{ name: "Prime d'ancienneté", amountCentimes: primeAnciennete, exonereeCNSS: false, exonereeIR: false }] : []),
  ];

  const sumWhere = (pred: (p: PayrollPrimeInput) => boolean) =>
    allPrimes.filter(pred).reduce((s, p) => s + p.amountCentimes, 0);

  const brutGlobal = salaireBase + sumWhere(() => true);
  const brutCotisable = salaireBase + sumWhere((p) => !p.exonereeCNSS);
  const baseCnss = Math.min(brutCotisable, PLAFOND_CNSS_CENTIMES);
  const cnss = pctOf(baseCnss, TAUX_CNSS_SALARIE_BP);
  const amo = pctOf(brutGlobal, TAUX_AMO_SALARIE_BP);
  const totalCotisations = cnss + amo;

  const brutImposable = brutCotisable + sumWhere((p) => p.exonereeCNSS && !p.exonereeIR);
  const fraisPro = Math.min(pctOf(brutImposable, TAUX_FRAIS_PRO_BP), PLAFOND_FRAIS_PRO_CENTIMES);
  const dedFam = Math.min(Math.max(0, Math.trunc(input.nbEnfants)) * DEDUCTION_FAMILIALE_PAR_ENFANT_CENTIMES, PLAFOND_DEDUCTION_FAMILIALE_CENTIMES);

  const rniMensuel = brutImposable - totalCotisations - fraisPro - dedFam - creditLogement - retraite;
  const rniAnnuel = rniMensuel * 12;
  const irMensuel = Math.max(0, Math.round(irAnnuelCentimes(rniAnnuel) / 12));

  // Règle du programme source : le net = brut − cotisations salarié − IR
  // (le crédit logement / la retraite complémentaire n'affectent que le RNI).
  const netPayer = brutGlobal - totalCotisations - irMensuel;

  const cotPatron =
    pctOf(baseCnss, TAUX_CNSS_PATRON_BP) + pctOf(brutGlobal, TAUX_AMO_PATRON_BP) + pctOf(brutGlobal, TAUX_FORMATION_PATRON_BP);

  return {
    primeAncienneteCentimes: primeAnciennete,
    ancienneteAns: ans,
    ancienneteBp: bp,
    brutGlobalCentimes: brutGlobal,
    brutCotisableCentimes: brutCotisable,
    brutImposableCentimes: brutImposable,
    baseCnssCentimes: baseCnss,
    cnssSalarieCentimes: cnss,
    amoSalarieCentimes: amo,
    totalCotisationsSalarieCentimes: totalCotisations,
    fraisProCentimes: fraisPro,
    deductionFamilialeCentimes: dedFam,
    rniMensuelCentimes: rniMensuel,
    rniAnnuelCentimes: rniAnnuel,
    irMensuelCentimes: irMensuel,
    netPayerCentimes: netPayer,
    cotisationsPatronalesCentimes: cotPatron,
    coutTotalCentimes: brutGlobal + cotPatron,
  };
}

export interface PayrollJournalLine {
  accountCode: string;
  label: string;
  debitCentimes: number;
  creditCentimes: number;
}

/**
 * Écriture comptable de paie (CGNC), équilibrée par construction :
 * D 6171 brut global + charges patronales ; C 4211 net, 4441 CNSS/AMO salarié
 * et patronal, 44525 IR retenu à la source. Les lignes à zéro sont omises.
 */
export function buildPayrollJournalLines(result: PayrollResult, employeeLabel: string): PayrollJournalLine[] {
  const lines: PayrollJournalLine[] = [];
  const push = (accountCode: string, label: string, debitCentimes: number, creditCentimes: number) => {
    if (debitCentimes > 0 || creditCentimes > 0) lines.push({ accountCode, label, debitCentimes, creditCentimes });
  };
  push("6171", `Salaires et rémunérations — ${employeeLabel}`, result.brutGlobalCentimes, 0);
  push("6171", `Charges patronales CNSS/AMO/formation — ${employeeLabel}`, result.cotisationsPatronalesCentimes, 0);
  push("4211", `Personnel — net à payer (${employeeLabel})`, 0, result.netPayerCentimes);
  push("4441", `CNSS salarié 4,48 % — ${employeeLabel}`, 0, result.cnssSalarieCentimes);
  push("4441", `AMO salarié 2,26 % — ${employeeLabel}`, 0, result.amoSalarieCentimes);
  push("44525", `État — IR retenue à la source (${employeeLabel})`, 0, result.irMensuelCentimes);
  push("4441", `Charges patronales CNSS/AMO/formation — ${employeeLabel}`, 0, result.cotisationsPatronalesCentimes);
  return lines;
}
