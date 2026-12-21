import { rollupStatements, type AccountBalance } from "./statements-map";

/**
 * Bilan (liasse fiscale — Tableau n°1) built from the official template rows:
 * Actif is presented Brut / Amortissements & provisions / Net per nature, with
 * masses I (immobilisé) + II (circulant) + III (trésorerie); Passif is presented
 * by masses I (capitaux propres + assimilés + dettes de financement + provisions
 * durables + écarts) + II (dettes circulantes) + III (trésorerie-passif).
 * The résultat net de l'exercice row = CPC result (classes 6/7 through the
 * exercise) + any balance already closed into 119x, so the bilan stays balanced
 * before AND after closing entries. All amounts are integer centimes.
 * Validate the DGI liasse codes with your fiduciaire before filing.
 */

export interface BilanRow {
  code: string;
  label: string;
  section: string;
  brutCentimes: number | null;
  amortProvCentimes: number | null;
  netCentimes: number;
  previousNetCentimes: number | null;
  isTotal: boolean;
}

export interface BilanLiasse {
  actifRows: BilanRow[];
  passifRows: BilanRow[];
  totalActifBrutCentimes: number;
  totalAmortProvCentimes: number;
  totalActifNetCentimes: number;
  totalPassifCentimes: number;
  ecartEquilibreCentimes: number; // actifNet - passif (0 when every account is mapped)
  resultatNetCentimes: number;
}

type BalMap = Map<string, AccountBalance>;

function toMap(balances: readonly AccountBalance[]): BalMap {
  const m: BalMap = new Map();
  for (const b of balances) {
    const cur = m.get(b.code) ?? { code: b.code, debitCentimes: 0, creditCentimes: 0 };
    cur.debitCentimes += b.debitCentimes;
    cur.creditCentimes += b.creditCentimes;
    m.set(b.code, cur);
  }
  return m;
}

const debitBalance = (m: BalMap, code: string) => {
  const b = m.get(code);
  return b ? Math.max(b.debitCentimes - b.creditCentimes, 0) : 0;
};
const creditBalance = (m: BalMap, code: string) => {
  const b = m.get(code);
  return b ? Math.max(b.creditCentimes - b.debitCentimes, 0) : 0;
};
const signedCredit = (m: BalMap, code: string) => {
  const b = m.get(code);
  return b ? b.creditCentimes - b.debitCentimes : 0;
};
const signedDebit = (m: BalMap, code: string) => {
  const b = m.get(code);
  return b ? b.debitCentimes - b.creditCentimes : 0;
};

function sumWhere(m: BalMap, pred: (code: string) => boolean, fn: (code: string) => number): number {
  let s = 0;
  for (const code of m.keys()) if (pred(code)) s += fn(code);
  return s;
}
const byPrefix = (prefixes: readonly string[]) => (code: string) =>
  prefixes.some((p) => code.startsWith(p));

interface ActifDef {
  code: string; label: string; section: string;
  gross: (code: string) => boolean;
  amort: (code: string) => boolean;
  totalOf?: string[];
}
interface PassifDef {
  code: string; label: string; section: string;
  match: (code: string) => boolean;
  totalOf?: string[];
  signed?: boolean;
}

const ACTIF_DEFS: ActifDef[] = [
  // I (a) Immobilisations en non-valeur
  { code: "A1_FRAIS_PRELIM", label: "Frais préliminaires", section: "I", gross: byPrefix(["211"]), amort: byPrefix(["2811"]) },
  { code: "A1_CHARGES_REPARTIR", label: "Charges à répartir sur plusieurs exercices", section: "I", gross: byPrefix(["212"]), amort: byPrefix(["2812"]) },
  { code: "A1_PRIMES_REMBOURS", label: "Primes de remboursement des obligations", section: "I", gross: byPrefix(["213"]), amort: byPrefix(["2813"]) },
  { code: "A_NONVALEUR", label: "IMMOBILISATIONS EN NON-VALEUR (a)", section: "I", gross: () => false, amort: () => false, totalOf: ["A1_FRAIS_PRELIM", "A1_CHARGES_REPARTIR", "A1_PRIMES_REMBOURS"] },
  // I (b) Immobilisations incorporelles
  { code: "A2_RD", label: "Immobilisations en recherche et développement", section: "I", gross: byPrefix(["221"]), amort: byPrefix(["2821"]) },
  { code: "A2_BREVETS", label: "Brevets, marques, droits et valeurs similaires", section: "I", gross: byPrefix(["222"]), amort: byPrefix(["2822"]) },
  { code: "A2_FONDS", label: "Fonds commercial", section: "I", gross: byPrefix(["223"]), amort: byPrefix(["2823"]) },
  { code: "A2_AUTRES", label: "Autres immobilisations incorporelles", section: "I", gross: (c) => c.startsWith("22") && !["221", "222", "223"].some((p) => c.startsWith(p)), amort: (c) => c.startsWith("282") && !["2821", "2822", "2823"].some((p) => c.startsWith(p)) },
  { code: "A_INCORPORELLES", label: "IMMOBILISATIONS INCORPORELLES (b)", section: "I", gross: () => false, amort: () => false, totalOf: ["A2_RD", "A2_BREVETS", "A2_FONDS", "A2_AUTRES"] },
  // I (c) Immobilisations corporelles
  { code: "A3_TERRAINS", label: "Terrains", section: "I", gross: byPrefix(["231"]), amort: byPrefix(["2831"]) },
  { code: "A3_CONSTRUCTIONS", label: "Constructions", section: "I", gross: byPrefix(["232"]), amort: byPrefix(["2832"]) },
  { code: "A3_INSTALL_TECH", label: "Installations techniques, matériel et outillage", section: "I", gross: byPrefix(["233"]), amort: byPrefix(["2833"]) },
  { code: "A3_TRANSPORT", label: "Matériel de transport", section: "I", gross: byPrefix(["234"]), amort: byPrefix(["2834"]) },
  { code: "A3_MOBILIER", label: "Mobiliers, matériel de bureau et aménagements divers", section: "I", gross: byPrefix(["235"]), amort: byPrefix(["2835"]) },
  { code: "A3_AUTRES_CORP", label: "Autres immobilisations corporelles", section: "I", gross: byPrefix(["236", "237", "238"]), amort: byPrefix(["2836", "2837", "2838"]) },
  { code: "A3_EN_COURS", label: "Immobilisations corporelles en cours", section: "I", gross: byPrefix(["239"]), amort: byPrefix(["2839"]) },
  { code: "A_CORPORELLES", label: "IMMOBILISATIONS CORPORELLES (c)", section: "I", gross: () => false, amort: () => false, totalOf: ["A3_TERRAINS", "A3_CONSTRUCTIONS", "A3_INSTALL_TECH", "A3_TRANSPORT", "A3_MOBILIER", "A3_AUTRES_CORP", "A3_EN_COURS"] },
  // I (d) Immobilisations financières
  { code: "A4_PRETS", label: "Prêts immobilisés", section: "I", gross: (c) => c.startsWith("24") && !c.startsWith("248"), amort: byPrefix(["291", "292", "293", "294"]) },
  { code: "A4_CREANCES_FIN", label: "Autres créances financières", section: "I", gross: (c) => c.startsWith("248") || c.startsWith("26"), amort: byPrefix(["295", "296", "298"]) },
  { code: "A4_TITRES_PART", label: "Titres de participation", section: "I", gross: byPrefix(["251"]), amort: byPrefix(["2971"]) },
  { code: "A4_AUTRES_TITRES", label: "Autres titres immobilisés", section: "I", gross: (c) => c.startsWith("25") && !c.startsWith("251"), amort: (c) => c.startsWith("297") && !c.startsWith("2971") },
  { code: "A_FINANCIERES", label: "IMMOBILISATIONS FINANCIÈRES (d)", section: "I", gross: () => false, amort: () => false, totalOf: ["A4_PRETS", "A4_CREANCES_FIN", "A4_TITRES_PART", "A4_AUTRES_TITRES"] },
  // I (e) Écarts de conversion — actif
  { code: "A_ECART_CONV", label: "ÉCARTS DE CONVERSION – ACTIF (e)", section: "I", gross: byPrefix(["398"]), amort: () => false },
  { code: "A_TOTAL_I", label: "TOTAL I (a+b+c+d+e)", section: "I", gross: () => false, amort: () => false, totalOf: ["A_NONVALEUR", "A_INCORPORELLES", "A_CORPORELLES", "A_FINANCIERES", "A_ECART_CONV"] },
  // II (f) Stocks
  { code: "A5_MARCHANDISES", label: "Marchandises", section: "II", gross: byPrefix(["311"]), amort: byPrefix(["3911"]) },
  { code: "A5_MATIERES", label: "Matières et fournitures consommables", section: "II", gross: byPrefix(["312"]), amort: byPrefix(["3912"]) },
  { code: "A5_PROD_EN_COURS", label: "Produits en cours", section: "II", gross: byPrefix(["313"]), amort: byPrefix(["3913"]) },
  { code: "A5_PROD_INTER_RESID", label: "Produits intermédiaires et produits résiduels", section: "II", gross: byPrefix(["314", "316"]), amort: byPrefix(["3914", "3916"]) },
  { code: "A5_PROD_FINIS", label: "Produits finis", section: "II", gross: byPrefix(["315"]), amort: byPrefix(["3915"]) },
  { code: "A_STOCKS", label: "STOCKS (f)", section: "II", gross: () => false, amort: () => false, totalOf: ["A5_MARCHANDISES", "A5_MATIERES", "A5_PROD_EN_COURS", "A5_PROD_INTER_RESID", "A5_PROD_FINIS"] },
  // II (g) Créances de l'actif circulant
  { code: "A6_FOURN_DEBITEURS", label: "Fournisseurs débiteurs, avances et acomptes", section: "II", gross: byPrefix(["341"]), amort: byPrefix(["3941"]) },
  { code: "A6_CLIENTS", label: "Clients et comptes rattachés", section: "II", gross: byPrefix(["342"]), amort: byPrefix(["3942"]) },
  { code: "A6_PERSONNEL", label: "Personnel", section: "II", gross: byPrefix(["343"]), amort: byPrefix(["3943"]) },
  { code: "A6_ETAT", label: "État", section: "II", gross: byPrefix(["345"]), amort: byPrefix(["3945"]) },
  { code: "A6_ASSOCIES", label: "Comptes d'associés", section: "II", gross: byPrefix(["346"]), amort: () => false },
  { code: "A6_AUTRES_DEBITEURS", label: "Autres débiteurs", section: "II", gross: byPrefix(["348"]), amort: byPrefix(["3948"]) },
  { code: "A6_REGULARISATION", label: "Compte de régularisation actif", section: "II", gross: byPrefix(["349"]), amort: () => false },
  { code: "A_CREANCES", label: "CRÉANCES DE L'ACTIF CIRCULANT (g)", section: "II", gross: () => false, amort: () => false, totalOf: ["A6_FOURN_DEBITEURS", "A6_CLIENTS", "A6_PERSONNEL", "A6_ETAT", "A6_ASSOCIES", "A6_AUTRES_DEBITEURS", "A6_REGULARISATION"] },
  // II (h) Titres et valeurs de placement + (i) écarts de conversion circulant
  { code: "A_TITRES_PLACEMENT", label: "TITRES ET VALEURS DE PLACEMENT (h)", section: "II", gross: byPrefix(["35"]), amort: byPrefix(["395"]) },
  { code: "A_ECART_CONV_CIRC", label: "ÉCART DE CONVERSION – ACTIF (i) (éléments circulants)", section: "II", gross: byPrefix(["399"]), amort: () => false },
  { code: "A_TOTAL_II", label: "TOTAL II (f+g+h+i)", section: "II", gross: () => false, amort: () => false, totalOf: ["A_STOCKS", "A_CREANCES", "A_TITRES_PLACEMENT", "A_ECART_CONV_CIRC"] },
  // III Trésorerie — actif
  { code: "A7_CHEQUES", label: "Chèques et valeurs à encaisser", section: "III", gross: byPrefix(["511", "512"]), amort: () => false },
  { code: "A7_BANQUES", label: "Banques, T.G & CP", section: "III", gross: byPrefix(["514", "515"]), amort: () => false },
  { code: "A7_CAISSES", label: "Caisses, régies d'avances et accréditifs", section: "III", gross: (c) => c.startsWith("516") || c.startsWith("517") || c.startsWith("518"), amort: () => false },
  { code: "A_TOTAL_III", label: "TOTAL III", section: "III", gross: () => false, amort: () => false, totalOf: ["A7_CHEQUES", "A7_BANQUES", "A7_CAISSES"] },
];

const PASSIF_DEFS: PassifDef[] = [
  // Capitaux propres (a)
  { code: "P_CAPITAL", label: "Capital social ou personnel (1)", section: "I", match: byPrefix(["111", "1117"]), signed: true },
  { code: "P_CAPITAL_NON_APPELE", label: "moins : Actionnaires, capital souscrit non appelé dont versé", section: "I", match: byPrefix(["109"]), signed: true },
  { code: "P_PRIMES", label: "Prime d'émission, de fusion, d'apport", section: "I", match: byPrefix(["112"]), signed: true },
  { code: "P_ECARTS_REEVAL", label: "Écarts de réévaluation", section: "I", match: byPrefix(["113"]), signed: true },
  { code: "P_RESERVE_LEGALE", label: "Réserve légale", section: "I", match: byPrefix(["114"]), signed: true },
  { code: "P_AUTRES_RESERVES", label: "Autres réserves", section: "I", match: byPrefix(["115"]), signed: true },
  { code: "P_REPORT_A_NOUVEAU", label: "Report à nouveau (2)", section: "I", match: byPrefix(["116"]), signed: true },
  { code: "P_RESULTAT_INSTANCE", label: "Résultat net en instance d'affectation (2)", section: "I", match: byPrefix(["117", "118"]), signed: true },
  { code: "P_RESULTAT_EXERCICE", label: "Résultat net de l'exercice (2)", section: "I", match: () => false, signed: true },
  { code: "P_TOTAL_CAP_PROPRES", label: "TOTAL DES CAPITAUX PROPRES (a)", section: "I", match: () => false, totalOf: ["P_CAPITAL", "P_CAPITAL_NON_APPELE", "P_PRIMES", "P_ECARTS_REEVAL", "P_RESERVE_LEGALE", "P_AUTRES_RESERVES", "P_REPORT_A_NOUVEAU", "P_RESULTAT_INSTANCE", "P_RESULTAT_EXERCICE"] },
  // Capitaux propres assimilés (b)
  { code: "P_SUBVENTIONS", label: "Subventions d'investissement", section: "I", match: byPrefix(["131"]), signed: true },
  { code: "P_PROV_REGLEMENTEES", label: "Provisions réglementées", section: "I", match: byPrefix(["135"]), signed: true },
  { code: "P_AUTRES_ASSIMILES", label: "Autres capitaux propres assimilés", section: "I", match: (c) => c.startsWith("13") && !c.startsWith("131") && !c.startsWith("135"), signed: true },
  { code: "P_CAP_ASSIMILES", label: "CAPITAUX PROPRES ASSIMILÉS (b)", section: "I", match: () => false, totalOf: ["P_SUBVENTIONS", "P_PROV_REGLEMENTEES", "P_AUTRES_ASSIMILES"] },
  // Dettes de financement (c)
  { code: "P_EMPRUNTS_OBLIG", label: "Emprunts obligataires", section: "I", match: byPrefix(["1481"]), signed: true },
  { code: "P_AUTRES_DETTES_FIN", label: "Autres dettes de financement", section: "I", match: (c) => c.startsWith("148") && !c.startsWith("1481"), signed: true },
  { code: "P_DETTES_FINANCEMENT", label: "DETTES DE FINANCEMENT (c)", section: "I", match: () => false, totalOf: ["P_EMPRUNTS_OBLIG", "P_AUTRES_DETTES_FIN"] },
  // Provisions durables (d)
  { code: "P_PROV_CHARGES_DUR", label: "Provisions pour charges", section: "I", match: (c) => c.startsWith("151") && !c.startsWith("1511"), signed: true },
  { code: "P_PROV_RISQUES_DUR", label: "Provisions pour risques", section: "I", match: byPrefix(["1511"]), signed: true },
  { code: "P_PROV_DURABLES", label: "PROVISIONS DURABLES POUR RISQUES ET CHARGES (d)", section: "I", match: () => false, totalOf: ["P_PROV_CHARGES_DUR", "P_PROV_RISQUES_DUR"] },
  // Écarts de conversion — passif (e)
  { code: "P_ECART_CONV", label: "ÉCARTS DE CONVERSION – PASSIF (e)", section: "I", match: byPrefix(["469", "499"]), signed: true },
  { code: "P_TOTAL_I", label: "TOTAL I (a+b+c+d+e)", section: "I", match: () => false, totalOf: ["P_TOTAL_CAP_PROPRES", "P_CAP_ASSIMILES", "P_DETTES_FINANCEMENT", "P_PROV_DURABLES", "P_ECART_CONV"] },
  // Dettes du passif circulant (f)
  { code: "P_FOURNISSEURS", label: "Fournisseurs et comptes rattachés", section: "II", match: byPrefix(["441"]), signed: true },
  { code: "P_CLIENTS_CREDITEURS", label: "Clients créditeurs, avances et acomptes", section: "II", match: byPrefix(["442"]), signed: true },
  { code: "P_PERSONNEL", label: "Personnel", section: "II", match: byPrefix(["443", "421"]), signed: true },
  { code: "P_ORG_SOCIAUX", label: "Organismes sociaux", section: "II", match: byPrefix(["444"]), signed: true },
  { code: "P_ETAT", label: "État", section: "II", match: byPrefix(["445"]), signed: true },
  { code: "P_ASSOCIES", label: "Comptes d'associés", section: "II", match: byPrefix(["446"]), signed: true },
  { code: "P_AUTRES_CREANCIERS", label: "Autres créanciers", section: "II", match: byPrefix(["448"]), signed: true },
  { code: "P_REGULARISATION", label: "Comptes de régularisation – passif", section: "II", match: byPrefix(["449"]), signed: true },
  { code: "P_DETTES_CIRCULANTES", label: "DETTES DU PASSIF CIRCULANT (f)", section: "II", match: () => false, totalOf: ["P_FOURNISSEURS", "P_CLIENTS_CREDITEURS", "P_PERSONNEL", "P_ORG_SOCIAUX", "P_ETAT", "P_ASSOCIES", "P_AUTRES_CREANCIERS", "P_REGULARISATION"] },
  { code: "P_AUTRES_PROV", label: "AUTRES PROVISIONS POUR RISQUES ET CHARGES (g)", section: "II", match: byPrefix(["46"]), signed: true },
  { code: "P_ECART_CONV_CIRC", label: "ÉCARTS DE CONVERSION – PASSIF (h) (éléments circulants)", section: "II", match: () => false, signed: true },
  { code: "P_TOTAL_II", label: "TOTAL II (f+g+h)", section: "II", match: () => false, totalOf: ["P_DETTES_CIRCULANTES", "P_AUTRES_PROV", "P_ECART_CONV_CIRC"] },
  // Trésorerie — passif
  { code: "P_CREDITS_ESCOMPTE", label: "Crédits d'escompte", section: "III", match: byPrefix(["552"]), signed: true },
  { code: "P_CREDIT_TRESORERIE", label: "Crédit de trésorerie", section: "III", match: byPrefix(["553"]), signed: true },
  { code: "P_BANQUES_CREDIT", label: "Banques (soldes créditeurs)", section: "III", match: byPrefix(["554"]), signed: true },
  { code: "P_TOTAL_III", label: "TOTAL III", section: "III", match: () => false, totalOf: ["P_CREDITS_ESCOMPTE", "P_CREDIT_TRESORERIE", "P_BANQUES_CREDIT"] },
];

function resultatNetExercice(m: BalMap, balances: readonly AccountBalance[]): number {
  // CPC result (classes 6/7) + anything already closed into 119x (signed credit).
  const cpcResult = rollupStatements(balances).resultatNetCentimes;
  const closed119 = sumWhere(m, (c) => c.startsWith("119"), (c) => signedCredit(m, c));
  return cpcResult + closed119;
}

function buildActifRows(m: BalMap, prev: BalMap | null): { rows: BilanRow[]; byCode: Map<string, BilanRow> } {
  const rows: BilanRow[] = [];
  const byCode = new Map<string, BilanRow>();
  const banquesNetDebit = (mm: BalMap) => sumWhere(mm, byPrefix(["514", "515"]), (c) => signedDebit(mm, c));
  for (const def of ACTIF_DEFS) {
    let brut = 0; let amort = 0; let prevNet: number | null = null;
    if (def.totalOf) {
      for (const sub of def.totalOf) {
        const s = byCode.get(sub);
        if (s) { brut += s.brutCentimes ?? 0; amort += s.amortProvCentimes ?? 0; }
      }
    } else {
      if (def.code === "A7_BANQUES") {
        brut = Math.max(banquesNetDebit(m), 0); // credit bank balances are reclassified to passif
      } else {
        brut = sumWhere(m, def.gross, (c) => debitBalance(m, c));
      }
      amort = sumWhere(m, def.amort, (c) => creditBalance(m, c));
    }
    if (prev) {
      let pBrut = 0; let pAmort = 0;
      if (def.totalOf) {
        for (const sub of def.totalOf) {
          const s = byCode.get(sub);
          if (s?.previousNetCentimes !== null && s?.previousNetCentimes !== undefined) pBrut += s.previousNetCentimes;
        }
        prevNet = pBrut; // for totals, previous net is the sum of previous nets
      } else if (def.code === "A7_BANQUES") {
        prevNet = Math.max(banquesNetDebit(prev), 0);
      } else {
        prevNet = sumWhere(prev, def.gross, (c) => debitBalance(prev, c)) - sumWhere(prev, def.amort, (c) => creditBalance(prev, c));
      }
    }
    const row: BilanRow = {
      code: def.code, label: def.label, section: def.section,
      brutCentimes: brut, amortProvCentimes: amort, netCentimes: brut - amort,
      previousNetCentimes: prevNet, isTotal: !!def.totalOf,
    };
    if (def.totalOf && prev) {
      row.previousNetCentimes = def.totalOf.reduce((s, sub) => s + (byCode.get(sub)?.previousNetCentimes ?? 0), 0);
    }
    rows.push(row); byCode.set(def.code, row);
  }
  return { rows, byCode };
}

function buildPassifRows(
  m: BalMap, prev: BalMap | null,
  resultat: number, prevResultat: number | null,
  balances: readonly AccountBalance[], prevBalances: readonly AccountBalance[] | null,
): BilanRow[] {
  const rows: BilanRow[] = [];
  const byCode = new Map<string, BilanRow>();
  const banquesReclass = (mm: BalMap) => {
    const net = sumWhere(mm, byPrefix(["514", "515"]), (c) => signedDebit(mm, c));
    return net < 0 ? -net : 0;
  };
  for (const def of PASSIF_DEFS) {
    let net = 0; let prevNet: number | null = null;
    if (def.totalOf) {
      net = def.totalOf.reduce((s, sub) => s + (byCode.get(sub)?.netCentimes ?? 0), 0);
      if (prev) prevNet = def.totalOf.reduce((s, sub) => s + (byCode.get(sub)?.previousNetCentimes ?? 0), 0);
    } else if (def.code === "P_RESULTAT_EXERCICE") {
      net = resultat;
      if (prev && prevBalances) prevNet = prevResultat;
    } else if (def.code === "P_BANQUES_CREDIT") {
      net = sumWhere(m, def.match, (c) => signedCredit(m, c)) + banquesReclass(m);
      if (prev) prevNet = sumWhere(prev, def.match, (c) => signedCredit(prev, c)) + banquesReclass(prev);
    } else {
      net = sumWhere(m, def.match, (c) => signedCredit(m, c));
      if (prev) prevNet = sumWhere(prev, def.match, (c) => signedCredit(prev, c));
    }
    const row: BilanRow = {
      code: def.code, label: def.label, section: def.section,
      brutCentimes: null, amortProvCentimes: null, netCentimes: net,
      previousNetCentimes: prevNet, isTotal: !!def.totalOf,
    };
    rows.push(row); byCode.set(def.code, row);
  }
  void balances;
  return rows;
}

/** Compute the detailed liasse Bilan (Tableau n°1) from account balances. */
export function computeBilan(
  balances: readonly AccountBalance[],
  previousBalances?: readonly AccountBalance[],
): BilanLiasse {
  const m = toMap(balances);
  const prev = previousBalances ? toMap(previousBalances) : null;
  const resultat = resultatNetExercice(m, balances);
  const prevResultat = prev && previousBalances ? resultatNetExercice(prev, previousBalances) : null;

  const { rows: actifRows, byCode } = buildActifRows(m, prev);
  const passifRows = buildPassifRows(m, prev, resultat, prevResultat, balances, previousBalances ?? null);
  const passifByCode = new Map(passifRows.map((r) => [r.code, r]));

  const totalI = byCode.get("A_TOTAL_I");
  const totalII = byCode.get("A_TOTAL_II");
  const totalIII = byCode.get("A_TOTAL_III");
  const totalActifNet = (totalI?.netCentimes ?? 0) + (totalII?.netCentimes ?? 0) + (totalIII?.netCentimes ?? 0);
  const totalActifBrut = (totalI?.brutCentimes ?? 0) + (totalII?.brutCentimes ?? 0) + (totalIII?.brutCentimes ?? 0);
  const totalAmort = (totalI?.amortProvCentimes ?? 0) + (totalII?.amortProvCentimes ?? 0) + (totalIII?.amortProvCentimes ?? 0);
  const totalPassif =
    (passifByCode.get("P_TOTAL_I")?.netCentimes ?? 0) +
    (passifByCode.get("P_TOTAL_II")?.netCentimes ?? 0) +
    (passifByCode.get("P_TOTAL_III")?.netCentimes ?? 0);

  return {
    actifRows, passifRows,
    totalActifBrutCentimes: totalActifBrut,
    totalAmortProvCentimes: totalAmort,
    totalActifNetCentimes: totalActifNet,
    totalPassifCentimes: totalPassif,
    ecartEquilibreCentimes: totalActifNet - totalPassif,
    resultatNetCentimes: resultat,
  };
}
