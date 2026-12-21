import { balanceDifference, totalCredit, totalDebit } from "./balance";

export type EntryLineInput = {
  accountCode: string;
  tiersId?: string | null;
  label: string;
  debitCentimes: number;
  creditCentimes: number;
  vatCode?: string | null;
  dueDate?: string | null;
};

export type ValidationIssueCode =
  | "TOO_FEW_LINES"
  | "EMPTY_LABEL"
  | "INVALID_ACCOUNT_CODE"
  | "BOTH_SIDES"
  | "NO_SIDE"
  | "NEGATIVE_AMOUNT"
  | "NON_INTEGER_CENTIMES"
  | "UNBALANCED";

export type ValidationIssue = { code: ValidationIssueCode; lineIndex?: number; message: string };

export type ValidationResult =
  | { ok: true; totalDebitCentimes: number; totalCreditCentimes: number }
  | { ok: false; issues: ValidationIssue[]; totalDebitCentimes: number; totalCreditCentimes: number };

const ACCOUNT_RE = /^[1-9]\d{1,7}$/;

/**
 * Pure validation — the same rules enforced by:
 *  - the web JournalGrid (instant, while typing),
 *  - the API route (before the D1 batch),
 *  - the SQLite triggers trg_block_unbalanced_post (last line of defence).
 * Keep them in sync: this function is the source of truth.
 */
export function validateEntry(lines: readonly EntryLineInput[]): ValidationResult {
  const issues: ValidationIssue[] = [];
  const td = totalDebit(lines);
  const tc = totalCredit(lines);

  if (lines.length < 2) {
    issues.push({ code: "TOO_FEW_LINES", message: "A journal entry requires at least two lines." });
  }

  lines.forEach((line, i) => {
    if (!ACCOUNT_RE.test(line.accountCode.trim())) {
      issues.push({ code: "INVALID_ACCOUNT_CODE", lineIndex: i, message: `Line ${i + 1}: invalid CGNC account code "${line.accountCode}".` });
    }
    if (!line.label.trim()) {
      issues.push({ code: "EMPTY_LABEL", lineIndex: i, message: `Line ${i + 1}: label is required.` });
    }
    if (!Number.isSafeInteger(line.debitCentimes) || !Number.isSafeInteger(line.creditCentimes)) {
      issues.push({ code: "NON_INTEGER_CENTIMES", lineIndex: i, message: `Line ${i + 1}: amounts must be integer centimes.` });
    } else if (line.debitCentimes < 0 || line.creditCentimes < 0) {
      issues.push({ code: "NEGATIVE_AMOUNT", lineIndex: i, message: `Line ${i + 1}: amounts cannot be negative (use the opposite side).` });
    } else if (line.debitCentimes > 0 && line.creditCentimes > 0) {
      issues.push({ code: "BOTH_SIDES", lineIndex: i, message: `Line ${i + 1}: debit and credit cannot both be set.` });
    } else if (line.debitCentimes === 0 && line.creditCentimes === 0) {
      issues.push({ code: "NO_SIDE", lineIndex: i, message: `Line ${i + 1}: either debit or credit must be greater than zero.` });
    }
  });

  if (balanceDifference(lines) !== 0) {
    issues.push({
      code: "UNBALANCED",
      message: `Unbalanced entry: debit ${td} ≠ credit ${tc} centimes (diff ${td - tc}).`,
    });
  }

  if (issues.length > 0) return { ok: false, issues, totalDebitCentimes: td, totalCreditCentimes: tc };
  return { ok: true, totalDebitCentimes: td, totalCreditCentimes: tc };
}

export function isEntryBalanced(lines: readonly EntryLineInput[]): boolean {
  return validateEntry(lines).ok;
}
