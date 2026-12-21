import { computeBilan, type BilanLiasse } from "./bilan";
import { rollupStatements, type AccountBalance } from "./statements-map";

/**
 * Liasse fiscale complète (hors annexes): Bilan (Tableau n°1) +
 * CPC détaillé (Tableau n°2) + État des Soldes Intermédiaires de Gestion
 * E.S.G / Capacité d'Autofinancement (Tableau n°5), with the exact row
 * structure of the official template. Amounts are integer centimes;
 * produits are credit-positive, charges debit-positive in the detail.
 * The méthode for achats revendus follows the sheet notes:
 *   (1) variation de stock = stock final − stock initial
 *   (2) achats revendus/consommés = achats − variation
 * (6114 is debit-positive when stock decreases, i.e. 6111+6114 nets correctly.)
 * Validate exact DGI codes with your fiduciaire before filing.
 */

export interface LiasseRow {
  code: string;
  label: string;
  amountCentimes: number;
  previousAmountCentimes: number | null;
  isTotal: boolean;
}

export interface CpcDetail {
  lines: LiasseRow[];
  produitsExploitationCentimes: number; // I
  chargesExploitationCentimes: number; // II
  resultatExploitationCentimes: number; // III = I − II
  produitsFinanciersCentimes: number; // IV
  chargesFinancieresCentimes: number; // V
  resultatFinancierCentimes: number; // VI = IV − V
  resultatCourantCentimes: number; // VII = III + VI
  produitsNonCourantsCentimes: number; // VIII
  chargesNonCourantesCentimes: number; // IX (field name kept ascii-safe below)
  resultatNonCourantCentimes: number; // X = VIII − IX
  resultatAvantImpotsCentimes: number; // XI = VII + X
  impotsResultatsCentimes: number; // XII
  resultatNetCentimes: number; // XIII = XI − XII
  totalProduitsCentimes: number; // XIV = I + IV + VIII
  totalChargesCentimes: number; // XV = II + V + IX + XII
  ecartAvecRollupCentimes: number; // cross-check vs rollupStatements (0 when fully mapped)
}

export interface Esg {
  lines: LiasseRow[];
  margeBruteCentimes: number;
  valeurAjouteeCentimes: number;
  ebeCentimes: number; // excédent brut d'exploitation (négatif = IBE)
  resultatExploitationCentimes: number;
  resultatCourantCentimes: number;
  resultatNetCentimes: number;
  cafCentimes: number;
  autofinancementCentimes: number;
}

export interface Liasse {
  bilan: BilanLiasse;
  cpc: CpcDetail;
  esg: Esg;
}

type BalMap = Map<string, { debitCentimes: number; creditCentimes: number }>;

function toMap(balances: readonly AccountBalance[]): BalMap {
  const m: BalMap = new Map();
  for (const b of balances) {
    const cur = m.get(b.code) ?? { debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += b.debitCentimes;
    cur.creditCentimes += b.creditCentimes;
    m.set(b.code, cur);
  }
  return m;
}

/** Map a class 6/7 account to its CPC detail line key (partition of classes 6 & 7). */
function cpcLineKey(code: string): string {
  const cls = Number(code[0]);
  if (cls === 7) {
    if (code.startsWith("75")) {
      if (code.startsWith("751")) return "P_CESSIONS_IMMO";
      if (code.startsWith("754")) return "P_SUBV_EQUILIBRE";
      if (code.startsWith("755")) return "P_REPRISES_SUBV_INVEST";
      if (code.startsWith("759")) return "P_REPRISES_NONCOUR";
      return "P_AUTRES_PROD_NONCOUR";
    }
    if (code.startsWith("733")) return "P_GAINS_CHANGE";
    if (code.startsWith("7382") || code.startsWith("7383")) return "P_SUBV_EXPLOITATION";
    if (code.startsWith("7385") || code.startsWith("7386")) return "P_REPRISES_EXPLOIT";
    if (code.startsWith("7391") || code.startsWith("7395") || code.startsWith("7396")) return "P_REPRISES_FIN";
    if (code.startsWith("734") || code.startsWith("735")) return "P_TITRES_PARTICIPATION";
    if (code.startsWith("711")) return "P_VENTES_MARCHANDISES";
    if (code.startsWith("712")) return "P_VENTES_BIENS_SERVICES";
    if (code.startsWith("713") || code.startsWith("714")) return "P_VAR_STOCK_PRODUITS";
    if (code.startsWith("72")) return "P_IMMO_PRODUITES";
    if (code.startsWith("73") || code.startsWith("738")) return "P_INTERETS_AUTRES_FIN";
    return "P_AUTRES_PROD_EXPLOIT"; // 74x and any other 7x exploitation product
  }
  if (cls === 6) {
    if (code.startsWith("670")) return "C_IMPOTS_RESULTATS";
    if (code.startsWith("6711") || code.startsWith("6713")) return "C_VNA_CESSIONS";
    if (code.startsWith("6712")) return "C_SUBV_ACCORDEES";
    if (code.startsWith("679")) return "C_DOTATIONS_NONCOUR";
    if (code.startsWith("65") || code.startsWith("671") || code.startsWith("672") || code.startsWith("678")) return "C_AUTRES_CHARGES_NONCOUR";
    if (code.startsWith("631")) return "C_INTERETS";
    if (code.startsWith("633")) return "C_PERTES_CHANGE";
    if (code.startsWith("639")) return "C_DOTATIONS_FIN";
    if (code.startsWith("63")) return "C_AUTRES_CHARGES_FIN";
    if (code.startsWith("611")) return "C_ACHATS_REVENDUS";
    if (code.startsWith("612")) return "C_ACHATS_CONSOMMES";
    if (code.startsWith("613") || code.startsWith("614")) return "C_AUTRES_CHARGES_EXT";
    if (code.startsWith("616")) return "C_IMPOTS_TAXES";
    if (code.startsWith("617")) return "C_PERSONNEL";
    if (code.startsWith("619")) return "C_DOTATIONS_EXPLOIT";
    return "C_AUTRES_CHARGES_EXPLOIT"; // 618 and any other exploitation charge
  }
  return "";
}

interface CpcLineDef { code: string; label: string; totalOf?: string[] }
const CPC_DEFS: CpcLineDef[] = [
  { code: "P_VENTES_MARCHANDISES", label: "Ventes de marchandises" },
  { code: "P_VENTES_BIENS_SERVICES", label: "Ventes de biens et services produits" },
  { code: "P_CHIFFRE_AFFAIRES", label: "Chiffre d'affaires", totalOf: ["P_VENTES_MARCHANDISES", "P_VENTES_BIENS_SERVICES"] },
  { code: "P_VAR_STOCK_PRODUITS", label: "Variation de stock de produits" },
  { code: "P_IMMO_PRODUITES", label: "Immobilisations produites par l'entreprise pour elle-même" },
  { code: "P_SUBV_EXPLOITATION", label: "Subventions d'exploitation" },
  { code: "P_AUTRES_PROD_EXPLOIT", label: "Autres produits d'exploitation" },
  { code: "P_REPRISES_EXPLOIT", label: "Reprises d'exploitation ; transferts de charges" },
  { code: "TOTAL_PRODUITS_EXPLOITATION", label: "TOTAL I — PRODUITS D'EXPLOITATION", totalOf: ["P_CHIFFRE_AFFAIRES", "P_VAR_STOCK_PRODUITS", "P_IMMO_PRODUITES", "P_SUBV_EXPLOITATION", "P_AUTRES_PROD_EXPLOIT", "P_REPRISES_EXPLOIT"] },
  { code: "C_ACHATS_REVENDUS", label: "Achats revendus de marchandises" },
  { code: "C_ACHATS_CONSOMMES", label: "Achats consommés de matières et fournitures" },
  { code: "C_AUTRES_CHARGES_EXT", label: "Autres charges externes" },
  { code: "C_IMPOTS_TAXES", label: "Impôts et taxes" },
  { code: "C_PERSONNEL", label: "Charges de personnel" },
  { code: "C_AUTRES_CHARGES_EXPLOIT", label: "Autres charges d'exploitation" },
  { code: "C_DOTATIONS_EXPLOIT", label: "Dotations d'exploitation" },
  { code: "TOTAL_CHARGES_EXPLOITATION", label: "TOTAL II — CHARGES D'EXPLOITATION", totalOf: ["C_ACHATS_REVENDUS", "C_ACHATS_CONSOMMES", "C_AUTRES_CHARGES_EXT", "C_IMPOTS_TAXES", "C_PERSONNEL", "C_AUTRES_CHARGES_EXPLOIT", "C_DOTATIONS_EXPLOIT"] },
  { code: "RESULTAT_EXPLOITATION", label: "III — RÉSULTAT D'EXPLOITATION (I − II)" },
  { code: "P_TITRES_PARTICIPATION", label: "Produits des titres de participation et autres titres immobilisés" },
  { code: "P_GAINS_CHANGE", label: "Gains de change" },
  { code: "P_INTERETS_AUTRES_FIN", label: "Intérêts et autres produits financiers" },
  { code: "P_REPRISES_FIN", label: "Reprises financières ; transferts de charges" },
  { code: "TOTAL_PRODUITS_FINANCIERS", label: "TOTAL IV — PRODUITS FINANCIERS", totalOf: ["P_TITRES_PARTICIPATION", "P_GAINS_CHANGE", "P_INTERETS_AUTRES_FIN", "P_REPRISES_FIN"] },
  { code: "C_INTERETS", label: "Charges d'intérêts" },
  { code: "C_PERTES_CHANGE", label: "Pertes de change" },
  { code: "C_AUTRES_CHARGES_FIN", label: "Autres charges financières" },
  { code: "C_DOTATIONS_FIN", label: "Dotations financières" },
  { code: "TOTAL_CHARGES_FINANCIERES", label: "TOTAL V — CHARGES FINANCIÈRES", totalOf: ["C_INTERETS", "C_PERTES_CHANGE", "C_AUTRES_CHARGES_FIN", "C_DOTATIONS_FIN"] },
  { code: "RESULTAT_FINANCIER", label: "VI — RÉSULTAT FINANCIER (IV − V)" },
  { code: "RESULTAT_COURANT", label: "VII — RÉSULTAT COURANT (III + VI)" },
  { code: "P_CESSIONS_IMMO", label: "Produits des cessions d'immobilisations" },
  { code: "P_SUBV_EQUILIBRE", label: "Subventions d'équilibre" },
  { code: "P_REPRISES_SUBV_INVEST", label: "Reprises sur subventions d'investissement" },
  { code: "P_AUTRES_PROD_NONCOUR", label: "Autres produits non courants" },
  { code: "P_REPRISES_NONCOUR", label: "Reprises non courantes ; transferts de charges" },
  { code: "TOTAL_PRODUITS_NONCOURANTS", label: "TOTAL VIII — PRODUITS NON COURANTS", totalOf: ["P_CESSIONS_IMMO", "P_SUBV_EQUILIBRE", "P_REPRISES_SUBV_INVEST", "P_AUTRES_PROD_NONCOUR", "P_REPRISES_NONCOUR"] },
  { code: "C_VNA_CESSIONS", label: "Valeurs nettes d'amortissements des immobilisations cédées" },
  { code: "C_SUBV_ACCORDEES", label: "Subventions accordées" },
  { code: "C_AUTRES_CHARGES_NONCOUR", label: "Autres charges non courantes" },
  { code: "C_DOTATIONS_NONCOUR", label: "Dotations non courantes aux amortissements et provisions" },
  { code: "TOTAL_CHARGES_NONCOURANTES", label: "TOTAL IX — CHARGES NON COURANTES", totalOf: ["C_VNA_CESSIONS", "C_SUBV_ACCORDEES", "C_AUTRES_CHARGES_NONCOUR", "C_DOTATIONS_NONCOUR"] },
  { code: "RESULTAT_NON_COURANT", label: "X — RÉSULTAT NON COURANT (VIII − IX)" },
  { code: "RESULTAT_AVANT_IMPOTS", label: "XI — RÉSULTAT AVANT IMPÔTS (VII + X)" },
  { code: "C_IMPOTS_RESULTATS", label: "XII — IMPÔTS SUR LES RÉSULTATS" },
  { code: "RESULTAT_NET", label: "XIII — RÉSULTAT NET (XI − XII)" },
  { code: "TOTAL_PRODUITS_CPC", label: "XIV — TOTAL DES PRODUITS (I + IV + VIII)" },
  { code: "TOTAL_CHARGES_CPC", label: "XV — TOTAL DES CHARGES (II + V + IX + XII)" },
];

function computeCpcOne(m: BalMap): Map<string, number> {
  const byLine = new Map<string, number>();
  for (const [code, b] of m) {
    const cls = Number(code[0]);
    const key = cpcLineKey(code);
    if (!key) continue;
    const amt = cls === 7 ? b.creditCentimes - b.debitCentimes : b.debitCentimes - b.creditCentimes;
    byLine.set(key, (byLine.get(key) ?? 0) + amt);
  }
  const g = (k: string) => byLine.get(k) ?? 0;
  const ca = g("P_VENTES_MARCHANDISES") + g("P_VENTES_BIENS_SERVICES");
  const totProdExp = ca + g("P_VAR_STOCK_PRODUITS") + g("P_IMMO_PRODUITES") + g("P_SUBV_EXPLOITATION") + g("P_AUTRES_PROD_EXPLOIT") + g("P_REPRISES_EXPLOIT");
  const totChExp = g("C_ACHATS_REVENDUS") + g("C_ACHATS_CONSOMMES") + g("C_AUTRES_CHARGES_EXT") + g("C_IMPOTS_TAXES") + g("C_PERSONNEL") + g("C_AUTRES_CHARGES_EXPLOIT") + g("C_DOTATIONS_EXPLOIT");
  const resExp = totProdExp - totChExp;
  const totProdFin = g("P_TITRES_PARTICIPATION") + g("P_GAINS_CHANGE") + g("P_INTERETS_AUTRES_FIN") + g("P_REPRISES_FIN");
  const totChFin = g("C_INTERETS") + g("C_PERTES_CHANGE") + g("C_AUTRES_CHARGES_FIN") + g("C_DOTATIONS_FIN");
  const resFin = totProdFin - totChFin;
  const resCourant = resExp + resFin;
  const totProdNC = g("P_CESSIONS_IMMO") + g("P_SUBV_EQUILIBRE") + g("P_REPRISES_SUBV_INVEST") + g("P_AUTRES_PROD_NONCOUR") + g("P_REPRISES_NONCOUR");
  const totChNC = g("C_VNA_CESSIONS") + g("C_SUBV_ACCORDEES") + g("C_AUTRES_CHARGES_NONCOUR") + g("C_DOTATIONS_NONCOUR");
  const resNC = totProdNC - totChNC;
  const resAvant = resCourant + resNC;
  const impots = g("C_IMPOTS_RESULTATS");
  const resNet = resAvant - impots;
  const totals = new Map<string, number>([
    ["P_CHIFFRE_AFFAIRES", ca],
    ["TOTAL_PRODUITS_EXPLOITATION", totProdExp],
    ["TOTAL_CHARGES_EXPLOITATION", totChExp],
    ["RESULTAT_EXPLOITATION", resExp],
    ["TOTAL_PRODUITS_FINANCIERS", totProdFin],
    ["TOTAL_CHARGES_FINANCIERES", totChFin],
    ["RESULTAT_FINANCIER", resFin],
    ["RESULTAT_COURANT", resCourant],
    ["TOTAL_PRODUITS_NONCOURANTS", totProdNC],
    ["TOTAL_CHARGES_NONCOURANTES", totChNC],
    ["RESULTAT_NON_COURANT", resNC],
    ["RESULTAT_AVANT_IMPOTS", resAvant],
    ["RESULTAT_NET", resNet],
    ["TOTAL_PRODUITS_CPC", totProdExp + totProdFin + totProdNC],
    ["TOTAL_CHARGES_CPC", totChExp + totChFin + totChNC + impots],
  ]);
  for (const [k, v] of totals) byLine.set(k, v);
  return byLine;
}

function computeEsgOne(cpc: Map<string, number>, distributionsCentimes: number): Map<string, number> {
  const g = (k: string) => cpc.get(k) ?? 0;
  const marge = g("P_VENTES_MARCHANDISES") - g("C_ACHATS_REVENDUS");
  const production = g("P_VENTES_BIENS_SERVICES") + g("P_VAR_STOCK_PRODUITS") + g("P_IMMO_PRODUITES");
  const consommation = -(g("C_ACHATS_CONSOMMES") + g("C_AUTRES_CHARGES_EXT"));
  const va = marge + production + consommation;
  const ebe = va + g("P_SUBV_EXPLOITATION") - g("C_IMPOTS_TAXES") - g("C_PERSONNEL");
  const resExp = ebe + g("P_AUTRES_PROD_EXPLOIT") - g("C_AUTRES_CHARGES_EXPLOIT") + g("P_REPRISES_EXPLOIT") - g("C_DOTATIONS_EXPLOIT");
  const resCourant = resExp + g("RESULTAT_FINANCIER");
  const resNet = g("RESULTAT_NET");
  const caf =
    resNet +
    g("C_DOTATIONS_EXPLOIT") + g("C_DOTATIONS_FIN") + g("C_DOTATIONS_NONCOUR") -
    g("P_REPRISES_EXPLOIT") - g("P_REPRISES_FIN") - g("P_REPRISES_NONCOUR") -
    g("P_CESSIONS_IMMO") + g("C_VNA_CESSIONS");
  return new Map<string, number>([
    ["ESG_VENTES_MARCHANDISES", g("P_VENTES_MARCHANDISES")],
    ["ESG_ACHATS_REVENDUS", -g("C_ACHATS_REVENDUS")],
    ["ESG_MARGE_BRUTE", marge],
    ["ESG_VENTES_BIENS_SERVICES", g("P_VENTES_BIENS_SERVICES")],
    ["ESG_VAR_STOCK_PRODUITS", g("P_VAR_STOCK_PRODUITS")],
    ["ESG_IMMO_PRODUITES", g("P_IMMO_PRODUITES")],
    ["ESG_PRODUCTION", production],
    ["ESG_ACHATS_CONSOMMES", -g("C_ACHATS_CONSOMMES")],
    ["ESG_AUTRES_CHARGES_EXT", -g("C_AUTRES_CHARGES_EXT")],
    ["ESG_CONSOMMATION", consommation],
    ["ESG_VALEUR_AJOUTEE", va],
    ["ESG_SUBV_EXPLOITATION", g("P_SUBV_EXPLOITATION")],
    ["ESG_IMPOTS_TAXES", -g("C_IMPOTS_TAXES")],
    ["ESG_PERSONNEL", -g("C_PERSONNEL")],
    ["ESG_EBE", ebe],
    ["ESG_AUTRES_PROD_EXPLOIT", g("P_AUTRES_PROD_EXPLOIT")],
    ["ESG_AUTRES_CHARGES_EXPLOIT", -g("C_AUTRES_CHARGES_EXPLOIT")],
    ["ESG_REPRISES_EXPLOIT", g("P_REPRISES_EXPLOIT")],
    ["ESG_DOTATIONS_EXPLOIT", -g("C_DOTATIONS_EXPLOIT")],
    ["ESG_RESULTAT_EXPLOITATION", resExp],
    ["ESG_RESULTAT_FINANCIER", g("RESULTAT_FINANCIER")],
    ["ESG_RESULTAT_COURANT", resCourant],
    ["ESG_RESULTAT_NON_COURANT", g("RESULTAT_NON_COURANT")],
    ["ESG_IMPOTS_RESULTATS", -g("C_IMPOTS_RESULTATS")],
    ["ESG_RESULTAT_NET", resNet],
    ["CAF_RESULTAT_NET", resNet],
    ["CAF_DOTATIONS_EXPLOIT", g("C_DOTATIONS_EXPLOIT")],
    ["CAF_DOTATIONS_FIN", g("C_DOTATIONS_FIN")],
    ["CAF_DOTATIONS_NONCOUR", g("C_DOTATIONS_NONCOUR")],
    ["CAF_REPRISES_EXPLOIT", -g("P_REPRISES_EXPLOIT")],
    ["CAF_REPRISES_FIN", -g("P_REPRISES_FIN")],
    ["CAF_REPRISES_NONCOUR", -g("P_REPRISES_NONCOUR")],
    ["CAF_PRODUITS_CESSIONS", -g("P_CESSIONS_IMMO")],
    ["CAF_VNA_CESSIONS", g("C_VNA_CESSIONS")],
    ["CAF_CAF", caf],
    ["CAF_DISTRIBUTIONS", -distributionsCentimes],
    ["CAF_AUTOFINANCEMENT", caf - distributionsCentimes],
  ]);
}

const ESG_DEFS: Array<{ code: string; label: string; total?: boolean }> = [
  { code: "ESG_VENTES_MARCHANDISES", label: "1 — Ventes de marchandises (en l'état)" },
  { code: "ESG_ACHATS_REVENDUS", label: "2 — Achats revendus de marchandises" },
  { code: "ESG_MARGE_BRUTE", label: "I — MARGES BRUTES SUR VENTES EN L'ÉTAT", total: true },
  { code: "ESG_VENTES_BIENS_SERVICES", label: "3 — Ventes de biens et services produits" },
  { code: "ESG_VAR_STOCK_PRODUITS", label: "4 — Variation de stocks de produits" },
  { code: "ESG_IMMO_PRODUITES", label: "5 — Immobilisations produites par l'entreprise pour elle-même" },
  { code: "ESG_PRODUCTION", label: "II — PRODUCTION DE L'EXERCICE (3+4+5)", total: true },
  { code: "ESG_ACHATS_CONSOMMES", label: "6 — Achats consommés de matières et fournitures" },
  { code: "ESG_AUTRES_CHARGES_EXT", label: "7 — Autres charges externes" },
  { code: "ESG_CONSOMMATION", label: "III — CONSOMMATION DE L'EXERCICE (6+7)", total: true },
  { code: "ESG_VALEUR_AJOUTEE", label: "IV — VALEUR AJOUTÉE (I+II+III)", total: true },
  { code: "ESG_SUBV_EXPLOITATION", label: "8 — Subventions d'exploitation" },
  { code: "ESG_IMPOTS_TAXES", label: "9 — Impôts et taxes" },
  { code: "ESG_PERSONNEL", label: "10 — Charges de personnel" },
  { code: "ESG_EBE", label: "V — EXCÉDENT BRUT D'EXPLOITATION (E.B.E) / I.B.E", total: true },
  { code: "ESG_AUTRES_PROD_EXPLOIT", label: "11 — Autres produits d'exploitation" },
  { code: "ESG_AUTRES_CHARGES_EXPLOIT", label: "12 — Autres charges d'exploitation" },
  { code: "ESG_REPRISES_EXPLOIT", label: "13 — Reprises d'exploitation ; transferts de charges" },
  { code: "ESG_DOTATIONS_EXPLOIT", label: "14 — Dotations d'exploitation" },
  { code: "ESG_RESULTAT_EXPLOITATION", label: "VI — RÉSULTAT D'EXPLOITATION", total: true },
  { code: "ESG_RESULTAT_FINANCIER", label: "VII — RÉSULTAT FINANCIER" },
  { code: "ESG_RESULTAT_COURANT", label: "VIII — RÉSULTAT COURANT", total: true },
  { code: "ESG_RESULTAT_NON_COURANT", label: "IX — RÉSULTAT NON COURANT" },
  { code: "ESG_IMPOTS_RESULTATS", label: "15 — Impôts sur les résultats" },
  { code: "ESG_RESULTAT_NET", label: "X — RÉSULTAT NET DE L'EXERCICE", total: true },
  { code: "CAF_RESULTAT_NET", label: "1 — Résultat net de l'exercice (+ bénéfice / − perte)" },
  { code: "CAF_DOTATIONS_EXPLOIT", label: "2 — Dotations d'exploitation" },
  { code: "CAF_DOTATIONS_FIN", label: "3 — Dotations financières" },
  { code: "CAF_DOTATIONS_NONCOUR", label: "4 — Dotations non courantes" },
  { code: "CAF_REPRISES_EXPLOIT", label: "5 — Reprises d'exploitation" },
  { code: "CAF_REPRISES_FIN", label: "6 — Reprises financières" },
  { code: "CAF_REPRISES_NONCOUR", label: "7 — Reprises non courantes" },
  { code: "CAF_PRODUITS_CESSIONS", label: "8 — Produits des cessions d'immobilisations" },
  { code: "CAF_VNA_CESSIONS", label: "9 — Valeurs nettes des immobilisations cédées" },
  { code: "CAF_CAF", label: "I — CAPACITÉ D'AUTOFINANCEMENT (C.A.F)", total: true },
  { code: "CAF_DISTRIBUTIONS", label: "10 — Distributions de bénéfices" },
  { code: "CAF_AUTOFINANCEMENT", label: "II — AUTOFINANCEMENT", total: true },
];

export interface LiasseOptions {
  /** Dividendes distribués au cours de l'exercice (centimes) — ESG autofinancement. */
  distributionsCentimes?: number;
}

/**
 * Full liasse extraction: Bilan (TAB 1) + CPC détaillé (TAB 2) + ESG/CAF (TAB 5)
 * for the exercice, with previous-exercice columns when balances are provided.
 */
export function computeLiasse(
  balances: readonly AccountBalance[],
  previousBalances?: readonly AccountBalance[],
  options: LiasseOptions = {},
): Liasse {
  const bilan = computeBilan(balances, previousBalances);
  const cur = toMap(balances);
  const prev = previousBalances ? toMap(previousBalances) : null;
  const cpcCur = computeCpcOne(cur);
  const cpcPrev = prev ? computeCpcOne(prev) : null;
  const dist = options.distributionsCentimes ?? 0;
  const esgCur = computeEsgOne(cpcCur, dist);
  const esgPrev = prev ? computeEsgOne(cpcPrev!, 0) : null;

  const cpcLines: LiasseRow[] = CPC_DEFS.map((d) => ({
    code: d.code, label: d.label,
    amountCentimes: cpcCur.get(d.code) ?? 0,
    previousAmountCentimes: cpcPrev ? cpcPrev.get(d.code) ?? 0 : null,
    isTotal: !!d.totalOf || d.code.startsWith("RESULTAT") || d.code.startsWith("TOTAL"),
  }));

  const g = (k: string) => cpcCur.get(k) ?? 0;
  const rollupNet = rollupStatements(balances).resultatNetCentimes;
  const cpc: CpcDetail = {
    lines: cpcLines,
    produitsExploitationCentimes: g("TOTAL_PRODUITS_EXPLOITATION"),
    chargesExploitationCentimes: g("TOTAL_CHARGES_EXPLOITATION"),
    resultatExploitationCentimes: g("RESULTAT_EXPLOITATION"),
    produitsFinanciersCentimes: g("TOTAL_PRODUITS_FINANCIERS"),
    chargesFinancieresCentimes: g("TOTAL_CHARGES_FINANCIERES"),
    resultatFinancierCentimes: g("RESULTAT_FINANCIER"),
    resultatCourantCentimes: g("RESULTAT_COURANT"),
    produitsNonCourantsCentimes: g("TOTAL_PRODUITS_NONCOURANTS"),
    chargesNonCourantesCentimes: g("TOTAL_CHARGES_NONCOURANTES"),
    resultatNonCourantCentimes: g("RESULTAT_NON_COURANT"),
    resultatAvantImpotsCentimes: g("RESULTAT_AVANT_IMPOTS"),
    impotsResultatsCentimes: g("C_IMPOTS_RESULTATS"),
    resultatNetCentimes: g("RESULTAT_NET"),
    totalProduitsCentimes: g("TOTAL_PRODUITS_CPC"),
    totalChargesCentimes: g("TOTAL_CHARGES_CPC"),
    ecartAvecRollupCentimes: g("RESULTAT_NET") - rollupNet,
  };

  const esgLines: LiasseRow[] = ESG_DEFS.map((d) => ({
    code: d.code, label: d.label,
    amountCentimes: esgCur.get(d.code) ?? 0,
    previousAmountCentimes: esgPrev ? esgPrev.get(d.code) ?? 0 : null,
    isTotal: !!d.total,
  }));
  const esg: Esg = {
    lines: esgLines,
    margeBruteCentimes: esgCur.get("ESG_MARGE_BRUTE") ?? 0,
    valeurAjouteeCentimes: esgCur.get("ESG_VALEUR_AJOUTEE") ?? 0,
    ebeCentimes: esgCur.get("ESG_EBE") ?? 0,
    resultatExploitationCentimes: esgCur.get("ESG_RESULTAT_EXPLOITATION") ?? 0,
    resultatCourantCentimes: esgCur.get("ESG_RESULTAT_COURANT") ?? 0,
    resultatNetCentimes: esgCur.get("ESG_RESULTAT_NET") ?? 0,
    cafCentimes: esgCur.get("CAF_CAF") ?? 0,
    autofinancementCentimes: esgCur.get("CAF_AUTOFINANCEMENT") ?? 0,
  };

  return { bilan, cpc, esg };
}
