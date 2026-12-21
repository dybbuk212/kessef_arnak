/**
 * Amortissements — Moroccan CGNC logics from the liasse fiscale template:
 *
 * Tableau n°8 (roll-forward):  Cumul fin (4) = Cumul début (1) + Dotation (2) − Sorties (3)
 * Tableau n°16 (per-asset annex, one feuille per nature + taux group):
 *   col.2 prix d'acquisition = prix de revient − TVA déductible ouvrant droit à déduction
 *   col.3 valeur comptable après réévaluation (réévaluation resets amort antérieurs to 0)
 *   col.5 taux, col.6 durée probable d'utilisation (années)
 *   col.7 dotation de l'exercice ≤ valeur comptable / durée (linéaire), prorata by
 *         month of entry for acquisitions of the exercise (note 1 of TAB 16)
 *   col.8 total des amortissements = col.4 (antérieurs) + col.7
 *
 * Methods: linéaire (constant annuity, prorata temporis first/last year) and
 * progressif (arithmetically increasing annuities 1, 2, 3 … n over the durée,
 * prorated on entry). Terrains and immobilisations en cours are not amortized
 * until mise en service. All money is integer centimes; the schedule always
 * sums EXACTLY to the amortizable base (last annuity absorbs rounding).
 */

export type AmortissementNatureKey =
  | "NONVAL_FRAIS" | "NONVAL_CHARGES" | "NONVAL_PRIMES"
  | "INCORP_RD" | "INCORP_BREVETS" | "INCORP_FONDS" | "INCORP_AUTRES"
  | "CORP_TERRAINS" | "CORP_CONSTRUCTIONS" | "CORP_INSTALL_TECH" | "CORP_TRANSPORT"
  | "CORP_MOBILIER" | "CORP_AUTRES" | "CORP_EN_COURS";

export interface AmortissementNature {
  key: AmortissementNatureKey;
  label: string;
  immoPrefix: string;
  dotationAccountCode: string; // 6191 / 6192 / 6193 per TAB 8 nature
  amortAccountCode: string; // 28xx cumulative account
  amortissable: boolean;
}

export const AMORT_NATURES: readonly AmortissementNature[] = [
  { key: "NONVAL_FRAIS", label: "Frais préliminaires", immoPrefix: "211", dotationAccountCode: "6191", amortAccountCode: "2811", amortissable: true },
  { key: "NONVAL_CHARGES", label: "Charges à répartir sur plusieurs exercices", immoPrefix: "212", dotationAccountCode: "6191", amortAccountCode: "2812", amortissable: true },
  { key: "NONVAL_PRIMES", label: "Primes de remboursement des obligations", immoPrefix: "213", dotationAccountCode: "6191", amortAccountCode: "2813", amortissable: true },
  { key: "INCORP_RD", label: "Immobilisations en recherche et développement", immoPrefix: "221", dotationAccountCode: "6192", amortAccountCode: "2821", amortissable: true },
  { key: "INCORP_BREVETS", label: "Brevets, marques, droits et valeurs similaires", immoPrefix: "222", dotationAccountCode: "6192", amortAccountCode: "2822", amortissable: true },
  { key: "INCORP_FONDS", label: "Fonds commercial", immoPrefix: "223", dotationAccountCode: "6192", amortAccountCode: "2823", amortissable: true },
  { key: "INCORP_AUTRES", label: "Autres immobilisations incorporelles", immoPrefix: "228", dotationAccountCode: "6192", amortAccountCode: "2828", amortissable: true },
  { key: "CORP_TERRAINS", label: "Terrains", immoPrefix: "231", dotationAccountCode: "6193", amortAccountCode: "2831", amortissable: false },
  { key: "CORP_CONSTRUCTIONS", label: "Constructions", immoPrefix: "232", dotationAccountCode: "6193", amortAccountCode: "2832", amortissable: true },
  { key: "CORP_INSTALL_TECH", label: "Installations techniques, matériel et outillage", immoPrefix: "233", dotationAccountCode: "6193", amortAccountCode: "2833", amortissable: true },
  { key: "CORP_TRANSPORT", label: "Matériel de transport", immoPrefix: "234", dotationAccountCode: "6193", amortAccountCode: "2834", amortissable: true },
  { key: "CORP_MOBILIER", label: "Mobilier, matériel de bureau et aménagements divers", immoPrefix: "235", dotationAccountCode: "6193", amortAccountCode: "2835", amortissable: true },
  { key: "CORP_AUTRES", label: "Autres immobilisations corporelles", immoPrefix: "238", dotationAccountCode: "6193", amortAccountCode: "2838", amortissable: true },
  { key: "CORP_EN_COURS", label: "Immobilisations corporelles en cours", immoPrefix: "239", dotationAccountCode: "6193", amortAccountCode: "2839", amortissable: false },
] as const;

export function amortissementNatureFor(code: string): AmortissementNature {
  const byPrefix = AMORT_NATURES.find((n) => code.startsWith(n.immoPrefix));
  if (byPrefix) return byPrefix;
  if (code.startsWith("22")) return AMORT_NATURES.find((n) => n.key === "INCORP_AUTRES")!;
  if (code.startsWith("21")) return AMORT_NATURES.find((n) => n.key === "NONVAL_FRAIS")!;
  if (code.startsWith("23")) return AMORT_NATURES.find((n) => n.key === "CORP_AUTRES")!;
  return AMORT_NATURES.find((n) => n.key === "CORP_AUTRES")!;
}

/** Dedicated account for the dotation of an immobilisation code (6191/6192/6193). */
export function dotationAccountFor(code: string): string {
  return amortissementNatureFor(code).dotationAccountCode;
}

export type AmortissementMethode = "lineaire" | "progressif";

export interface AmortisableAsset {
  /** CGNC immobilisation account code, e.g. "2355" (matériel informatique). */
  code: string;
  label?: string;
  /** TAB 16 col.2 — prix de revient hors TVA déductible (centimes). */
  prixAcquisitionCentimes: number;
  /** TAB 16 col.3 — valeur comptable après réévaluation (optional; overrides prix). */
  valeurReevaluationCentimes?: number | null;
  valeurResiduelleCentimes?: number;
  /** Date d'entrée dans l'actif, YYYY-MM-DD (TAB 16 note 1: month matters). */
  dateEntree: string;
  /** Durée probable d'utilisation en années (TAB 16 col.6). */
  dureeAnnees: number;
  methode?: AmortissementMethode;
}

export interface AmortizationRow {
  annee: number;
  dotationCentimes: number;
  cumulCentimes: number;
  vncCentimes: number;
}

function roundHalfUpDiv(numerator: number, denominator: number): number {
  // integer half-up for non-negative values
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

export function valeurAamortir(asset: AmortisableAsset): number {
  const brute = asset.valeurReevaluationCentimes ?? asset.prixAcquisitionCentimes;
  return Math.max(brute - (asset.valeurResiduelleCentimes ?? 0), 0);
}

export function valeurComptable(asset: AmortisableAsset): number {
  return asset.valeurReevaluationCentimes ?? asset.prixAcquisitionCentimes;
}

/** TAB 16 col.5 — taux linéaire en points de base (10000 = 100%). */
export function tauxLineaireBp(dureeAnnees: number): number {
  if (dureeAnnees <= 0) return 0;
  return roundHalfUpDiv(10000, dureeAnnees);
}

/**
 * Full amortization schedule by calendar exercice years.
 * First year prorated by months from the entry month (inclusive) to December;
 * last year takes the remaining months. Sum of dotations = base exactly.
 * Non-amortissable natures (terrains, en cours) return an empty schedule.
 */
export function buildAmortizationSchedule(asset: AmortisableAsset): AmortizationRow[] {
  const nature = amortissementNatureFor(asset.code);
  const base = valeurAamortir(asset);
  const n = Math.trunc(asset.dureeAnnees);
  if (!nature.amortissable || base <= 0 || n <= 0) return [];

  const entry = new Date(`${asset.dateEntree}T00:00:00Z`);
  const entryYear = entry.getUTCFullYear();
  const entryMonth = entry.getUTCMonth() + 1; // 1..12
  const monthsFirstYear = 13 - entryMonth; // entry month inclusive → December
  const methode = asset.methode ?? "lineaire";

  // Annuity weights per row: linear = months of exercice; progressive = year index × months fraction.
  const weights: Array<{ annee: number; weight: number }> = [];
  const totalMonths = n * 12;
  if (monthsFirstYear === 12) {
    for (let k = 1; k <= n; k++) weights.push({ annee: entryYear + k - 1, weight: methode === "progressif" ? k * 12 : 12 });
  } else {
    weights.push({ annee: entryYear, weight: methode === "progressif" ? monthsFirstYear : monthsFirstYear });
    for (let k = 2; k <= n; k++) weights.push({ annee: entryYear + k - 1, weight: methode === "progressif" ? k * 12 : 12 });
    weights.push({ annee: entryYear + n, weight: methode === "progressif" ? n * (12 - monthsFirstYear) : 12 - monthsFirstYear });
  }
  void totalMonths;
  const totalWeight = weights.reduce((s, w) => s + w.weight, 0);
  if (totalWeight <= 0) return [];

  const rows: AmortizationRow[] = [];
  let cumul = 0;
  const gross = valeurComptable(asset);
  weights.forEach((w, i) => {
    let dotation: number;
    if (i === weights.length - 1) {
      dotation = base - cumul; // exact closure, absorbs rounding
    } else if (methode === "lineaire") {
      dotation = roundHalfUpDiv(base * w.weight, totalWeight);
      // TAB 16 cap: full-year linéaire dotation ≤ valeur comptable / durée (rounding-safe)
      const cap = roundHalfUpDiv(gross * 12, n * 12) + 1;
      dotation = Math.min(dotation, cap);
    } else {
      dotation = roundHalfUpDiv(base * w.weight, totalWeight);
    }
    dotation = Math.max(dotation, 0);
    cumul += dotation;
    rows.push({ annee: w.annee, dotationCentimes: dotation, cumulCentimes: cumul, vncCentimes: gross - cumul });
  });
  return rows;
}

/** Dotation de l'exercice for one calendar year (TAB 16 col.7). */
export function dotationForYear(schedule: readonly AmortizationRow[], annee: number): number {
  return schedule.find((r) => r.annee === annee)?.dotationCentimes ?? 0;
}

/** Cumul des amortissements au 31/12 de `annee` (TAB 16 col.8 = antérieurs + exercice). */
export function cumulAtYearEnd(schedule: readonly AmortizationRow[], annee: number): number {
  let cumul = 0;
  for (const r of schedule) {
    if (r.annee > annee) break;
    cumul = r.cumulCentimes;
  }
  return cumul;
}

export interface Tableau8Row {
  natureKey: AmortissementNatureKey;
  label: string;
  dotationAccountCode: string;
  amortAccountCode: string;
  cumulDebutCentimes: number; // (1)
  dotationExerciceCentimes: number; // (2)
  amortSurSortiesCentimes: number; // (3)
  cumulFinCentimes: number; // (4) = 1 + 2 − 3
}

export interface Tableau8 {
  exercice: number;
  rows: Tableau8Row[];
  total: Omit<Tableau8Row, "natureKey" | "label" | "dotationAccountCode" | "amortAccountCode">;
}

/**
 * Tableau n°8 roll-forward grouped by nature.
 * `sortiesByNature` = cumulative amortissements attached to assets disposed of
 * during the exercice (cession/retrait), per nature — manual input from the
 * cession journal (7513 / 6713…), default 0.
 */
export function rollupTableau8(
  assets: readonly AmortisableAsset[],
  exercice: number,
  sortiesByNature: Partial<Record<AmortissementNatureKey, number>> = {},
): Tableau8 {
  const schedules = new Map<number, AmortizationRow[]>();
  assets.forEach((a, i) => schedules.set(i, buildAmortizationSchedule(a)));
  const rows: Tableau8Row[] = AMORT_NATURES.map((nature) => {
    let debut = 0; let dotation = 0;
    assets.forEach((a, i) => {
      if (amortissementNatureFor(a.code).key !== nature.key) return;
      const sched = schedules.get(i) ?? [];
      debut += cumulAtYearEnd(sched, exercice - 1);
      dotation += dotationForYear(sched, exercice);
    });
    const sorties = sortiesByNature[nature.key] ?? 0;
    return {
      natureKey: nature.key, label: nature.label,
      dotationAccountCode: nature.dotationAccountCode, amortAccountCode: nature.amortAccountCode,
      cumulDebutCentimes: debut, dotationExerciceCentimes: dotation,
      amortSurSortiesCentimes: sorties,
      cumulFinCentimes: debut + dotation - sorties, // TAB 8: 4 = 1 + 2 − 3
    };
  }).filter((r) => r.cumulDebutCentimes !== 0 || r.dotationExerciceCentimes !== 0 || r.amortSurSortiesCentimes !== 0);
  const total = rows.reduce(
    (t, r) => ({
      cumulDebutCentimes: t.cumulDebutCentimes + r.cumulDebutCentimes,
      dotationExerciceCentimes: t.dotationExerciceCentimes + r.dotationExerciceCentimes,
      amortSurSortiesCentimes: t.amortSurSortiesCentimes + r.amortSurSortiesCentimes,
      cumulFinCentimes: t.cumulFinCentimes + r.cumulFinCentimes,
    }),
    { cumulDebutCentimes: 0, dotationExerciceCentimes: 0, amortSurSortiesCentimes: 0, cumulFinCentimes: 0 },
  );
  return { exercice, rows, total };
}

export interface Tableau16Line {
  code: string;
  label: string;
  dateEntree: string;
  prixAcquisitionCentimes: number; // col.2
  valeurReevaluationCentimes: number | null; // col.3
  amortAnterieursCentimes: number; // col.4 — cumul at 31/12 of previous exercice
  tauxBp: number | null; // col.5 (linéaire only)
  dureeAnnees: number; // col.6
  methode: AmortissementMethode;
  dotationExerciceCentimes: number; // col.7
  totalAmortFinCentimes: number; // col.8 = col.4 + col.7
  dotationAccountCode: string;
  amortAccountCode: string;
}

export interface Tableau16Feuillet {
  natureKey: AmortissementNatureKey;
  natureLabel: string;
  tauxBp: number | null;
  dureeAnnees: number;
  methode: AmortissementMethode;
  lignes: Tableau16Line[];
  totaux: {
    prixAcquisitionCentimes: number;
    amortAnterieursCentimes: number;
    dotationExerciceCentimes: number;
    totalAmortFinCentimes: number;
  };
}

/** TAB 16 feuillets: one group per (nature, méthode, durée) — "autant de feuillets
 *  annexes qu'il existe de groupes d'éléments de même nature amortissables au même taux". */
export function buildTableau16Feuillets(assets: readonly AmortisableAsset[], exercice: number): Tableau16Feuillet[] {
  const groups = new Map<string, Tableau16Feuillet & { key: string }>();
  for (const asset of assets) {
    const nature = amortissementNatureFor(asset.code);
    const methode = asset.methode ?? "lineaire";
    const key = `${nature.key}|${methode}|${asset.dureeAnnees}`;
    const sched = buildAmortizationSchedule(asset);
    const anterieurs = cumulAtYearEnd(sched, exercice - 1);
    const dotation = dotationForYear(sched, exercice);
    const line: Tableau16Line = {
      code: asset.code, label: asset.label ?? nature.label,
      dateEntree: asset.dateEntree,
      prixAcquisitionCentimes: asset.prixAcquisitionCentimes,
      valeurReevaluationCentimes: asset.valeurReevaluationCentimes ?? null,
      amortAnterieursCentimes: anterieurs,
      tauxBp: methode === "lineaire" ? tauxLineaireBp(asset.dureeAnnees) : null,
      dureeAnnees: asset.dureeAnnees, methode,
      dotationExerciceCentimes: dotation,
      totalAmortFinCentimes: anterieurs + dotation, // col.8 = col.4 + col.7
      dotationAccountCode: nature.dotationAccountCode,
      amortAccountCode: nature.amortAccountCode,
    };
    let g = groups.get(key);
    if (!g) {
      g = {
        key, natureKey: nature.key, natureLabel: nature.label,
        tauxBp: line.tauxBp, dureeAnnees: asset.dureeAnnees, methode,
        lignes: [],
        totaux: { prixAcquisitionCentimes: 0, amortAnterieursCentimes: 0, dotationExerciceCentimes: 0, totalAmortFinCentimes: 0 },
      };
      groups.set(key, g);
    }
    g.lignes.push(line);
    g.totaux.prixAcquisitionCentimes += line.prixAcquisitionCentimes;
    g.totaux.amortAnterieursCentimes += line.amortAnterieursCentimes;
    g.totaux.dotationExerciceCentimes += line.dotationExerciceCentimes;
    g.totaux.totalAmortFinCentimes += line.totalAmortFinCentimes;
  }
  return [...groups.values()].map(({ key: _key, ...g }) => g);
}
