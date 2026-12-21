import {
  completeJjmmDate,
  isIsoDate,
  parseMadToCentimes,
  validateEntry,
  type EntryLineInput,
} from "@kessef/ledger-engine";
import { parseDelimitedText, rowsToObjects } from "./csv";

/**
 * Bulk journal import from Excel/CSV.
 *
 * Expected columns (French or English headers, case/accents ignored):
 *   Date*        JJMM | DD/MM/YYYY | YYYY-MM-DD
 *   Journal      VT | AC | BQ | CA | OD | AN            (default: import option)
 *   Piece        grouping key, optional (else Date+Journal+Reference)
 *   Compte*      CGNC account code, e.g. 3421
 *   Libelle*     label (falls back to the piece/reference)
 *   Debit        amount in MAD ("1 200,50" or 1200.50) — one of Debit/Credit
 *   Credit       idem
 *   Reference    invoice reference, optional
 *   Tiers        third-party name, optional (informational in v1)
 *
 * Rows sharing (Date|Journal|Piece|Reference) form ONE entry. Every group is
 * reported balanced/unbalanced; the API creates unbalanced groups as DRAFTS
 * so the accountant can fix them in the grid — never posted automatically.
 */

export type ImportOptions = {
  fiscalYear: number;
  defaultJournalCode?: string;
  postImmediately?: boolean; // imports are drafts by default
};

export type ImportLine = EntryLineInput & { tiersName?: string | null };

export type ImportGroup = {
  key: string;
  entryDate: string;
  journalCode: string;
  pieceNumber?: string;
  reference?: string;
  lines: ImportLine[];
  totalDebitCentimes: number;
  totalCreditCentimes: number;
  isBalanced: boolean;
  errors: string[];
};

export type RowError = { rowNumber: number; message: string; raw: Record<string, string> };

export type ImportParseResult = {
  groups: ImportGroup[];
  rowErrors: RowError[];
  fatalErrors: string[];
  summary: {
    rowCount: number;
    groupCount: number;
    balancedGroupCount: number;
    errorGroupCount: number;
    validRowCount: number;
  };
};

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["date", "date_ecriture", "entry_date", "date_piece"],
  journal: ["journal", "journal_code", "code_journal"],
  piece: ["piece", "piece_number", "numero_piece", "num_piece", "n_piece"],
  account: ["compte", "account_code", "account", "code_compte", "compte_cgnc"],
  label: ["libelle", "label", "designation", "lib"],
  debit: ["debit", "debit_mad", "montant_debit"],
  credit: ["credit", "credit_mad", "montant_credit"],
  reference: ["reference", "ref", "numero_facture", "num_facture"],
  tiers: ["tiers", "tiers_name", "client", "fournisseur", "nom_tiers"],
};

function pick(row: Record<string, string>, canonical: keyof typeof HEADER_ALIASES): string {
  for (const alias of HEADER_ALIASES[canonical] ?? []) {
    const v = row[alias];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return "";
}

export function normalizeImportDate(raw: string, fiscalYear: number): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (isIsoDate(value)) return value;
  const jjmm = completeJjmmDate(value, fiscalYear);
  if (jjmm) return jjmm;
  const fr = value.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (fr) {
    const iso = `${fr[3]}-${fr[2]!.padStart(2, "0")}-${fr[1]!.padStart(2, "0")}`;
    return isIsoDate(iso) ? iso : null;
  }
  const frShort = value.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (frShort) {
    const year = 2000 + Number(frShort[3]);
    const iso = `${year}-${frShort[2]!.padStart(2, "0")}-${frShort[1]!.padStart(2, "0")}`;
    return isIsoDate(iso) ? iso : null;
  }
  return null;
}

function parseAmount(raw: string): number {
  if (raw.trim() === "") return 0;
  return parseMadToCentimes(raw);
}

export function parseImportRows(rows: Array<Record<string, string>>, opts: ImportOptions): ImportParseResult {
  const rowErrors: RowError[] = [];
  const fatalErrors: string[] = [];
  const groupsByKey = new Map<string, ImportGroup>();

  // Header sanity: need at least compte + (debit|credit)
  const sampleKeys = new Set(rows.flatMap((r) => Object.keys(r)));
  const hasAccount = (HEADER_ALIASES.account ?? []).some((a) => sampleKeys.has(a));
  const hasAmount = [...(HEADER_ALIASES.debit ?? []), ...(HEADER_ALIASES.credit ?? [])].some((a) => sampleKeys.has(a));
  if (!hasAccount) fatalErrors.push("Colonne Compte introuvable (attendu : Compte / Account).");
  if (!hasAmount) fatalErrors.push("Colonnes Débit/Crédit introuvables.");
  if (fatalErrors.length > 0) {
    return { groups: [], rowErrors, fatalErrors, summary: { rowCount: rows.length, groupCount: 0, balancedGroupCount: 0, errorGroupCount: 0, validRowCount: 0 } };
  }

  let validRowCount = 0;
  rows.forEach((row, idx) => {
    const rowNumber = idx + 2; // +1 header, +1 for 1-based human numbering
    // skip fully-empty spreadsheet rows
    if (Object.values(row).every((v) => v.trim() === "")) return;

    const accountCode = pick(row, "account");
    const labelRaw = pick(row, "label");
    const entryDate = normalizeImportDate(pick(row, "date"), opts.fiscalYear);
    const journalCode = (pick(row, "journal") || opts.defaultJournalCode || "OD").toUpperCase();
    const pieceNumber = pick(row, "piece") || undefined;
    const reference = pick(row, "reference") || undefined;
    const tiersName = pick(row, "tiers") || null;

    let debit = parseAmount(pick(row, "debit"));
    let credit = parseAmount(pick(row, "credit"));

    const errors: string[] = [];
    if (!entryDate) errors.push(`Date invalide "${pick(row, "date")}" (JJMM, JJ/MM/AAAA ou AAAA-MM-JJ attendu).`);
    if (!/^[1-9]\d{1,7}$/.test(accountCode)) errors.push(`Compte CGNC invalide "${accountCode}".`);
    if (Number.isNaN(debit) || Number.isNaN(credit)) errors.push("Montant invalide (2 décimales max).");
    // Negative amount on one side means the opposite side (common in Excel exports)
    if (!Number.isNaN(debit) && debit < 0) { credit += -debit; debit = 0; }
    if (!Number.isNaN(credit) && credit < 0) { debit += -credit; credit = 0; }
    if (!Number.isNaN(debit) && !Number.isNaN(credit) && debit === 0 && credit === 0) errors.push("Ligne sans montant (Débit = Crédit = 0).");
    if (!Number.isNaN(debit) && !Number.isNaN(credit) && debit > 0 && credit > 0) errors.push("Débit et Crédit tous deux renseignés sur la même ligne.");

    if (errors.length > 0) {
      for (const message of errors) rowErrors.push({ rowNumber, message, raw: row });
      return;
    }
    validRowCount++;

    const key = [entryDate, journalCode, pieceNumber ?? "", reference ?? ""].join("|");
    let group = groupsByKey.get(key);
    if (!group) {
      group = {
        key, entryDate: entryDate!, journalCode, pieceNumber, reference,
        lines: [], totalDebitCentimes: 0, totalCreditCentimes: 0, isBalanced: false, errors: [],
      };
      groupsByKey.set(key, group);
    }
    group.lines.push({
      accountCode,
      label: (labelRaw || pieceNumber || reference || `Écriture ${journalCode}`).slice(0, 240),
      debitCentimes: debit,
      creditCentimes: credit,
      tiersName,
    } as ImportLine);
  });

  const groups = [...groupsByKey.values()];
  for (const g of groups) {
    g.totalDebitCentimes = g.lines.reduce((s, l) => s + l.debitCentimes, 0);
    g.totalCreditCentimes = g.lines.reduce((s, l) => s + l.creditCentimes, 0);
    const check = validateEntry(g.lines);
    g.isBalanced = check.ok;
    g.errors = check.ok ? [] : check.issues.map((i) => i.message);
  }

  return {
    groups,
    rowErrors,
    fatalErrors,
    summary: {
      rowCount: rows.length,
      groupCount: groups.length,
      balancedGroupCount: groups.filter((g) => g.isBalanced).length,
      errorGroupCount: groups.filter((g) => !g.isBalanced).length,
      validRowCount,
    },
  };
}

export function parseImportCsv(text: string, opts: ImportOptions): ImportParseResult {
  return parseImportRows(rowsToObjects(parseDelimitedText(text)), opts);
}

/** Example file the user can fill in Excel (FR locale: ";" + virgule décimale friendly). */
export const IMPORT_TEMPLATE_CSV = [
  "Date;Journal;Piece;Compte;Libelle;Debit;Credit;Reference;Tiers",
  "2112;VT;FA-2026-015;3421;Facture client Al Manar;1200,00;;FA-2026-015;Al Manar Distribution",
  "2112;VT;FA-2026-015;7124;Ventes de services au Maroc;;1000,00;FA-2026-015;",
  "2112;VT;FA-2026-015;4455;TVA facturée 20%;;200,00;FA-2026-015;",
  "0312;AC;FF-8842;6111;Achat marchandises;8500,00;;FF-8842;Souss Négoce",
  "0312;AC;FF-8842;34552;TVA récupérable sur charges;1700,00;;FF-8842;",
  "0312;AC;FF-8842;4411;Fournisseur Souss Négoce;;10200,00;FF-8842;Souss Négoce",
].join("\n") + "\n";
