import { accountByCode } from "./accounts-seed";

/**
 * Mapping CGNC -> Moroccan financial statements (Bilan / CPC — Compte des Produits et Charges).
 * Simplified but structurally faithful: every account rolls up to a statement line,
 * classes 6/7 roll up to the CPC intermedi­ates (résultat d'exploitation → courant → avant impôts).
 * Validate the exact DGI liasse codes with your fiduciaire before filing.
 */

export type BalanceLineCode =
  | "ACTIF_IMMOBILISE"
  | "ACTIF_CIRCULANT"
  | "TRESORERIE_ACTIF"
  | "CAPITAUX_PROPRES"
  | "DETTES_LONG_TERME"
  | "PASSIF_CIRCULANT"
  | "TRESORERIE_PASSIF";

export type CpcLineCode =
  | "PRODUITS_EXPLOITATION"
  | "CHARGES_EXPLOITATION"
  | "RESULTAT_EXPLOITATION"
  | "PRODUITS_FINANCIERS"
  | "CHARGES_FINANCIERES"
  | "RESULTAT_FINANCIER"
  | "RESULTAT_COURANT"
  | "PRODUITS_NON_COURANTS"
  | "CHARGES_NON_COURANTES"
  | "RESULTAT_NON_COURANT"
  | "RESULTAT_AVANT_IMPOTS"
  | "IMPOTS_RESULTATS"
  | "RESULTAT_NET";

export function bilanLineFor(code: string): BalanceLineCode | null {
  const cls = accountByCode(code)?.cgncClass ?? Number(code[0]);
  if (cls === 2) return "ACTIF_IMMOBILISE";
  if (cls === 3) return "ACTIF_CIRCULANT";
  if (cls === 5) return code.startsWith("554") ? "TRESORERIE_PASSIF" : "TRESORERIE_ACTIF";
  if (cls === 1) return code.startsWith("148") || code.startsWith("15") ? "DETTES_LONG_TERME" : "CAPITAUX_PROPRES";
  if (cls === 4) return "PASSIF_CIRCULANT";
  return null;
}

export function cpcLineFor(code: string): CpcLineCode | null {
  const cls = accountByCode(code)?.cgncClass ?? Number(code[0]);
  if (cls === 7) {
    if (code.startsWith("75")) return "PRODUITS_NON_COURANTS";
    if (code.startsWith("73") || code.startsWith("738")) return "PRODUITS_FINANCIERS";
    return "PRODUITS_EXPLOITATION";
  }
  if (cls === 6) {
    if (code.startsWith("67")) return "IMPOTS_RESULTATS";
    if (code.startsWith("65")) return "CHARGES_NON_COURANTES";
    if (code.startsWith("63")) return "CHARGES_FINANCIERES";
    return "CHARGES_EXPLOITATION";
  }
  return null;
}

export type AccountBalance = { code: string; debitCentimes: number; creditCentimes: number };

export type StatementRollup = {
  bilan: Record<BalanceLineCode, number>; // signed: debit-positive for assets, flipped below for liabilities presentation
  cpc: Record<CpcLineCode, number>;
  totalActifCentimes: number;
  totalPassifCentimes: number;
  resultatNetCentimes: number;
};

/** Roll up account balances (centimes) into Bilan + CPC totals. All integer math. */
export function rollupStatements(balances: readonly AccountBalance[]): StatementRollup {
  const bilan: Record<BalanceLineCode, number> = {
    ACTIF_IMMOBILISE: 0, ACTIF_CIRCULANT: 0, TRESORERIE_ACTIF: 0,
    CAPITAUX_PROPRES: 0, DETTES_LONG_TERME: 0, PASSIF_CIRCULANT: 0, TRESORERIE_PASSIF: 0,
  };
  const cpc: Record<CpcLineCode, number> = {
    PRODUITS_EXPLOITATION: 0, CHARGES_EXPLOITATION: 0, RESULTAT_EXPLOITATION: 0,
    PRODUITS_FINANCIERS: 0, CHARGES_FINANCIERES: 0, RESULTAT_FINANCIER: 0,
    RESULTAT_COURANT: 0, PRODUITS_NON_COURANTS: 0, CHARGES_NON_COURANTES: 0,
    RESULTAT_NON_COURANT: 0, RESULTAT_AVANT_IMPOTS: 0, IMPOTS_RESULTATS: 0, RESULTAT_NET: 0,
  };

  for (const b of balances) {
    const netDebit = b.debitCentimes - b.creditCentimes;
    const bl = bilanLineFor(b.code);
    if (bl) bilan[bl] += netDebit;
    const cl = cpcLineFor(b.code);
    if (cl) cpc[cl] += netDebit; // charges debit-positive, produits credit-positive (negative here)
  }

  // CPC intermediates: produits are credit balances => negate to positive revenue.
  const produitsExp = -cpc.PRODUITS_EXPLOITATION;
  const chargesExp = cpc.CHARGES_EXPLOITATION;
  cpc.RESULTAT_EXPLOITATION = produitsExp - chargesExp;
  const produitsFin = -cpc.PRODUITS_FINANCIERS;
  const chargesFin = cpc.CHARGES_FINANCIERES;
  cpc.RESULTAT_FINANCIER = produitsFin - chargesFin;
  cpc.RESULTAT_COURANT = cpc.RESULTAT_EXPLOITATION + cpc.RESULTAT_FINANCIER;
  const produitsNC = -cpc.PRODUITS_NON_COURANTS;
  const chargesNC = cpc.CHARGES_NON_COURANTES;
  cpc.RESULTAT_NON_COURANT = produitsNC - chargesNC;
  cpc.RESULTAT_AVANT_IMPOTS = cpc.RESULTAT_COURANT + cpc.RESULTAT_NON_COURANT;
  cpc.RESULTAT_NET = cpc.RESULTAT_AVANT_IMPOTS - cpc.IMPOTS_RESULTATS;

  // Presentation: actif = debit balances of 2/3/5-debit; passif = -credit balances of 1/4/5-credit (+ résultat net)
  const actif = bilan.ACTIF_IMMOBILISE + bilan.ACTIF_CIRCULANT + bilan.TRESORERIE_ACTIF;
  const passifExResult =
    -(bilan.CAPITAUX_PROPRES + bilan.DETTES_LONG_TERME + bilan.PASSIF_CIRCULANT + bilan.TRESORERIE_PASSIF);
  const totalPassif = passifExResult + cpc.RESULTAT_NET;

  return { bilan, cpc, totalActifCentimes: actif, totalPassifCentimes: totalPassif, resultatNetCentimes: cpc.RESULTAT_NET };
}
