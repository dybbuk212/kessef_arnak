// Validations croisées de la liasse fiscale (contrôles inter-tableaux).
// Chaque contrôle compare deux montants déjà calculés (en centimes entiers) :
// TAB1 ↔ TAB2 ↔ TAB4 ↔ TAB6 ↔ TAB8 ↔ TAB9 ↔ TAB10 ↔ TAB12 ↔ TAB13 ↔ TAB14
// ↔ TAB16 ↔ TAB20 et paie/9421 ↔ balance (617 / 4441 / 44525).
// Un écart non nul = anomalie à corriger avant dépôt. Les montants attendus
// proviennent des soldes CGNC ou d'une autre feuille — jamais d'une saisie.

import type { BilanLiasse } from "./bilan";
import type { Liasse } from "./liasse";
import type { Liasse20, LiasseCell } from "./liasse20";
import type { AccountBalance } from "./statements-map";

export interface CrossValidation {
  id: string;
  label: string;
  /** Valeur calculée par le tableau ou le compte contrôlé. */
  actualCentimes: number;
  /** Valeur de référence (autre tableau / solde CGNC). */
  expectedCentimes: number;
  /** actual − expected (0 = contrôle OK). */
  ecartCentimes: number;
  ok: boolean;
}

export interface Payroll9421Totals {
  brutGlobalCentimes: number;
  irPreleveCentimes: number;
  cotisationsSalarieCentimes: number;
  cotisationsPatronalesCentimes: number;
}

export interface ValidateLiasseInput {
  liasse: Liasse;
  liasse20: Liasse20;
  balances: readonly AccountBalance[];
  previousBalances?: readonly AccountBalance[];
  payroll9421?: Payroll9421Totals;
}

const num = (v: LiasseCell | undefined): number => (typeof v === "number" ? v : 0);

function sheetRows(l20: Liasse20, name: string): LiasseCell[][] {
  return l20.sheets.find((s) => s.name === name)?.rows ?? [];
}

function rowByLabel(l20: Liasse20, sheet: string, prefix: string): LiasseCell[] | undefined {
  return sheetRows(l20, sheet).find((r) => typeof r[0] === "string" && r[0].startsWith(prefix));
}

function bilanRow(bilan: BilanLiasse, code: string) {
  return [...bilan.actifRows, ...bilan.passifRows].find((r) => r.code === code);
}

function netDebit(balances: readonly AccountBalance[], prefix: string): number {
  return balances
    .filter((b) => b.code.startsWith(prefix))
    .reduce((s, b) => s + b.debitCentimes - b.creditCentimes, 0);
}

function netCredit(balances: readonly AccountBalance[], prefix: string): number {
  return -netDebit(balances, prefix);
}

export interface ClosingGateResult {
  canClose: boolean;
  /** Contrôles en écart — la clôture de l'exercice doit être bloquée tant qu'il y en a. */
  blocking: CrossValidation[];
}

/**
 * Gatekeeper de clôture (Part 6 du document 2026) : un exercice ne peut
 * être clôturé que si TOUS les contrôles croisés passent. Alimenter avec
 * `validateLiasseCrossChecks` (incl. le rapprochement paie/9421-617-4441-44525).
 */
export function evaluateClosingGate(checks: readonly CrossValidation[]): ClosingGateResult {
  const blocking = checks.filter((c) => !c.ok);
  return { canClose: blocking.length === 0, blocking };
}

export function validateLiasseCrossChecks(input: ValidateLiasseInput): CrossValidation[] {
  const { liasse, liasse20: l20, balances } = input;
  const bilan = liasse.bilan;
  const cpc = liasse.cpc;
  const checks: CrossValidation[] = [];
  const add = (id: string, label: string, actual: number, expected: number) => {
    checks.push({ id, label, actualCentimes: actual, expectedCentimes: expected, ecartCentimes: actual - expected, ok: actual === expected });
  };
  const cpcAmount = (code: string) => cpc.lines.find((r) => r.code === code)?.amountCentimes ?? 0;
  const esgAmount = (code: string) => liasse.esg.lines.find((r) => r.code === code)?.amountCentimes ?? 0;

  // ── Équilibre général ────────────────────────────────────────────────
  add("bilan-equilibre", "Bilan équilibré : Actif net = Passif (TAB 1)", bilan.totalActifNetCentimes, bilan.totalPassifCentimes);
  add("cpc-resultat-bilan", "Résultat net CPC = Résultat net au passif du bilan", cpc.resultatNetCentimes, bilanRow(bilan, "P_RESULTAT_EXERCICE")?.netCentimes ?? bilan.resultatNetCentimes);

  // ── TAB 6 (détail CPC par poste) ↔ TAB 2 (CPC) ───────────────────────
  const tab6 = sheetRows(l20, "TAB 6");
  const tab6Total = (cls: string) =>
    tab6.filter((r) => typeof r[0] === "string" && r[0].startsWith(cls)).reduce((s, r) => s + num(r[3]), 0);
  add("tab6-charges", "TAB 6 : Σ postes classe 6 = Total des charges CPC (XV)", tab6Total("6"), cpc.totalChargesCentimes);
  add("tab6-produits", "TAB 6 : Σ postes classe 7 = Total des produits CPC (XIV)", tab6Total("7"), cpc.totalProduitsCentimes);
  const tab6_617 = num(tab6.find((r) => r[0] === "617")?.[3]);
  add("tab6-617", "TAB 6 poste 617 = Charges de personnel CPC", tab6_617, cpcAmount("C_PERSONNEL"));

  // ── Personnel : ESG ↔ CPC ↔ balance 617 ──────────────────────────────
  add("esg-personnel-cpc", "ESG charges de personnel = CPC charges de personnel (617)", Math.abs(esgAmount("ESG_PERSONNEL")), cpcAmount("C_PERSONNEL"));
  add("cpc-personnel-balance", "CPC charges de personnel = solde débiteur 617", cpcAmount("C_PERSONNEL"), netDebit(balances, "617"));

  // ── TAB 4 (immobilisations autres que financières) ↔ TAB 1 actif ────
  const immoNonFin = bilan.actifRows
    .filter((r) => !r.isTotal && r.section === "I" && /^(A1_|A2_|A3_)/.test(r.code))
    .reduce((s, r) => s + (r.brutCentimes ?? 0), 0);
  const tab4Total = rowByLabel(l20, "TAB 4", "TOTAL");
  add("tab4-tab1", "TAB 4 brut fin = TAB 1 brut immobilisations non financières", num(tab4Total?.[8]), immoNonFin);

  // ── TAB 8 (amortissements 28xx) ↔ TAB 1 + TAB 16 ─────────────────────
  const tab8Total = rowByLabel(l20, "TAB 8", "TOTAL");
  const immoAmort = bilan.actifRows
    .filter((r) => !r.isTotal && r.section === "I" && /^(A1_|A2_|A3_)/.test(r.code))
    .reduce((s, r) => s + (r.amortProvCentimes ?? 0), 0);
  add("tab8-tab1", "TAB 8 cumul fin = TAB 1 amortissements des immobilisations", num(tab8Total?.[4]), immoAmort);
  const tab16Dotations = sheetRows(l20, "TAB 16").reduce((s, r) => s + num(r[5]), 0);
  add("tab8-tab16", "TAB 8 dotations = TAB 16 dotations de l'exercice", num(tab8Total?.[2]), tab16Dotations);

  // ── TAB 9 (provisions) ↔ TAB 1 ───────────────────────────────────────
  const tab9Fin = (labelPrefix: string) => num(rowByLabel(l20, "TAB 9", labelPrefix)?.[8]);
  add("tab9-durables", "TAB 9 provisions durables (151) = TAB 1 provisions durables passif", tab9Fin("Provisions durables"), bilanRow(bilan, "P_PROV_DURABLES")?.netCentimes ?? 0);
  const depreciations = tab9Fin("Provisions pour dépréciation des immobilisations financières")
    + tab9Fin("Provisions pour dépréciation des stocks")
    + tab9Fin("Provisions pour dépréciation des clients");
  add("tab9-depreciations", "TAB 8 + TAB 9 dépréciations = TAB 1 amortissements et provisions de l'actif",
    num(tab8Total?.[4]) + depreciations, bilan.totalAmortProvCentimes);

  // ── TAB 10 (cessions) : arithmétique interne ─────────────────────────
  const tab10Total = rowByLabel(l20, "TAB 10", "TOTAL");
  const vnc = num(tab10Total?.[3]);
  add("tab10-vnc", "TAB 10 VNC = brut cédé − amortissements", vnc, num(tab10Total?.[1]) - num(tab10Total?.[2]));
  add("tab10-plusvalue", "TAB 10 plus/moins-value = prix de cession − VNC", num(tab10Total?.[5]), num(tab10Total?.[4]) - vnc);

  // ── TAB 12 (TVA) ↔ balance 4455/4456 et 3456 ─────────────────────────
  const tvaDueRow = rowByLabel(l20, "TAB 12", "TVA due");
  const creditRow = rowByLabel(l20, "TAB 12", "Crédit de TVA");
  const soldeRow = rowByLabel(l20, "TAB 12", "Solde net");
  add("tab12-tva-due", "TAB 12 TVA due = solde créditeur 4455/4456", num(tvaDueRow?.[1]), netCredit(balances, "4455") + netCredit(balances, "4456"));
  add("tab12-credit", "TAB 12 crédit de TVA reporté = solde débiteur 3456", num(creditRow?.[1]), netDebit(balances, "3456"));
  add("tab12-solde", "TAB 12 solde net = TVA due − crédit reporté", num(soldeRow?.[1]), num(tvaDueRow?.[1]) - num(creditRow?.[1]));

  // ── TAB 13 (capital) ↔ TAB 1 ─────────────────────────────────────────
  const tab13Total = rowByLabel(l20, "TAB 13", "TOTAL");
  add("tab13-capital", "TAB 13 capital social = TAB 1 capital (111)", num(tab13Total?.[2]), bilanRow(bilan, "P_CAPITAL")?.netCentimes ?? 0);

  // ── TAB 14 (affectation) : arithmétique interne ──────────────────────
  const affect = (prefix: string) => num(rowByLabel(l20, "TAB 14", prefix)?.[1]);
  const reportApres = affect("Report à nouveau après affectation");
  add("tab14-affectation", "TAB 14 report après affectation = report précédent + résultat − réserve − dividendes",
    reportApres,
    affect("Report à nouveau de l'exercice précédent") + affect("Résultat net de l'exercice") - affect("Dotation à la réserve légale") - affect("Dividendes distribués"));
  add("tab14-resultat", "TAB 14 résultat net = résultat net CPC", affect("Résultat net de l'exercice"), cpc.resultatNetCentimes);

  // ── TAB 20 (stocks) ↔ TAB 1 ──────────────────────────────────────────
  const tab20Total = rowByLabel(l20, "TAB 20", "TOTAL GÉNÉRAL");
  const stocksTab1 = bilan.actifRows
    .filter((r) => !r.isTotal && r.code.startsWith("A5_"))
    .reduce((s, r) => s + r.netCentimes, 0);
  add("tab20-tab1", "TAB 20 stock net final = TAB 1 stocks (actif circulant)", num(tab20Total?.[3]), stocksTab1);
  add("tab20-variation", "TAB 20 variation = net initial − net final", num(tab20Total?.[7]), num(tab20Total?.[6]) - num(tab20Total?.[3]));
  if (input.previousBalances) {
    const prevNet = input.previousBalances
      .filter((b) => b.code.startsWith("31"))
      .reduce((s, b) => s + b.debitCentimes - b.creditCentimes, 0)
      - input.previousBalances
        .filter((b) => b.code.startsWith("391"))
        .reduce((s, b) => s + b.creditCentimes - b.debitCentimes, 0);
    add("tab20-initial", "TAB 20 net initial = stocks nets exercice précédent (balance)", num(tab20Total?.[6]), prevNet);
  }

  // ── Paie / État 9421 ↔ balance ───────────────────────────────────────
  if (input.payroll9421) {
    const p = input.payroll9421;
    add("paie-617", "Paie : brut + charges patronales = solde débiteur 617", p.brutGlobalCentimes + p.cotisationsPatronalesCentimes, netDebit(balances, "617"));
    add("paie-4441", "Paie : CNSS/AMO salarié + patronal = solde créditeur 4441", p.cotisationsSalarieCentimes + p.cotisationsPatronalesCentimes, netCredit(balances, "4441"));
    add("paie-ir-44525", "Paie : IR prélevé (9421) = solde créditeur 44525", p.irPreleveCentimes, netCredit(balances, "44525"));
  }

  return checks;
}
