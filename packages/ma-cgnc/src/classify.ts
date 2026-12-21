// Automatic invoice classification (CGNC) — suggests the accounts to post
// an invoice to: main product/charge account + third-party account
// (client 3421 / fournisseur 4411) + VAT account (4455 facturée /
// 34552 récupérable sur charges / 34551 sur immobilisations).
// Rules are keyword- and journal-driven; every suggested code exists in
// the CGNC seed (accounts-seed.ts).

export interface InvoiceClassification {
  direction: "sale" | "purchase" | "other";
  /** Compte principal (produit ou charge). */
  mainAccountCode: string;
  mainAccountLabel: string;
  /** Compte de tiers (client/fournisseur/organisme), si applicable. */
  tiersAccountCode: string | null;
  tiersAccountLabel: string | null;
  /** Compte de TVA associé, si applicable. */
  vatAccountCode: string | null;
  vatAccountLabel: string | null;
  /** 0..1 — 0.9 mot-clé fort, 0.75 journal seul, 0.6 mot-clé faible. */
  confidence: number;
  reason: string;
}

const normalize = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

type Rule = {
  direction: InvoiceClassification["direction"];
  test: RegExp;
  main: [string, string];
  tiers: [string, string] | null;
  vat: [string, string] | null;
  confidence: number;
  reason: string;
};

const CLIENT: [string, string] = ["3421", "Clients"];
const FOURNISSEUR: [string, string] = ["4411", "Fournisseurs"];
const TVA_FACTUREE: [string, string] = ["4455", "État - TVA facturée"];
const TVA_RECUP_CHARGES: [string, string] = ["34552", "État - TVA récupérable sur charges"];
const TVA_RECUP_IMMO: [string, string] = ["34551", "État - TVA récupérable sur immobilisations"];

const RULES: Rule[] = [
  // --- Ventes (factures clients) ---
  {
    direction: "sale", confidence: 0.9, reason: "Libellé de prestation/honoraires → ventes de services",
    test: /prestation|honoraire|service|conseil|etude|formation|location vendue|redevance/,
    main: ["7124", "Ventes de services produits au Maroc"], tiers: CLIENT, vat: TVA_FACTUREE,
  },
  {
    direction: "sale", confidence: 0.9, reason: "Libellé de vente au client → ventes de marchandises + client + TVA facturée",
    test: /vente|client|facture de vente|chiffre d'affaires|marchandise vendue|avoir client/,
    main: ["7111", "Ventes de marchandises au Maroc"], tiers: CLIENT, vat: TVA_FACTUREE,
  },
  // --- Achats (factures fournisseurs) ---
  {
    direction: "purchase", confidence: 0.9, reason: "Immobilisation → compte d'immobilisation + fournisseur d'immobilisations + TVA récupérable sur immobilisations",
    test: /immobilis|materiel|machine|outillage|vehicule|mobilier|informatique|installation/,
    main: ["2355", "Matériel et outillage"], tiers: ["1486", "Fournisseurs d'immobilisations"], vat: TVA_RECUP_IMMO,
  },
  {
    direction: "purchase", confidence: 0.85, reason: "Loyer/bail → locations et charges locatives",
    test: /loyer|bail|location bureau|location local/,
    main: ["6131", "Locations et charges locatives"], tiers: FOURNISSEUR, vat: TVA_RECUP_CHARGES,
  },
  {
    direction: "purchase", confidence: 0.8, reason: "Matières/fournitures → achats de matières premières",
    test: /matiere premiere|fourniture|consommable|approvisionnement|carburant|emballage/,
    main: ["6121", "Achats de matières premières"], tiers: FOURNISSEUR, vat: TVA_RECUP_CHARGES,
  },
  {
    direction: "purchase", confidence: 0.9, reason: "Libellé d'achat fournisseur → achats de marchandises + fournisseur + TVA récupérable",
    test: /achat|fournisseur|facture d'achat|marchandise achetee|commande fournisseur/,
    main: ["6111", "Achats de marchandises « groupe A »"], tiers: FOURNISSEUR, vat: TVA_RECUP_CHARGES,
  },
  // --- Autres flux fréquents ---
  {
    direction: "other", confidence: 0.9, reason: "Paie/salaires → rémunérations du personnel (CNSS via 4441)",
    test: /salaire|paie|remuneration du personnel|bulletin/,
    main: ["6171", "Rémunérations du personnel"], tiers: ["4441", "Caisse Nationale de la Sécurité Sociale (CNSS)"], vat: null,
  },
  {
    direction: "other", confidence: 0.85, reason: "Intérêts d'emprunt → charges d'intérêts",
    test: /interet|agios|frais de credit|emprunt bancaire/,
    main: ["6311", "Intérêts des emprunts et dettes"], tiers: FOURNISSEUR, vat: null,
  },
  {
    direction: "other", confidence: 0.85, reason: "Impôt sur les sociétés → impôts sur les bénéfices",
    test: /impot sur les societes|impot sur les benefices|\bis\b|acompte is/,
    main: ["6701", "Impôts sur les bénéfices"], tiers: ["4453", "État - impôts sur les résultats"], vat: null,
  },
  {
    direction: "other", confidence: 0.7, reason: "Télécom/poste → frais postaux et télécommunications",
    test: /telephone|telecom|internet|poste|courrier/,
    main: ["6145", "Frais postaux et frais de télécommunications"], tiers: FOURNISSEUR, vat: TVA_RECUP_CHARGES,
  },
];

/**
 * Suggests the CGNC accounts for an invoice/entry from its label, third-party
 * name and journal code. Returns null when nothing matches confidently —
 * the accountant then chooses the account manually (never a forced guess).
 */
export function classifyInvoice(input: { label?: string; tiersName?: string; journalCode?: string }): InvoiceClassification | null {
  const text = normalize(`${input.label ?? ""} ${input.tiersName ?? ""}`);
  const journal = (input.journalCode ?? "").toUpperCase();

  for (const rule of RULES) {
    if (rule.test.test(text)) {
      return {
        direction: rule.direction,
        mainAccountCode: rule.main[0], mainAccountLabel: rule.main[1],
        tiersAccountCode: rule.tiers?.[0] ?? null, tiersAccountLabel: rule.tiers?.[1] ?? null,
        vatAccountCode: rule.vat?.[0] ?? null, vatAccountLabel: rule.vat?.[1] ?? null,
        confidence: rule.confidence, reason: rule.reason,
      };
    }
  }

  // Journal-driven fallback (sales/purchase journals carry a default flow).
  if (journal === "VT" || journal === "VE") {
    return {
      direction: "sale", mainAccountCode: "7111", mainAccountLabel: "Ventes de marchandises au Maroc",
      tiersAccountCode: "3421", tiersAccountLabel: "Clients",
      vatAccountCode: "4455", vatAccountLabel: "État - TVA facturée",
      confidence: 0.75, reason: "Journal des ventes → ventes + client + TVA facturée",
    };
  }
  if (journal === "AC") {
    return {
      direction: "purchase", mainAccountCode: "6111", mainAccountLabel: "Achats de marchandises « groupe A »",
      tiersAccountCode: "4411", tiersAccountLabel: "Fournisseurs",
      vatAccountCode: "34552", vatAccountLabel: "État - TVA récupérable sur charges",
      confidence: 0.75, reason: "Journal des achats → achats + fournisseur + TVA récupérable",
    };
  }
  return null;
}
