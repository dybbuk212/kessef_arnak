/**
 * Moroccan CGNC (Code Général de Normalisation Comptable) chart of accounts.
 * Extracted / cleaned from winner-compta-maroc's legacy desktop data.
 * Classes 1-8 (9 = comptes spéciaux, unused in day-to-day posting).
 * Money-side flags: allowDirectPosting=false marks summary/result accounts
 * (class 8) that must never receive a direct journal line.
 * vatRateBp: rate in basis points (2000 = 20%, 1000 = 10%, 700 = 7%, 0 = exempt/export).
 * Verify sector sub-accounts against your fiduciaire's DGI liasse mapping before filing.
 */

export type CgncAccountSeed = {
  code: string;
  labelFr: string;
  labelAr?: string;
  cgncClass: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  normalSide: "debit" | "credit";
  allowDirectPosting: boolean;
  isReconcilable: boolean;
  vatRateBp: number | null;
};

export type MoroccanJournalSeed = {
  id: string;
  code: string;
  label: string;
  type: "purchase" | "sales" | "bank" | "cash" | "misc" | "opening";
  defaultAccountCode: string | null;
};

const c = (code: string, labelFr: string, cgncClass: CgncAccountSeed["cgncClass"], normalSide: "debit" | "credit",
  opts: Partial<Pick<CgncAccountSeed, "labelAr" | "allowDirectPosting" | "isReconcilable" | "vatRateBp">> = {}): CgncAccountSeed => ({
  code, labelFr, cgncClass, normalSide,
  labelAr: opts.labelAr,
  allowDirectPosting: opts.allowDirectPosting ?? true,
  isReconcilable: opts.isReconcilable ?? false,
  vatRateBp: opts.vatRateBp ?? null,
});

export const CGNC_ACCOUNTS_SEED: readonly CgncAccountSeed[] = [
  // Classe 1 : financement permanent
  c("1111", "Capital social", 1, "credit", { labelAr: "رأس المال الاجتماعي" }),
  c("1117", "Capital personnel", 1, "credit"),
  c("1121", "Primes d'émission", 1, "credit"),
  c("1140", "Réserve légale", 1, "credit", { labelAr: "الاحتياطي القانوني" }),
  c("1151", "Réserves statutaires ou contractuelles", 1, "credit"),
  c("1152", "Réserves facultatives", 1, "credit"),
  c("1161", "Report à nouveau (solde créditeur)", 1, "credit"),
  c("1169", "Report à nouveau (solde débiteur)", 1, "debit"),
  c("1181", "Résultats nets en instance d'affectation (solde créditeur)", 1, "credit"),
  c("1191", "Résultat net de l'exercice (solde créditeur)", 1, "credit"),
  c("1199", "Résultat net de l'exercice (solde débiteur)", 1, "debit"),
  c("1481", "Emprunts auprès des établissements de crédit", 1, "credit"),
  c("1486", "Fournisseurs d'immobilisations", 1, "credit", { isReconcilable: true }),
  c("1511", "Provisions pour litiges et charges", 1, "credit"),
  // Classe 2 : actif immobilisé
  c("2111", "Frais de constitution", 2, "debit"),
  c("2117", "Frais de publicité", 2, "debit"),
  c("2220", "Brevets, marques, droits et valeurs similaires", 2, "debit"),
  c("2230", "Fonds commercial", 2, "debit"),
  c("2313", "Terrains bâtis", 2, "debit"),
  c("2321", "Bâtiments", 2, "debit"),
  c("2327", "Agencements et aménagements des constructions", 2, "debit"),
  c("2331", "Installations techniques", 2, "debit"),
  c("2332", "Matériel et outillage", 2, "debit"),
  c("2340", "Matériel de transport", 2, "debit"),
  c("2351", "Mobilier de bureau", 2, "debit"),
  c("2352", "Matériel de bureau", 2, "debit"),
  c("2355", "Matériel informatique", 2, "debit"),
  c("2486", "Dépôts et cautionnements versés", 2, "debit"),
  c("2811", "Amortissements des frais préliminaires", 2, "credit"),
  c("2822", "Amortissements des brevets, marques, droits et valeurs similaires", 2, "credit"),
  c("2833", "Amortissements des installations techniques, matériel et outillage", 2, "credit"),
  c("2834", "Amortissements du matériel de transport", 2, "credit"),
  c("2835", "Amortissements du mobilier, matériel de bureau et aménagements divers", 2, "credit"),
  // Classe 3 : actif circulant (hors trésorerie)
  c("3111", "Marchandises (groupe A)", 3, "debit"),
  c("3121", "Matières premières", 3, "debit"),
  c("3123", "Emballages", 3, "debit"),
  c("3411", "Fournisseurs - avances et acomptes versés sur commandes d'exploitation", 3, "debit", { isReconcilable: true }),
  c("3421", "Clients", 3, "debit", { labelAr: "الزبناء", isReconcilable: true }),
  c("3424", "Clients douteux ou litigieux", 3, "debit", { isReconcilable: true }),
  c("3425", "Clients - effets à recevoir", 3, "debit", { isReconcilable: true }),
  c("3427", "Clients - factures à établir et créances sur travaux non encore facturables", 3, "debit"),
  c("3431", "Avances et acomptes au personnel", 3, "debit", { isReconcilable: true }),
  c("3453", "Acomptes sur impôts sur les résultats (acomptes IS)", 3, "debit"),
  c("34551", "État - TVA récupérable sur immobilisations", 3, "debit", { vatRateBp: 2000 }),
  c("34552", "État - TVA récupérable sur charges", 3, "debit", { vatRateBp: 2000 }),
  c("3456", "État - crédit de TVA (suivant déclaration)", 3, "debit"),
  c("3491", "Charges constatées d'avance", 3, "debit"),
  c("3911", "Provisions pour dépréciation des marchandises", 3, "credit"),
  c("3942", "Provisions pour dépréciation des clients et comptes rattachés", 3, "credit"),
  // Classe 4 : passif circulant (hors trésorerie)
  c("4411", "Fournisseurs", 4, "credit", { labelAr: "الموردون", isReconcilable: true }),
  c("4415", "Fournisseurs - effets à payer", 4, "credit", { isReconcilable: true }),
  c("4417", "Fournisseurs - factures non parvenues", 4, "credit"),
  c("4421", "Clients - avances et acomptes reçus sur commandes en cours", 4, "credit", { isReconcilable: true }),
  c("4211", "Personnel — rémunérations dues", 4, "credit", { isReconcilable: true }),
  c("4432", "Rémunérations dues au personnel", 4, "credit", { isReconcilable: true }),
  c("4441", "Caisse Nationale de la Sécurité Sociale (CNSS)", 4, "credit"),
  c("4443", "Caisses de retraite", 4, "credit"),
  c("4445", "Mutuelles (AMO)", 4, "credit"),
  c("44525", "État - IR (retenue à la source)", 4, "credit"),
  c("4453", "État - impôts sur les résultats", 4, "credit"),
  c("4455", "État - TVA facturée", 4, "credit", { labelAr: "الدولة - الضريبة على القيمة المضافة المفوترة", vatRateBp: 2000 }),
  c("4456", "État - TVA due (suivant déclarations)", 4, "credit"),
  c("4463", "Comptes courants des associés créditeurs", 4, "credit", { isReconcilable: true }),
  c("4491", "Produits constatés d'avance", 4, "credit"),
  // Classe 5 : trésorerie
  c("5111", "Chèques à encaisser ou à l'encaissement", 5, "debit", { isReconcilable: true }),
  c("5115", "Virements de fonds", 5, "debit", { isReconcilable: true }),
  c("5141", "Banques (soldes débiteurs)", 5, "debit", { labelAr: "الأبناك", isReconcilable: true }),
  c("5146", "Chèques postaux", 5, "debit", { isReconcilable: true }),
  c("5161", "Caisses", 5, "debit", { labelAr: "الصندوق" }),
  c("5541", "Banques (soldes créditeurs)", 5, "credit", { isReconcilable: true }),
  // Classe 6 : charges
  c("6111", "Achats de marchandises « groupe A »", 6, "debit", { vatRateBp: 2000 }),
  c("6114", "Variation des stocks de marchandises", 6, "debit"),
  c("6119", "Rabais, remises et ristournes obtenus sur achats de marchandises", 6, "credit", { vatRateBp: 2000 }),
  c("6121", "Achats de matières premières", 6, "debit", { vatRateBp: 2000 }),
  c("6123", "Achats d'emballages", 6, "debit", { vatRateBp: 2000 }),
  c("61251", "Achats de fournitures non stockables (eau, électricité)", 6, "debit", { vatRateBp: 700 }),
  c("61254", "Achats de fournitures de bureau", 6, "debit", { vatRateBp: 2000 }),
  c("6131", "Locations et charges locatives", 6, "debit"),
  c("6133", "Entretien et réparations", 6, "debit", { vatRateBp: 2000 }),
  c("6134", "Primes d'assurances", 6, "debit"),
  c("6136", "Rémunérations d'intermédiaires et honoraires", 6, "debit", { vatRateBp: 2000 }),
  c("6141", "Études, recherches et documentation", 6, "debit", { vatRateBp: 2000 }),
  c("6142", "Transports", 6, "debit", { vatRateBp: 2000 }),
  c("6143", "Déplacements, missions et réceptions", 6, "debit"),
  c("6144", "Publicité, publications et relations publiques", 6, "debit", { vatRateBp: 2000 }),
  c("6145", "Frais postaux et frais de télécommunications", 6, "debit", { vatRateBp: 2000 }),
  c("6147", "Services bancaires", 6, "debit", { vatRateBp: 1000 }),
  c("6161", "Impôts et taxes directs", 6, "debit"),
  c("6163", "Impôts, taxes et droits assimilés (autres)", 6, "debit"),
  c("6167", "Impôts, taxes et droits assimilés", 6, "debit"),
  c("6171", "Rémunérations du personnel", 6, "debit"),
  c("6174", "Charges sociales", 6, "debit"),
  c("6191", "Dotations d'exploitation aux amortissements de l'immobilisation en non-valeurs", 6, "debit"),
  c("6192", "Dotations d'exploitation aux amortissements des immobilisations incorporelles", 6, "debit"),
  c("6193", "Dotations d'exploitation aux amortissements des immobilisations corporelles", 6, "debit"),
  c("6311", "Intérêts des emprunts et dettes", 6, "debit", { vatRateBp: 1000 }),
  c("6331", "Pertes de change propres à l'exercice", 6, "debit"),
  c("6585", "Créances devenues irrécouvrables", 6, "debit"),
  c("6701", "Impôts sur les bénéfices", 6, "debit"),
  c("6705", "Imposition minimale annuelle des sociétés (cotisation minimale)", 6, "debit"),
  // Classe 7 : produits
  c("7111", "Ventes de marchandises au Maroc", 7, "credit", { vatRateBp: 2000 }),
  c("7113", "Ventes de marchandises à l'étranger (export)", 7, "credit", { vatRateBp: 0 }),
  c("7119", "Rabais, remises et ristournes accordés par l'entreprise", 7, "debit", { vatRateBp: 2000 }),
  c("7121", "Ventes de biens produits au Maroc", 7, "credit", { vatRateBp: 2000 }),
  c("7124", "Ventes de services produits au Maroc", 7, "credit", { vatRateBp: 2000 }),
  c("7125", "Ventes de services produits à l'étranger (export)", 7, "credit", { vatRateBp: 0 }),
  c("7126", "Redevances pour brevets, marques, droits et valeurs similaires", 7, "credit", { vatRateBp: 2000 }),
  c("7127", "Ventes et produits accessoires", 7, "credit", { vatRateBp: 2000 }),
  c("7331", "Gains de change propres à l'exercice", 7, "credit"),
  c("7381", "Intérêts et produits assimilés", 7, "credit"),
  c("7513", "Produits des cessions des immobilisations corporelles", 7, "credit"),
  // Classe 8 : résultats (summary only — never post directly)
  c("8100", "Résultat d'exploitation", 8, "credit", { allowDirectPosting: false }),
  c("8300", "Résultat financier", 8, "credit", { allowDirectPosting: false }),
  c("8400", "Résultat courant", 8, "credit", { allowDirectPosting: false }),
  c("8500", "Résultat non courant", 8, "credit", { allowDirectPosting: false }),
  c("8600", "Résultat avant impôts", 8, "credit", { allowDirectPosting: false }),
  c("8800", "Résultat après impôts", 8, "credit", { allowDirectPosting: false }),
] as const;

export const DEFAULT_MOROCCAN_JOURNALS: readonly MoroccanJournalSeed[] = [
  { id: "jrn_ac", code: "AC", label: "Journal des Achats", type: "purchase", defaultAccountCode: "4411" },
  { id: "jrn_vt", code: "VT", label: "Journal des Ventes", type: "sales", defaultAccountCode: "3421" },
  { id: "jrn_bq", code: "BQ", label: "Journal de Banque", type: "bank", defaultAccountCode: "5141" },
  { id: "jrn_ca", code: "CA", label: "Journal de Caisse", type: "cash", defaultAccountCode: "5161" },
  { id: "jrn_od", code: "OD", label: "Opérations Diverses", type: "misc", defaultAccountCode: null },
  { id: "jrn_an", code: "AN", label: "À-Nouveaux", type: "opening", defaultAccountCode: null },
] as const;

export function accountByCode(code: string): CgncAccountSeed | undefined {
  return CGNC_ACCOUNTS_SEED.find((a) => a.code === code);
}

export function isPostable(code: string): boolean {
  const a = accountByCode(code);
  return !!a && a.allowDirectPosting;
}

/** Minimal structural subset of Cloudflare D1 — keeps this package free of
 *  @cloudflare/workers-types while accepting a real D1Database at call sites. */
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
}
export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown>;
}

/**
 * Idempotent tenant seeding against a D1Database-compatible object
 * (anything with .prepare().bind() and .batch()). INSERT OR IGNORE makes
 * re-runs safe — used by scripts/provision-tenant-d1.ts and the API onboarding route.
 */
export async function seedTenantCgnc(d1: D1DatabaseLike, fiscalYear = 2026): Promise<void> {
  const stmts: D1PreparedStatementLike[] = [];
  for (const a of CGNC_ACCOUNTS_SEED) {
    stmts.push(
      d1.prepare(
        `INSERT OR IGNORE INTO accounts (code,label_fr,label_ar,cgnc_class,normal_side,allow_direct_posting,is_reconcilable,vat_rate_bp) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)`,
      ).bind(a.code, a.labelFr, a.labelAr ?? null, a.cgncClass, a.normalSide, a.allowDirectPosting ? 1 : 0, a.isReconcilable ? 1 : 0, a.vatRateBp),
    );
  }
  for (const j of DEFAULT_MOROCCAN_JOURNALS) {
    stmts.push(
      d1.prepare(
        `INSERT OR IGNORE INTO journals (id,code,label,type,default_account_code,next_piece_seq,is_active) VALUES (?1,?2,?3,?4,?5,1,1)`,
      ).bind(j.id, j.code, j.label, j.type, j.defaultAccountCode),
    );
  }
  const yearCode = String(fiscalYear);
  stmts.push(
    d1.prepare(`INSERT OR IGNORE INTO fiscal_years (id,code,start_date,end_date,status,closed_at) VALUES (?1,?2,?3,?4,'open',NULL)`)
      .bind(`fy_${yearCode}`, yearCode, `${yearCode}-01-01`, `${yearCode}-12-31`),
  );
  await d1.batch(stmts);
}
