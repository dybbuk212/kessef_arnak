import { AMORT_NATURES } from "./amortissement";
import { computeBilan } from "./bilan";
import { computeLiasse } from "./liasse";
import type { AccountBalance } from "./statements-map";

/**
 * Liasse fiscale complète — les 20 tableaux du modèle officiel
 * (PAGE1 couverture + TAB 1 Bilan Actif/Passif … TAB 20), CHAQUE ligne reliée
 * au plan comptable CGNC : soldes (brut/amortissements/net), mouvements de
 * l'exercice (débits/crédits par compte) et exercice précédent.
 * Montants en centimes entiers dans le modèle; les cellules texte restent
 * des chaînes (dates, mentions) — les exportateurs Excel/CSV convertissent
 * les nombres en MAD. Les rubriques sans source comptable (détail des
 * associés, contrats de crédit-bail…) portent la mention de saisie manuelle
 * prévue par le modèle. Valider les codes DGI avec votre fiduciaire.
 */

export interface AccountMovement {
  code: string;
  debitCentimes: number;
  creditCentimes: number;
}

export interface Liasse20Options {
  societe?: string;
  ice?: string;
  identifiantFiscal?: string;
  distributionsCentimes?: number;
  /** Reports déficitaires n−4, n−3, n−2, n−1 (centimes). */
  reportsDeficitairesCentimes?: readonly number[];
  reintegrationsCourantesCentimes?: number;
  reintegrationsNonCourantesCentimes?: number;
  deductionsCourantesCentimes?: number;
  deductionsNonCourantesCentimes?: number;
  cumulAmortDifferesCentimes?: number;
}

export interface Liasse20Input {
  balances: readonly AccountBalance[];
  previousBalances?: readonly AccountBalance[];
  movements?: readonly AccountMovement[];
  previousMovements?: readonly AccountMovement[];
  exercice?: number;
  options?: Liasse20Options;
}

export type LiasseCell = string | number | null;
export interface LiasseSheet {
  name: string;
  title: string;
  headers: string[];
  rows: LiasseCell[][];
}

export interface Liasse20 {
  exercice: number;
  sheets: LiasseSheet[];
  resultatNetCentimes: number;
  cafCentimes: number;
  ecartEquilibreCentimes: number;
}

type BalMap = Map<string, AccountBalance>;
type MovMap = Map<string, AccountMovement>;

function toBalMap(balances: readonly AccountBalance[]): BalMap {
  const m: BalMap = new Map();
  for (const b of balances) {
    const cur = m.get(b.code) ?? { code: b.code, debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += b.debitCentimes; cur.creditCentimes += b.creditCentimes;
    m.set(b.code, cur);
  }
  return m;
}
function toMovMap(movements: readonly AccountMovement[]): MovMap {
  const m: MovMap = new Map();
  for (const b of movements) {
    const cur = m.get(b.code) ?? { code: b.code, debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += b.debitCentimes; cur.creditCentimes += b.creditCentimes;
    m.set(b.code, cur);
  }
  return m;
}

const byPrefix = (...prefixes: string[]) => (c: string) => prefixes.some((p) => c.startsWith(p));
function sumBal(m: BalMap, pred: (c: string) => boolean, f: (b: AccountBalance) => number): number {
  let s = 0; for (const [code, b] of m) if (pred(code)) s += f(b); return s;
}
function sumMov(m: MovMap, pred: (c: string) => boolean, f: (b: AccountMovement) => number): number {
  let s = 0; for (const [code, b] of m) if (pred(code)) s += f(b); return s;
}
const debitBal = (m: BalMap, pred: (c: string) => boolean) => sumBal(m, pred, (b) => Math.max(b.debitCentimes - b.creditCentimes, 0));
const creditBal = (m: BalMap, pred: (c: string) => boolean) => sumBal(m, pred, (b) => Math.max(b.creditCentimes - b.debitCentimes, 0));
const signedCreditBal = (m: BalMap, pred: (c: string) => boolean) => sumBal(m, pred, (b) => b.creditCentimes - b.debitCentimes);
const debitMov = (m: MovMap, pred: (c: string) => boolean) => sumMov(m, pred, (b) => b.debitCentimes);
const creditMov = (m: MovMap, pred: (c: string) => boolean) => sumMov(m, pred, (b) => b.creditCentimes);

const sheet = (name: string, title: string, headers: string[], rows: LiasseCell[][]): LiasseSheet =>
  ({ name, title, headers, rows });

interface Tab4RowDef { label: string; prefixes: string[]; matchRest22?: boolean }
const TAB4_ROWS: Tab4RowDef[] = [
  { label: "Frais préliminaires", prefixes: ["211"] },
  { label: "Charges à répartir sur plusieurs exercices", prefixes: ["212"] },
  { label: "Primes de remboursement des obligations", prefixes: ["213"] },
  { label: "Immobilisations en recherche et développement", prefixes: ["221"] },
  { label: "Brevets, marques, droits et valeurs similaires", prefixes: ["222"] },
  { label: "Fonds commercial", prefixes: ["223"] },
  { label: "Autres immobilisations incorporelles", prefixes: [], matchRest22: true },
  { label: "Terrains", prefixes: ["231"] },
  { label: "Constructions", prefixes: ["232"] },
  { label: "Installations techniques, matériel et outillage", prefixes: ["233"] },
  { label: "Matériel de transport", prefixes: ["234"] },
  { label: "Mobiliers, matériel de bureau et aménagements divers", prefixes: ["235"] },
  { label: "Autres immobilisations corporelles", prefixes: ["236", "237", "238"] },
  { label: "Immobilisations corporelles en cours", prefixes: ["239"] },
];
const tab4Pred = (def: Tab4RowDef) => (c: string) =>
  def.matchRest22 ? c.startsWith("22") && !["221", "222", "223"].some((p) => c.startsWith(p)) : byPrefix(...def.prefixes)(c);

const BILAN_ROW_FOR_NATURE: Record<string, string> = {
  NONVAL_FRAIS: "A1_FRAIS_PRELIM", NONVAL_CHARGES: "A1_CHARGES_REPARTIR", NONVAL_PRIMES: "A1_PRIMES_REMBOURS",
  INCORP_RD: "A2_RD", INCORP_BREVETS: "A2_BREVETS", INCORP_FONDS: "A2_FONDS", INCORP_AUTRES: "A2_AUTRES",
  CORP_TERRAINS: "A3_TERRAINS", CORP_CONSTRUCTIONS: "A3_CONSTRUCTIONS", CORP_INSTALL_TECH: "A3_INSTALL_TECH",
  CORP_TRANSPORT: "A3_TRANSPORT", CORP_MOBILIER: "A3_MOBILIER", CORP_AUTRES: "A3_AUTRES_CORP", CORP_EN_COURS: "A3_EN_COURS",
};

export function computeLiasse20(input: Liasse20Input): Liasse20 {
  const exercice = input.exercice ?? 2026;
  const opts = input.options ?? {};
  const bal = toBalMap(input.balances);
  const prev = toBalMap(input.previousBalances ?? []);
  const mov = toMovMap(input.movements ?? []);
  const prevMov = toMovMap(input.previousMovements ?? []);
  void prevMov;

  const bilan = computeBilan(input.balances, input.previousBalances);
  const bilanPrev = input.previousBalances ? computeBilan(input.previousBalances) : null;
  const prevBilanByCode = new Map((bilanPrev?.actifRows ?? []).map((r) => [r.code, r]));
  const liasse = computeLiasse(input.balances, input.previousBalances, {
    distributionsCentimes: opts.distributionsCentimes ?? 0,
  });
  const resultatNet = liasse.cpc.resultatNetCentimes;
  const sheets: LiasseSheet[] = [];

  // ── PAGE1 — couverture ────────────────────────────────────────────────
  sheets.push(sheet("PAGE1", "Liasse fiscale — Maroc (20 tableaux)", ["Information", "Détail"], [
    ["Société", opts.societe ?? ""],
    ["Exercice clos au", `31/12/${exercice}`],
    ["ICE", opts.ice ?? ""],
    ["Identifiant fiscal", opts.identifiantFiscal ?? ""],
    ["Devise", "MAD"],
    ["Nombre de tableaux", "20"],
    ["Résultat net de l'exercice", resultatNet],
    ["Équilibre du bilan (Actif − Passif)", bilan.ecartEquilibreCentimes],
    ["Capacité d'autofinancement (CAF)", liasse.esg.cafCentimes],
  ]));

  // ── TAB 1 — BILAN ACTIF ───────────────────────────────────────────────
  sheets.push(sheet("ACTIF", "Tableau n°1 — BILAN (ACTIF)", ["ACTIF", "Brut", "Amortissements et provisions", "Net", "Brut (précédent)", "Amortissements (précédent)", "Net (précédent)"],
    bilan.actifRows.map((r) => {
      const p = prevBilanByCode.get(r.code);
      return [r.label, r.brutCentimes ?? 0, r.amortProvCentimes ?? 0, r.netCentimes, p?.brutCentimes ?? null, p?.amortProvCentimes ?? null, p?.previousNetCentimes ?? p?.netCentimes ?? null];
    })));

  // ── TAB 1 — BILAN PASSIF ──────────────────────────────────────────────
  sheets.push(sheet("PASSIF", "Tableau n°1 — BILAN (PASSIF)", ["PASSIF", "Exercice", "Précédent"],
    bilan.passifRows.map((r) => [r.label, r.netCentimes, r.previousNetCentimes])));

  // ── TAB 2 — CPC ───────────────────────────────────────────────────────
  sheets.push(sheet("CPC", "Tableau n°2 — COMPTE DE PRODUITS ET CHARGES (HORS TAXES)", ["Poste", "Exercice", "Précédent"],
    liasse.cpc.lines.map((r) => [r.label, r.amountCentimes, r.previousAmountCentimes])));

  // ── TAB 3 — Passage résultat net comptable → fiscal ───────────────────
  const reintC = opts.reintegrationsCourantesCentimes ?? 0;
  const reintNC = opts.reintegrationsNonCourantesCentimes ?? 0;
  const dedC = opts.deductionsCourantesCentimes ?? 0;
  const dedNC = opts.deductionsNonCourantesCentimes ?? 0;
  const brutFiscal = resultatNet + reintC + reintNC - dedC - dedNC;
  const beneficeBrut = Math.max(brutFiscal, 0);
  const deficitBrut = Math.max(-brutFiscal, 0);
  const reports = [...(opts.reportsDeficitairesCentimes ?? [])];
  while (reports.length < 4) reports.push(0);
  let restant = beneficeBrut;
  const imputes = reports.slice(0, 4).map((r) => { const imp = Math.min(restant, Math.max(r, 0)); restant -= imp; return imp; });
  const totalImpute = imputes.reduce((s, x) => s + x, 0);
  const remainingReports = reports.slice(0, 4).map((r, i) => Math.max(r, 0) - imputes[i]!);
  sheets.push(sheet("TAB 3", "Tableau n°3 — PASSAGE DU RÉSULTAT NET COMPTABLE AU RÉSULTAT NET FISCAL", ["Intitulés", "Montant"], [
    ["I — RÉSULTAT NET COMPTABLE", null],
    ["Bénéfice net", Math.max(resultatNet, 0)],
    ["Perte nette", Math.max(-resultatNet, 0)],
    ["II — RÉINTÉGRATIONS FISCALES", null],
    ["Réintégrations courantes", reintC],
    ["Réintégrations non courantes", reintNC],
    ["III — DÉDUCTIONS FISCALES", null],
    ["Déductions courantes", dedC],
    ["Déductions non courantes", dedNC],
    ["IV — RÉSULTAT BRUT FISCAL", null],
    ["Bénéfice brut fiscal (A)", beneficeBrut],
    ["Déficit brut fiscal (B)", deficitBrut],
    ["V — REPORTS DÉFICITAIRES IMPUTÉS (C)", totalImpute],
    ["(exercice n−4 imputé)", imputes[0] ?? 0],
    ["(exercice n−3 imputé)", imputes[1] ?? 0],
    ["(exercice n−2 imputé)", imputes[2] ?? 0],
    ["(exercice n−1 imputé)", imputes[3] ?? 0],
    ["VI — BÉNÉFICE NET FISCAL (A − C)", beneficeBrut - totalImpute],
    ["VI — DÉFICIT NET FISCAL (B)", deficitBrut],
    ["VII — CUMUL DES AMORTISSEMENTS FISCALEMENT DIFFÉRÉS", opts.cumulAmortDifferesCentimes ?? 0],
    ["VIII — CUMUL DES DÉFICITS FISCAUX RESTANT À REPORTER", remainingReports.reduce((s, x) => s + x, 0) + deficitBrut],
    ["(n−4 restant à reporter)", remainingReports[0] ?? 0],
    ["(n−3 restant à reporter)", remainingReports[1] ?? 0],
    ["(n−2 restant à reporter)", remainingReports[2] ?? 0],
    ["(n−1 restant à reporter)", remainingReports[3] ?? 0],
    ["(déficit de l'exercice restant à reporter)", deficitBrut],
  ]));

  // ── TAB 4 — Immobilisations (autres que financières) ──────────────────
  const tab4Rows: LiasseCell[][] = [];
  const tab4Totals = { debut: 0, acq: 0, prod: 0, virP: 0, cess: 0, retrait: 0, virM: 0, fin: 0 };
  for (const def of TAB4_ROWS) {
    const pred = tab4Pred(def);
    const debut = debitBal(prev, pred);
    const acq = debitMov(mov, pred);
    const cess = creditMov(mov, pred);
    const fin = debut + acq - cess;
    tab4Rows.push([def.label, debut, acq, 0, 0, cess, 0, 0, fin]);
    tab4Totals.debut += debut; tab4Totals.acq += acq; tab4Totals.cess += cess; tab4Totals.fin += fin;
  }
  tab4Rows.push(["TOTAL", tab4Totals.debut, tab4Totals.acq, 0, 0, tab4Totals.cess, 0, 0, tab4Totals.fin]);
  tab4Rows.push(["Note : production pour elle-même, virements et retraits se ventilent par pièce au journal (colonnes modèle conservées).", null, null, null, null, null, null, null, null]);
  sheets.push(sheet("TAB 4", "Tableau n°4 — TABLEAU DES IMMOBILISATIONS AUTRES QUE FINANCIERS",
    ["Nature", "Montant brut début exercice", "Acquisition", "Production par l'entreprise pour elle-même", "Virement (+)", "Cession (−)", "Retrait (−)", "Virement (−)", "Montant brut fin exercice"], tab4Rows));

  // ── TAB 5 — ESG / CAF ─────────────────────────────────────────────────
  sheets.push(sheet("ESG", "Tableau n°5 — ETAT DES SOLDES INTERMÉDIAIRES DE GESTION (E.S.G) / C.A.F", ["Rubrique", "Exercice", "Précédent"],
    liasse.esg.lines.map((r) => [r.label, r.amountCentimes, r.previousAmountCentimes])));

  // ── TAB 6 — Détail des postes du CPC (par poste à 3 chiffres) ─────────
  const posteMap = new Map<string, { codes: Set<string>; cur: number; prev: number }>();
  const addPoste = (bmap: BalMap, which: "cur" | "prev") => {
    for (const [code, b] of bmap) {
      const cls = Number(code[0]);
      if (cls !== 6 && cls !== 7) continue;
      const poste = code.slice(0, 3);
      const e = posteMap.get(poste) ?? { codes: new Set(), cur: 0, prev: 0 };
      e.codes.add(code);
      const amt = cls === 7 ? b.creditCentimes - b.debitCentimes : b.debitCentimes - b.creditCentimes;
      if (which === "cur") e.cur += amt; else e.prev += amt;
      posteMap.set(poste, e);
    }
  };
  addPoste(bal, "cur"); addPoste(prev, "prev");
  const tab6Rows: LiasseCell[][] = [...posteMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([poste, e]) => [poste, [...e.codes].sort().join(", "), "", e.cur, e.prev]);
  sheets.push(sheet("TAB 6", "Tableau n°6 — DÉTAIL DES POSTES DU C.P.C", ["Poste", "Comptes CGNC", "Libellé", "Exercice", "Exercice précédent"], tab6Rows));

  // ── TAB 7 — Biens en crédit-bail ──────────────────────────────────────
  sheets.push(sheet("TAB 7", "Tableau n°7 — TABLEAU DES BIENS EN CRÉDIT-BAIL",
    ["Rubriques", "Date de la 1ère redevance", "Durée du contrat (mois)", "Valeur d'entrée", "Durée théorique d'amortissement", "Cumul des amortissements", "Redevances de l'exercice", "Redevances restant à payer", "Prix d'achat"],
    [["(aucun bien en crédit-bail enregistré — contrats à saisir au registre)", null, null, null, null, null, null, null, null]]));

  // ── TAB 8 — Amortissements (dérivé du grand livre : 28xx) ─────────────
  const tab8Rows: LiasseCell[][] = [];
  const tab8Calc = new Map<string, { debut: number; dotation: number; sorties: number; fin: number }>();
  for (const nature of AMORT_NATURES) {
    const pred = byPrefix(nature.amortAccountCode);
    const debut = creditBal(prev, pred);
    const fin = creditBal(bal, pred);
    const sorties = debitMov(mov, pred);
    const dotation = fin - debut + sorties; // (2) = (4) − (1) + (3)
    tab8Calc.set(nature.key, { debut, dotation, sorties, fin });
    tab8Rows.push([nature.label, debut, dotation, sorties, fin]);
  }
  const t8 = (k: "debut" | "dotation" | "sorties" | "fin") =>
    [...tab8Calc.values()].reduce((s, v) => s + v[k], 0);
  tab8Rows.push(["TOTAL", t8("debut"), t8("dotation"), t8("sorties"), t8("fin")]);
  sheets.push(sheet("TAB 8", "Tableau n°8 — TABLEAU DES AMORTISSEMENTS",
    ["Nature", "Cumul début exercice (1)", "Dotation de l'exercice (2)", "Amortissements sur immobilisations sorties (3)", "Cumul fin exercice (4 = 1 + 2 − 3)"], tab8Rows));

  // ── TAB 9 — Provisions ────────────────────────────────────────────────
  const provGroups: Array<{ label: string; prefixes: string[] }> = [
    { label: "Provisions pour dépréciation des immobilisations financières", prefixes: ["29"] },
    { label: "Provisions pour dépréciation des stocks", prefixes: ["391"] },
    { label: "Provisions pour dépréciation des clients et comptes rattachés", prefixes: ["394"] },
    { label: "Provisions durables pour risques et charges", prefixes: ["151"] },
    { label: "Autres provisions pour risques et charges", prefixes: ["46"] },
  ];
  const tab9Rows: LiasseCell[][] = [];
  for (const gdef of provGroups) {
    const pred = byPrefix(...gdef.prefixes);
    const debut = creditBal(prev, pred);
    const fin = creditBal(bal, pred);
    const dotExpl = creditMov(mov, pred);
    const reprExpl = debitMov(mov, pred);
    tab9Rows.push([gdef.label, debut, dotExpl, 0, 0, reprExpl, 0, 0, fin]);
  }
  sheets.push(sheet("TAB 9", "Tableau n°9 — TABLEAU DES PROVISIONS",
    ["Nature", "Montant début exercice", "Dotations d'exploitation", "Dotations financières", "Dotations non courantes", "Reprises d'exploitation", "Reprises financières", "Reprises non courantes", "Montant fin exercice"],
    [...tab9Rows, ["Note : ventilation exploitation/financière/non courante des dotations et reprises — saisie manuelle.", null, null, null, null, null, null, null, null]]));

  // ── TAB 10 — Plus/moins-values sur cessions ───────────────────────────
  const tab10Rows: LiasseCell[][] = [];
  let t10Brut = 0; let t10Amort = 0;
  const grossCodes = [...new Set([...mov.keys()].filter((c) => TAB4_ROWS.some((d) => tab4Pred(d)(c))))].sort();
  for (const code of grossCodes) {
    const brutCede = creditMov(mov, (c) => c === code);
    if (brutCede <= 0) continue;
    const amortCode = AMORT_NATURES.find((n) => n.key === (code.startsWith("22") ? amortNatureKeyFor22(code) : undefined))?.amortAccountCode
      ?? `28${code[2]}`;
    const amortSorti = debitMov(mov, byPrefix(amortCode));
    tab10Rows.push([code, brutCede, amortSorti, brutCede - amortSorti, null, null]);
    t10Brut += brutCede; t10Amort += amortSorti;
  }
  const prixCessionTotal = creditMov(mov, byPrefix("751"));
  const vnaTotal = debitMov(mov, (c) => c.startsWith("6711") || c.startsWith("6713"));
  tab10Rows.push(["TOTAL", t10Brut, t10Amort, t10Brut - t10Amort, prixCessionTotal, prixCessionTotal - vnaTotal]);
  tab10Rows.push(["Note : prix de cession ventilé par pièce au journal des cessions (7513 / 6713).", null, null, null, null, null]);
  sheets.push(sheet("TAB 10", "Tableau n°10 — TABLEAU DES PLUS OU MOINS-VALUES SUR CESSIONS OU RETRAITS D'IMMOBILISATIONS",
    ["Compte principal", "Montant brut cédé", "Amortissements", "Valeur nette comptable", "Prix de cession", "Plus ou moins-value"], tab10Rows));

  // ── TAB 11 — Titres de participation ──────────────────────────────────
  const tab11Rows: LiasseCell[][] = [];
  for (const code of [...bal.keys()].filter((c) => c.startsWith("251")).sort()) {
    const prix = debitBal(bal, (c) => c === code);
    if (prix !== 0) tab11Rows.push([code, "", "", "", prix, "", ""]);
  }
  if (tab11Rows.length === 0) tab11Rows.push(["(aucun titre de participation — raison sociale, % et valeur d'inventaire : saisie manuelle)", null, null, null, null, null, null]);
  sheets.push(sheet("TAB 11", "Tableau n°11 — TABLEAU DES TITRES DE PARTICIPATION",
    ["Raison sociale", "Secteur d'activité", "Capital", "Participation", "Prix d'acquisition", "Valeur d'inventaire", "Résultat du dernier exercice"], tab11Rows));

  // ── TAB 12 — TVA ──────────────────────────────────────────────────────
  const tvaDue = creditBal(bal, byPrefix("4455", "4456"));
  const creditTva = debitBal(bal, byPrefix("3456"));
  sheets.push(sheet("TAB 12", "Tableau n°12 — DÉTAIL DE LA TAXE SUR LA VALEUR AJOUTÉE", ["Nature", "Montant"], [
    ["TVA facturée sur les ventes (4455 — crédits de l'exercice)", creditMov(mov, byPrefix("4455"))],
    ["TVA récupérable sur charges (34552 — débits de l'exercice)", debitMov(mov, byPrefix("34552"))],
    ["TVA récupérable sur immobilisations (34551 — débits de l'exercice)", debitMov(mov, byPrefix("34551"))],
    ["Crédit de TVA reporté (3456 — solde débiteur fin)", creditTva],
    ["TVA due à l'État (4455/4456 — solde créditeur fin)", tvaDue],
    ["Solde net à décaisser (TVA due − crédit reporté)", tvaDue - creditTva],
  ]));

  // ── TAB 13 — Répartition du capital social ────────────────────────────
  const capital = signedCreditBal(bal, byPrefix("111"));
  sheets.push(sheet("TAB 13", "Tableau n°13 — ÉTAT DE RÉPARTITION DU CAPITAL SOCIAL", ["Associé / actionnaire", "Nombre de titres", "Montant"], [
    ["(ventilation par associé — saisie manuelle)", null, null],
    ["TOTAL — Capital social (1111)", "", capital],
  ]));

  // ── TAB 14 — Affectation des résultats ────────────────────────────────
  const reportPrev = signedCreditBal(bal, byPrefix("116"));
  const reserveDotation = creditMov(mov, byPrefix("114"));
  const dividendes = opts.distributionsCentimes ?? 0;
  const reportApres = reportPrev + resultatNet - reserveDotation - dividendes;
  sheets.push(sheet("TAB 14", "Tableau n°14 — ÉTAT D'AFFECTATION DES RÉSULTATS INTERVENUE AU COURS DE L'EXERCICE", ["Affectation", "Montant"], [
    ["Résultat net de l'exercice (bénéfice + / perte −)", resultatNet],
    ["Report à nouveau de l'exercice précédent (+ créancier / − débiteur)", reportPrev],
    ["Dotation à la réserve légale (114)", reserveDotation],
    ["Dividendes distribués", dividendes],
    ["Report à nouveau après affectation", reportApres],
  ]));

  // ── TAB 15 — IS (mesures d'encouragement) ─────────────────────────────
  sheets.push(sheet("TAB 15", "Tableau n°15 — ÉTAT POUR LE CALCUL DE L'IMPÔT DÛ PAR LES ENTREPRISES BÉNÉFICIANT DES MESURES D'ENCOURAGEMENT AUX INVESTISSEMENTS", ["Rubrique", "Montant"], [
    ["Bénéfice brut fiscal (TAB 3)", beneficeBrut],
    ["Moins : exonérations / abattements (saisie manuelle — non éligible par défaut)", 0],
    ["Base imposable après avantages", beneficeBrut],
  ]));

  // ── TAB 16 — Dotations aux amortissements (feuillets par nature) ──────
  const tab16Rows: LiasseCell[][] = AMORT_NATURES.map((nature) => {
    const bilanRow = bilan.actifRows.find((r) => r.code === BILAN_ROW_FOR_NATURE[nature.key]);
    const calc = tab8Calc.get(nature.key) ?? { debut: 0, dotation: 0, sorties: 0, fin: 0 };
    return [nature.label, bilanRow?.brutCentimes ?? 0, calc.debut, "", "", calc.dotation, calc.fin];
  });
  sheets.push(sheet("TAB 16", "Tableau n°16 — ÉTAT DE DOTATIONS AUX AMORTISSEMENTS RELATIFS AUX IMMOBILISATIONS",
    ["Immobilisations concernées", "Valeur à amortir (brut fin)", "Amortissements antérieurs", "Taux", "Durée", "Dotation de l'exercice", "Total des amortissements fin d'exercice"],
    [...tab16Rows, ["Note : détail par bien (date d'entrée, taux, durée) — registre des immobilisations / module Amortissements.", null, null, null, null, null, null]]));

  // ── TAB 17 — Plus-values en cas de fusion ─────────────────────────────
  sheets.push(sheet("TAB 17", "Tableau n°17 — ÉTAT DES PLUS-VALUES CONSTATÉES EN CAS DE FUSION",
    ["Éléments apportés", "Valeur d'apport", "Valeur nette comptable", "Plus-value d'apport", "Fraction exonérée", "Cumul reporté", "Solde prospectif"],
    [["(opérations de fusion — saisie manuelle)", null, null, null, null, null, null]]));

  // ── TAB 18 — Intérêts des emprunts associés/tiers ─────────────────────
  sheets.push(sheet("TAB 18", "Tableau n°18 — ÉTAT DES INTÉRÊTS DES EMPRUNTS CONTRACTÉS AUPRÈS DES ASSOCIÉS ET DES TIERS AUTRES QUE LES ORGANISMES DE BANQUE OU DE CRÉDIT",
    ["Nom, prénoms / Raison sociale", "Montant du prêt", "Date du prêt", "Durée du prêt (mois)", "Taux d'intérêt", "Charge financière de l'exercice", "Remboursement exercice actuel"], [
    ["Associés — comptes courants (4463)", signedCreditBal(bal, byPrefix("4463")), "", "", "", debitMov(mov, byPrefix("661")), ""],
    ["Tiers — emprunts (1481)", signedCreditBal(bal, byPrefix("1481")), "", "", "", debitMov(mov, byPrefix("631")), ""],
  ]));

  // ── TAB 19 — Locations et baux ────────────────────────────────────────
  const loyers = debitMov(mov, byPrefix("6131"));
  sheets.push(sheet("TAB 19", "Tableau n°19 — TABLEAU DES LOCATIONS ET BAUX AUTRES QUE LE CRÉDIT-BAIL",
    ["Nature du bien loué", "Lieu de situation", "Bailleur", "Date de conclusion", "Montant annuel de location", "Loyer de l'exercice (charges comprises)", "Bail ordinaire"],
    loyers > 0
      ? [["Locations et charges locatives (6131 — total exercice)", "", "", "", loyers, loyers, ""], ["(ventilation par contrat — saisie manuelle)", null, null, null, null, null, null]]
      : [["(aucune location enregistrée — saisie manuelle)", null, null, null, null, null, null]]));

  // ── TAB 20 — État détaillé des stocks ─────────────────────────────────
  const stockRows: Array<{ label: string; gross: string[]; prov: string[] }> = [
    { label: "Marchandises", gross: ["311"], prov: ["3911"] },
    { label: "Matières et fournitures consommables", gross: ["312"], prov: ["3912"] },
    { label: "Produits en cours", gross: ["313"], prov: ["3913"] },
    { label: "Produits intermédiaires et produits résiduels", gross: ["314", "316"], prov: ["3914", "3916"] },
    { label: "Produits finis", gross: ["315"], prov: ["3915"] },
  ];
  const tab20Rows: LiasseCell[][] = [];
  let sBrutF = 0, sProvF = 0, sNetF = 0, sBrutI = 0, sProvI = 0, sNetI = 0;
  for (const def of stockRows) {
    const g = byPrefix(...def.gross); const p = byPrefix(...def.prov);
    const brutF = debitBal(bal, g); const provF = creditBal(bal, p); const netF = brutF - provF;
    const brutI = debitBal(prev, g); const provI = creditBal(prev, p); const netI = brutI - provI;
    tab20Rows.push([def.label, brutF, provF, netF, brutI, provI, netI, netI - netF]); // variation (7) = net initial (6) − net final (3), per template
    sBrutF += brutF; sProvF += provF; sNetF += netF; sBrutI += brutI; sProvI += provI; sNetI += netI;
  }
  tab20Rows.push(["TOTAL GÉNÉRAL", sBrutF, sProvF, sNetF, sBrutI, sProvI, sNetI, sNetI - sNetF]);
  sheets.push(sheet("TAB 20", "Tableau n°20 — ÉTAT DÉTAILLÉ DES STOCKS",
    ["Stocks", "Montant brut final", "Provision finale", "Montant net final", "Montant brut initial", "Provision initiale", "Montant net initial", "Variation de stock (7 = 6 − 3)"], tab20Rows));

  return {
    exercice,
    sheets,
    resultatNetCentimes: resultatNet,
    cafCentimes: liasse.esg.cafCentimes,
    ecartEquilibreCentimes: bilan.ecartEquilibreCentimes,
  };
}

function amortNatureKeyFor22(code: string): string | undefined {
  if (code.startsWith("221")) return "INCORP_RD";
  if (code.startsWith("222")) return "INCORP_BREVETS";
  if (code.startsWith("223")) return "INCORP_FONDS";
  return "INCORP_AUTRES";
}
